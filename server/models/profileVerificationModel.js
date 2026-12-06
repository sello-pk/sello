import mongoose from "mongoose";

export const verificationStatuses = ["not_requested", "pending", "approved", "rejected", "suspended", "revoked"];

const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
  status: { type: String, enum: verificationStatuses, required: true },
  documentType: { type: String, enum: ["cnic", "driving_licence"], required: true },
  reason: String,
  submittedAt: Date,
  history: [{
    status: { type: String, enum: verificationStatuses },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    reason: String,
    document: { type: mongoose.Schema.Types.ObjectId, ref: "ProfileVerificationDocument" },
    documentType: { type: String, enum: ["cnic", "driving_licence"] },
    at: Date,
  }],
}, { timestamps: true });
schema.index({ status: 1, updatedAt: -1 });

const documentSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, required: true },
  contentType: { type: String, enum: ["image/png", "image/jpeg"], required: true },
  bytes: { type: Buffer, required: true, select: false },
}, { timestamps: true });

export const ProfileVerificationDocument = mongoose.model("ProfileVerificationDocument", documentSchema);
export default mongoose.model("ProfileVerification", schema);
