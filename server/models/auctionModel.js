import mongoose from "mongoose";

// ─── Auction ────────────────────────────────────────────────────────────────
const auctionSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    description: { type: String, default: "" },
    status: {
      type: String,
      enum: ["draft", "scheduled", "live", "completed", "cancelled"],
      default: "draft",
      index: true,
    },
    startTime: { type: Date, required: true, index: true },
    endTime: { type: Date, required: true, index: true },
    /** Days the auction stays open. When set, the end time is counted from the moment it goes live. */
    durationDays: { type: Number, min: 1, max: 90, validate: (value) => value == null || Number.isInteger(value) },
    location: { type: String, default: "Okara Auction Yard, Punjab" },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    /** The financial rules at the moment the auction opened. Later changes never alter them. */
    financePolicy: { type: mongoose.Schema.Types.Mixed, default: undefined, select: false },
    totalCars: { type: Number, default: 0 },
    totalBids: { type: Number, default: 0 },
    totalSold: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

auctionSchema.index({ status: 1, startTime: 1 });
auctionSchema.index({ status: 1, endTime: 1 });

// ─── Auction Car (links a Car to an Auction with auction-specific data) ─────
const auctionCarSchema = new mongoose.Schema(
  {
    auction: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Auction",
      required: true,
      index: true,
    },
    car: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Car",
      required: true,
    },
    startingBid: { type: Number, required: true, min: 0 },
    currentBid: { type: Number, default: 0 },
    /** Per-lot bid increment (PKR). If not set, uses AuctionSettings.minBidIncrement. */
    bidIncrement: { type: Number, default: null },
    reservePrice: { type: Number, default: null },
    buyNowPrice: { type: Number, default: null },
    currentBidder: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    bidCount: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ["pending", "approved", "rejected", "live", "sold", "unsold", "withdrawn"],
      default: "pending",
      index: true,
    },
    /** The original SELLO inspection record, when the seller attached a report from the account. */
    inspectionBooking: { type: mongoose.Schema.Types.ObjectId, ref: "MarketplaceInspectionBooking", default: null },
    /** Report file uploaded by the dealer when there is no SELLO report. */
    inspectionReportPdfUrl: { type: String, default: null },
    /** Optional damage photos. */
    damageImageUrls: { type: [String], default: [] },
    /** Optional document URLs (e.g. registration). */
    documentUrls: { type: [String], default: [] },
    /** Optional video URLs. */
    videoUrls: { type: [String], default: [] },
    inspectionReport: {
      engine: { type: String, enum: ["pass", "minor_issues", "major_issues"], default: null },
      body: { type: String, enum: ["pass", "minor_issues", "major_issues"], default: null },
      interior: { type: String, enum: ["pass", "minor_issues", "major_issues"], default: null },
      tires: { type: String, enum: ["pass", "minor_issues", "major_issues"], default: null },
      notes: { type: String, default: "" },
    },
    winner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    finalPrice: { type: Number, default: null },
    soldAt: { type: Date, default: null },
    /** Winner who bid in the yard and has no SELLO account. Seen only by Admin. */
    floorWinner: { name: String, phone: String },
    /** When bidding on this vehicle was closed and its result decided. */
    closedAt: { type: Date, default: null },
    /** Notices already sent for this vehicle, so none is sent twice. */
    noticesSent: { type: [String], default: undefined },
    /** The exact deposit, buyer fee and penalty terms of this vehicle, fixed when its auction opened. */
    financeTerms: { type: mongoose.Schema.Types.Mixed, default: undefined, select: false },
    /** The seller fee shown to and accepted by the seller. Empty means no seller fee can be charged. */
    saleFeeTerms: { type: { _id: false, accountType: String, model: { type: String }, percent: Number, fixedPkr: Number, acceptedAt: Date }, default: undefined },
    submittedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { timestamps: true }
);

auctionCarSchema.index({ auction: 1, car: 1 }, { unique: true });
auctionCarSchema.index({ auction: 1, status: 1 });

