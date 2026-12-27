import { ensureDealerInspectionProvider } from "../services/dealerInspectionProvisioning.js";
import { BusinessMembership } from "../models/businessMembershipModel.js";
import { getBusinessFeatureEligibility } from "../services/dealerFeatureEligibility.js";
import { getDealerOnboarding } from "../services/dealerOnboarding.js";
import { getDealerManagementSummary } from "../services/dealerManagementSummary.js";
import Promotion from "../models/promotionModel.js";
import { userHasPermission } from "../middlewares/permissionMiddleware.js";
import { endLiveConnections } from "../services/staffControls.js";
import { lastMonths, moneySummary } from "../services/moneySummary.js";
import PaymentOrder from "../models/paymentOrderModel.js";
import mongoose from "mongoose";
import Car from "../models/carModel.js";
import User from "../models/userModel.js";
import { Blog } from "../models/blogModel.js";
import CustomerRequest from "../models/customerRequestModel.js";
import Invite from "../models/inviteModel.js";
import AuditLog from "../models/auditLogModel.js";
import { Logger, sendEmail, createAuditLog, escapeRegex, listPage } from "../utils/helpers.js";
import {
  getCarApprovedTemplate,
  getCarRejectedTemplate,
} from "../utils/emailTemplates.js";
import { normalizeAuctionCapabilities } from "../utils/auctionAccess.js";
import { invalidateCache } from "../middlewares/cacheMiddleware.js";
import { allowSignupAgain, cleanDeletedAccountFiles, closeUserAccount, erasePersonalData, reopenUserAccount } from "../services/accountDeletion.js";
import { AccountFileCleanup } from "../models/accountDeletionRequestModel.js";
import { findOpenAuctionLots } from "../services/dealerDashboardSummary.js";
import { onListingSeoChange } from "../utils/listingSeoNotify.js";

/* -------------------------------------------------------------------------- */
/*                                ADMIN SERVICE                               */
/* -------------------------------------------------------------------------- */

// Admin screens never need sign-in secrets.
const privateUserFields = "-password -otp -otpExpiry -phoneVerificationCode -phoneVerificationExpiry +deletedEmail";

const AdminService = {
  getStats: async ({ money = false } = {}) => {
    const months = lastMonths(7);
    const start = new Date(`${months[0]}-01T00:00:00+05:00`);
    const live = { isApproved: true, status: "active" };
    // Real monthly numbers for one list. A chart never shows anything that was not counted.
    const series = async (Model, match, field = "createdAt") => {
      const rows = await Model.aggregate([{ $match: { ...match, [field]: { $gte: start } } },
        { $group: { _id: { $dateToString: { date: `$${field}`, format: "%Y-%m", timezone: "Asia/Karachi" } }, count: { $sum: 1 } } }]);
      return months.map((month) => rows.find(({ _id }) => _id === month)?.count || 0);
    };
    const people = { deletedAt: null, role: { $ne: "admin" } };
    const [users, cars, dealers, sold, blogs, requests, totalBlogs, blogGroups, userSeries, dealerSeries, customerSeries, carSeries, soldSeries, blogSeries, requestSeries, income] = await Promise.all([
      User.countDocuments(people), Car.countDocuments(live), User.countDocuments({ role: "dealer", status: "active", deletedAt: null }),
      Car.countDocuments({ status: "sold" }), Blog.countDocuments({ status: "published" }), CustomerRequest.countDocuments({ status: "open" }),
      Blog.countDocuments({}), Blog.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
      series(User, people), series(User, { ...people, role: "dealer" }), series(User, { ...people, role: "individual" }),
      series(Car, {}), series(Car, { status: "sold" }, "soldAt"), series(Blog, { status: "published" }), series(CustomerRequest, {}),
      money ? moneySummary() : null,
    ]);
    const blogCounts = { published: 0, draft: 0, scheduled: 0, pending: 0, archived: 0 };
    for (const group of blogGroups) { const status = group._id || "pending"; blogCounts[status] = (blogCounts[status] || 0) + group.count; }
    const name = (month) => new Date(`${month}-15T00:00:00Z`).toLocaleString("en-US", { month: "short", timeZone: "UTC" });
    const metric = (title, icon, value, list, what) => ({ title, icon, value, series: list, latest: list.at(-1), previous: list.at(-2), what });
    const metrics = [
      metric("Users", "users", users, userSeries, "new accounts"), metric("Active dealers", "dealers", dealers, dealerSeries, "new dealers"),
      metric("Live listings", "listings", cars, carSeries, "new listings"), metric("Published blogs", "blogs", blogs, blogSeries, "new blogs"),
      metric("Open requests", "requests", requests, requestSeries, "new requests"), metric("Vehicles sold", "sold", sold, soldSeries, "sold"),
    ];
    if (income) metrics.push({ ...metric("SELLO income", "revenue", income.earned, income.months.slice(-7).map(({ total }) => total), "earned"), currency: "PKR" });
    return {
      metrics, users, cars, dealers, sold, blogs, totalBlogs, blogCounts, requests,
      salesTrends: months.map((month, i) => ({ month: name(month), sales: soldSeries[i] })),
      userGrowth: months.map((month, i) => ({ month: name(month), newUsers: customerSeries[i], newDealers: dealerSeries[i] })),
    };
  },

  updateUser: async (userId, data) => {
    return await User.findByIdAndUpdate(userId, data, { new: true }).select(privateUserFields);
  },

  reviewCar: async (carId, isApproved, reason, adminId) => {
    const car = await Car.findById(carId).populate("postedBy");
    if (!car) throw new Error("Car not found");

    car.isApproved = isApproved;
    if (!isApproved) {
      car.rejectionReason = reason;
    } else {
      car.rejectionReason = null;
    }
    car.approvedBy = adminId;
    car.approvedAt = new Date();
    await car.save();

    const template = isApproved
      ? getCarApprovedTemplate
      : getCarRejectedTemplate;
    const statusText = isApproved ? "approved" : "rejected";
    try {
      await sendEmail(
        car.postedBy.email,
        `Listing ${statusText}`,
        template(car.postedBy.name, car.title, reason),
      );
    } catch (e) {
      Logger.warn("Moderation email failed", e);
    }

    return car;
  },
};

