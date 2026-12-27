import mongoose from "mongoose";

/** Cars must have these answers. The other categories have their own questions. */
function isCar() {
  return (this.get ? this.get("vehicleData.category") : this.category || "Car") === "Car";
}

const valuationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: false, // Allow anonymous valuations if needed, or require for history
    },
    vehicleData: {
      /** Car, or one of the other categories. Records without it are cars. */
      category: { type: String, enum: ["Car", "Bus", "Truck", "Van", "Bike", "E-bike", "Farm"], default: "Car" },
      /** Answers that belong to one category, such as battery health or working hours. */
      details: { type: mongoose.Schema.Types.Mixed },
      usageUnit: { type: String, enum: ["km", "hours"], default: "km" },
      overallCondition: { type: String },
      make: { type: String, required: true },
      model: { type: String, required: true },
      year: { type: Number, required: true },
      mileage: { type: Number, required: isCar },
      variant: { type: String },
      registrationCity: { type: String },
      engineType: { type: String, required: isCar },
      transmission: { type: String, required: isCar },
      engineCapacity: { type: String },
      exteriorColor: { type: String },
      condition: {
        engine: { type: String },
        body: { type: String },
        tire: { type: String },
        suspension: { type: String },
        interior: { type: String },
      },
      history: {
        accident: { type: String },
        paintStatus: { type: String },
      },
      additionalNotes: { type: String },
      features: {
        sunroof: { type: Boolean, default: false },
        leatherSeats: { type: Boolean, default: false },
        navigation: { type: Boolean, default: false },
        bluetooth: { type: Boolean, default: false },
        cruiseControl: { type: Boolean, default: false },
      },
    },
    estimation: {
      minPrice: { type: Number, required: true },
      maxPrice: { type: Number, required: true },
      averagePrice: { type: Number, required: true },
      confidenceScore: { type: Number, default: 85 },
      analysisSummary: { type: String },
      marketContext: {
        similarListingsCount: { type: Number, default: 0 },
        priceIndicator: { type: String }, // 'fair', 'below_market', 'above_market'
        dataSource: { type: String },
        baselineSource: {
          type: String,
          enum: ["similar_listings", "make_broader", "static_year_table", "market_prices", "ai_market"],
        },
      },
      isAIPowered: { type: Boolean, default: false },
      /** What changed the value, future values and the prices behind it. Not used for cars. */
      guidance: { type: mongoose.Schema.Types.Mixed },
    },
    status: {
      type: String,
      enum: ["active", "archived", "converted_to_listing"],
      default: "active",
    },
  },
  {
    timestamps: true,
  },
);

const Valuation = mongoose.model("Valuation", valuationSchema);

export default Valuation;
