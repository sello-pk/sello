import mongoose from "mongoose";

// ─── Wallet (one per user) ──────────────────────────────────────────────────
const walletSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
      index: true,
    },
    balance: { type: Number, default: 0, min: 0 },
    inspectionBalancePaisas: { type: Number, default: 0, validate: Number.isSafeInteger },
    totalDeposited: { type: Number, default: 0 },
    totalWithdrawn: { type: Number, default: 0 },
    totalBidHeld: { type: Number, default: 0 },
    /** Security deposits held for auctions. This money has already left the balance. */
    totalDepositHeld: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
    lastTransactionAt: { type: Date, default: null },
  },
  { timestamps: true }
);

// ─── Deposit ────────────────────────────────────────────────────────────────
const depositSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    amount: { type: Number, required: true, min: 1 },
    method: {
      type: String,
      enum: ["jazzcash", "easypaisa", "bank_transfer", "safepay", "stripe", "cash_office", "other"],
      required: true,
    },
    transactionId: { type: String, default: "" },
    receiptUrl: { type: String, default: "" },
    status: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
      index: true,
    },
    /** The first of two staff members who confirmed the payment. No money moves before the second one. */
    firstApproval: { by: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, name: String, at: Date },
    processedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    processedAt: { type: Date, default: null },
    rejectionReason: { type: String, default: "" },
    notes: { type: String, default: "" },
  },
  { timestamps: true }
);

depositSchema.index({ user: 1, status: 1 });
depositSchema.index({ status: 1, createdAt: -1 });

// ─── Wallet adjustment (a manual change by staff) ───────────────────────────
const staffStampFields = { by: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, name: String, role: String, at: Date };
const walletAdjustmentSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    type: { type: String, enum: ["credit", "debit"], required: true },
    amount: { type: Number, required: true, min: 1 },
    reason: { type: String, required: true, trim: true, minlength: 10, maxlength: 300 },
    status: { type: String, enum: ["pending", "applied", "rejected"], default: "pending", index: true },
    requested: staffStampFields,
    decided: { ...staffStampFields, note: { type: String, default: "" } },
  },
  { timestamps: true }
);

// ─── Refund Request ─────────────────────────────────────────────────────────
const refundRequestSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    amount: { type: Number, required: true, min: 1 },
    reason: { type: String, required: true },
    type: {
      type: String,
      enum: ["no_bids", "lost_all", "declined_car", "partial", "withdrawal", "other"],
      required: true,
    },
    status: {
      type: String,
      enum: ["pending", "approved", "rejected", "processed"],
      default: "pending",
      index: true,
    },
    platformFee: { type: Number, default: 0 },
    platformFeePercent: { type: Number, default: 0 },
    netRefund: { type: Number, default: 0 },
    processedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    processedAt: { type: Date, default: null },
    adminNotes: { type: String, default: "" },
    paymentMethod: { type: String, default: "" },
    paymentReference: { type: String, default: "" },
    /** Set when the bank or payment company is late, so the customer sees the real status. */
    delayedAt: { type: Date, default: null },
    delayNote: { type: String, default: "" },
    /** Attempts to pay that could not be completed, and every step taken. */
    failedAttempts: { type: Number, default: 0 },
    lastFailure: { type: String, default: "" },
    history: [{ _id: false, status: String, at: Date, by: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, note: String }],
  },
  { timestamps: true }
);

refundRequestSchema.index({ user: 1, status: 1 });

// ─── Platform Settings (singleton) ─────────────────────────────────────────
const platformSettingsSchema = new mongoose.Schema(
  {
    platformFeePercent: { type: Number, default: 5 },
    platformFeeFixed: { type: Number, default: 0 },
    minDeposit: { type: Number, default: 10000 },
    /** Min deposit as % of vehicle value (2–5); 0 = use fixed minDeposit only. */
    minDepositPercent: { type: Number, default: 0, min: 0, max: 100 },
    maxDeposit: { type: Number, default: 50000000 },
    depositTiers: [
      {
        minDeposit: { type: Number, required: true },
        maxBidLimit: { type: Number, required: true },
        label: { type: String, default: "" },
      },
    ],
    refundPenaltyPercent: { type: Number, default: 10 },
    isWalletSystemEnabled: { type: Boolean, default: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

// ─── Exports ────────────────────────────────────────────────────────────────
export const Wallet = mongoose.model("Wallet", walletSchema);
export const WalletAdjustment = mongoose.model("WalletAdjustment", walletAdjustmentSchema);
export const Deposit = mongoose.model("Deposit", depositSchema);
export const RefundRequest = mongoose.model("RefundRequest", refundRequestSchema);
export const PlatformSettings = mongoose.model("PlatformSettings", platformSettingsSchema);