/* -------------------------------------------------------------------------- */
/*                              ADMIN CONTROLLERS                             */
/* -------------------------------------------------------------------------- */

/** Money totals are for finance roles only. */
const canSeeMoney = async (user) => await userHasPermission(user, "viewFinancialReports") || await userHasPermission(user, "managePayments");

export const getDashboardStats = async (req, res) => {
  try {
    const { totalBlogs, blogCounts, metrics, salesTrends, userGrowth } = await AdminService.getStats({ money: await canSeeMoney(req.user) });
    return res.status(200).json({ success: true, data: { totalBlogs, blogCounts, metrics, salesTrends, userGrowth } });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const getAllUsers = async (req, res) => {
  try {
    const {
      page = 1,
      limit = 20,
      role,
      search,
      status,
      dateFrom,
      dateTo,
      boostCreditsMin,
      boostCreditsMax,
      emailVerified,
    } = req.query;
    const allowedRoles = ["individual", "dealer"];
    const query = { role: { $ne: "admin" } };
    const { page: parsedPage, limit: parsedLimit } = listPage({ page, limit }, 100);

    if (role && allowedRoles.includes(role)) query.role = role;
    // Deleted accounts have their own filter, so they never mix with working accounts.
    query.deletedAt = status === "deleted" ? { $ne: null } : null;
    if (status && status !== "deleted") query.status = status;
    if (search)
      query.$or = [
        { name: new RegExp(escapeRegex(search), "i") },
        { email: new RegExp(escapeRegex(search), "i") },
        { deletedEmail: new RegExp(escapeRegex(search), "i") },
      ];
    if (dateFrom || dateTo) {
      query.createdAt = {};
      if (dateFrom) query.createdAt.$gte = new Date(dateFrom);
      if (dateTo) query.createdAt.$lte = new Date(dateTo);
    }
    if (boostCreditsMin || boostCreditsMax) {
      query.boostCredits = {};
      if (boostCreditsMin) query.boostCredits.$gte = Number(boostCreditsMin);
      if (boostCreditsMax) query.boostCredits.$lte = Number(boostCreditsMax);
    }
    if (emailVerified !== undefined) {
      query.isEmailVerified =
        emailVerified === "true" ||
        emailVerified === true ||
        emailVerified === "yes";
    }

    const users = await User.find(query)
      .select(privateUserFields)
      .skip((parsedPage - 1) * parsedLimit)
      .limit(parsedLimit)
      .sort({ createdAt: -1 });
    const total = await User.countDocuments(query);
    return res.status(200).json({
      success: true,
      data: {
        users,
        total,
        pagination: {
          total,
          page: parsedPage,
          pages: Math.max(Math.ceil(total / parsedLimit), 1),
          limit: parsedLimit,
        },
      },
    });
  } catch (error) {
    Logger.error("getAllUsers error", error);
    return res.status(500).json({ success: false, message: "Failed to fetch users" });
  }
};

export const updateUser = async (req, res) => {
  try {
    const targetUser = await User.findById(req.params.userId);
    if (!targetUser) {
      return res
        .status(404)
        .json({ success: false, message: "User not found" });
    }

    // User Management is intentionally scoped to non-admin accounts.
    if (targetUser.role === "admin") {
      return res.status(403).json({
        success: false,
        message: "Admin accounts cannot be edited from this section.",
      });
    }

    const allowedFields = ["name", "status", "boostCredits", "role"];
    const updateData = {};
    allowedFields.forEach((field) => {
      if (Object.prototype.hasOwnProperty.call(req.body, field)) {
        updateData[field] = req.body[field];
      }
    });

    if (Object.prototype.hasOwnProperty.call(updateData, "role")) {
      const allowedRoles = ["individual", "dealer"];
      if (!allowedRoles.includes(updateData.role)) {
        return res.status(400).json({
          success: false,
          message: "Invalid role. Allowed values: individual, dealer.",
        });
      }
    }

    if (targetUser.deletedAt) {
      if (updateData.status !== "active") return res.status(409).json({ success: false, message: "This account is deleted. Reopen it before changing it." });
      const reopenedAs = await reopenUserAccount(targetUser._id);
      await createAuditLog(req.user, "sensitive_action", { operation: "account_reopened", user: targetUser.id }, null, req);
      if (reopenedAs === "suspended") return res.status(200).json({ success: true, data: await User.findById(targetUser._id).select(privateUserFields), message: "Account reopened. It is still suspended." });
    }

    const user = await AdminService.updateUser(req.params.userId, updateData);
    if (["suspended", "inactive"].includes(updateData.status)) endLiveConnections(req, targetUser._id);
    return res.status(200).json({ success: true, data: user });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ success: false, message: error.message });
    Logger.error("updateUser error", error);
    return res.status(500).json({ success: false, message: "Failed to update user" });
  }
};

