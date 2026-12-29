import mongoose from "mongoose";
import { COMMERCIAL_FIELDS } from "../../client/src/utils/commercialFields.js";

const carSchema = new mongoose.Schema(
  {
    postedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User", // name of the User model
      required: true,
    },
    /** Listing type: normal (fixed price) or auction (bid-based). Same car model for both. */
    listingType: {
      type: String,
      enum: ["normal", "auction"],
      default: "normal",
      index: true,
    },
    title: { type: String, default: "" },
    description: { type: String, default: "" },
    make: { type: String, required: true },
    model: { type: String, required: true },
    variant: { type: String, default: "N/A" },
    year: { type: Number, required: true },
    condition: { type: String, required: true, enum: ["New", "Used"] },
    price: { type: Number, required: true },
    colorExterior: { type: String, default: "N/A" },
    colorInterior: { type: String, default: "N/A" },
    fuelType: {
      type: String,
      required: false, // Handled dynamically in controller
      enum: ["Petrol", "Diesel", "Hybrid", "Electric"],
    },
    engineCapacity: {
      type: Number,
      required: false, // Handled dynamically in controller
      min: 0,
    },
    transmission: {
      type: String,
      required: false, // Handled dynamically in controller
      enum: ["Manual", "Automatic"],
    },
    mileage: { type: Number, default: 0 },
    mileageHistory: [
      {
        mileage: { type: Number, required: true },
        recordedAt: { type: Date, default: Date.now },
        recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        source: {
          type: String,
          enum: ["listing", "update", "verification"],
          default: "listing",
        },
      },
    ],
    mileageVerified: { type: Boolean, default: false },
    mileageFlagged: { type: Boolean, default: false },
    mileageFlagReason: { type: String, default: null },
    features: {
      type: [String],
      default: [],
      validate: {
        // Ensure all features are non-empty strings
        validator: (arr) =>
          Array.isArray(arr) &&
          arr.every((f) => f && typeof f === "string" && f.trim().length > 0),
        message: "Features must be non-empty strings",
      },
    },
    regionalSpec: {
      type: String,
      required: false,
      default: null,
      enum: [
        "Local (Pakistani)",
        "Japanese",
        "American",
        "European",
        "Korean",
        "Chinese",
        "Thai",
        "GCC",
        "Canadian",
      ],
    },
    // Vehicle Type Category (Car, Bus, Truck, Van, Bike, E-bike, Farm)
    vehicleType: {
      type: String,
      required: true,
      enum: ["Car", "Bus", "Truck", "Van", "Bike", "E-bike", "Farm"],
      default: "Car",
      index: true,
    },
    // Reference to Category for vehicle type
    vehicleTypeCategory: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Category",
      default: null,
    },
    bodyType: {
      type: String,
      required: false, // Handled dynamically in controller
      enum: [
        // Car body types
        "Roadster",
        "Cabriolet",
        "Super",
        "Hatchback",
        "Micro",
        "Station",
        "Sedan",
        "Muscle",
        "Sports",
        "Targa",
        "Convertible",
        "Coupe",
        "Hybrid",
        "SUV",
        "Pickup",
        "Van",
        // Bus body types
        "School Bus",
        "Coach",
        "Mini Bus",
        "Double Decker",
        "Shuttle Bus",
        "Transit Bus",
        // Truck body types
        "Flatbed",
        "Box Truck",
        "Dump Truck",
        "Tow Truck",
        "Cement Truck",
        "Refrigerated Truck",
        "Tanker Truck",
        // Van body types
        "Minivan",
        "Cargo Van",
        "Passenger Van",
      ],
    },
    city: { type: String, required: true, set: (value) => typeof value === "string" ? value.replace(/\s+/g, " ").trim() : value },
    country: { type: String, default: "" },
    state: { type: String, default: "" },
    location: { type: String, default: "" },
    carDoors: { type: Number, default() { return ["Bike", "E-bike"].includes(this?.vehicleType) ? undefined : 4; } },
    contactNumber: {
      type: String,
      required: true,
      validate: {
        validator: (v) => /^\+?\d{9,15}$/.test(v),
        message: "Contact number must be 9-15 digits",
      },
    },
    whatsappNumber: {
      type: String,
      default: "",
      validate: {
        validator: (v) => !v || /^\+?\d{9,15}$/.test(v),
        message: "WhatsApp number must be 9-15 digits",
      },
    },
    // Optional: a vehicle without a chosen map point has no geoLocation at all.
    geoLocation: {
      type: {
        type: String,
        enum: ["Point"],
      },
      coordinates: {
        type: [Number],
        default: undefined,
        validate: {
          // [longitude, latitude]
          validator: (coords) => {
            if (coords === undefined || coords === null) return true;
            if (!Array.isArray(coords) || coords.length !== 2) return false;
            const [long, lat] = coords;
            return (
              typeof long === "number" &&
              typeof lat === "number" &&
              long >= -180 &&
              long <= 180 &&
              lat >= -90 &&
              lat <= 90
            );
          },
          message:
            "Invalid coordinates: longitude (-180 to 180), latitude (-90 to 90)",
        },
      },
    },
    horsepower: {
      type: Number,
      default: 0,
      min: 0,
    },
    warranty: {
      type: String,
      required: false, // Handled dynamically in controller
      enum: ["Yes", "No", "Doesn't Apply"],
    },
    numberOfCylinders: { type: Number, default: 4, max: 16 },
    ownerType: {
      type: String,
      required: false, // Handled dynamically in controller
      enum: ["Owner", "Dealer", "Dealership"],
    },
    // E-bike specific fields
    batteryRange: {
      type: Number,
      default: null,
      min: 0,
    },
    motorPower: {
      type: Number,
      default: null,
      min: 0,
    },
    // Details of commercial and farm vehicles. All optional. "hoursUsed" is separate from "mileage": one is never copied into the other.
    ...Object.fromEntries(Object.entries(COMMERCIAL_FIELDS).map(([name, { kind, min, max, options }]) => [name, kind === "number" ? { type: Number, min, max }
      : kind === "choice" ? { type: String, enum: [...options, null] } : { type: String, trim: true, maxlength: max }])),
    images: [{ type: String }],

    // Legacy sold flags (kept for backwards compatibility)
    isSold: {
      type: Boolean,
      default: false,
      index: true,
    },
    soldAt: {
      type: Date,
      default: null,
    },
    /** Won in an auction, but the payment or the release is still open. Only services/auctionEngine.js sets it. */
    saleInProgress: { type: Boolean, default: undefined, index: { sparse: true } },

    // New status lifecycle fields
    status: {
      type: String,
      enum: ["active", "sold", "expired", "deleted"],
      default: "active",
      index: true,
    },
    soldDate: {
      type: Date,
      default: null,
    },
    autoDeleteDate: {
      type: Date,
      default: null,
      index: true,
    },
    isAutoDeleted: {
      type: Boolean,
      default: false,
      index: true,
    },
    // Listing expiry for active listings (default: 90 days from creation)
    expiryDate: {
      type: Date,
      default: null, // Will be set in controller
      index: true,
    },
    // Actual sale price (if different from listing price)
    actualSalePrice: {
      type: Number,
      default: null,
      min: 0,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
    deletedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    // Admin Management Fields
    isApproved: {
      type: Boolean,
      default: true, // Auto-approve, admin can reject
      index: true,
    },
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    approvedAt: {
      type: Date,
      default: null,
    },
    rejectionReason: {
      type: String,
      default: null,
    },
    views: {
      type: Number,
      default: 0,
    },
    featured: {
      type: Boolean,
      default: false,
      index: true,
    },
    paidFeatured: {
      order: { type: mongoose.Schema.Types.ObjectId, ref: "PaymentOrder", select: false },
      expiresAt: Date,
      placements: { type: [String], default: undefined },
    },
    // Duplicate detection flags
    isPotentialDuplicate: {
      type: Boolean,
      default: false,
      index: true,
    },
    duplicateCheckedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Indexes for better query performance
carSchema.index({ geoLocation: "2dsphere" });
carSchema.index({
  isApproved: 1,
  createdAt: -1,
});
carSchema.index({ postedBy: 1 });
carSchema.index({ "paidFeatured.placements": 1, "paidFeatured.expiresAt": 1 }, { sparse: true });
carSchema.index({ isSold: 1, isApproved: 1 });
carSchema.index({ status: 1, autoDeleteDate: 1, isAutoDeleted: 1 });
carSchema.index({ vehicleType: 1, status: 1, isApproved: 1 });
carSchema.index({ vehicleTypeCategory: 1, status: 1, isApproved: 1 });
// Text search indexes for keyword search
carSchema.index({
  title: "text",
  make: "text",
  model: "text",
  description: "text",
});
// Numeric indexes for range queries
carSchema.index({ horsepower: 1 });
carSchema.index({ engineCapacity: 1 });
carSchema.index({ batteryRange: 1 });
carSchema.index({ motorPower: 1 });
carSchema.index({ price: 1 });
carSchema.index({ year: 1 });
carSchema.index({ mileage: 1 });
// Additional indexes for common query patterns
carSchema.index({ make: 1, model: 1 }); // For make/model filtering
carSchema.index({ make: 1, model: 1, year: 1 }); // For duplicate detection and filtering
carSchema.index({ city: 1, status: 1, isApproved: 1 }); // For city-based queries
carSchema.index({ condition: 1, status: 1, isApproved: 1 }); // For condition filtering
carSchema.index({ fuelType: 1, status: 1, isApproved: 1 }); // For fuel type filtering
carSchema.index({ transmission: 1, status: 1, isApproved: 1 }); // For transmission filtering
carSchema.index({ createdAt: -1 }); // For sorting by newest
carSchema.index({ price: 1, status: 1, isApproved: 1 }); // For price range queries with status
carSchema.index({ expiryDate: 1, status: 1 }); // For expiry queries
carSchema.index({ postedBy: 1, status: 1 }); // For user listings by status
// Additional compound indexes for common query patterns
carSchema.index({ status: 1, isApproved: 1, createdAt: -1 }); // Common listing query
carSchema.index({ city: 1, make: 1, model: 1, status: 1, isApproved: 1 }); // Location + make/model search
carSchema.index({
  status: 1,
  isApproved: 1,
  featured: -1,
  createdAt: -1,
}); // Homepage listing query

const Car = mongoose.model("Car", carSchema);

export default Car;
