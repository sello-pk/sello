import express from "express";
import rateLimit from "express-rate-limit";
import multer from "multer";
import mongoose from "mongoose";
import User from "../models/userModel.js";
import ProfileVerification, { ProfileVerificationDocument, verificationStatuses } from "../models/profileVerificationModel.js";
import { auth, authorize } from "../middlewares/authMiddleware.js";
import { hasPermission } from "../middlewares/permissionMiddleware.js";
import { invalidateCache } from "../middlewares/cacheMiddleware.js";
import { canReviewProfileVerification, getIdentityImageType } from "../services/profileVerificationRules.js";

const router = express.Router();
const upload = multer({ limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 1 } }).single("document");
const reviewAccess = [auth, authorize("admin"), hasPermission("manageUsers")];
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const send = (res, data, status = 200) => res.status(status).json({ success: true, data });
const handle = (callback) => (req, res, next) => {
  res.set("Cache-Control", "no-store");
  return Promise.resolve(callback(req, res)).catch(next);
};
const individualsOnly = (req, res, next) => req.user.role === "individual"
  ? next() : fail(res, 403, "Profile verification is available to individual accounts.");
const ownerView = (record) => record
  ? { status: record.status, documentType: record.documentType, reason: record.reason, submittedAt: record.submittedAt }
  : { status: "not_requested" };

router.get("/profile-verification", auth, individualsOnly, handle(async (req, res) => {
  send(res, ownerView(await ProfileVerification.findOne({ user: req.user._id }).select("status documentType reason submittedAt").lean()));
}));

router.post("/profile-verification", auth, individualsOnly, rateLimit({ windowMs: 60_000, limit: 6 }), (req, res, next) => {
  upload(req, res, (error) => error ? fail(res, 400, "Upload one JPG or PNG image up to 5 MB.") : next());
}, handle(async (req, res) => {
  const { documentType } = req.body;
  const contentType = getIdentityImageType(req.file?.buffer);
  if (!["cnic", "driving_licence"].includes(documentType) || !contentType || req.file.mimetype !== contentType) {
    return fail(res, 400, "Choose CNIC or Driving Licence and upload one valid JPG or PNG image.");
  }
  await Promise.all([ProfileVerification.init(), ProfileVerificationDocument.init()]);
  const user = req.user._id;
  let updated;
  try {
    await mongoose.connection.transaction(async (session) => {
      const record = await ProfileVerification.findOne({ user }).session(session);
      if (record && record.status !== "rejected") {
        updated = null;
        return;
      }
      const [document] = await ProfileVerificationDocument.create([{ user, contentType, bytes: req.file.buffer }], { session });
      const at = new Date();
      const request = record || new ProfileVerification({ user });
      request.set({ status: "pending", documentType, submittedAt: at, reason: undefined });
      request.history.push({ status: "pending", actor: user, document: document._id, documentType, at });
      updated = await request.save({ session });
    });
  } catch (error) {
    if (error.code !== 11000) throw error;
  }
  return updated ? send(res, ownerView(updated), 201) : fail(res, 409, "A verification request already exists or cannot be resubmitted.");
}));

router.get("/admin/profile-verifications", ...reviewAccess, handle(async (req, res) => {
  const query = {};
  const { status, search } = req.query;
  if (verificationStatuses.includes(status)) query.status = status;
  if (typeof search === "string" && search.trim()) {
    const term = search.trim().slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(term, "i");
    query.user = { $in: await User.find({ role: "individual", $or: [{ name: regex }, { email: regex }] }).distinct("_id") };
  }
  const page = Math.max(1, Math.min(10000, parseInt(req.query.page, 10) || 1));
  const [records, total] = await Promise.all([
    ProfileVerification.find(query).populate("user", "name email role").sort({ updatedAt: -1 }).skip((page - 1) * 25).limit(25).lean(),
    ProfileVerification.countDocuments(query),
  ]);
  send(res, { records, total });
}));

router.get("/admin/profile-verifications/:id/documents/:document", ...reviewAccess, handle(async (req, res) => {
  const { id, document } = req.params;
  if (![id, document].every(mongoose.isObjectIdOrHexString)) return fail(res, 400, "Invalid document.");
  const record = await ProfileVerification.findOne({ _id: id, "history.document": document }).select("user").lean();
  const file = record && await ProfileVerificationDocument.findOne({ _id: document, user: record.user }).select("+bytes");
  if (!file) return fail(res, 404, "Document unavailable.");
  res.set("X-Content-Type-Options", "nosniff");
  res.attachment(file.contentType === "image/png" ? "identity-document.png" : "identity-document.jpg").send(file.bytes);
}));

router.patch("/admin/profile-verifications/:id", ...reviewAccess, handle(async (req, res) => {
  const { id } = req.params;
  const { status, expectedStatus, reason } = req.body ?? {};
  if (!mongoose.isObjectIdOrHexString(id) || !canReviewProfileVerification(expectedStatus, status) ||
      typeof reason !== "string" || !reason.trim() || reason.length > 500) return fail(res, 400, "Choose a valid decision and provide a reason.");
  const updated = await mongoose.connection.transaction(async (session) => {
    const record = await ProfileVerification.findOne({ _id: id, status: expectedStatus }).session(session);
    if (!record) return null;
    const member = await User.updateOne({ _id: record.user, role: "individual" }, {
      $set: { profileIdentityVerified: status === "approved" },
    }, { session });
    if (!member.matchedCount) return null;
    const at = new Date();
    record.set({ status, reason: reason.trim() });
    record.history.push({ status, reason: reason.trim(), actor: req.user._id, at });
    return record.save({ session });
  });
  if (!updated) return fail(res, 409, "Request changed or the account is no longer eligible.");
  await invalidateCache("cache:cars:*");
  return send(res, ownerView(updated));
}));

export default router;