/** Staff accounts are managed under Settings & Staff, Staff and roles. The Users list never deletes, erases or verifies them. */
const refuseStaffTarget = async (req, res) => {
  const staff = await User.exists({ _id: req.params.userId, role: "admin" });
  if (staff) res.status(403).json({ success: false, message: "This is a staff account. Suspend it under Settings & Staff, Staff and roles." });
  return Boolean(staff);
};

export const eraseUserPersonalData = async (req, res) => {
  try {
    if (await refuseStaffTarget(req, res)) return;
    if (req.body?.confirmation !== "ERASE") return res.status(400).json({ success: false, message: "Type ERASE to confirm." });
    await erasePersonalData(req.params.userId);
    await createAuditLog(req.user, "sensitive_action", { operation: "account_personal_data_erased", user: req.params.userId }, null, req);
    return res.status(200).json({ success: true, message: "Personal data removed" });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ success: false, message: error.message });
    Logger.error("eraseUserPersonalData error", error);
    return res.status(500).json({ success: false, message: "Failed to remove personal data" });
  }
};

/** Files of accounts whose personal data was removed: what waits, what failed and what was kept. */
export const getAccountFileCleanup = async (req, res) => {
  try {
    const [groups, files] = await Promise.all([
      AccountFileCleanup.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
      AccountFileCleanup.find({ status: { $ne: "deleted" } }).select("user kind status attempts note lastTriedAt").sort({ updatedAt: -1 }).limit(100).lean(),
    ]);
    return res.status(200).json({ success: true, data: {
      enabled: process.env.ACCOUNT_FILE_CLEANUP_ENABLED === "true",
      counts: { waiting: 0, failed: 0, kept: 0, deleted: 0, ...Object.fromEntries(groups.map(({ _id, count }) => [_id, count])) }, files,
    } });
  } catch (error) {
    Logger.error("getAccountFileCleanup error", error);
    return res.status(500).json({ success: false, message: "Failed to load the file cleanup list" });
  }
};

export const runAccountFileCleanup = async (req, res) => {
  try {
    await cleanDeletedAccountFiles({ retry: true });
    await createAuditLog(req.user, "sensitive_action", { operation: "account_file_cleanup_run" }, null, req);
    return getAccountFileCleanup(req, res);
  } catch (error) {
    if (error.status) return res.status(error.status).json({ success: false, message: error.message });
    Logger.error("runAccountFileCleanup error", error);
    return res.status(500).json({ success: false, message: "Failed to clean up files" });
  }
};

export const allowUserSignup = async (req, res) => {
  try {
    await allowSignupAgain(req.params.userId);
    await createAuditLog(req.user, "sensitive_action", { operation: "account_signup_allowed", user: req.params.userId }, null, req);
    return res.status(200).json({ success: true, message: "This person can register again" });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ success: false, message: error.message });
    Logger.error("allowUserSignup error", error);
    return res.status(500).json({ success: false, message: "Failed to allow registration" });
  }
};

export const deleteUser = async (req, res) => {
  try {
    if (await refuseStaffTarget(req, res)) return;
    const result = await closeUserAccount(req.params.userId, req.user);
    await createAuditLog(req.user, "sensitive_action", { operation: "account_deleted", user: req.params.userId, ...result }, null, req);
    await invalidateCache("cache:cars:*").catch(() => {});
    return res.status(200).json({ success: true, message: "Account deleted. Its records are kept for Admin." });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ success: false, message: error.message });
    Logger.error("deleteUser error", error);
    return res.status(500).json({ success: false, message: "Failed to delete user" });
  }
};

/** Nobody has decided on this advert yet. A decision, yes or no, always saves approvedAt. */
const WAITING_LISTING = { isApproved: { $ne: true }, approvedAt: null, status: { $nin: ["deleted", "sold"] } };

