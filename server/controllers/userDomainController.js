import User from "../models/userModel.js";
import Role from "../models/roleModel.js";
import Notification from "../models/notificationModel.js";
import Verification from "../models/verificationModel.js";
import AccountDeletionRequest from "../models/accountDeletionRequestModel.js";
import SavedSearch from "../models/savedSearchModel.js";
import { savedSearchEmailsOn, searchFilter, useEmailLink } from "../services/savedSearchAlerts.js";
import Review from "../models/reviewModel.js";
import Report from "../models/reportModel.js";
import { ListingReport } from "../models/listingFeedbackModel.js";
import Car from "../models/carModel.js";
import {
  uploadCloudinary,
  uploadPrivateDocument,
  keepSavedDocuments,
  listPage,
  pageInfo,
  Logger,
  sendEmail,
  parseArray,
  buildCarQuery,
  escapeRegex,
  createAuditLog,
  parseRequestTypesInput,
  DEALER_LICENSE_FIELDS,
} from "../utils/helpers.js";
import mongoose from "mongoose";
import { pushNotice, visibleNow } from "../services/notificationDelivery.js";
import { AUCTION_REQUEST_TYPES, normalizeAuctionCapabilities } from "../utils/auctionAccess.js";
import { getUserPermissions } from "../middlewares/permissionMiddleware.js";
import { closeUserAccount } from "../services/accountDeletion.js";
import { PUBLIC_SELLER_SELECT, publicListing, publicMember, publicRecordFilter } from "../services/publicRecordVisibility.js";
import { loadAccountFeatureEligibility } from "../services/dealerFeatureEligibility.js";

/* -------------------------------------------------------------------------- */
/*                               PROFILE SECTION                              */
/* -------------------------------------------------------------------------- */

