import mongoose from "mongoose";

const { ObjectId } = mongoose.Schema.Types;
export const FEE_ACCOUNT_TYPES = ["normal_user", "dealer"];
export const FEE_CHANNELS = ["marketplace", "auction"];
const wholePkr = { type: Number, min: 0, validate: (value) => value == null || Number.isSafeInteger(value) };

/** One record per account type, so changing Normal User fees can never change Dealer fees. No rate is preset. */
const saleFeeSettingSchema = new mongoose.Schema({
  accountType: { type: String, enum: FEE_ACCOUNT_TYPES, required: true, unique: true },
  rules: [{
    _id: false,
    channel: { type: String, enum: FEE_CHANNELS, required: true },
    enabled: { type: Boolean, default: false },
    model: { type: String, enum: ["percent", "fixed"] },
    percent: { type: Number, min: 0, max: 100 },
    fixedPkr: wholePkr,
    approvalReference: { type: String, trim: true, maxlength: 200 },
    effectiveFrom: Date,
    updatedAt: Date,
  }],
  history: [{
    _id: false, at: Date, by: { type: ObjectId, ref: "User" }, channel: String, enabled: Boolean, model: String,
    percent: Number, fixedPkr: Number, approvalReference: String, effectiveFrom: Date,
  }],
}, { timestamps: true, optimisticConcurrency: true });

/** The ledger. It records what an account owes; it never takes money from a wallet. */
const saleFeeSchema = new mongoose.Schema({
  accountType: { type: String, enum: FEE_ACCOUNT_TYPES, required: true },
  channel: { type: String, enum: FEE_CHANNELS, required: true },
  account: { type: ObjectId, ref: "User", required: true, index: true },
  car: { type: ObjectId, ref: "Car", required: true },
  auctionCar: { type: ObjectId, ref: "AuctionCar" },
  escrow: { type: ObjectId, ref: "Escrow" },
  vehicle: { type: String, default: "" },
  model: { type: String, enum: ["percent", "fixed"], required: true },
  percent: Number,
  fixedPkr: wholePkr,
  saleAmount: wholePkr,
  amount: wholePkr,
  status: { type: String, enum: ["pending", "payable", "paid", "waived", "reversed"], required: true },
  paymentReference: { type: String, default: "" },
  /** One active charge per sale. Cleared on reversal, so a later real sale can be recorded. */
  saleKey: String,
  history: [{ _id: false, status: String, at: Date, by: { type: ObjectId, ref: "User" }, amount: Number, saleAmount: Number, note: String }],
}, { timestamps: true });
saleFeeSchema.index({ saleKey: 1 }, { unique: true, partialFilterExpression: { saleKey: { $type: "string" } } });
saleFeeSchema.index({ accountType: 1, status: 1, createdAt: -1 });

export const SaleFeeSetting = mongoose.model("SaleFeeSetting", saleFeeSettingSchema);
export const SaleFee = mongoose.model("SaleFee", saleFeeSchema);
