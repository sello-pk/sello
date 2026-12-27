import mongoose from 'mongoose';

export const REQUEST_TYPES = ['support', 'inquiry', 'complaint', 'dispute', 'feature_request', 'bug_report', 'other'];
export const REQUEST_AREAS = ['listing', 'auction', 'payment', 'inspection', 'membership', 'account', 'other'];

const customerRequestSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true
    },
    type: {
        type: String,
        enum: REQUEST_TYPES,
        default: 'support',
        required: true
    },
    area: { type: String, enum: REQUEST_AREAS, default: 'other' },
    /** Set when an auction dispute or an inspection complaint opened this request. */
    about: { kind: { type: String, enum: ['escrow', 'inspection'] }, record: String },
    /** The support chat this request came from, and what the customer wrote as the advert, auction or payment number. */
    chat: { type: mongoose.Schema.Types.ObjectId, ref: "Chat", default: null },
    reference: { type: String, trim: true, maxlength: 200, default: '' },
    /** Chosen by staff. No date is promised to the customer. */
    dueAt: { type: Date, default: null },
    history: [{ _id: false, status: String, at: Date, by: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, note: String }],
    subject: {
        type: String,
        required: true,
        trim: true
    },
    description: {
        type: String,
        required: true,
        trim: true
    },
    priority: {
        type: String,
        enum: ['low', 'medium', 'high', 'urgent'],
        default: 'medium',
        required: true
    },
    status: {
        type: String,
        enum: ['open', 'in_progress', 'resolved', 'closed'],
        default: 'open',
        required: true
    },
    assignedTo: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null
    },
    attachments: [{
        type: String
    }],
    responses: [{
        responder: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },
        message: {
            type: String,
            required: true
        },
        createdAt: {
            type: Date,
            default: Date.now
        }
    }],
    resolvedAt: {
        type: Date,
        default: null
    },
    resolvedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null
    },
    tags: [{
        type: String
    }]
}, {
    timestamps: true
});

customerRequestSchema.index({ user: 1 });
customerRequestSchema.index({ 'about.kind': 1, 'about.record': 1 }, { sparse: true });
customerRequestSchema.index({ status: 1 });
customerRequestSchema.index({ priority: 1 });
customerRequestSchema.index({ assignedTo: 1 });
customerRequestSchema.index({ type: 1 });
customerRequestSchema.index({ createdAt: -1 });

const CustomerRequest = mongoose.model("CustomerRequest", customerRequestSchema);

export default CustomerRequest;