export const getUserProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user._id)
      .select("-password -otp -otpExpiry -phoneVerificationCode -phoneVerificationExpiry -paymentHistory -blockedUsers")
      .populate("carsPosted", "title make model price images")
      .populate("carsPurchased", "title make model price images")
      .populate("savedCars", "title make model price images");

    if (!user) return res.status(404).json({ success: false, message: "User not found" });

    const effectivePermissions = await getUserPermissions(user);

    return res.status(200).json({
      success: true,
      data: { ...user.toObject(), permissions: effectivePermissions }
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

export const updateProfile = async (req, res) => {
  try {
    const { name, phone } = req.body;
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ success: false, message: "User not found" });
    if (name) user.name = name.trim();
    const newPhone = phone !== undefined && (phone?.trim() || null) !== user.phone;
    if (phone !== undefined) user.phone = phone?.trim() || null;
    if (req.file) {
      user.avatar = await uploadCloudinary(req.file.buffer, { folder: "avatars", quality: 80 });
    }
    // Persist only touched paths to avoid legacy full-document validation failures.
    const setOps = {
      name: user.name,
      phone: user.phone,
      ...(newPhone && { phoneVerified: false }),
    };
    if (user.avatar) {
      setOps.avatar = user.avatar;
    }
    await User.updateOne({ _id: user._id }, { $set: setOps });
    const freshUser = await User.findById(user._id)
      .select("-password -otp -otpExpiry");
    return res.status(200).json({
      success: true,
      message: "Profile updated",
      data: freshUser || user,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

/* -------------------------------------------------------------------------- */
/*                            NOTIFICATIONS SECTION                           */
/* -------------------------------------------------------------------------- */

const notificationAudience = user => ({ $and: [{ $or: [
  { recipient: user._id },
  { recipient: null, targetRole: { $in: [null, user.role] } },
] }, visibleNow()] });
// A notice to one person has one read mark. A site-wide notice keeps a list of the people who read it.
const readFilter = (user, read) => read
  ? { $or: [{ isRead: true }, { readBy: user._id }] }
  : { isRead: false, readBy: { $ne: user._id } };
const markNoticesRead = async (user, filter = {}) => {
  const mine = await Notification.updateMany({ ...filter, ...visibleNow(), recipient: user._id, isRead: false }, { isRead: true, readAt: new Date() });
  const shared = await Notification.updateMany(
    { ...filter, ...visibleNow(), recipient: null, targetRole: { $in: [null, user.role] }, isRead: false, readBy: { $ne: user._id } },
    { $addToSet: { readBy: user._id } },
  );
  return mine.modifiedCount + shared.modifiedCount;
};

export const getUserNotifications = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    const audience = notificationAudience(req.user);
    const query = { $and: [audience, ...(req.query.isRead !== undefined ? [readFilter(req.user, req.query.isRead === "true")] : [])] };

    const rows = await Notification.find(query).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean();
    const notifications = rows.map(({ readBy, ...notice }) => ({
      ...notice, isRead: notice.isRead || (readBy || []).some((id) => String(id) === String(req.user._id)),
    }));
    const unreadCount = await Notification.countDocuments({ $and: [audience, readFilter(req.user, false)] });

    return res.status(200).json({ success: true, data: { notifications, unreadCount } });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

export const markAsRead = async (req, res) => {
  try {
    const _id = req.params.notificationId;
    const found = mongoose.isObjectIdOrHexString(_id) && await Notification.exists({ $and: [{ _id }, notificationAudience(req.user)] });
    if (!found) return res.status(404).json({ success: false, message: "Notification unavailable." });
    await markNoticesRead(req.user, { _id });
    return res.status(200).json({ success: true, message: "Marked as read" });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

export const markAllAsRead = async (req, res) => {
  try {
    await markNoticesRead(req.user);
    return res.status(200).json({ success: true, message: "All marked as read" });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

/* -------------------------------------------------------------------------- */
/*                             VERIFICATION SECTION                           */
/* -------------------------------------------------------------------------- */

export const submitVerification = async (req, res) => {
  try {
    const { documentType } = req.body;
    if (!req.files?.frontDocument?.[0]) return res.status(400).json({ success: false, message: "Front document required" });

    const frontDocUrl = await uploadPrivateDocument(req.files.frontDocument[0].buffer, { folder: "sello_verifications" });
    const backDocUrl = req.files.backDocument?.[0] ? await uploadPrivateDocument(req.files.backDocument[0].buffer, { folder: "sello_verifications" }) : null;

    const verification = await Verification.findOneAndUpdate(
      { user: req.user._id },
      { user: req.user._id, documentType, frontDocument: frontDocUrl, backDocument: backDocUrl, status: "pending", submittedAt: new Date() },
      { upsert: true, new: true }
    );
    return res.status(200).json({ success: true, message: "Submitted", data: verification });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

export const getVerificationStatus = async (req, res) => {
  try {
    const verification = await Verification.findOne({ user: req.user._id });
    return res.status(200).json({ success: true, data: verification || { status: "not_submitted" } });
  } catch (error) {
    Logger.error("getVerificationStatus error", error);
    return res.status(500).json({ success: false, message: "Failed to fetch verification status" });
  }
};

/** Multer may return one file or an array per field name */
function filesFromField(files, field) {
  if (!files?.[field]) return [];
  const f = files[field];
  return Array.isArray(f) ? f : [f];
}

function filesFromAnyField(files, fields = []) {
  return fields.flatMap((field) => filesFromField(files, field));
}

/** FormData sends JSON.stringify([...]) for array fields — Mongoose needs real arrays */
function parseMultipartJsonArray(value) {
  if (value == null || value === "") return [];
  if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean);
  if (typeof value === "string") {
    try {
      const p = JSON.parse(value);
      return Array.isArray(p) ? p.map((v) => String(v).trim()).filter(Boolean) : [];
    } catch {
      return [];
    }
  }
  return [];
}

/** Licence, CNIC and supporting papers are private files. */
async function uploadOneCapabilityFile(file) {
  if (!file?.buffer) throw new Error("Invalid upload file");
  return uploadPrivateDocument(file.buffer, { folder: "sello_auction_access" });
}

const makeCapabilityDocs = async (files = []) => {
  const uploaded = [];
  for (const file of files) {
    const url = await uploadOneCapabilityFile(file);
    uploaded.push({
      name: file.originalname || "document",
      url,
      kind: "supporting",
    });
  }
  return uploaded;
};

/** Legacy users may have no auctionCapabilities in Mongo — nested writes throw otherwise */
function ensureAuctionCapabilityShell(user) {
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
    return;
  }
  const ac = user.auctionCapabilities;
  if (!ac.auctionBidder) {
    ac.auctionBidder = { status: "not_requested", documents: [], rejectionReason: "" };
  } else if (!Array.isArray(ac.auctionBidder.documents)) {
    ac.auctionBidder.documents = [];
  }
  if (!ac.auctionDealer) {
    ac.auctionDealer = { status: "not_requested", documents: [], rejectionReason: "" };
  } else if (!Array.isArray(ac.auctionDealer.documents)) {
    ac.auctionDealer.documents = [];
  }
  user.markModified("auctionCapabilities");
}

/**
 * Build dealerInfo from multipart body for auction/dealer access — do not spread all of req.body
 * (unknown keys, wrong types, or duplicate field names can break Mongoose saves).
 */
function buildDealerInfoPatchFromAccessBody(existingPlain, bodyRest, licenseUrl, fallbackDocUrl) {
  const dealerPatch = { ...existingPlain };

  const setTrim = (field) => {
    if (bodyRest[field] === undefined || bodyRest[field] === null) return;
    const s = String(bodyRest[field]).trim();
    dealerPatch[field] = s || null;
  };

  for (const f of [
    "businessName",
    "businessAddress",
    "businessPhone",
    "whatsappNumber",
    "country",
    "state",
    "city",
    "area",
    "vehicleTypes",
    "description",
    "website",
    "employeeCount",
  ]) {
    setTrim(f);
  }

  if (bodyRest.paymentMethods !== undefined && bodyRest.paymentMethods !== "") {
    dealerPatch.paymentMethods = parseMultipartJsonArray(bodyRest.paymentMethods);
  }
  // Preserve existing services, specialties, languages unless explicitly provided
  if (bodyRest.services !== undefined && bodyRest.services !== "") {
    dealerPatch.services = parseMultipartJsonArray(bodyRest.services);
  } else if (!dealerPatch.services || dealerPatch.services.length === 0) {
    dealerPatch.services = dealerPatch.services || [];
  }
  if (bodyRest.specialties !== undefined && bodyRest.specialties !== "") {
    dealerPatch.specialties = parseMultipartJsonArray(bodyRest.specialties);
  } else if (!dealerPatch.specialties || dealerPatch.specialties.length === 0) {
    dealerPatch.specialties = dealerPatch.specialties || [];
  }
  if (bodyRest.languages !== undefined && bodyRest.languages !== "") {
    dealerPatch.languages = parseMultipartJsonArray(bodyRest.languages);
  } else if (!dealerPatch.languages || dealerPatch.languages.length === 0) {
    dealerPatch.languages = dealerPatch.languages || [];
  }

  if (
    bodyRest.facebook !== undefined ||
    bodyRest.instagram !== undefined ||
    bodyRest.twitter !== undefined ||
    bodyRest.linkedin !== undefined
  ) {
    dealerPatch.socialMedia = { ...(existingPlain.socialMedia || {}) };
    for (const sm of ["facebook", "instagram", "twitter", "linkedin"]) {
      if (bodyRest[sm] !== undefined) {
        dealerPatch.socialMedia[sm] = String(bodyRest[sm]).trim() || null;
      }
    }
  }

  if (bodyRest.establishedYear !== undefined) {
    if (bodyRest.establishedYear === "" || bodyRest.establishedYear == null) {
      dealerPatch.establishedYear = null;
    } else {
      const y = parseInt(String(bodyRest.establishedYear), 10);
      dealerPatch.establishedYear = Number.isFinite(y) ? y : null;
    }
  }

  if (licenseUrl) {
    dealerPatch.businessLicense = licenseUrl;
  } else if (bodyRest.businessLicense !== undefined && bodyRest.businessLicense !== "") {
    // Only a document already saved on this account may be kept. New ones must be uploaded.
    dealerPatch.businessLicense = keepSavedDocuments(
      [String(bodyRest.businessLicense).trim()], [existingPlain?.businessLicense].filter(Boolean),
    )[0] || existingPlain?.businessLicense || null;
  } else if (fallbackDocUrl && !dealerPatch.businessLicense) {
    dealerPatch.businessLicense = fallbackDocUrl;
  }

  // Preserve existing verification status — never downgrade from verified to unverified
  // on a profile update. Only new submissions (no existing businessName) start unverified.
  if (!dealerPatch.verified && !existingPlain?.businessName) {
    dealerPatch.verified = false;
    dealerPatch.verifiedAt = null;
  }

  return dealerPatch;
}

const DEALER_REQUEST_FALLBACK_MESSAGE =
  "We could not submit your dealer request right now. Please review your details and try again.";
const DEALER_PROFILE_FALLBACK_MESSAGE =
  "Update failed. Please check your inputs and try again.";

// Enhanced error messages for better debugging
const DEALER_SPECIFIC_ERRORS = {
  VALIDATION_ERROR: "Invalid dealer profile data. Please check all required fields and try again.",
  CAST_ERROR: "Invalid data format. Please ensure all fields have correct data types.",
  CLOUDINARY_ERROR: "File upload failed. Please check your images and try again.",
  MONGO_ERROR: "Database error. Please try again in a few moments.",
  NETWORK_ERROR: "Network connection issue. Please check your internet and retry.",
  FILE_TOO_LARGE: "One or more files are too large. Please compress images and try again.",
  INVALID_FILE_TYPE: "Invalid file type. Please use JPG, PNG, WebP, or PDF files only."
};

export const submitAuctionAccessRequest = async (req, res) => {
  try {
    const requestTypes = parseRequestTypesInput(req.body.requestTypes).filter((type) =>
      AUCTION_REQUEST_TYPES.includes(type)
    );

    if (requestTypes.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Select at least one request type: dealer, auctionBidder or auctionDealer.",
      });
    }

    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ success: false, message: "User not found" });

    ensureAuctionCapabilityShell(user);

    const licenseFiles = filesFromAnyField(req.files, DEALER_LICENSE_FIELDS);
    const documentFiles = filesFromField(req.files, "documents");

    let licenseUrl = null;
    if (licenseFiles.length > 0) {
      try {
        licenseUrl = await uploadOneCapabilityFile(licenseFiles[0]);
      } catch (uploadErr) {
        Logger.error("submitAuctionAccessRequest license upload", uploadErr);
        return res.status(400).json({
          success: false,
          message:
            "Could not upload your license file. Use a PDF or image (JPG, PNG, WebP) under 35MB.",
        });
      }
    }

    let docs = [];
    try {
      docs = await makeCapabilityDocs(documentFiles);
    } catch (docErr) {
      Logger.error("submitAuctionAccessRequest documents upload", docErr);
      return res.status(400).json({
        success: false,
        message:
          "Could not upload supporting documents. Use PDF or images under 35MB each.",
      });
    }
    if (licenseUrl) {
      docs = [
        {
          name: licenseFiles[0].originalname || "business-license",
          url: licenseUrl,
          kind: "business_license",
        },
        ...docs,
      ];
    }

    const now = new Date();

    if (requestTypes.includes("dealer")) {
      const existing =
        user.dealerInfo && typeof user.dealerInfo.toObject === "function"
          ? user.dealerInfo.toObject()
          : { ...(user.dealerInfo || {}) };

      const { requestTypes: _rt, ...bodyRest } = req.body || {};
      const fallbackLicenseFromDoc =
        !licenseUrl && docs[0]?.url ? docs[0].url : null;

      const dealerPatch = buildDealerInfoPatchFromAccessBody(
        existing,
        bodyRest,
        licenseUrl,
        fallbackLicenseFromDoc,
      );

      user.dealerInfo = dealerPatch;
      user.markModified("dealerInfo");

      // Sync owner name if provided
      if (bodyRest.ownerFullName) {
        user.name = String(bodyRest.ownerFullName).trim();
      }

      if (user.role !== "admin") {
        user.role = "dealer";
      }

      user.auctionCapabilities.auctionDealer.status = "pending";
      user.auctionCapabilities.auctionDealer.requestedAt = now;
      user.auctionCapabilities.auctionDealer.rejectionReason = "";
      if (docs.length > 0) {
        user.auctionCapabilities.auctionDealer.documents = docs;
      }
    }

    if (requestTypes.includes("auctionBidder")) {
      user.auctionCapabilities.auctionBidder.status = "pending";
      user.auctionCapabilities.auctionBidder.requestedAt = now;
      user.auctionCapabilities.auctionBidder.rejectionReason = "";
      if (docs.length > 0) {
        user.auctionCapabilities.auctionBidder.documents = docs;
      }
    }

    if (requestTypes.includes("auctionDealer")) {
      user.auctionCapabilities.auctionDealer.status = "pending";
      user.auctionCapabilities.auctionDealer.requestedAt = now;
      user.auctionCapabilities.auctionDealer.rejectionReason = "";
      if (docs.length > 0) {
        user.auctionCapabilities.auctionDealer.documents = docs;
      }
    }

    // Avoid full-document legacy validation failures on unrelated old fields.
    await user.save({ validateModifiedOnly: true });
    const freshUser = await User.findById(user._id).select(
      "role dealerInfo auctionCapabilities",
    );

    // Notify all admins about the new request
    try {
      const admins = await User.find({ role: "admin" }).select("_id");
      const notifBody = {
        title: "New Dealer/Auction Access Request",
        message: `${user.name} (${user.email}) submitted a ${requestTypes.join(", ")} request.`,
        type: "info",
        actionUrl: "/admin/dealers",
        actionText: "Review Request",
        createdBy: user._id,
      };
      const notifications = admins.map((admin) => ({
        ...notifBody,
        recipient: admin._id,
      }));
      if (notifications.length > 0) {
        await Notification.insertMany(notifications);
      }
    } catch (notifErr) {
      Logger.warn("Failed to notify admins about dealer request", notifErr);
    }

    return res.status(200).json({
      success: true,
      message: "Auction/dealer access request submitted for manual review.",
      data: {
        requestTypes,
        role: freshUser?.role || user.role,
        auctionCapabilities: normalizeAuctionCapabilities(freshUser || user),
      },
    });
  } catch (error) {
    Logger.error("submitAuctionAccessRequest error", error);
    
    // Enhanced error handling with specific messages
    if (error.name === "ValidationError") {
      const fieldErrors = Object.values(error.errors || {})
        .map((e) => `${e.path}: ${e.message}`)
        .filter(Boolean)
        .join(" | ");
      return res.status(400).json({
        success: false,
        message: DEALER_SPECIFIC_ERRORS.VALIDATION_ERROR,
        details: fieldErrors,
        errorType: "validation"
      });
    }
    
    if (error.name === "CastError") {
      const field = error.path || "unknown field";
      return res.status(400).json({
        success: false,
        message: `${field} contains invalid data. Please check the value and try again.`,
        errorType: "cast",
        field: field
      });
    }
    
    // Cloudinary specific errors
    const cloudCode = error.http_code ?? error.error?.http_code;
    if (cloudCode) {
      return res.status(502).json({
        success: false,
        message: DEALER_SPECIFIC_ERRORS.CLOUDINARY_ERROR,
        errorType: "cloudinary",
        details: "File upload service temporarily unavailable"
      });
    }
    
    // MongoDB specific errors
    if (error.name === "MongoServerError" || error.name === "MongoBulkWriteError") {
      const code = error.code;
      if (code === 11000) {
        return res.status(400).json({
          success: false,
          message: "This information already exists in our system. Please use different data or contact support.",
          errorType: "duplicate"
        });
      }
      if (code === 121) {
        return res.status(400).json({
          success: false,
          message: DEALER_SPECIFIC_ERRORS.VALIDATION_ERROR,
          errorType: "mongo_validation"
        });
      }
    }
    
    // File size related errors
    if (error.message && error.message.includes("file too large")) {
      return res.status(400).json({
        success: false,
        message: DEALER_SPECIFIC_ERRORS.FILE_TOO_LARGE,
        errorType: "file_size"
      });
    }
    
    // File type related errors
    if (error.message && error.message.includes("file type")) {
      return res.status(400).json({
        success: false,
        message: DEALER_SPECIFIC_ERRORS.INVALID_FILE_TYPE,
        errorType: "file_type"
      });
    }
    
    // Log the full error for debugging
    Logger.error("submitAuctionAccessRequest unhandled error", {
      message: error.message,
      stack: error.stack,
      name: error.name,
      code: error.code
    });
    
    return res.status(500).json({
      success: false,
      message: DEALER_REQUEST_FALLBACK_MESSAGE,
      errorType: "unknown",
      requestId: req.id || "unknown"
    });
  }
};

export const getMyAuctionAccessStatus = async (req, res) => {
  try {
    const user = await User.findById(req.user._id)
      .select("role status dealerInfo auctionCapabilities subscription dealerFeatureBlocks")
      .populate("auctionCapabilities.auctionBidder.reviewedBy", "name email")
      .populate("auctionCapabilities.auctionDealer.reviewedBy", "name email");

    if (!user) return res.status(404).json({ success: false, message: "User not found" });

    return res.status(200).json({
      success: true,
      data: {
        role: user.role,
        dealerVerified: !!user?.dealerInfo?.verified,
        dealerFeatureEligibility: await loadAccountFeatureEligibility(user) || undefined,
        auctionCapabilities: normalizeAuctionCapabilities(user),
      },
    });
  } catch (error) {
    Logger.error("getMyAuctionAccessStatus error", error);
    return res.status(500).json({
      success: false,
      message:
        "Could not load your dealer approval status right now. Please refresh and try again.",
    });
  }
};

/* -------------------------------------------------------------------------- */
/*                           SAVED CARS & SEARCHES                            */
/* -------------------------------------------------------------------------- */

const SAVED_CAR_FIELDS = "title make model year price images city location status isSold saleInProgress featured condition fuelType transmission mileage postedBy createdAt views vehicleType listingType bodyType engineCapacity hoursUsed equipmentType implements equipmentCapacity payloadTons seatingCapacity permitAvailable routePermitDetails cargoCapacityKg";

export const saveCar = async (req, res) => {
  try {
    await User.findByIdAndUpdate(req.user._id, { $addToSet: { savedCars: req.params.carId } });
    return res.status(200).json({ success: true, message: "Saved" });
  } catch (error) {
    Logger.error("saveCar error", error);
    return res.status(500).json({ success: false, message: "Failed to save car" });
  }
};

export const unsaveCar = async (req, res) => {
  try {
    await User.findByIdAndUpdate(req.user._id, { $pull: { savedCars: req.params.carId } });
    return res.status(200).json({ success: true, message: "Unsaved" });
  } catch (error) {
    Logger.error("unsaveCar error", error);
    return res.status(500).json({ success: false, message: "Failed to unsave car" });
  }
};

export const getSavedCars = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select("savedCars").populate({
      path: "savedCars",
      match: { status: { $ne: "deleted" }, isApproved: { $ne: false } },
      select: SAVED_CAR_FIELDS,
      populate: { path: "postedBy", select: PUBLIC_SELLER_SELECT },
    });
    return res.status(200).json({ success: true, data: (user.savedCars || []).map(publicListing) });
  } catch (error) {
    Logger.error("getSavedCars error", error);
    return res.status(500).json({ success: false, message: "Failed to fetch saved cars" });
  }
};

export const getSavedSearches = async (req, res) => {
  try {
    const searches = await SavedSearch.find({ user: req.user._id, isActive: true }).sort({ createdAt: -1 });
    return res.status(200).json({ success: true, data: searches });
  } catch (error) {
    Logger.error("getSavedSearches error", error);
    return res.status(500).json({ success: false, message: "Failed to fetch saved searches" });
  }
};

const EMAILS_OFF = "Emails for saved searches are not available yet.";
export const createSavedSearch = async (req, res) => {
  try {
    const { name, searchCriteria, emailAlerts, alertFrequency } = req.body ?? {};
    if (emailAlerts === true && !await savedSearchEmailsOn()) return res.status(409).json({ success: false, message: EMAILS_OFF });
    if (await SavedSearch.countDocuments({ user: req.user._id, isActive: true }) >= 20) return res.status(409).json({ success: false, message: "You can keep 20 saved searches. Delete one first." });
    const search = await SavedSearch.create({
      name,
      searchCriteria,
      emailAlerts: emailAlerts === true,
      alertsFrom: new Date(),
      alertFrequency: alertFrequency === "weekly" ? "weekly" : "daily",
      user: req.user._id,
    });
    return res.status(201).json({ success: true, data: search });
  } catch (error) {
    if (error.name === "ValidationError") return res.status(400).json({ success: false, message: "Give the search a name of up to 100 characters." });
    Logger.error("createSavedSearch error", error);
    return res.status(500).json({ success: false, message: "Failed to save search" });
  }
};

/* -------------------------------------------------------------------------- */
/*                               REVIEWS & REPORTS                            */
/* -------------------------------------------------------------------------- */

/** Recalculate a seller's rating from the reviews that are visible now. */
const updateSellerRating = async (targetUserId) => {
  const [stats] = await Review.aggregate([
    { $match: { targetUser: new mongoose.Types.ObjectId(String(targetUserId)), isApproved: true } },
    { $group: { _id: "$targetUser", avgRating: { $avg: "$rating" }, count: { $sum: 1 } } },
  ]);
  await User.updateOne({ _id: targetUserId }, { sellerRating: stats?.avgRating || 0, reviewCount: stats?.count || 0 });
};

const moderate = async (req) => {
  const review = await Review.findByIdAndUpdate(req.params.reviewId, {
    moderationReason: String(req.body.reason || "").slice(0, 300) || null,
    isApproved: req.body.isApproved === true || req.body.isApproved === "true", moderatedBy: req.user._id, moderatedAt: new Date(),
  }, { new: true });
  if (review) await updateSellerRating(review.targetUser);
  return review;
};

export const addReview = async (req, res) => {
  try {
    const { targetUserId, rating, comment, carId } = req.body;
    const cleanComment = typeof comment === "string" ? comment.trim() : "";
    if (typeof targetUserId !== "string" || !mongoose.isObjectIdOrHexString(targetUserId) ||
        String(req.user._id) === targetUserId.toLowerCase() ||
        !Number.isInteger(rating) || rating < 1 || rating > 5 ||
        !cleanComment || cleanComment.length > 500) {
      return res.status(400).json({ success: false, message: "Choose a rating and enter a valid seller review of up to 500 characters." });
    }
    if (carId) {
      if (typeof carId !== "string" || !mongoose.isObjectIdOrHexString(carId) ||
          !(await Car.exists({ _id: carId, postedBy: targetUserId }))) {
        return res.status(400).json({ success: false, message: "This listing does not belong to the seller being reviewed." });
      }
    } else if (!(await User.exists({ _id: targetUserId }))) {
      return res.status(404).json({ success: false, message: "Seller not found." });
    }
    const review = await Review.create({ reviewer: req.user._id, targetUser: targetUserId, rating, comment: cleanComment, transaction: carId || null });
    
    await updateSellerRating(targetUserId);
    return res.status(201).json({ success: true, data: review });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ success: false, message: "You’ve already reviewed this seller for this listing." });
    Logger.error("addReview error", error);
    return res.status(500).json({ success: false, message: "Failed to add review" });
  }
};

