import mongoose from "mongoose";

const { ObjectId } = mongoose.Schema.Types;
const integer = (min, max, defaultValue) => ({
  type: Number, min, max, validate: Number.isSafeInteger, default: defaultValue, required: true,
});
const hours = new mongoose.Schema({
  weekday: integer(0, 6), opens: integer(0, 1439), closes: integer(1, 1440),
}, { _id: false });
const service = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  description: { type: String, trim: true, maxlength: 500 },
  pricePaisas: integer(0, 100000000),
  durationMinutes: integer(15, 480),
  modes: [{ type: String, enum: ["onsite", "mobile"] }],
  active: { type: Boolean, default: true },
});

const providerSchema = new mongoose.Schema({
  owner: { type: ObjectId, ref: "User" },
  kind: { type: String, enum: ["dealer", "garage", "okara_office"], required: true },
  status: { type: String, enum: ["pending", "approved", "suspended", "revoked"], default: "pending" },
  statusReason: { type: String, trim: true, maxlength: 500 },
  // Absent on older providers: readiness is derived from their existing setup.
  setupComplete: { type: Boolean, default: undefined },
  autoProvisioned: { type: Boolean, default: false },
  autoProvisionedAt: Date,
  name: { type: String, required: true, trim: true, maxlength: 120 },
  city: { type: String, required: true, trim: true, maxlength: 100 },
  address: { type: String, required: true, trim: true, maxlength: 250 },
  latitude: { type: Number, min: -90, max: 90 },
  longitude: { type: Number, min: -180, max: 180 },
  mobileRadiusKm: { type: Number, min: 1, max: 100, validate: Number.isFinite },
  capacity: integer(1, 20, 1),
  slotMinutes: integer(5, 120, 15),
  bufferMinutes: integer(0, 120, 15),
  holdMinutes: integer(5, 60, 15),
  cancellationHours: integer(0, 168, 24),
  commissionBasisPoints: integer(0, 10000, 0),
  commissionFixedPaisas: { type: Number, min: 0, max: 100000000, validate: Number.isSafeInteger },
  taxBasisPoints: integer(0, 10000, 0),
  scheduleVersion: { type: Number, default: 0 },
  hours: [hours],
  blockedDates: [String],
  reportTemplate: {
    instructions: { type: String, trim: true, maxlength: 1500 },
    requirePhotos: { type: Boolean, default: false },
  },
  services: [service],
}, { timestamps: true, optimisticConcurrency: true });
providerSchema.index({ status: 1, city: 1 });

const bookingSchema = new mongoose.Schema({
  provider: { type: ObjectId, ref: "InspectionProvider", required: true },
  customer: { type: ObjectId, ref: "User", required: true },
  service: { type: ObjectId, required: true },
  serviceName: String,
  mode: { type: String, enum: ["onsite", "mobile"], required: true },
  vehicle: {
    listing: { type: ObjectId, ref: "Car" },
    make: String, model: String, variant: String, year: Number, mileage: Number, registration: String, vin: String,
  },
  visitAddress: String,
  visitCoordinates: { latitude: Number, longitude: Number },
  providerAddress: String,
  contact: { name: String, phone: String },
  notes: String,
  providerDecision: {
    status: { type: String, enum: ["pending", "accepted", "rejected"] },
    reason: String,
    at: Date,
  },
  rescheduleProposal: { startsAt: Date, reason: String, requestedAt: Date },
  startsAt: { type: Date, required: true },
  endsAt: { type: Date, required: true },
  occupiedUntil: { type: Date, required: true },
  holdUntil: Date,
  cancellationHours: Number,
  status: { type: String, enum: ["held", "expired", "confirmed", "in_progress", "completed", "cancelled", "needs_reschedule"], required: true },
  totalPaisas: Number,
  commissionPaisas: Number,
  taxPaisas: Number,
  providerPayablePaisas: Number,
  walletCredit: {
    owner: { type: ObjectId, ref: "User" },
    creditedAt: Date,
    reversedAt: Date,
  },
  settlement: {
    reference: String,
    amountPaisas: Number,
    recordedAt: Date,
    recordedBy: { type: ObjectId, ref: "User" },
  },
  order: { type: ObjectId, ref: "PaymentOrder" },
  cancellation: {
    at: Date,
    refundRequired: Boolean,
  },
  reportDraft: { type: mongoose.Schema.Types.Mixed, select: false },
  report: {
    template: { instructions: String, requirePhotos: Boolean },
    inspector: String,
    providerName: String,
    completedAt: Date,
    mechanical: String,
    body: String,
    tyres: String,
    electrical: String,
    interior: String,
    remarks: String,
    overall: String,
    photos: [{ type: ObjectId, ref: "InspectionReportPhoto" }],
    documentation: {
      biometricVerification: Boolean,
      smartCardAvailable: Boolean,
      tokenTaxPaid: Boolean,
    },
  },
  reportShare: {
    includeIdentifiers: { type: Boolean, default: false },
    token: { type: String, trim: true },
    createdAt: Date,
    expiresAt: Date,
    revokedAt: Date,
    createdBy: { type: ObjectId, ref: "User" },
  },
  idempotencyKey: { type: String, required: true },
}, { timestamps: true });
bookingSchema.index({ customer: 1, idempotencyKey: 1 }, { unique: true });
bookingSchema.index({ "settlement.reference": 1 }, { unique: true, sparse: true });
bookingSchema.index({ "reportShare.token": 1 }, { unique: true, sparse: true });
bookingSchema.index({ provider: 1, startsAt: 1, occupiedUntil: 1, status: 1 });

export const InspectionProvider = mongoose.model("InspectionProvider", providerSchema);
export const MarketplaceInspectionBooking = mongoose.model("MarketplaceInspectionBooking", bookingSchema);
export const InspectionReportPhoto = mongoose.model("InspectionReportPhoto", new mongoose.Schema({
  booking: { type: ObjectId, required: true, index: true },
  contentType: { type: String, enum: ["image/png", "image/jpeg"], required: true },
  bytes: { type: Buffer, required: true, select: false },
}, { timestamps: true }));
