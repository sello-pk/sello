import mongoose from "mongoose";

const integer = { validator: Number.isSafeInteger, message: "Expected an integer" };

const featuredPackageSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    pricePaisas: { type: Number, required: true, min: 1, validate: integer },
    discountPaisas: { type: Number, default: 0, min: 0, validate: integer },
    durationDays: { type: Number, required: true, min: 1, max: 3650, validate: integer },
    placements: {
      type: [{ type: String, enum: ["homepage", "search", "category"] }],
      validate: (placements) => placements.length > 0 && new Set(placements).size === placements.length,
    },
    benefits: [{ type: String, trim: true, maxlength: 250 }],
    active: { type: Boolean, default: false, index: true },
  },
  { timestamps: true, optimisticConcurrency: true },
);

featuredPackageSchema.pre("validate", function () {
  if (this.discountPaisas >= this.pricePaisas) {
    this.invalidate("discountPaisas", "Discount must be less than the package price");
  }
});

export default mongoose.model("FeaturedPackage", featuredPackageSchema);