const LISTING_REASONS = { Spam: "other", "Inappropriate Content": "inappropriate", "Misleading Information": "misleading", "Fake Listing": "fraud", Harassment: "other", Other: "other" };

/** Reports about a vehicle go to the one list that Admin works through. Other reports keep their own record. */
export const createReport = async (req, res) => {
  try {
    const { targetType, targetId, reason } = req.body;
    const description = String(req.body.description || "").trim().slice(0, 1000);
    if (!mongoose.isObjectIdOrHexString(targetId)) return res.status(400).json({ success: false, message: "Choose what you want to report." });
    if (targetType === "Car") {
      if (!await Car.exists({ _id: targetId })) return res.status(404).json({ success: false, message: "Vehicle listing not found." });
      await ListingReport.updateOne({ listing: targetId, reporterKey: `user:${req.user._id}` },
        { $setOnInsert: { reporter: req.user._id, reason: LISTING_REASONS[reason] || "other", description } }, { upsert: true, runValidators: true });
      return res.status(201).json({ success: true, message: "Report received. Thank you for letting us know." });
    }
    const report = await Report.create({ targetType, targetId, reason, description, reporter: req.user._id });
    return res.status(201).json({ success: true, message: "Reported", data: { _id: report._id } });
  } catch (error) {
    if (error.code === 11000) return res.status(201).json({ success: true, message: "You already reported this. Thank you." });
    if (error.name === "ValidationError") return res.status(400).json({ success: false, message: "Choose a reason for your report." });
    Logger.error("createReport error", error);
    return res.status(500).json({ success: false, message: "Failed to create report" });
  }
};

