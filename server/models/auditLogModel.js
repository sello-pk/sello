import mongoose from 'mongoose';

const auditLogSchema = new mongoose.Schema(
    {
        actor: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },
        actorEmail: {
            type: String,
            // Backfill audit events deliberately contain account IDs only.
            required: function () { return this.details?.operation !== "inspection_provider_backfill_created"; }
        },
        action: {
            type: String,
            required: true,
            // No fixed list: an unknown name must never stop an entry from being saved.
            trim: true,
            maxlength: 80
        },
        target: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },
        targetEmail: {
            type: String,
            default: null
        },
        details: {
            type: mongoose.Schema.Types.Mixed,
            default: {}
        },
        ipAddress: {
            type: String,
            default: null
        },
        userAgent: {
            type: String,
            default: null
        },
        timestamp: {
            type: Date,
            default: Date.now
        }
    },
    {
        timestamps: true
    }
);

// Indexes for efficient querying
auditLogSchema.index({ actor: 1, timestamp: -1 });
auditLogSchema.index({ target: 1, timestamp: -1 });
auditLogSchema.index({ action: 1, timestamp: -1 });
auditLogSchema.index({ timestamp: -1 });

const AuditLog = mongoose.model("AuditLog", auditLogSchema);

export default AuditLog;
