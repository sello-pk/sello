import mongoose from "mongoose";

const { ObjectId } = mongoose.Schema.Types;
const integer = (min, max, defaultValue) => ({
  type: Number, min, max, default: defaultValue, required: true, validate: Number.isSafeInteger,
});

const planSchema = new mongoose.Schema({
  name: { type: String, trim: true, required: true, maxlength: 100 },
  period: { type: String, enum: ["monthly", "yearly"], required: true },
  pricePaisas: integer(1, 100000000),
  discountPaisas: integer(0, 99999999, 0),
  durationDays: integer(1, 730),
  graceDays: integer(0, 90, 0),
  benefits: [{ type: String, trim: true, maxlength: 200 }],
  active: { type: Boolean, default: false },
  archivedAt: Date,
}, { timestamps: true, optimisticConcurrency: true });
planSchema.pre("validate", function () {
  if (this.discountPaisas >= this.pricePaisas) this.invalidate("discountPaisas", "Discount must be smaller than the price.");
});

const membershipSchema = new mongoose.Schema({
  owner: { type: ObjectId, ref: "User", required: true, unique: true },
  kind: { type: String, enum: ["dealer", "garage"], required: true, immutable: true },
  // A professional inspector uses the garage workflow under its own label.
  providerType: { type: String, enum: ["professional"] },
  name: { type: String, trim: true, required: true, maxlength: 120 },
  garageMedia: {
    logo: String,
    photos: [String],
  },
  profile: {
    description: { type: String, maxlength: 1500 },
    city: { type: String, maxlength: 100 },
    address: { type: String, maxlength: 250 },
    contact: { type: String, maxlength: 40 },
    services: [{ type: String, maxlength: 100 }],
    // Stated by the business. SELLO marks the qualifications as checked only through qualificationsVerified.
    yearsExperience: { type: Number, min: 0, max: 70 },
    qualifications: { type: [{ type: String, maxlength: 200 }], default: undefined },
    inspectionEquipment: { type: [{ type: String, maxlength: 200 }], default: undefined },
    inspectionStaff: { type: Number, min: 0, max: 200 },
    inspectionBays: { type: Number, min: 0, max: 200 },
  },
  qualificationsVerified: { at: Date, by: { type: ObjectId, ref: "User" } },
  verification: { type: String, enum: ["pending", "approved", "rejected", "suspended", "revoked"], default: "pending" },
  inspectionApplication: {
    path: { type: String, enum: ["secp", "fbr", "unregistered"] },
    representative: String,
    submittedAt: Date,
    requestedDocuments: String,
    documentKinds: { type: [String], default: undefined },
    evidence: { type: [{
      kind: String,
      contentType: String,
      bytes: Buffer,
    }], select: false, default: undefined },
    /** Optional last day of each document, and the last reminder sent to Admin for that day (30, 7 or 0 days before). It never stops bookings. */
    expiry: { type: [{ _id: false, kind: String, expiresOn: Date, remindedFor: Date, remindedStage: Number }], default: undefined },
  },
  membership: { type: String, enum: ["enabled", "suspended", "cancelled"], default: "enabled" },
  requiresActivationApproval: { type: Boolean, default: false },
  startsAt: Date,
  expiresAt: Date,
  expiryRecordedFor: Date,
  graceUntil: Date,
  // A term without an end date keeps a far expiresAt, so every existing date check still works.
  noExpiry: { type: Boolean, default: false },
  migratedAt: Date,
  auctionPartner: {
    approved: { type: Boolean, default: false },
    decidedAt: Date,
    decidedBy: { type: ObjectId, ref: "User" },
  },
  renewalNoticeFor: Date,
  expiryNoticeFor: Date,
  planSnapshot: mongoose.Schema.Types.Mixed,
  disabledTools: [{ type: String, enum: ["overview", "resale", "pricing", "customers"] }],
  complimentaryGrant: {
    grantedAt: Date,
    grantedBy: { type: ObjectId, ref: "User" },
    expiresAt: Date,
    plan: { type: ObjectId, ref: "BusinessMembershipPlan" },
    reason: String,
  },
  history: [{
    action: String,
    actor: { type: ObjectId, ref: "User" },
    reason: String,
    at: Date,
  }],
}, { timestamps: true, optimisticConcurrency: true });
membershipSchema.index({ membership: 1, verification: 1, expiresAt: 1 });

export const BusinessMembershipPlan = mongoose.model("BusinessMembershipPlan", planSchema);
export const BusinessMembership = mongoose.model("BusinessMembership", membershipSchema);
export const BusinessCustomer = mongoose.model("BusinessCustomer", new mongoose.Schema({
  business: { type: ObjectId, ref: "BusinessMembership", required: true, index: true },
  name: { type: String, trim: true, required: true, maxlength: 120 },
  contact: { type: String, trim: true, maxlength: 120 },
  vehicle: { type: String, trim: true, maxlength: 150 },
  notes: [{ text: { type: String, required: true, maxlength: 1000 }, at: Date }],
}, { timestamps: true, optimisticConcurrency: true }));
/** A new copy of a document from an approved business. The approved one stays in use until Admin accepts the new one. */
const renewalSchema = new mongoose.Schema({
  business: { type: ObjectId, ref: "BusinessMembership", required: true, index: true },
  owner: { type: ObjectId, ref: "User", required: true },
  kind: { type: String, enum: ["proof", "video", "support"], required: true },
  contentType: String,
  bytes: { type: Buffer, select: false },
  expiresOn: Date,
  status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending" },
  reason: { type: String, maxlength: 500 },
  reviewedAt: Date,
  reviewedBy: { type: ObjectId, ref: "User" },
  /** The document that was replaced. It is kept as a record. */
  replaced: { type: { contentType: String, bytes: Buffer, expiresOn: Date }, select: false, default: undefined },
}, { timestamps: true });
renewalSchema.index({ business: 1, kind: 1 }, { unique: true, partialFilterExpression: { status: "pending" } });
export const BusinessDocumentRenewal = mongoose.model("BusinessDocumentRenewal", renewalSchema);