/* --------------------------- ACCOUNT DELETION --------------------------- */

export const createDeletionRequest = async (req, res) => {
  try {
    const existingPendingRequest = await AccountDeletionRequest.findOne({
      user: req.user._id,
      status: "pending",
    }).sort({ createdAt: -1 });

    if (existingPendingRequest) {
      return res.status(409).json({
        success: false,
        message: "You already have a pending account deletion request.",
        data: existingPendingRequest,
      });
    }

    const forwardedFor = req.headers["x-forwarded-for"];
    const ipAddress = Array.isArray(forwardedFor)
      ? forwardedFor[0]
      : String(forwardedFor || req.ip || req.socket?.remoteAddress || "")
          .split(",")[0]
          .trim();

    const userAgent = req.get("user-agent") || "unknown";

    const request = await AccountDeletionRequest.create({
      user: req.user._id,
      reason: req.body?.reason,
      additionalComments: req.body?.additionalComments || null,
      ipAddress: ipAddress || "unknown",
      userAgent,
    });
    return res.status(201).json({ success: true, data: request });
  } catch (error) {
    if (error?.name === "ValidationError") {
      const message = Object.values(error.errors || {})
        .map((entry) => entry.message)
        .filter(Boolean)
        .join(" ");
      return res.status(400).json({
        success: false,
        message: message || "Invalid account deletion request.",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to submit account deletion request.",
    });
  }
};

export const getDeletionRequestStatus = async (req, res) => {
  try {
    const request = await AccountDeletionRequest.findOne({ user: req.user._id }).sort({ createdAt: -1 });
    return res.status(200).json({ success: true, data: request });
  } catch (error) {
    Logger.error("getDeletionRequestStatus error", error);
    return res.status(500).json({ success: false, message: "Failed to fetch deletion request" });
  }
};

/* -------------------------------------------------------------------------- */
/*                                ADMIN SECTION                               */
/* -------------------------------------------------------------------------- */

/** Notices written by staff. System messages about bookings and payments are not listed here. */
export const getAllNotifications = async (req, res) => {
  try {
    const paging = listPage({ limit: 20, ...req.query }, 100);
    const filter = { createdBy: { $ne: null }, ...(["scheduled", "sent", "cancelled"].includes(req.query.delivery) ? { delivery: req.query.delivery } : {}) };
    const [notifications, total, waiting] = await Promise.all([
      Notification.aggregate([{ $match: filter }, { $sort: { createdAt: -1 } }, { $skip: paging.skip }, { $limit: paging.limit },
        { $addFields: { readCount: { $cond: [{ $eq: ["$recipient", null] }, { $size: { $ifNull: ["$readBy", []] } }, { $cond: ["$isRead", 1, 0] }] } } }, { $project: { readBy: 0 } }]),
      Notification.countDocuments(filter), Notification.countDocuments({ delivery: "scheduled" }),
    ]);
    await Notification.populate(notifications, [{ path: "recipient", select: "name email" }, { path: "createdBy", select: "name" }]);
    return res.status(200).json({ success: true, data: notifications, waiting, pagination: pageInfo(paging, total) });
  } catch (error) {
    Logger.error("getAllNotifications error", error);
    return res.status(500).json({ success: false, message: "Failed to fetch notifications" });
  }
};

const NOTICE_AUDIENCES = { all: null, individual: "individual", dealer: "dealer", admin: "admin" };

export const createNotification = async (req, res) => {
  try {
    const { audience, recipientEmail, type } = req.body;
    const [title, message, actionUrl, actionText] = ["title", "message", "actionUrl", "actionText"].map((key) => String(req.body[key] || "").trim());
    const refuse = (text) => res.status(400).json({ success: false, message: text });
    if (title.length < 3 || title.length > 120 || message.length < 3 || message.length > 1000) return refuse("Write a title (up to 120 characters) and a message (up to 1,000 characters).");
    if (actionUrl && !/^(\/(?!\/)|https:\/\/)/.test(actionUrl)) return refuse("The link must start with / or https://");
    if (audience !== "person" && !Object.hasOwn(NOTICE_AUDIENCES, audience)) return refuse("Choose who gets this notification.");
    let recipient = null;
    if (audience === "person") {
      recipient = await User.findOne({ email: String(recipientEmail || "").trim().toLowerCase(), deletedAt: null }).select("_id").lean();
      if (!recipient) return refuse("No account uses this email.");
    }
    const dates = {};
    for (const key of ["scheduledFor", "expiresAt"]) if (req.body[key]) {
      dates[key] = new Date(req.body[key]);
      if (Number.isNaN(+dates[key]) || dates[key] <= new Date()) return refuse(key === "scheduledFor" ? "The sending time must be in the future." : "The end time must be in the future.");
    }
    if (dates.expiresAt && dates.scheduledFor && dates.expiresAt <= dates.scheduledFor) return refuse("The end time must be after the sending time.");
    const notification = await Notification.create({
      title, message, type, actionUrl: actionUrl || null, actionText: actionText || null, createdBy: req.user._id,
      recipient: recipient?._id || null, targetRole: recipient ? null : NOTICE_AUDIENCES[audience], ...dates,
      delivery: dates.scheduledFor ? "scheduled" : "sent", deliveredAt: dates.scheduledFor ? null : new Date(),
    });
    await createAuditLog(req.user, "notification_created", { title, audience, recipient: recipient && String(recipient._id), scheduledFor: dates.scheduledFor, expiresAt: dates.expiresAt }, null, req);
    if (!dates.scheduledFor) pushNotice(req.app.get("io"), notification);
    return res.status(201).json({ success: true, data: notification, message: dates.scheduledFor ? "Saved. It is sent at the time you chose." : "Sent." });
  } catch (error) {
    if (error.name === "ValidationError") return res.status(400).json({ success: false, message: "Check the notification details." });
    Logger.error("createNotification error", error);
    return res.status(500).json({ success: false, message: "Failed to create notification" });
  }
};

/** A planned notice is cancelled and stays in the list. A sent one is removed from everybody's list. */
export const deleteNotification = async (req, res) => {
  try {
    const _id = req.params.notificationId;
    const cancelled = await Notification.findOneAndUpdate({ _id, delivery: "scheduled" }, { $set: { delivery: "cancelled" } }, { new: true }).lean();
    const removed = cancelled || await Notification.findOneAndDelete({ _id }).lean();
    if (!removed) return res.status(404).json({ success: false, message: "Notification not found." });
    await createAuditLog(req.user, cancelled ? "notification_cancelled" : "notification_deleted", { title: removed.title, message: removed.message }, null, req);
    return res.status(200).json({ success: true, message: cancelled ? "Cancelled. It will not be sent." : "Deleted" });
  } catch (error) {
    Logger.error("deleteNotification error", error);
    return res.status(500).json({ success: false, message: "Failed to delete notification" });
  }
};

export const getAllVerifications = async (req, res) => {
    try {
        const paging = listPage(req.query);
        const [verifications, total] = await Promise.all([
          Verification.find().populate('user', 'name email role isVerified').sort({ submittedAt: -1 }).skip(paging.skip).limit(paging.limit),
          Verification.estimatedDocumentCount(),
        ]);
        return res.status(200).json({ success: true, data: verifications, pagination: pageInfo(paging, total) });
    } catch (error) {
        Logger.error("getAllVerifications error", error);
        return res.status(500).json({ success: false, message: "Failed to fetch verifications" });
    }
};

export const reviewVerification = async (req, res) => {
    try {
        const { status, rejectionReason } = req.body;
        const verification = await Verification.findByIdAndUpdate(req.params.verificationId, { status, reviewedBy: req.user._id, reviewedAt: new Date(), rejectionReason }, { new: true });
        if (status === 'approved') await User.findByIdAndUpdate(verification.user, { isVerified: true });
        return res.status(200).json({ success: true, data: verification });
    } catch (error) {
        Logger.error("reviewVerification error", error);
        return res.status(500).json({ success: false, message: "Failed to review verification" });
    }
};

export const getAllDeletionRequests = async (req, res) => {
    try {
        const { page = 1, limit = 20, status, search } = req.query;
        const parsedPage = Math.max(parseInt(page, 10) || 1, 1);
        const parsedLimit = Math.min(100, Math.max(parseInt(limit, 10) || 20, 1));
        const query = {};
        if (status && status !== "all") {
          query.status = status;
        }

        const normalizedSearch = String(search || "").trim().toLowerCase();
        // Without a search the database returns one page. A search needs the linked account's name and email.
        const matching = AccountDeletionRequest.find(query)
          .populate("user", "name email role +deletedEmail")
          .populate("reviewedBy", "name email")
          .sort({ createdAt: -1 });
        const requests = await (normalizedSearch ? matching.limit(2000) : matching.skip((parsedPage - 1) * parsedLimit).limit(parsedLimit));

        const filteredRequests = normalizedSearch
          ? requests.filter((request) => {
              const haystack = [
                request?.user?.name,
                request?.user?.email,
                request?.user?.deletedEmail,
                request?.user?.role,
                request?.reason,
                request?.additionalComments,
                request?.reviewNotes,
              ]
                .filter(Boolean)
                .join(" ")
                .toLowerCase();
              return haystack.includes(normalizedSearch);
            })
          : requests;

        const total = normalizedSearch ? filteredRequests.length : await AccountDeletionRequest.countDocuments(query);
        const startIndex = normalizedSearch ? (parsedPage - 1) * parsedLimit : 0;
        const paginatedRequests = filteredRequests.slice(
          startIndex,
          startIndex + parsedLimit,
        );

        return res.status(200).json({
          success: true,
          data: {
            requests: paginatedRequests,
            pagination: {
              total,
              page: parsedPage,
              pages: Math.max(Math.ceil(total / parsedLimit), 1),
              limit: parsedLimit,
            },
          },
        });
    } catch (error) { return res.status(500).json({ success: false, message: "Failed to load account deletion requests." }); }
};

export const getDeletionRequestStats = async (req, res) => {
    try {
        const stats = await AccountDeletionRequest.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]);
        const normalizedStats = {
          pending: 0,
          approved: 0,
          rejected: 0,
          completed: 0,
        };

        stats.forEach((entry) => {
          if (entry?._id && Object.prototype.hasOwnProperty.call(normalizedStats, entry._id)) {
            normalizedStats[entry._id] = entry.count || 0;
          }
        });

        return res.status(200).json({ success: true, data: { stats: normalizedStats } });
    } catch (error) { return res.status(500).json({ success: false, message: "Failed to load account deletion stats." }); }
};

