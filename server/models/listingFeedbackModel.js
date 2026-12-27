import mongoose from "mongoose";

const { ObjectId } = mongoose.Schema.Types;
export const reportReasons = [
  "incorrect", "misleading", "fraud", "duplicate", "unavailable", "inappropriate", "other",
];

const reportSchema = new mongoose.Schema({
  listing: { type: ObjectId, ref: "Car", required: true },
  reporter: { type: ObjectId, ref: "User" },
  reporterKey: { type: String, required: true, select: false },
  reason: { type: String, enum: reportReasons, required: true },
  description: { type: String, maxlength: 1000 },
  // Reports from before December 2026 have no status and count as open.
  status: { type: String, enum: ["open", "reviewing", "resolved", "dismissed"], default: "open" },
  history: [{ _id: false, status: String, action: String, note: { type: String, maxlength: 300 }, by: { type: ObjectId, ref: "User" }, at: Date }],
}, { timestamps: true });
reportSchema.index({ status: 1, createdAt: -1 });
reportSchema.index({ listing: 1, reporterKey: 1 }, { unique: true });

const reviewSchema = new mongoose.Schema({
  listing: { type: ObjectId, ref: "Car", required: true },
  author: { type: ObjectId, ref: "User", required: true },
  rating: { type: Number, min: 1, max: 5, required: true },
  description: { type: String, minlength: 10, maxlength: 2000, required: true },
  // A hidden review stays on record with the reason. The public pages leave it out.
  hidden: { type: new mongoose.Schema({ reason: String, by: { type: ObjectId, ref: "User" }, at: Date }, { _id: false }), default: undefined },
}, { timestamps: true });
reviewSchema.index({ listing: 1, author: 1 }, { unique: true });
reviewSchema.index({ listing: 1, createdAt: -1, _id: -1 });

export const ListingReport = mongoose.model("ListingReport", reportSchema);
export const ListingReview = mongoose.model("ListingReview", reviewSchema);
