import mongoose from "mongoose";

const { ObjectId, Mixed } = mongoose.Schema.Types;
const pkr = { type: Number, min: 0, validate: (value) => value == null || Number.isSafeInteger(value) };
const history = [{ _id: false, status: String, at: Date, by: { type: ObjectId, ref: "User" }, note: String }];

/** One record. Only the Super Admin can change it, through services/auctionFinance.js. Every rule starts off. */
const settingSchema = new mongoose.Schema({
  key: { type: String, default: "auction", unique: true },
  version: { type: Number, default: 1 },
  deposit: { type: Mixed, default: () => ({ enabled: false }) },
  penalty: { type: Mixed, default: () => ({ enabled: false }) },
  buyerFee: { type: Mixed, default: () => ({ enabled: false }) },
  deductions: { type: Mixed, default: () => ({}) },
  extension: { type: Mixed, default: () => ({ enabled: false }) },
}, { timestamps: true, minimize: false, optimisticConcurrency: true });

/** Who changed what, when and why. Records are only ever added. */
const changeSchema = new mongoose.Schema({
  section: { type: String, required: true },
  by: { type: ObjectId, ref: "User", required: true },
  before: Mixed,
  after: Mixed,
  reason: { type: String, required: true },
}, { timestamps: { createdAt: "at", updatedAt: false }, minimize: false });
changeSchema.index({ at: -1 });

/** One bidder in one auction vehicle: the terms this person accepted and the deposit held for it. */
const participationSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: "User", required: true },
  auction: { type: ObjectId, ref: "Auction", required: true },
  auctionCar: { type: ObjectId, ref: "AuctionCar", required: true, index: true },
  terms: { type: Mixed, required: true },
  acceptedAt: { type: Date, required: true },
  deposit: { ...pkr, default: 0 },
  depositStatus: { type: String, enum: ["none", "held", "returned", "used", "review"], default: "none" },
  depositSettledAt: Date,
}, { timestamps: true });
participationSchema.index({ user: 1, auctionCar: 1 }, { unique: true });

/** The successful buyer's fee. Never part of the seller's money, the deposit or a penalty. */
const buyerFeeSchema = new mongoose.Schema({
  escrow: { type: ObjectId, ref: "Escrow", required: true, unique: true },
  auctionCar: { type: ObjectId, ref: "AuctionCar", required: true },
  account: { type: ObjectId, ref: "User", index: true },
  floorBuyer: { name: String, phone: String },
  amount: { ...pkr, required: true },
  status: { type: String, enum: ["payable", "paid", "cancelled", "refunded"], default: "payable", index: true },
  dueAt: Date,
  paidAt: Date,
  method: { type: String, enum: ["wallet", "outside"] },
  reference: { type: String, default: "" },
  history,
}, { timestamps: true });

/** What happened to the deposit of a winner who did not pay. One record per unpaid win. */
const penaltySchema = new mongoose.Schema({
  escrow: { type: ObjectId, ref: "Escrow", required: true, unique: true },
  auctionCar: { type: ObjectId, ref: "AuctionCar", required: true },
  account: { type: ObjectId, ref: "User", required: true, index: true },
  dealer: { type: ObjectId, ref: "User", index: true },
  rule: { type: Mixed, required: true },
  winningBid: pkr, deposit: pkr, amount: pkr, deducted: pkr, outstanding: pkr,
  remaining: pkr, remainingReturned: { type: Boolean, default: false },
  selloShare: pkr, dealerShare: pkr,
  status: { type: String, enum: ["applied", "review", "closed", "reversed"], required: true, index: true },
  history,
}, { timestamps: true });

/** Stops one account from bidding. Kept after it ends, with both reasons. */
const blockSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: "User", required: true, index: true },
  kind: { type: String, enum: ["temporary", "permanent"], required: true },
  until: Date,
  reason: { type: String, required: true },
  by: { type: ObjectId, ref: "User", required: true },
  liftedAt: Date, liftedBy: { type: ObjectId, ref: "User" }, liftReason: String,
}, { timestamps: true });

export const AuctionFinanceSetting = mongoose.model("AuctionFinanceSetting", settingSchema);
export const AuctionFinanceChange = mongoose.model("AuctionFinanceChange", changeSchema);
export const AuctionParticipation = mongoose.model("AuctionParticipation", participationSchema);
export const AuctionBuyerFee = mongoose.model("AuctionBuyerFee", buyerFeeSchema);
export const AuctionPenalty = mongoose.model("AuctionPenalty", penaltySchema);
export const AuctionBlock = mongoose.model("AuctionBlock", blockSchema);