export const reviewReview = async (req, res) => {
    try {
        const review = await moderate(req);
        if (!review) return res.status(404).json({ success: false, message: "Review not found" });
        return res.status(200).json({ success: true, data: review });
    } catch (error) {
        Logger.error("reviewReview error", error);
        return res.status(500).json({ success: false, message: "Failed to review review" });
    }
};

export const getReports = async (req, res) => {
    try {
        const paging = listPage(req.query);
        const [reports, total] = await Promise.all([
          Report.find().populate("reporter", "name email avatar").sort({ createdAt: -1 }).skip(paging.skip).limit(paging.limit),
          Report.estimatedDocumentCount(),
        ]);
        return res.status(200).json({ success: true, data: reports, pagination: pageInfo(paging, total) });
    } catch (error) {
        Logger.error("getReports error", error);
        return res.status(500).json({ success: false, message: "Failed to fetch reports" });
    }
};

export const updateReportStatus = async (req, res) => {
    try {
        const report = await Report.findByIdAndUpdate(req.params.reportId, { status: req.body.status, adminNotes: req.body.adminNotes, reviewedBy: req.user._id, reviewedAt: new Date() }, { new: true, runValidators: true });
        return res.status(200).json({ success: true, data: report });
    } catch (error) {
        Logger.error("updateReportStatus error", error);
        return res.status(500).json({ success: false, message: "Failed to update report" });
    }
};

