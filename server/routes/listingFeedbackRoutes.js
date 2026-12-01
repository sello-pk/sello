import express from "express";
import { createHmac } from "node:crypto";
import mongoose from "mongoose";
import { auth, optionalAuth } from "../middlewares/authMiddleware.js";
import Car from "../models/carModel.js";
import { ListingReport, ListingReview, reportReasons } from "../models/listingFeedbackModel.js";
import Logger from "../utils/logger.js";

const router = express.Router();
const text = (value) => typeof value === "string" ? value.trim() : "";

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
  const filter = { listing: req.params.listingId };
  try {
    const [rows, own] = await Promise.all([
      ListingReview.find(filter).select("author rating description createdAt")
        .populate("author", "name avatar").sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * 10).limit(11).lean(),
      req.user && ListingReview.findOne({ ...filter, author: req.user._id }).select("rating description").lean(),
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
