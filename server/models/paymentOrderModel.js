import mongoose from "mongoose";

const { ObjectId } = mongoose.Schema.Types;

const paymentOrderSchema = new mongoose.Schema(
  {
    buyer: { type: ObjectId, ref: "User", required: true, immutable: true },
    type: { type: String, enum: ["featured_listing", "inspection_booking", "business_membership", "auction_membership", "auction_token_card", "wallet_deposit_card"], required: true, immutable: true },
    target: { type: ObjectId, required: true, immutable: true },
    product: { type: ObjectId, required: true, immutable: true },
    amountPaisas: {
      type: Number, required: true, min: 1, validate: Number.isSafeInteger, immutable: true,
    },
    currency: { type: String, default: "PKR", enum: ["PKR"], immutable: true },
    /** The promo code used, with the discount that was worked out by the server. */
    promotion: { type: new mongoose.Schema({ id: { type: ObjectId, ref: "Promotion" }, code: String, discountPaisas: Number, fullPricePaisas: Number }, { _id: false }), default: undefined, immutable: true },
    productSnapshot: { type: mongoose.Schema.Types.Mixed, required: true, immutable: true },
    idempotencyKey: { type: String, required: true, maxlength: 128, immutable: true },
    status: { type: String, enum: ["draft", "awaiting_payment", "manual_review", "rejected", "paid", "cancelled", "expired", "refunded", "disputed"], default: "draft" },
    safepayTracker: { type: String, select: false },
    safepayEnvironment: { type: String, enum: ["sandbox", "production"] },
    checkoutClaimedAt: { type: Date, select: false },
    checkoutReserved: { type: Boolean, select: false },
    fulfillmentRetryAfter: Date,
    payment: {
      eventId: { type: String, select: false },
      verifiedAt: Date,
      verificationSource: { type: String, enum: ["safepay_tracker", "webhook"] },
      nextStatusCheckAt: Date,
      lastFailureAt: Date,
      lastFailureEvent: { type: String, select: false },
    },
    manualPayment: {
      method: { type: String, enum: ["jazzcash", "easypaisa", "bank_transfer"] },
      reference: String,
      receipt: { type: Buffer, select: false },
      receiptHash: { type: String, select: false },
      contentType: String,
      submittedAt: Date,
      // The first person who checked the money. Another person must approve it.
      received: { by: { type: ObjectId, ref: "User" }, name: String, at: Date, note: String },
      reviewedAt: Date,
      reviewedBy: { type: ObjectId, ref: "User" },
      reason: String,
    },
    fulfillment: {
      status: { type: String, enum: ["active", "needs_review", "revoked"] },
      activatedAt: Date,
      expiresAt: Date,
    },
    adjustment: {
      state: { type: String, enum: ["partial_refund", "refunded", "disputed"] },
      recordedAt: Date,
      recordedBy: { type: ObjectId, ref: "User" },
      reference: String,
      reason: String,
    },
    /** The first of two staff members, when the refund is above the approval limit. */
    refundConfirmation: { by: { type: ObjectId, ref: "User" }, name: String, at: Date },
    membershipRefund: {
      requestedAt: Date,
      requestedBy: { type: ObjectId, ref: "User" },
      reason: String,
      status: { type: String, enum: ["pending", "needs_review", "completed"] },
    },
    inspectionRefund: {
      requestedAt: Date,
      requestedBy: { type: ObjectId, ref: "User" },
      amountPaisas: Number,
      status: { type: String, enum: ["pending", "needs_review", "completed", "disputed"] },
      manualReference: String,
      manualReviewedAt: Date,
      manualReviewedBy: { type: ObjectId, ref: "User" },
    },
  },
  { timestamps: true },
);

paymentOrderSchema.index({ buyer: 1, idempotencyKey: 1 }, { unique: true });
paymentOrderSchema.index({ safepayTracker: 1 }, { unique: true, sparse: true });
paymentOrderSchema.index({ "payment.eventId": 1 }, { unique: true, sparse: true });
paymentOrderSchema.index({ "inspectionRefund.manualReference": 1 }, { unique: true, sparse: true });
paymentOrderSchema.index({ "manualPayment.receiptHash": 1 }, {
  unique: true, partialFilterExpression: { "manualPayment.receiptHash": { $type: "string" } },
});
paymentOrderSchema.index({ type: 1, target: 1 }, {
  unique: true,
  partialFilterExpression: { checkoutReserved: true },
});

paymentOrderSchema.index({ "promotion.id": 1 }, { sparse: true });

export default mongoose.model("PaymentOrder", paymentOrderSchema);