export const requestSeller = async (req, res) => {
    try {
        const user = await User.findById(req.user._id);
        return res.status(200).json({ success: true, message: "Status confirmed", data: { role: user.role } });
    } catch (error) {
        Logger.error("requestSeller error", error);
        return res.status(500).json({ success: false, message: "Failed to confirm status" });
    }
};

// dealer methods
export const updateDealerProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ success: false, message: "User not found" });
    if (user.role !== "dealer") {
      return res.status(403).json({ success: false, message: "Not a dealer" });
    }

    const bodyRest = req.body || {};
    const existing =
      user.dealerInfo && typeof user.dealerInfo.toObject === "function"
        ? user.dealerInfo.toObject()
        : { ...(user.dealerInfo || {}) };

    const dealerPatch = { ...existing };

    const setIfPresent = (field) => {
      if (bodyRest[field] !== undefined) {
        const s = String(bodyRest[field]).trim();
        dealerPatch[field] = s || null;
      }
    };
    for (const f of [
      "businessName",
      "businessAddress",
      "businessPhone",
      "whatsappNumber",
      "country",
      "state",
      "city",
      "area",
      "vehicleTypes",
      "description",
      "website",
      "employeeCount",
    ]) {
      setIfPresent(f);
    }

    if (bodyRest.paymentMethods !== undefined) {
      dealerPatch.paymentMethods = parseMultipartJsonArray(bodyRest.paymentMethods);
    }
    // Preserve existing services/specialties/languages unless explicitly provided
    if (bodyRest.services !== undefined) {
      dealerPatch.services = parseMultipartJsonArray(bodyRest.services);
    } else {
      dealerPatch.services = existing.services || [];
    }
    if (bodyRest.specialties !== undefined) {
      dealerPatch.specialties = parseMultipartJsonArray(bodyRest.specialties);
    } else {
      dealerPatch.specialties = existing.specialties || [];
    }
    if (bodyRest.languages !== undefined) {
      dealerPatch.languages = parseMultipartJsonArray(bodyRest.languages);
    } else {
      dealerPatch.languages = existing.languages || [];
    }

    if (
      bodyRest.facebook !== undefined ||
      bodyRest.instagram !== undefined ||
      bodyRest.twitter !== undefined ||
      bodyRest.linkedin !== undefined
    ) {
      dealerPatch.socialMedia = { ...(existing.socialMedia || {}) };
      for (const sm of ["facebook", "instagram", "twitter", "linkedin"]) {
        if (bodyRest[sm] !== undefined) {
          dealerPatch.socialMedia[sm] = String(bodyRest[sm]).trim() || null;
        }
      }
    }

    if (bodyRest.establishedYear !== undefined) {
      if (bodyRest.establishedYear === "" || bodyRest.establishedYear == null) {
        dealerPatch.establishedYear = null;
      } else {
        const y = parseInt(String(bodyRest.establishedYear), 10);
        dealerPatch.establishedYear = Number.isFinite(y) ? y : null;
      }
    }

    dealerPatch.verified = existing.verified;
    dealerPatch.verifiedAt = existing.verifiedAt;

    const avatarFiles = filesFromField(req.files, "avatar");
    if (avatarFiles.length > 0) {
      try {
        user.avatar = await uploadCloudinary(avatarFiles[0].buffer, {
          folder: "avatars",
          quality: 80,
        });
      } catch (uploadErr) {
        Logger.error("updateDealerProfile avatar upload", uploadErr);
        return res.status(400).json({
          success: false,
          message:
            "Could not upload profile image. Use JPG or PNG (WebP) under the size limit.",
        });
      }
    }

    const licenseFiles = filesFromAnyField(req.files, DEALER_LICENSE_FIELDS);
    if (licenseFiles.length > 0) {
      try {
        dealerPatch.businessLicense = await uploadOneCapabilityFile(licenseFiles[0]);
      } catch (uploadErr) {
        Logger.error("updateDealerProfile license upload", uploadErr);
        return res.status(400).json({
          success: false,
          message:
            "Could not upload license file. Use a PDF or image (JPG, PNG, WebP) under 35MB.",
        });
      }
    }

    const showroomFiles = filesFromField(req.files, "showroomImages");
    if (showroomFiles.length > 0) {
      const prev = Array.isArray(dealerPatch.showroomImages)
        ? [...dealerPatch.showroomImages]
        : [];
      const uploaded = [];
      try {
        for (const file of showroomFiles) {
          uploaded.push(
            await uploadCloudinary(file.buffer, { folder: "sello_showroom", quality: 85 }),
          );
        }
      } catch (uploadErr) {
        Logger.error("updateDealerProfile showroom upload", uploadErr);
        return res.status(400).json({
          success: false,
          message:
            "Could not upload showroom image(s). Use JPG or PNG under the size limit.",
        });
      }
      dealerPatch.showroomImages = [...prev, ...uploaded].slice(0, 10);
    }

    const setOps = { dealerInfo: dealerPatch };
    if (user.avatar) {
      setOps.avatar = user.avatar;
    }
    await User.updateOne({ _id: user._id }, { $set: setOps });
    const freshUser = await User.findById(user._id);

    return res.status(200).json({
      success: true,
      message: "Dealer profile updated",
      data: freshUser || user,
    });
  } catch (error) {
    Logger.error("updateDealerProfile error", error);
    
    // Enhanced error handling with specific messages
    if (error.name === "ValidationError") {
      const fieldErrors = Object.values(error.errors || {})
        .map((e) => `${e.path}: ${e.message}`)
        .filter(Boolean)
        .join(" | ");
      return res.status(400).json({
        success: false,
        message: DEALER_SPECIFIC_ERRORS.VALIDATION_ERROR,
        details: fieldErrors,
        errorType: "validation"
      });
    }
    
    if (error.name === "CastError") {
      const field = error.path || "unknown field";
      return res.status(400).json({
        success: false,
        message: `${field} contains invalid data. Please check the value and try again.`,
        errorType: "cast",
        field: field
      });
    }
    
    // Cloudinary specific errors
    const cloudCode = error.http_code ?? error.error?.http_code;
    if (cloudCode) {
      return res.status(502).json({
        success: false,
        message: DEALER_SPECIFIC_ERRORS.CLOUDINARY_ERROR,
        errorType: "cloudinary",
        details: "File upload service temporarily unavailable"
      });
    }
    
    // File size related errors
    if (error.message && error.message.includes("file too large")) {
      return res.status(400).json({
        success: false,
        message: DEALER_SPECIFIC_ERRORS.FILE_TOO_LARGE,
        errorType: "file_size"
      });
    }
    
    // File type related errors
    if (error.message && error.message.includes("file type")) {
      return res.status(400).json({
        success: false,
        message: DEALER_SPECIFIC_ERRORS.INVALID_FILE_TYPE,
        errorType: "file_type"
      });
    }
    
    // Log the full error for debugging
    Logger.error("updateDealerProfile unhandled error", {
      message: error.message,
      stack: error.stack,
      name: error.name,
      code: error.code
    });
    
    return res.status(500).json({
      success: false,
      message: DEALER_PROFILE_FALLBACK_MESSAGE,
      errorType: "unknown",
      requestId: req.id || "unknown"
    });
  }
};

