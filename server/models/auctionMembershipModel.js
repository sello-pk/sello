import mongoose from "mongoose";

const integer = (min, max) => ({ type: Number, required: true, min, max, validate: Number.isSafeInteger });
const plan = new mongoose.Schema({
  name: { type: String, trim: true, required: true, maxlength: 100 },
  pricePaisas: integer(1, 100000000),
  discountPaisas: { ...integer(0, 99999999), default: 0 },
  durationDays: integer(1, 730),
  active: { type: Boolean, default: false },
}, { timestamps: true, optimisticConcurrency: true });
plan.pre("validate", function () {
  if (this.discountPaisas >= this.pricePaisas) this.invalidate("discountPaisas", "Discount must be smaller than the price.");
});

export const AuctionMembershipPlan = mongoose.model("AuctionMembershipPlan", plan);
export const AuctionMembership = mongoose.model("AuctionMembership", new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
  status: { type: String, enum: ["approved", "suspended"], required: true },
  startsAt: Date,
  expiresAt: Date,
}, { timestamps: true }));
