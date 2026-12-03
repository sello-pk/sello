import mongoose from "mongoose";

const { ObjectId } = mongoose.Schema.Types;

const paymentOrderSchema = new mongoose.Schema(
  {
    buyer: { type: ObjectId, ref: "User", required: true, immutable: true },
    type: { type: String, enum: ["featured_listing"], required: true, immutable: true },
    target: { type: ObjectId, required: true, immutable: true },
    product: { type: ObjectId, required: true, immutable: true },
    amountPaisas: {
      type: Number, required: true, min: 1, validate: Number.isSafeInteger, immutable: true,
    },
    currency: { type: String, default: "PKR", enum: ["PKR"], immutable: true },
    productSnapshot: { type: mongoose.Schema.Types.Mixed, required: true, immutable: true },
    idempotencyKey: { type: String, required: true, maxlength: 128, immutable: true },
    status: { type: String, enum: ["draft", "awaiting_payment"], default: "draft" },
    safepayTracker: { type: String, select: false },
    checkoutClaimedAt: { type: Date, select: false },
  },
  { timestamps: true },
);

paymentOrderSchema.index({ buyer: 1, idempotencyKey: 1 }, { unique: true });

export default mongoose.model("PaymentOrder", paymentOrderSchema);
