import express from "express";
import { createHmac } from "node:crypto";
import mongoose from "mongoose";
import { invalidateCache } from "../middlewares/cacheMiddleware.js";
import { findOpenAuctionLots } from "../services/dealerDashboardSummary.js";
import { onListingSeoChange } from "../utils/listingSeoNotify.js";
import { auth, authorize, optionalAuth } from "../middlewares/authMiddleware.js";
import Car from "../models/carModel.js";
import { ListingReport, ListingReview, reportReasons } from "../models/listingFeedbackModel.js";
import { hasAnyPermission } from "../middlewares/permissionMiddleware.js";
import { createAuditLog, escapeRegex, listPage, pageInfo } from "../utils/helpers.js";
import Notification from "../models/notificationModel.js";
import Logger from "../utils/logger.js";

const router = express.Router();
const text = (value) => typeof value === "string" ? value.trim() : "";

/* ------------------------------ ADMIN ------------------------------ */
const staff = (...rights) => [auth, authorize("admin"), hasAnyPermission(...rights)];
const answer = (work) => async (req, res) => {
  try { await work(req, res); } catch (error) {
    if (error.status) return res.status(error.status).json({ success: false, message: error.message });
    Logger.error("Listing moderation failed", error);
    res.status(500).json({ success: false, message: "The action could not be completed. Please try again." });
  }
};
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const OPEN = ["open", "reviewing"];

/** Reports grouped by vehicle, so ten reports of one advert are one job. */
router.get("/admin/reports", ...staff("viewListings", "approveListings", "viewInquiries"), answer(async (req, res) => {
  const paging = listPage({ limit: 20, ...req.query }, 100);
  const open = { $in: [{ $ifNull: ["$status", "open"] }, OPEN] };
  const rows = await ListingReport.aggregate([
    { $sort: { createdAt: -1 } },
    { $group: { _id: "$listing", total: { $sum: 1 }, open: { $sum: { $cond: [open, 1, 0] } }, latest: { $first: "$createdAt" },
      reasons: { $addToSet: "$reason" }, state: { $first: { $ifNull: ["$status", "open"] } } } },
    { $match: req.query.status === "closed" ? { open: 0 } : { open: { $gt: 0 } } }, { $sort: { open: -1, latest: -1 } },
    { $facet: { rows: [{ $skip: paging.skip }, { $limit: paging.limit }], total: [{ $count: "count" }] } },
  ]);
  const page = rows[0]?.rows || [];
  const [cars, reports] = await Promise.all([
    Car.find({ _id: { $in: page.map(({ _id }) => _id) } }).select("title make model year price images status isApproved postedBy slug").populate("postedBy", "name email").lean(),
    ListingReport.find({ listing: { $in: page.map(({ _id }) => _id) } }).select("listing reporter reason description status history createdAt").populate("reporter", "name email").populate("history.by", "name").sort({ createdAt: -1 }).limit(500).lean(),
  ]);
  const total = rows[0]?.total[0]?.count || 0;
  res.json({ success: true, data: page.map((row) => ({ ...row, listing: cars.find(({ _id }) => String(_id) === String(row._id)) || null,
    reports: reports.filter((report) => String(report.listing) === String(row._id)).map((report) => ({ ...report, status: report.status || "open" })) })), pagination: pageInfo(paging, total) });
}));

/** Decide on every open report of one vehicle at once. */
router.put("/admin/reports/:carId", ...staff("approveListings", "editListings"), answer(async (req, res) => {
  const { action } = req.body || {};
  const note = text(req.body?.note);
  if (!["review", "hide", "resolve", "dismiss"].includes(action)) fail(400, "Choose what to do with this advert.");
  if (action !== "review" && (note.length < 5 || note.length > 300)) fail(400, "Write what you found (5 to 300 characters).");
  const car = mongoose.isObjectIdOrHexString(req.params.carId) && await Car.findById(req.params.carId).select("title make model status isApproved postedBy").lean();
  if (!car) fail(404, "Vehicle listing not found.");
  if (action === "hide" && car.status === "active" && (await findOpenAuctionLots([car._id])).length) fail(409, "This vehicle is in an auction. Withdraw it from the auction first.");
  const status = { review: "reviewing", hide: "resolved", resolve: "resolved", dismiss: "dismissed" }[action];
  const changed = await ListingReport.updateMany({ listing: car._id, status: { $nin: ["resolved", "dismissed"] } },
    { $set: { status }, $push: { history: { status, action, note, by: req.user._id, at: new Date() } } });
  if (!changed.matchedCount) fail(409, "These reports are already closed.");
  if (action === "hide" && car.status === "active") {
    await Car.updateOne({ _id: car._id }, { $set: { isApproved: false, rejectionReason: note, approvedBy: req.user._id, approvedAt: new Date() } });
    for (const key of [`cache:cars:${car._id}`, "cache:cars:list:*"]) await invalidateCache(key).catch(() => {});
    onListingSeoChange(car, { removed: true });
    await Notification.create({ title: "Your advert was hidden", type: "warning", recipient: car.postedBy, actionUrl: "/my-listings",
      message: `SELLO hid your advert "${car.title || `${car.make} ${car.model}`}" after a review. Reason: ${note}` }).catch((error) => Logger.warn("Advert notice failed", error));
  }
  await createAuditLog(req.user, "listing_report_decided", { listing: String(car._id), title: car.title, action, reports: changed.modifiedCount, reason: note, previousApproval: car.isApproved }, null, req);
  res.json({ success: true, message: { review: "Marked as being checked.", hide: "The advert is hidden and the seller was told.", resolve: "Reports closed.", dismiss: "Reports dismissed." }[action] });
}));

