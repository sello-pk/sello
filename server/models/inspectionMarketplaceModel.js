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
  category: { type: String, trim: true, maxlength: 64 },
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
  mobileRadiusKm: { type: Number, min: 1, max: 100, validate: (value) => value == null || Number.isFinite(value) },
  capacity: integer(1, 20, 1),
  slotMinutes: integer(5, 120, 15),
  bufferMinutes: integer(0, 120, 15),
  holdMinutes: integer(5, 60, 15),
  cancellationHours: integer(0, 168, 24),
  // Absent on older providers: see inspectionCommission.
  commissionMode: { type: String, enum: ["default", "percent", "fixed"] },
  commissionBasisPoints: integer(0, 10000, 0),
  commissionFixedPaisas: { type: Number, min: 0, max: 100000000, validate: (value) => value == null || Number.isSafeInteger(value) },
  taxBasisPoints: integer(0, 10000, 0),
  scheduleVersion: { type: Number, default: 0 },
  vehicleCategories: { type: [String], default: undefined },
  /** Categories that Admin allows for this provider. Absent on providers saved before this rule: they keep what they had. */
  approvedCategories: { type: [String], default: undefined },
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
  /** "booking" came through SELLO. "direct" was made by the dealer for a vehicle at the garage and is never a SELLO booking. */
  source: { type: String, enum: ["booking", "direct"], default: "booking" },
  customer: { type: ObjectId, ref: "User", required() { return this.source !== "direct"; } },
  /** Only for a direct inspection: the person written down by the dealer, who may have no SELLO account. */
  directCustomer: { name: String, phone: String, email: String },
  service: { type: ObjectId, required() { return this.source !== "direct"; } },
  serviceName: String,
  mode: { type: String, enum: ["onsite", "mobile"], required: true },
  vehicle: {
    category: String,
    listing: { type: ObjectId, ref: "Car" },
    /** Set when a buyer books an inspection of a vehicle in an auction. */
    auctionCar: { type: ObjectId, ref: "AuctionCar" },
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
  listPaisas: Number,
  pricePaisas: Number,
  serviceChargePaisas: Number,
  offerName: String,
  commissionRate: {
    type: { type: String, enum: ["percent", "fixed"] },
    basisPoints: Number,
    amountPaisas: Number,
  },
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
    by: { type: String, enum: ["customer", "provider", "admin", "no_show"] },
    reason: { type: String, maxlength: 500 },
    choice: { type: String, enum: ["refund", "rebook"] },
    chosenAt: Date,
    replacement: { type: ObjectId, ref: "MarketplaceInspectionBooking" },
  },
  replaces: { type: ObjectId, ref: "MarketplaceInspectionBooking" },
  complaints: [{
    message: { type: String, required: true, maxlength: 1000 },
    at: Date,
    response: { type: String, maxlength: 1000 },
    resolvedAt: Date,
    resolvedBy: { type: ObjectId, ref: "User" },
  }],
  checklist: { type: [String], default: undefined },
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
    ratings: Object.fromEntries(["mechanical", "body", "tyres", "electrical", "interior"]
      .map((section) => [section, { type: String, enum: ["good", "fair", "poor"] }])),
    overall: String,
    checklist: { type: [{ _id: false, item: String, result: { type: String, enum: ["ok", "attention", "not_checked"] } }], default: undefined },
    photos: [{ type: ObjectId, ref: "InspectionReportPhoto" }],
    /** Reports from form version 2 onwards. Older reports keep the fields above. */
    version: Number,
    registrationCity: String,
    inspectionDate: String,
    conditions: { type: [{ _id: false, part: String, condition: { type: String, enum: ["excellent", "good", "fair", "needs_repair", "not_checked"] }, note: String }], default: undefined },
    panels: { type: [{ _id: false, panel: String, state: { type: String, enum: ["original", "repainted", "damaged", "not_checked"] } }], default: undefined },
    papers: { type: new mongoose.Schema(Object.fromEntries(["originalPapers", "smartCard", "biometric", "tokenTax"].map((key) => [key, { type: String, enum: ["yes", "no", "not_checked"] }])), { _id: false }), default: undefined },
    accident: { type: String, enum: ["none", "minor", "major", "not_checked"] },
    /** What the inspector wrote for each of the four condition sections. */
    findings: { type: new mongoose.Schema(Object.fromEntries(["engine", "body", "suspension", "electrical"].map((key) => [key, String])), { _id: false }), default: undefined },
    /** The drawn signature, kept with the report photos. */
    signature: { type: ObjectId, ref: "InspectionReportPhoto" },
    overallCondition: { type: String, enum: ["excellent", "good", "fair", "needs_repair"] },
    provider: { name: String, address: String, city: String, phone: String, logo: String },
    documentation: {
      biometricVerification: Boolean,
      smartCardAvailable: Boolean,
      tokenTaxPaid: Boolean,
    },
  },
  reportShare: {
    includeIdentifiers: { type: Boolean, default: false },
    includePhotos: { type: Boolean, default: false },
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
bookingSchema.index({ status: 1, "cancellation.choice": 1 });
bookingSchema.index({ provider: 1, source: 1, createdAt: -1 });
bookingSchema.index({ provider: 1, startsAt: 1, occupiedUntil: 1, status: 1 });

export const InspectionProvider = mongoose.model("InspectionProvider", providerSchema);
export const MarketplaceInspectionBooking = mongoose.model("MarketplaceInspectionBooking", bookingSchema);
export const InspectionReportPhoto = mongoose.model("InspectionReportPhoto", new mongoose.Schema({
  booking: { type: ObjectId, required: true, index: true },
  contentType: { type: String, enum: ["image/png", "image/jpeg"], required: true },
  bytes: { type: Buffer, required: true, select: false },
}, { timestamps: true }));