// ─── Bid ────────────────────────────────────────────────────────────────────
const bidSchema = new mongoose.Schema(
  {
    auction: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Auction",
      required: true,
      index: true,
    },
    auctionCar: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AuctionCar",
      required: true,
      index: true,
    },
    bidder: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    bidderName: { type: String, default: "Anonymous" },
    /** SELLO staff read the auction terms to this yard bidder, who accepted them. */
    floorTermsAccepted: { type: Boolean, default: undefined },
    /** Phone of a yard bidder, for SELLO staff only. */
    bidderPhone: { type: String, select: false },
    amount: { type: Number, required: true, min: 0 },
    bidType: {
      type: String,
      enum: ["online", "offline"],
      default: "online",
    },
    isProxy: { type: Boolean, default: false },
    isWinning: { type: Boolean, default: false },
    placedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true }
);

bidSchema.index({ auctionCar: 1, amount: -1 });
bidSchema.index({ bidder: 1, auction: 1 });

// ─── Proxy Bid (auto-bid) ───────────────────────────────────────────────────
const proxyBidSchema = new mongoose.Schema(
  {
    auctionCar: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AuctionCar",
      required: true,
    },
    bidder: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    maxAmount: { type: Number, required: true, min: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

proxyBidSchema.index({ auctionCar: 1, bidder: 1 }, { unique: true });

// ─── Token Payment ──────────────────────────────────────────────────────────
const tokenPaymentSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    amount: { type: Number, required: true, default: 10000 },
    paymentMethod: {
      type: String,
      enum: ["jazzcash", "easypaisa", "bank_transfer", "safepay"],
      required: true,
    },
    transactionId: { type: String, required: true },
    /** Optional proof screenshot/image URL uploaded by user. */
    receiptUrl: { type: String, default: "" },
    status: {
      type: String,
      enum: ["pending", "verified", "rejected", "refunded"],
      default: "pending",
      index: true,
    },
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    verifiedAt: { type: Date, default: null },
    /** The first of two staff members who confirmed the payment. No money moves before the second one. */
    firstApproval: { by: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, name: String, at: Date },
    refundConfirmation: { by: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, name: String, at: Date },
    walletCreditedAt: { type: Date, default: null, index: true },
    walletTransactionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "WalletTransaction",
      default: null,
    },
    walletCreditError: { type: String, default: "" },
    auctionSettlements: [
      {
        auction: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Auction",
          required: true,
        },
        outcome: {
          type: String,
          enum: ["winner", "loser"],
          required: true,
        },
        tokenAmount: { type: Number, default: 0 },
        feeAmount: { type: Number, default: 0 },
        refundAmount: { type: Number, default: 0 },
        processedAt: { type: Date, default: null },
        feeTransactionId: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "WalletTransaction",
          default: null,
        },
        note: { type: String, default: "" },
      },
    ],
    rejectionReason: { type: String, default: "" },
    refundedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

tokenPaymentSchema.index({ user: 1, status: 1 });

// ─── Auction Watchlist ──────────────────────────────────────────────────────
const auctionWatchlistSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    auctionCar: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AuctionCar",
      required: true,
    },
  },
  { timestamps: true }
);

auctionWatchlistSchema.index({ user: 1, auctionCar: 1 }, { unique: true });

// ─── Escrow ─────────────────────────────────────────────────────────────────
const escrowSchema = new mongoose.Schema(
  {
    auctionCar: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AuctionCar",
      required: true,
    },
    buyer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required() { return !this.floorBuyer?.name; },
    },
    /** A winner from the yard without an account pays SELLO directly. */
    floorBuyer: { name: String, phone: String },
    amount: { type: Number, required: true },
    tokenDeduction: { type: Number, default: 10000 },
    amountDue: { type: Number, required: true },
    status: {
      type: String,
      enum: ["pending", "in_escrow", "released", "refunded", "disputed", "expired", "penalized"],
      default: "pending",
      index: true,
    },
    paymentDeadline: { type: Date, required: true },
    paidAt: { type: Date, default: null },
    releasedAt: { type: Date, default: null },
    /** A large payout or refund: the first staff member asks, a second one confirms. */
    confirmation: { status: String, by: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, name: String, at: Date },
    /** Buyer-initiated dispute (admin reviews in dashboard). */
    disputeReason: { type: String, default: "" },
    disputedAt: { type: Date, default: null },
    expiredAt: { type: Date, default: null },
    /** Wallet payments that could not be taken. */
    failedAttempts: { type: Number, default: 0 },
    lastFailureAt: { type: Date, default: null },
    lastFailureReason: { type: String, default: "" },
    noticesSent: { type: [String], default: undefined },
  },
  { timestamps: true }
);