export const requestDealer = async (req, res) => {
  try {
    const user = await User.findById(req.user?._id);
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    const existing =
      user.dealerInfo && typeof user.dealerInfo.toObject === "function"
        ? user.dealerInfo.toObject()
        : { ...(user.dealerInfo || {}) };

    const licenseFiles = filesFromAnyField(req.files, DEALER_LICENSE_FIELDS);

    let licenseUrl = null;
    if (licenseFiles.length > 0) {
      try {
        licenseUrl = await uploadOneCapabilityFile(licenseFiles[0]);
      } catch (uploadErr) {
        Logger.error("requestDealer license upload", uploadErr);
        return res.status(400).json({
          success: false,
          message:
            "Could not upload your dealer document. Use a PDF or image (JPG, PNG, WebP) under 35MB.",
        });
      }
    }

    user.dealerInfo = buildDealerInfoPatchFromAccessBody(
      existing,
      req.body || {},
      licenseUrl,
      null,
    );
    ensureAuctionCapabilityShell(user);
    user.auctionCapabilities.auctionDealer = {
      ...(user.auctionCapabilities?.auctionDealer || {}),
      status: "pending",
      requestedAt: new Date(),
      reviewedAt: null,
      rejectionReason: "",
      documents: licenseUrl
        ? [
            {
              name: licenseFiles[0]?.originalname || "business-license",
              url: licenseUrl,
              kind: "business_license",
            },
          ]
        : (user.auctionCapabilities?.auctionDealer?.documents || []),
    };
    user.markModified("auctionCapabilities");

    await user.save({ validateModifiedOnly: true });

    return res.status(200).json({
      success: true,
      message: "Dealer request submitted",
      data: user.dealerInfo,
    });
  } catch (error) {
    Logger.error("requestDealer error", error);
    
    // Enhanced error handling with specific messages
    if (error.name === "ValidationError") {
      const fieldErrors = Object.values(error.errors || {})
        .map((e) => `${e.path}: ${e.message}`)
        .filter(Boolean)
        .join(" | ");
      return res.status(400).json({
        success: false,
        message: DEALER_SPECIFIC_ERRORS.VALIDATION_ERROR,
        details: fieldErrors,
        errorType: "validation"
      });
    }
    
    // File size related errors
    if (error.message && error.message.includes("file too large")) {
      return res.status(400).json({
        success: false,
        message: DEALER_SPECIFIC_ERRORS.FILE_TOO_LARGE,
        errorType: "file_size"
      });
    }
    
    // File type related errors
    if (error.message && error.message.includes("file type")) {
      return res.status(400).json({
        success: false,
        message: DEALER_SPECIFIC_ERRORS.INVALID_FILE_TYPE,
        errorType: "file_type"
      });
    }
    
    // Log the full error for debugging
    Logger.error("requestDealer unhandled error", {
      message: error.message,
      stack: error.stack,
      name: error.name,
      code: error.code
    });
    
    return res.status(500).json({
      success: false,
      message: DEALER_REQUEST_FALLBACK_MESSAGE,
      errorType: "unknown",
      requestId: req.id || "unknown"
    });
  }
};

