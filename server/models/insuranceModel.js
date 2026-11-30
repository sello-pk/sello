import mongoose from "mongoose";

const { Schema } = mongoose;
const companySchema = new Schema({
  slug: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  description: String,
  website: { type: String, required: true },
  products: [String],
  sourceUrl: { type: String, required: true },
  lastVerifiedAt: { type: Date, required: true },
  active: { type: Boolean, default: true },
}, { timestamps: true });

const range = { type: Number, min: 0 };
const rateSchema = new Schema({
  companySlug: { type: String, required: true },
  insuranceType: { type: String, enum: ["comprehensive", "third-party"], required: true },
  vehicleCategory: { type: String, enum: ["Car"], default: "Car", required: true },
  makes: [String],
  models: [String],
  cities: [String],
  minEngineCc: range,
  maxEngineCc: range,
  minVehicleAge: range,
  maxVehicleAge: range,
  minModelYear: range,
  maxModelYear: range,
  minInsuredValue: range,
  maxInsuredValue: range,
  method: { type: String, enum: ["percentage", "fixed"], required: true },
  ratePercent: range,
  fixedPremiumPkr: range,
  trackerRequired: Boolean,
  trackerPkr: range,
  taxPercent: range,
  taxBasis: { type: String, enum: ["base", "base-plus-required-charges"] },
  feePkr: range,
  deductible: String,
  coverage: String,
  effectiveAt: { type: Date, required: true },
  expiresAt: Date,
  sourceUrl: { type: String, required: true },
  verificationStatus: { type: String, enum: ["pending", "verified", "rejected"], default: "pending" },
  lastVerifiedAt: Date,
  active: { type: Boolean, default: false },
  adminNotes: String,
}, { timestamps: true });

rateSchema.index({ insuranceType: 1, vehicleCategory: 1, active: 1, verificationStatus: 1, effectiveAt: 1 });

export const InsuranceCompany = mongoose.model("InsuranceCompany", companySchema);
export const InsuranceRate = mongoose.model("InsuranceRate", rateSchema);