escrowSchema.index({ buyer: 1, status: 1 });

// ─── WalletTransaction (Ledger) ──────────────────────────────────────────────
const walletTransactionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    type: {
      type: String,
      enum: [
        "token_deposit", "token_refund",
        "escrow_payment", "escrow_release", "escrow_refund",
        "platform_fee",
        "deposit", "bid_hold", "bid_refund", "bid_lock",
        "auction_payment", "seller_payout",
        "withdrawal", "refund",
        "admin_credit", "admin_debit",
        "penalty", "dealer_commission", "inspection_fee", "inspection_credit", "inspection_reversal", "inspection_withdrawal",
        "security_deposit", "security_deposit_return", "buyer_fee", "buyer_fee_refund", "unpaid_win_penalty", "penalty_reversal", "dealer_compensation",
      ],
      required: true,
    },
    amount: { type: Number, required: true },
    balance: { type: Number, required: true },
    reference: { type: mongoose.Schema.Types.ObjectId, refPath: "referenceModel" },
    referenceModel: { type: String, enum: ["TokenPayment", "Escrow", "Auction", "AuctionCar", "Deposit", "RefundRequest", "Wallet", "Bid", "MarketplaceInspectionBooking", "AuctionPenalty", "WalletAdjustment"] },
    inspectionPayout: {
      key: String, state: { type: String, enum: ["requested", "approved", "rejected", "paid"] },
      destination: { type: String, select: false }, reference: String, reason: String,
      reviewedBy: mongoose.Schema.Types.ObjectId, paidBy: mongoose.Schema.Types.ObjectId,
      reviewedAt: Date, paidAt: Date,
    },
    description: { type: String, default: "" },
    /** The staff member behind a manual change, who confirmed it, and why. */
    actor: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    actorName: String,
    actorRole: String,
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    approvedByName: String,
    reason: String,
    status: {
      type: String,
      enum: ["completed", "pending", "failed"],
      default: "completed",
    },
  },
  { timestamps: true }
);

walletTransactionSchema.index({ user: 1, createdAt: -1 });
walletTransactionSchema.index({ type: 1, status: 1 });
walletTransactionSchema.index({ reference: 1 }, {
  unique: true,
  partialFilterExpression: { type: "inspection_credit", referenceModel: "MarketplaceInspectionBooking" },
});
walletTransactionSchema.index({ reference: 1 }, {
  name: "inspection_reversal_reference",
  unique: true,
  partialFilterExpression: { type: "inspection_reversal", referenceModel: "MarketplaceInspectionBooking" },
});
walletTransactionSchema.index({ user: 1, "inspectionPayout.key": 1 }, {
  unique: true, partialFilterExpression: { type: "inspection_withdrawal", "inspectionPayout.key": { $type: "string" } },
});
walletTransactionSchema.index({ "inspectionPayout.reference": 1 }, {
  unique: true, partialFilterExpression: { type: "inspection_withdrawal", "inspectionPayout.reference": { $type: "string" } },
});