export const getUserReviews = async (req, res) => {
    try {
        if (!mongoose.isObjectIdOrHexString(req.params.userId)) return res.status(400).json({ success: false, message: "Invalid seller." });
        const reviews = await Review.find({ targetUser: req.params.userId, isApproved: true })
          .select("reviewer targetUser rating comment transaction createdAt updatedAt").populate("reviewer", "name avatar role")
          .sort({ createdAt: -1 }).limit(200).lean();
        return res.status(200).json({ success: true, data: reviews.map((review) => ({ ...review, reviewer: publicMember(review.reviewer) })) });
    } catch (error) {
        Logger.error("getUserReviews error", error);
        return res.status(500).json({ success: false, message: "Failed to fetch reviews" });
    }
};

export const moderateReview = async (req, res) => {
    try {
        const review = await moderate(req);
        if (!review) return res.status(404).json({ success: false, message: "Review not found" });
        return res.status(200).json({ success: true, data: review });
    } catch (error) {
        Logger.error("moderateReview error", error);
        return res.status(500).json({ success: false, message: "Failed to moderate review" });
    }
};

export const reportReview = async (req, res) => {
    try {
        const review = await Review.findByIdAndUpdate(req.params.reviewId, { $addToSet: { reportedBy: req.user._id }, isReported: true }, { new: true });
        return res.status(200).json({ success: true, message: "Reported" });
    } catch (error) {
        Logger.error("reportReview error", error);
        return res.status(500).json({ success: false, message: "Failed to report review" });
    }
};

export const getAllReviews = async (req, res) => {
    try {
        const paging = listPage(req.query, 100);
        const search = String(req.query.search || "").trim().slice(0, 100);
        const filter = { ...(req.query.status === "hidden" ? { isApproved: false } : req.query.status === "reported" ? { isReported: true } : {}), ...(search ? { comment: new RegExp(escapeRegex(search), "i") } : {}) };
        const [reviews, total] = await Promise.all([
          Review.find(filter).populate("reviewer", "name email").populate("targetUser", "name email").sort({ createdAt: -1 }).skip(paging.skip).limit(paging.limit),
          Review.countDocuments(filter),
        ]);
        return res.status(200).json({ success: true, data: reviews, pagination: pageInfo(paging, total) });
    } catch (error) {
        Logger.error("getAllReviews error", error);
        return res.status(500).json({ success: false, message: "Failed to fetch reviews" });
    }
};

export const reviewDeletionRequest = async (req, res) => {
    try {
        const { status, reviewNotes } = req.body;
        const request = await AccountDeletionRequest.findById(req.params.requestId);

        if (!request) {
          return res.status(404).json({
            success: false,
            message: "Deletion request not found.",
          });
        }

        // Close the account first, so a refused deletion never shows as approved.
        if (status === "approved") await closeUserAccount(request.user, req.user);

        request.status = status;
        request.reviewNotes = reviewNotes || null;
        request.reviewedBy = req.user._id;
        request.reviewedAt = new Date();
        if (status === "approved") {
          request.processedAt = new Date();
        }
        await request.save();

        const populatedRequest = await AccountDeletionRequest.findById(request._id)
          .populate("user", "name email role +deletedEmail")
          .populate("reviewedBy", "name email");

        return res.status(200).json({ success: true, data: populatedRequest });
    } catch (error) { return res.status(error.status || 500).json({ success: false, message: error.status ? error.message : "Failed to review account deletion request." }); }
};

// A saved search belongs to one person. Another account's search is never read or changed.
const ownSearch = (req) => SavedSearch.findOne({ _id: req.params.searchId, user: req.user._id });
const updateOwnSearch = (req) => {
    const { name, searchCriteria, emailAlerts, alertFrequency, isActive } = req.body ?? {};
    const changes = Object.fromEntries(Object.entries({ name, searchCriteria, emailAlerts, alertFrequency, isActive }).filter(([, value]) => value !== undefined));
    // Only adverts after this moment are sent. Turning the emails on again never sends old ones.
    if (changes.emailAlerts === true) Object.assign(changes, { alertsFrom: new Date(), nextAlertAt: null });
    return SavedSearch.findOneAndUpdate({ _id: req.params.searchId, user: req.user._id }, { $set: changes }, { new: true });
};

export const getSavedSearch = async (req, res) => {
    try { return res.status(200).json({ success: true, data: await ownSearch(req) }); } catch (error) {
        Logger.error("getSavedSearch error", error);
        return res.status(500).json({ success: false, message: "Failed to fetch saved search" });
    }
};

/** A link from an email: confirm or stop the emails of one search. No sign-in is needed. */
export const useSavedSearchLink = async (req, res) => {
    try {
        const search = await useEmailLink(req.body ?? {});
        return search ? res.json({ success: true }) : res.status(400).json({ success: false, message: "This link does not work any more." });
    } catch (error) {
        Logger.error("useSavedSearchLink error", error);
        return res.status(500).json({ success: false, message: "Please try again." });
    }
};

export const updateSavedSearch = async (req, res) => {
    try {
        if (req.body?.emailAlerts === true && !await savedSearchEmailsOn()) return res.status(409).json({ success: false, message: EMAILS_OFF });
        return res.status(200).json({ success: true, data: await updateOwnSearch(req) });
    } catch (error) {
        Logger.error("updateSavedSearch error", error);
        return res.status(500).json({ success: false, message: "Failed to update saved search" });
    }
};

export const deleteSavedSearch = async (req, res) => {
    try { await SavedSearch.updateOne({ _id: req.params.searchId, user: req.user._id }, { $set: { isActive: false } }); return res.status(200).json({ success: true }); } catch (error) {
        Logger.error("deleteSavedSearch error", error);
        return res.status(500).json({ success: false, message: "Failed to delete saved search" });
    }
};

export const executeSavedSearch = async (req, res) => {
    try {
        const search = await ownSearch(req);
        if (!search) return res.status(404).json({ success: false, message: "Saved search not found" });
        const cars = await Car.find({ $and: [...searchFilter(search.searchCriteria.toObject()), publicRecordFilter(), { status: "active", isApproved: { $ne: false } }] })
          .select(SAVED_CAR_FIELDS).populate("postedBy", PUBLIC_SELLER_SELECT).sort({ createdAt: -1 }).limit(20).lean();
        return res.status(200).json({ success: true, data: { cars: cars.map(publicListing) } });
    } catch (error) {
        Logger.error("executeSavedSearch error", error);
        return res.status(500).json({ success: false, message: "Failed to execute saved search" });
    }
};

export const logout = async (req, res) => {
  return res.status(200).json({ success: true, message: "Logged out" });
};