router.get("/admin/reviews", ...staff("viewTestimonials", "manageTestimonials", "moderateComments"), answer(async (req, res) => {
  const paging = listPage({ limit: 20, ...req.query }, 100);
  const search = text(req.query.search).slice(0, 100);
  const filter = { ...(req.query.status === "hidden" ? { "hidden.at": { $ne: null } } : {}), ...(search ? { description: new RegExp(escapeRegex(search), "i") } : {}) };
  const [rows, total] = await Promise.all([
    ListingReview.find(filter).populate("author", "name email").populate("listing", "title make model year slug").populate("hidden.by", "name").sort({ createdAt: -1 }).skip(paging.skip).limit(paging.limit).lean(),
    ListingReview.countDocuments(filter),
  ]);
  res.json({ success: true, data: rows, pagination: pageInfo(paging, total) });
}));

router.put("/admin/reviews/:reviewId", ...staff("manageTestimonials", "moderateComments"), answer(async (req, res) => {
  const hide = req.body?.hide === true;
  const reason = text(req.body?.reason);
  if (hide && (reason.length < 5 || reason.length > 300)) fail(400, "Write why this review is hidden (5 to 300 characters).");
  const review = mongoose.isObjectIdOrHexString(req.params.reviewId) && await ListingReview.findByIdAndUpdate(req.params.reviewId,
    hide ? { $set: { hidden: { reason, by: req.user._id, at: new Date() } } } : { $unset: { hidden: 1 } }, { new: true, timestamps: false }).lean();
  if (!review) fail(404, "Review not found.");
  await createAuditLog(req.user, hide ? "review_hidden" : "review_shown", { review: String(review._id), listing: String(review.listing), reason }, null, req);
  res.json({ success: true, message: hide ? "Review hidden." : "Review is visible again." });
}));

router.param("listingId", async (req, res, next, listingId) => {
  try {
    const exists = mongoose.isObjectIdOrHexString(listingId) && await Car.exists({
      _id: listingId, status: { $in: ["active", "sold"] }, isApproved: { $ne: false },
    });
    if (!exists) return res.status(404).json({ message: "Vehicle listing not found." });
    return next();
  } catch (error) {
    return next(error);
  }
});

router.post("/:listingId/reports", optionalAuth, async (req, res) => {
  const { reason, description: raw } = req.body || {};
  const description = text(raw);
  if (!reportReasons.includes(reason) || (raw != null && typeof raw !== "string") || description.length > 1000) {
    return res.status(400).json({ message: "Choose a report reason and keep the optional description under 1,000 characters." });
  }
  try {
    const reporter = req.user?._id;
    const reporterKey = reporter ? `user:${reporter}` :
      `guest:${createHmac("sha256", process.env.JWT_SECRET).update(req.ip || req.socket.remoteAddress || "unknown").digest("hex")}`;
    await ListingReport.updateOne(
      { listing: req.params.listingId, reporterKey },
      { $setOnInsert: { reporter, reason, description } },
      { upsert: true, runValidators: true, timestamps: { updatedAt: false } },
    );
    return res.status(202).json({ message: "Report received. Thank you for letting us know." });
  } catch (error) {
    if (error.code === 11000) return res.status(202).json({ message: "Report received. Thank you for letting us know." });
    Logger.error("Listing report failed", error);
    return res.status(500).json({ message: "Couldn’t submit the report. Please try again." });
  }
});

router.get("/:listingId/reviews", optionalAuth, async (req, res) => {
  const page = Math.max(1, Math.min(10000, Number.parseInt(req.query.page, 10) || 1));
  const filter = { listing: req.params.listingId, "hidden.at": null };
  try {
    const [rows, own] = await Promise.all([
      ListingReview.find(filter).select("author rating description createdAt")
        .populate("author", "name avatar").sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * 10).limit(11).lean(),
      req.user && ListingReview.findOne({ listing: req.params.listingId, author: req.user._id }).select("rating description").lean(),
    ]);
    res.set("Cache-Control", "private, no-store");
    return res.json({
      data: rows.slice(0, 10).map(({ _id, author, rating, description, createdAt }) => ({
        _id, name: author?.name || "SELLO member", avatar: author?.avatar || null,
        rating, description, createdAt,
      })),
      own: own ? { rating: own.rating, description: own.description } : null,
      hasMore: rows.length > 10,
    });
  } catch (error) {
    Logger.error("Listing review lookup failed", error);
    return res.status(500).json({ message: "Couldn’t load reviews. Please try again." });
  }
});

router.put("/:listingId/reviews/me", auth, async (req, res) => {
  const { rating } = req.body || {};
  const description = text(req.body?.description);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5 || description.length < 10 || description.length > 2000) {
    return res.status(400).json({ message: "Choose 1–5 stars and write 10–2,000 characters." });
  }
  try {
    const filter = { listing: req.params.listingId, author: req.user._id };
    const update = { $set: { rating, description } };
    try {
      await ListingReview.updateOne(filter, update, { upsert: true, runValidators: true });
    } catch (error) {
      if (error.code !== 11000) throw error;
      await ListingReview.updateOne(filter, update, { runValidators: true });
    }
    return res.json({ message: "Review saved." });
  } catch (error) {
    Logger.error("Listing review save failed", error);
    return res.status(500).json({ message: "Couldn’t save your review. Please try again." });
  }
});

export default router;