// ─── Auction Settings (singleton, admin-editable) ───────────────────────────
const auctionSettingsSchema = new mongoose.Schema(
  {
    minBidIncrement: { type: Number, default: 5000 },
    /** How many days a new auction stays open. Empty: the Admin enters an end time for each auction. */
    auctionDurationDays: { type: Number, min: 1, max: 90, default: null },
    /** Last-second extensions stay off until they are approved. */
    antiSnipeEnabled: { type: Boolean, default: false },
    antiSnipeTriggerSeconds: { type: Number, default: 120 },
    antiSnipeExtensionSeconds: { type: Number, default: 120 },
    /** Winner must complete payment within this many hours (e.g. 72). */
    paymentWindowHours: { type: Number, default: 48 },
    tokenDepositPercent: { type: Number, default: 0 },
    maxProxyBid: { type: Number, default: 100_000_000 },
    activeBidderWindowMinutes: { type: Number, default: 15 },
    listingFee: { type: Number, default: 0 },
    buyerFeePercent: { type: Number, default: 0 },
    sellerCommissionPercent: { type: Number, default: 0 },
    /** Seller success fee (e.g. 1%) – platform cut from seller. */
    sellerSuccessFeePercent: { type: Number, default: 0 },
    auctionDepositAmount: { type: Number, default: 0 },
    /** Admin-controlled fees (unified fee management) */
    auctionEntryFee: { type: Number, default: 0 },
    dealerSubscriptionFee: { type: Number, default: 0 },
    /** Refundable token deposit amount for bidding (PKR). */
    tokenDeposit: { type: Number, default: 10000 },
    /** Fixed inspection fee (PKR) paid by seller to dealer. */
    inspectionFee: { type: Number, default: 0 },
    /** Dealer commission: percentage of final sale (e.g. 1–2). */
    dealerCommissionPercent: { type: Number, default: 0 },
    /** Dealer commission: fixed PKR per sale (alternative to percent). */
    dealerCommissionFixed: { type: Number, default: 0 },
    /** The accounts customers pay into, for every paid service on SELLO. Hidden until an Admin enters and enables them. */
    paymentAccounts: [{
      _id: false,
      method: { type: String, enum: ["jazzcash", "easypaisa", "bank_transfer"], required: true },
      accountName: { type: String, trim: true, maxlength: 100, default: "" },
      accountValue: { type: String, trim: true, maxlength: 200, default: "" },
      instructions: { type: String, trim: true, maxlength: 500, default: "" },
      enabled: { type: Boolean, default: false },
    }],
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);
export const AuctionSettings = mongoose.model("AuctionSettings", auctionSettingsSchema);

// ─── Inspection Booking ─────────────────────────────────────────────────────
const inspectionBookingSchema = new mongoose.Schema(
  {
    car: { type: mongoose.Schema.Types.ObjectId, ref: "Car", required: true, index: true },
    auctionCar: { type: mongoose.Schema.Types.ObjectId, ref: "AuctionCar", index: true },
    auction: { type: mongoose.Schema.Types.ObjectId, ref: "Auction", index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    inspectionDate: { type: Date, required: true, index: true },
    timeSlot: { type: String, required: true },
    yardLocation: { type: String, default: "Okara Auction Yard, Punjab" },
    status: {
      type: String,
      enum: ["pending", "confirmed", "completed", "cancelled"],
      default: "pending",
      index: true,
    },
    notes: { type: String, default: "" },
    confirmedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    confirmedAt: { type: Date, default: null },
  },
  { timestamps: true }
);
inspectionBookingSchema.index({ user: 1, createdAt: -1 });
inspectionBookingSchema.index({ status: 1, inspectionDate: 1 });
export const InspectionBooking = mongoose.model("InspectionBooking", inspectionBookingSchema);

// ─── Exports ────────────────────────────────────────────────────────────────
export const Auction = mongoose.model("Auction", auctionSchema);
export const AuctionCar = mongoose.model("AuctionCar", auctionCarSchema);
export const Bid = mongoose.model("Bid", bidSchema);
export const ProxyBid = mongoose.model("ProxyBid", proxyBidSchema);
export const TokenPayment = mongoose.model("TokenPayment", tokenPaymentSchema);
export const AuctionWatchlist = mongoose.model("AuctionWatchlist", auctionWatchlistSchema);
export const Escrow = mongoose.model("Escrow", escrowSchema);
export const WalletTransaction = mongoose.model("WalletTransaction", walletTransactionSchema);
