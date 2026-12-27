import mongoose from 'mongoose';

const promotionSchema = new mongoose.Schema({
    title: {
        type: String,
        required: true,
        trim: true
    },
    description: {
        type: String,
        default: ""
    },
    promoCode: {
        type: String,
        required: true,
        unique: true,
        uppercase: true,
        trim: true
    },
    discountType: {
        type: String,
        enum: ["percentage", "fixed"],
        required: true,
        default: "percentage"
    },
    discountValue: {
        type: Number,
        required: true,
        min: 0
    },
    usageLimit: {
        type: Number,
        required: true,
        min: 1,
        default: 1000
    },
    usedCount: {
        type: Number,
        default: 0,
        min: 0
    },
    startDate: {
        type: Date,
        required: true
    },
    endDate: {
        type: Date,
        required: true
    },
    targetAudience: {
        type: String,
        enum: ["all", "buyers", "sellers", "dealers"],
        default: "all"
    },
    status: {
        type: String,
        enum: ["active", "inactive", "expired"],
        default: "active"
    },
    // Where the code works. Codes from before December 2026 have none, so they work nowhere until staff choose.
    appliesTo: { type: [{ type: String, enum: ["featured", "membership"] }], default: [] },
    minPurchaseAmount: {
        type: Number,
        default: 0,
        min: 0
    },
    maxDiscountAmount: {
        type: Number,
        default: null,
        min: 0
    },
    createdBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true
    },
    isActive: {
        type: Boolean,
        default: true
    }
}, {
    timestamps: true
});

// Index for efficient queries
promotionSchema.index({ promoCode: 1, status: 1 });
promotionSchema.index({ startDate: 1, endDate: 1 });
promotionSchema.index({ status: 1, isActive: 1 });

// Pre-save middleware to update status based on dates
promotionSchema.pre('save', function () {
    const now = new Date();

    if (this.endDate < now && this.status !== 'expired') {
        this.status = 'expired';
    }
});

const Promotion = mongoose.model("Promotion", promotionSchema);

export default Promotion;