export const getAllCars = async (req, res) => {
  try {
    const { page, limit, skip } = listPage({ limit: 20, ...req.query }, 100);
    const {
      search,
      status,
      brand,
      dateFrom,
      dateTo,
      priceMin,
      priceMax,
      yearMin,
      yearMax,
      condition,
      fuelType,
      transmission,
      isApproved,
      featured,
    } = req.query;

    const query = { status: { $ne: "deleted" } };

    // Search and Brand
    if (brand && brand !== "all") query.make = brand;
    if (search) {
      const regex = new RegExp(escapeRegex(String(search)), "i");
      query.$or = [{ title: regex }, { make: regex }, { model: regex }];
    }

    // Status Filters
    if (status && status !== "all") {
      if (status === "pending") {
        Object.assign(query, WAITING_LISTING);
      } else if (status === "approved") {
        query.isApproved = true;
      } else if (status === "rejected") {
        Object.assign(query, { isApproved: false, approvedAt: { $ne: null } });
      } else if (status === "deleted") {
        query.status = "deleted";
      } else if (status === "sold") {
        query.status = "sold";
      }
    }

    // Advanced Filters
    if (dateFrom || dateTo) {
      query.createdAt = {};
      if (dateFrom) query.createdAt.$gte = new Date(dateFrom);
      if (dateTo) query.createdAt.$lte = new Date(dateTo);
    }

    if (priceMin || priceMax) {
      query.price = {};
      if (priceMin) query.price.$gte = Number(priceMin);
      if (priceMax) query.price.$lte = Number(priceMax);
    }

    if (yearMin || yearMax) {
      query.year = {};
      if (yearMin) query.year.$gte = Number(yearMin);
      if (yearMax) query.year.$lte = Number(yearMax);
    }

    if (condition) query.condition = condition;
    if (fuelType) query.fuelType = fuelType;
    if (transmission) query.transmission = transmission;
    if (isApproved !== undefined)
      query.isApproved = isApproved === "true" || isApproved === true;
    if (featured !== undefined)
      query.featured = featured === "true" || featured === true;

    const [cars, total, brands] = await Promise.all([
      Car.find(query)
        .populate("postedBy", "name email")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Car.countDocuments(query),
      Car.distinct("make"),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        cars,
        pagination: {
          total,
          page,
          pages: Math.max(1, Math.ceil(total / limit)),
          limit,
        },
        brands: brands.filter(Boolean).sort(),
      },
    });
  } catch (error) {
    Logger.error("Admin GetAllCars Error", error);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

export const approveCar = async (req, res) => {
  try {
    const isApproved = req.body.isApproved === true || req.body.isApproved === "true";
    const rejectionReason = String(req.body.rejectionReason || "").trim().slice(0, 300);
    if (!isApproved && rejectionReason.length < 5) return res.status(400).json({ success: false, message: "Write the reason, so the seller knows what to change." });
    const before = await Car.findById(req.params.carId).select("isApproved title").lean();
    if (!before) return res.status(404).json({ success: false, message: "Listing not found" });
    const car = await AdminService.reviewCar(
      req.params.carId,
      isApproved,
      rejectionReason,
      req.user._id,
    );
    onListingSeoChange(car, { removed: !isApproved });
    await createAuditLog(req.user, isApproved ? "listing_approved" : "listing_rejected", { listing: String(car._id), title: car.title, previous: before.isApproved, next: isApproved, reason: rejectionReason || undefined }, null, req);
    return res.status(200).json({ success: true, data: car });
  } catch (error) {
    Logger.error("Approve Car Error", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const rejectCar = async (req, res) => {
  try {
    const car = await AdminService.reviewCar(
      req.params.carId,
      false,
      req.body.rejectionReason,
      req.user._id,
    );
    return res.status(200).json({ success: true, data: car });
  } catch (error) {
    Logger.error("Reject Car Error", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/** Words that place an entry in one area of the Activity Log. */
const LOG_AREAS = {
  money: "wallet|payment|refund|deposit|escrow|withdrawal|fee|penalt|settlement|financial", staff: "role|staff|invite|user_role|permission", listings: "listing|review",
  auctions: "auction|risk_event|escrow", users: "account|dealer|verification|membership|/users|signup", content: "promotion|notification|banner|blog|categor|testimonial|newsletter", settings: "setting", requests: "customer_request|contact|support_chat|chat_opened",
};

export const getAuditLogs = async (req, res) => {
  try {
    const filter = {};
    for (const key of ["actor", "target"]) {
      const value = typeof req.query[key] === "string" ? req.query[key].trim().slice(0, 150) : "";
      if (value) {
        if (mongoose.isValidObjectId(value)) filter[key] = value;
        else filter[`${key}Email`] = { $regex: escapeRegex(value), $options: "i" };
      }
    }
    if (typeof req.query.action === "string" && req.query.action) filter.action = req.query.action;
    if (Object.hasOwn(LOG_AREAS, req.query.area)) filter.$or = ["action", "details.operation", "details.key"].map((key) => ({ [key]: { $regex: LOG_AREAS[req.query.area], $options: "i" } }));
    if (req.query.dateFrom || req.query.dateTo) {
      filter.timestamp = {};
      for (const [key, operator] of [["dateFrom", "$gte"], ["dateTo", "$lte"]]) {
        if (!req.query[key]) continue;
        const value = new Date(req.query[key]);
        if (!Number.isFinite(+value)) return res.status(400).json({ success: false, message: "Choose a valid audit date range." });
        // A plain date means that day in Pakistan (UTC+5).
        if (/^\d{4}-\d{2}-\d{2}$/.test(req.query[key])) value.setTime(+value - 5 * 3600000 + (key === "dateTo" ? 86400000 - 1 : 0));
        filter.timestamp[operator] = value;
      }
    }
    const page = Math.max(1, Math.min(10000, parseInt(req.query.page, 10) || 1));
    const limit = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 50));
    const [logs, total] = await Promise.all([
      AuditLog.find(filter).populate("actor", "name email").populate("target", "name email")
        .sort({ timestamp: -1, _id: -1 }).skip((page - 1) * limit).limit(limit),
      AuditLog.countDocuments(filter),
    ]);
    return res.status(200).json({ success: true, data: logs, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
  } catch (error) {
    Logger.error("getAuditLogs error", error);
    return res.status(500).json({ success: false, message: "Failed to fetch audit logs" });
  }
};

export const getUserById = async (req, res) => {
  try {
    const user = await User.findOne({
      _id: req.params.userId,
      role: { $ne: "admin" },
    }).select(privateUserFields);
    if (!user)
      return res
        .status(404)
        .json({ success: false, message: "User not found" });
    return res.status(200).json({ success: true, data: user });
  } catch (error) {
    Logger.error("getUserById error", error);
    return res.status(500).json({ success: false, message: "Failed to fetch user" });
  }
};

export const deleteCar = async (req, res) => {
  try {
    const existing = await Car.findById(req.params.carId).lean();
    if (!existing) return res.status(404).json({ success: false, message: "Car not found" });
    if ((await findOpenAuctionLots([existing._id])).length) {
      return res.status(409).json({ success: false, message: "This vehicle is in an auction. Withdraw it from the auction first." });
    }
    // Removed from the website but kept on record with its chats, payments and auction history.
    if (existing.status !== "deleted") {
      await Car.updateOne({ _id: existing._id }, { $set: { status: "deleted", deletedAt: new Date(), deletedBy: req.user._id } });
    }
    for (const key of [`cache:cars:${existing._id}`, "cache:cars:list:*"]) await invalidateCache(key).catch(() => {});
    onListingSeoChange(existing, { removed: true });
    return res.status(200).json({ success: true, message: "Car deleted" });
  } catch (error) {
    Logger.error("deleteCar error", error);
    return res.status(500).json({ success: false, message: "Failed to delete car" });
  }
};

export const featureCar = async (req, res) => {
  try {
    const { featured, durationDays = 7 } = req.body;
    const featuredUntil = featured
      ? new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000)
      : null;
    const car = await Car.findByIdAndUpdate(
      req.params.carId,
      { featured, featuredUntil },
      { new: true },
    );
    return res.status(200).json({ success: true, data: car });
  } catch (error) {
    Logger.error("featureCar error", error);
    return res.status(500).json({ success: false, message: "Failed to feature car" });
  }
};

export const getAllDealers = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;
    const search = String(req.query.search || "").trim();

    const garageOwners = await BusinessMembership.find({ kind: "garage" }).distinct("owner");
    // One directory includes businesses, registration applicants and suspended accounts.
    const match = {
      $or: [
        { role: "dealer" },
        { _id: { $in: garageOwners } },
        { "auctionCapabilities.auctionDealer.status": "pending" },
        { "auctionCapabilities.auctionBidder.status": "pending" },
      ],
    };
    if (req.query.kind === "garage") { delete match.$or; match._id = { $in: garageOwners }; }
    if (req.query.kind === "dealer") { delete match.$or; match.role = "dealer"; match._id = { $nin: garageOwners }; }
    if (["active", "inactive", "suspended", "pending"].includes(req.query.status)) match.status = req.query.status;
    match.deletedAt = req.query.status === "deleted" ? { $ne: null } : null;

    if (search) {
      const esc = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const rx = new RegExp(esc, "i");
      const businessOwners = await BusinessMembership.find({ name: rx }).distinct("owner");
      match.$and = [
        {
          $or: [
            { name: rx },
            { email: rx },
            { deletedEmail: rx },
            { "dealerInfo.businessName": rx },
            { _id: { $in: businessOwners } },
          ],
        },
      ];
    }

    const [dealers, total] = await Promise.all([
      User.find(match)
        .select("-password -otp -otpExpiry -phoneVerificationCode -phoneVerificationExpiry -paymentHistory +deletedEmail")
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      User.countDocuments(match),
    ]);

    const ids = dealers.map((d) => d._id);
    const businesses = await BusinessMembership.find({ owner: { $in: ids } })
      .select("owner kind name verification membership startsAt expiresAt requiresActivationApproval inspectionApplication.requestedDocuments planSnapshot.name profile.contact profile.address profile.city").lean();
    const byOwner = new Map(businesses.map(business => [String(business.owner), business]));
    // Deduplicate state combinations instead of loading every historical order.
    const orderStates = await PaymentOrder.aggregate([
      { $match: { buyer: { $in: ids }, type: "business_membership" } },
      { $sort: { createdAt: -1, _id: -1 } },
      { $group: { _id: "$buyer", latest: { $first: { status: "$status", fulfillmentStatus: "$fulfillment.status" } },
        orders: { $addToSet: { status: "$status", fulfillment: { status: "$fulfillment.status" } } } } },
    ]);
    const ordersByOwner = new Map(orderStates.map(row => [String(row._id), row.orders]));
    const countMap = new Map();
    if (ids.length) {
      const counts = await Car.aggregate([
        { $match: { postedBy: { $in: ids } } },
        { $group: { _id: "$postedBy", c: { $sum: 1 } } },
      ]);
      counts.forEach((row) => {
        countMap.set(String(row._id), row.c);
      });
    }

    const enriched = dealers.map((d) => {
      const business = byOwner.get(String(d._id)) || null;
      const paymentSummary = orderStates.find((row) => String(row._id) === String(d._id))?.latest;
      const eligibility = getBusinessFeatureEligibility(d, business);
      const onboarding = getDealerOnboarding({ business, eligibility, orders: ordersByOwner.get(String(d._id)) || [] });
      return {
        ...d,
        businessMembership: business,
        featureEligibility: eligibility,
        membershipState: onboarding.membership,
        paymentSummary,
        dealerManagementSummary: getDealerManagementSummary({
          kind: business?.kind || "dealer",
          accountStatus: d.status,
          verification: business?.verification || "not_started",
          membership: onboarding.membership,
          payment: paymentSummary?.status || "none",
          requiresActivationApproval: Boolean(business?.requiresActivationApproval),
          access: {
            auctions: Boolean(eligibility?.auctions),
            inspections: Boolean(eligibility?.inspections),
            auctionsBlocked: Boolean(eligibility?.blocked?.auctions),
            inspectionsBlocked: Boolean(eligibility?.blocked?.inspections),
            requestedDocuments: Boolean(business?.inspectionApplication?.requestedDocuments),
          },
        }),
        listingsCount: countMap.get(String(d._id)) || 0,
        salesCount: typeof d.salesCount === "number" ? d.salesCount : 0,
      };
    });

    return res.status(200).json({
      success: true,
      data: {
        dealers: enriched,
        pagination: {
          page,
          limit,
          total,
          pages: Math.max(1, Math.ceil(total / limit)),
        },
      },
    });
  } catch (error) {
    Logger.error("getAllDealers", error);
    return res
      .status(500)
      .json({ success: false, message: "Failed to fetch dealers" });
  }
};

export const verifyUser = async (req, res) => {
  try {
    if (await refuseStaffTarget(req, res)) return;
    const user = await User.findByIdAndUpdate(
      req.params.userId,
      { isVerified: true },
      { new: true },
    ).select(privateUserFields);
    if (!user) return res.status(404).json({ success: false, message: "User not found" });
    return res.status(200).json({ success: true, data: user });
  } catch (error) {
    Logger.error("verifyUser error", error);
    return res.status(500).json({ success: false, message: "Failed to verify user" });
  }
};

export const verifyDealer = async (req, res) => {
  try {
    if (await refuseStaffTarget(req, res)) return;
    const verified = req.body?.verified !== false;
    const reviewedAt = new Date();
    const update = verified
      ? {
          "dealerInfo.verified": true,
          "dealerInfo.verifiedAt": reviewedAt,
          "dealerInfo.membershipEligibilityRequired": true,
          role: "dealer",
        }
      : {
          "dealerInfo.verified": false,
          $unset: { "dealerInfo.verifiedAt": "" },
          "auctionCapabilities.auctionDealer.status": "rejected",
          "auctionCapabilities.auctionDealer.reviewedAt": reviewedAt,
          "auctionCapabilities.auctionDealer.reviewedBy": req.user._id,
        };

    const user = await User.findOneAndUpdate({ _id: req.params.userId, role: { $ne: "admin" } }, update, {
      new: false,
    }).select("-password");
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    await createAuditLog(
      req.user,
      verified ? "dealer_approved" : "dealer_rejected",
      {
        action: verified ? "verified" : "unverified",
        targetUserId: req.params.userId,
        before: { verified: Boolean(user.dealerInfo?.verified), auctionDealer: user.auctionCapabilities?.auctionDealer?.status ?? null, membershipEligibilityRequired: Boolean(user.dealerInfo?.membershipEligibilityRequired) },
        after: { verified, auctionDealer: verified ? user.auctionCapabilities?.auctionDealer?.status ?? null : "rejected", membershipEligibilityRequired: verified || Boolean(user.dealerInfo?.membershipEligibilityRequired) },
      },
      user._id,
      req,
    );

    if (verified && user.role !== "dealer") {
      const flags = Object.fromEntries(["auctionBidder", "auctionDealer"]
        .filter((key) => user.auctionCapabilities?.[key]?.status === "approved")
        .map((key) => [`auctionCapabilities.${key}.membershipRequired`, true]));
      if (Object.keys(flags).length) await User.updateOne({ _id: user._id }, { $set: flags });
    }
    const updated = await User.findById(user._id).select("-password");
    if (verified) await ensureDealerInspectionProvider(updated);
    return res.status(200).json({ success: true, data: updated });
  } catch (error) {
    Logger.error("verifyDealer", error);
    return res.status(500).json({ success: false, message: "Failed to update dealer" });
  }
};

export const getAuctionAccessRequests = async (req, res) => {
  try {
    const status = String(req.query.status || "pending").toLowerCase();
    const type = String(req.query.type || "all").toLowerCase();
    const search = String(req.query.search || "").trim();

    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const searchRx = search ? new RegExp(esc(search), "i") : null;

    const orBlocks = [];

    const includeBidder = type === "all" || type === "auctionbidder";
    const includeDealerOnboarding = type === "all" || type === "dealer";

    if (status === "pending") {
      if (includeBidder) {
        orBlocks.push({ "auctionCapabilities.auctionBidder.status": "pending" });
      }
      if (type === "all" || type === "auctiondealer") {
        orBlocks.push({ "auctionCapabilities.auctionDealer.status": "pending" });
      }
      if (includeDealerOnboarding) {
        // Match UI: anything not explicitly verified (false, null, missing)
        orBlocks.push({
          role: "dealer",
          $nor: [{ "dealerInfo.verified": true }],
        });
      }
    } else if (status === "approved") {
      if (includeBidder) {
        orBlocks.push({ "auctionCapabilities.auctionBidder.status": "approved" });
      }
      if (type === "all" || type === "auctiondealer") {
        orBlocks.push({ "auctionCapabilities.auctionDealer.status": "approved" });
      }
      if (includeDealerOnboarding) {
        orBlocks.push({ role: "dealer", "dealerInfo.verified": true });
      }
    } else if (status === "rejected") {
      const rejectedIn = { $in: ["rejected", "revoked"] };
      if (includeBidder) {
        orBlocks.push({
          "auctionCapabilities.auctionBidder.status": rejectedIn,
        });
      }
      if (type === "all" || type === "auctiondealer") {
        orBlocks.push({
          "auctionCapabilities.auctionDealer.status": rejectedIn,
        });
      }
      if (type === "dealer") {
        orBlocks.push({
          role: "dealer",
          $or: [
            { "auctionCapabilities.auctionDealer.status": rejectedIn },
            { "auctionCapabilities.auctionBidder.status": rejectedIn },
          ],
        });
      }
    } else {
      if (includeBidder) {
        orBlocks.push({
          "auctionCapabilities.auctionBidder.status": { $ne: "not_requested" },
        });
      }
      if (type === "all" || type === "auctiondealer") {
        orBlocks.push({
          "auctionCapabilities.auctionDealer.status": { $ne: "not_requested" },
        });
      }
      if (includeDealerOnboarding) {
        orBlocks.push({ role: "dealer" });
      }
    }

    const query = { $or: orBlocks.length ? orBlocks : [{ role: "dealer" }] };

    if (searchRx) {
      query.$and = [
        {
          $or: [
            { name: searchRx },
            { email: searchRx },
            { "dealerInfo.businessName": searchRx },
          ],
        },
      ];
    }

    const users = await User.find(query)
      .select("name email role dealerInfo auctionCapabilities createdAt")
      .populate("auctionCapabilities.auctionBidder.reviewedBy", "name email")
      .populate("auctionCapabilities.auctionDealer.reviewedBy", "name email")
      .sort({ updatedAt: -1 })
      .limit(200)
      .lean();

    return res.status(200).json({
      success: true,
      data: users.map((u) => ({
        _id: u._id,
        name: u.name,
        email: u.email,
        role: u.role,
        dealerInfo: u.dealerInfo,
        auctionCapabilities: normalizeAuctionCapabilities(u),
        createdAt: u.createdAt,
      })),
    });
  } catch (error) {
    Logger.error("getAuctionAccessRequests error", error);
    return res
      .status(500)
      .json({ success: false, message: "Failed to fetch requests" });
  }
};

export const reviewAuctionAccessRequest = async (req, res) => {
  try {
    const { type, action, rejectionReason = "" } = req.body;
    const allowedTypes = ["auctionBidder", "auctionDealer", "dealer", "both"];
    const allowedActions = ["approve", "reject", "revoke"];
    if (!allowedTypes.includes(type) || !allowedActions.includes(action)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid review payload" });
    }
    if (await refuseStaffTarget(req, res)) return;

    const user = await User.findById(req.params.userId);
    if (!user)
      return res
        .status(404)
        .json({ success: false, message: "User not found" });

    if (!user.auctionCapabilities) {
      user.auctionCapabilities = {
        auctionBidder: {
          status: "not_requested",
          documents: [],
          rejectionReason: "",
        },
        auctionDealer: {
          status: "not_requested",
          documents: [],
          rejectionReason: "",
        },
        graceUntil: null,
      };
    }
    if (!user.auctionCapabilities.auctionBidder) {
      user.auctionCapabilities.auctionBidder = {
        status: "not_requested",
        documents: [],
        rejectionReason: "",
      };
    }
    if (!user.auctionCapabilities.auctionDealer) {
      user.auctionCapabilities.auctionDealer = {
        status: "not_requested",
        documents: [],
        rejectionReason: "",
      };
    }
    if (!user.dealerInfo) {
      user.dealerInfo = {};
    }

    const accessState = () => ({ role: user.role, verified: Boolean(user.dealerInfo?.verified), membershipEligibilityRequired: Boolean(user.dealerInfo?.membershipEligibilityRequired),
      bidder: user.auctionCapabilities?.auctionBidder?.status ?? null, dealer: user.auctionCapabilities?.auctionDealer?.status ?? null });
    const before = accessState();
    const reviewedAt = new Date();
    // Approval makes someone a dealer; it must not hand out paid features. Dealers
    // who already had unconditional access before this review keep it.
    const wasDealer = user.role === "dealer";
    const wasLegacyDealer = wasDealer && user.dealerInfo.verified === true && !user.dealerInfo.membershipEligibilityRequired;
    const becomesDealer = wasDealer || (action === "approve" && type !== "auctionBidder");
    const keepsAccess = (key) => wasDealer && user.auctionCapabilities[key].status === "approved" && !user.auctionCapabilities[key].membershipRequired;
    const updateCapability = (key) => {
      user.auctionCapabilities[key].membershipRequired = action === "approve" && becomesDealer && !keepsAccess(key) ? true : undefined;
      user.auctionCapabilities[key].status =
        action === "approve"
          ? "approved"
          : action === "reject"
            ? "rejected"
            : "revoked";
      user.auctionCapabilities[key].reviewedAt = reviewedAt;
      user.auctionCapabilities[key].reviewedBy = req.user._id;
      user.auctionCapabilities[key].rejectionReason =
        action === "approve" ? "" : rejectionReason;
    };

    if (type === "auctionBidder" || type === "both")
      updateCapability("auctionBidder");
    if (type === "auctionDealer" || type === "both")
      updateCapability("auctionDealer");

    if (type === "dealer" || type === "auctionDealer" || type === "both") {
      if (action === "approve") {
        user.role = "dealer";
        user.dealerInfo.verified = true;
        user.dealerInfo.verifiedAt = reviewedAt;
        if (type === "dealer" || !wasLegacyDealer) user.dealerInfo.membershipEligibilityRequired = true;
        // A buyer approved earlier for bidding must not carry free access into a dealer account.
        if (!wasDealer) for (const key of ["auctionBidder", "auctionDealer"]) {
          if (user.auctionCapabilities[key].status === "approved") user.auctionCapabilities[key].membershipRequired = true;
        }
      } else if (action === "reject" || action === "revoke") {
        user.dealerInfo.verified = false;
        if (action === "revoke" && user.role === "dealer") {
          user.role = "individual";
        }
      }
    }

    user.markModified("auctionCapabilities");
    user.markModified("dealerInfo");
    await user.save({ validateModifiedOnly: true });

    await createAuditLog(
      req.user,
      "settings_changed",
      {
        operation: "auction_access_review", type, action, rejectionReason, before, after: accessState(),
      },
      user._id,
      req,
    );

    return res.status(200).json({
      success: true,
      message: `Request ${action}d successfully`,
      data: {
        userId: user._id,
        auctionCapabilities: normalizeAuctionCapabilities(user),
        dealerVerified: !!user?.dealerInfo?.verified,
      },
    });
  } catch (error) {
    Logger.error("reviewAuctionAccessRequest error", error);
    return res
      .status(500)
      .json({ success: false, message: "Failed to review request" });
  }
};

export const getListingHistory = async (req, res) => {
  try {
    const cars = await Car.find({ postedBy: req.params.userId }).sort({
      createdAt: -1,
    });
    return res.status(200).json({ success: true, data: cars });
  } catch (error) {
    Logger.error("getListingHistory error", error);
    return res.status(500).json({ success: false, message: "Failed to fetch listing history" });
  }
};

export const getAuditLogsController = async (req, res) => {
  return getAuditLogs(req, res);
};

export const getAnalyticsSummary = async (req, res) => {
  try {
    const days = [30, 90, 365].includes(Number(req.query.period)) ? Number(req.query.period) : null;
    const since = days ? new Date(Date.now() - days * 86400000) : null;
    const added = since ? { createdAt: { $gte: since } } : {};
    const people = { deletedAt: null, role: { $ne: "admin" } };
    const now = new Date();
    const [money, users, newUsers, dealers, newDealers, live, waiting, sold, featured, views, topCars, activeCodes, usedCodes] = await Promise.all([
      await canSeeMoney(req.user) ? moneySummary({ since }) : null,
      User.countDocuments(people), User.countDocuments({ ...people, ...added }),
      User.countDocuments({ ...people, role: "dealer" }), User.countDocuments({ ...people, role: "dealer", ...added }),
      Car.countDocuments({ isApproved: true, status: "active" }), Car.countDocuments(WAITING_LISTING),
      Car.countDocuments({ status: "sold", ...(since ? { soldAt: { $gte: since } } : {}) }), Car.countDocuments({ featured: true, status: "active" }),
      Car.aggregate([{ $group: { _id: null, total: { $sum: "$views" } } }]),
      Car.find({ views: { $gt: 0 } }).sort({ views: -1 }).limit(10).select("title make model year price views status slug").lean(),
      Promotion.countDocuments({ status: "active", startDate: { $lte: now }, endDate: { $gte: now } }),
      PaymentOrder.countDocuments({ "promotion.id": { $exists: true }, status: { $in: ["paid", "refunded", "disputed"] } }),
    ]);
    return res.status(200).json({ success: true, data: {
      period: days, money, users: { total: users, new: newUsers }, dealers: { total: dealers, new: newDealers },
      listings: { live, waiting, sold, featured }, views: { total: views[0]?.total || 0 }, mostViewed: topCars,
      promotions: { active: activeCodes, used: usedCodes },
    } });
  } catch (error) {
    Logger.error("getAnalyticsSummary error", error);
    return res.status(500).json({ success: false, message: "Failed to fetch analytics" });
  }
};

export const trackAnalyticsEvent = async (req, res) => {
  try {
    const { event, metadata } = req.body;
    Logger.analytics(event, req.user?._id, metadata);
    return res.status(200).json({ success: true });
  } catch (error) {
    Logger.error("trackAnalyticsEvent error", error);
    return res.status(500).json({ success: false, message: "Failed to track event" });
  }
};
