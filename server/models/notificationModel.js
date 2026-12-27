import mongoose from "mongoose";

const notificationSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
    },
    message: {
      type: String,
      required: true,
    },
    type: {
      type: String,
      enum: ["info", "success", "warning", "error", "system", "promotion"],
      default: "info",
    },
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null, // null means broadcast to all users or role-based
    },
    targetRole: {
      type: String,
      enum: ["individual", "dealer", "admin", null],
      default: null, // null means all users, or specific role for targeting
    },
    isRead: {
      type: Boolean,
      default: false,
    },
    readAt: {
      type: Date,
      default: null,
    },
    // Site-wide notices only: who has read it. A notice to one person uses isRead.
    readBy: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
      default: undefined,
    },
    actionUrl: {
      type: String,
      default: null,
    },
    actionText: {
      type: String,
      default: null,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    /** A notice planned for later. Until then only staff see it. */
    scheduledFor: { type: Date, default: null },
    delivery: { type: String, enum: ["scheduled", "sent", "cancelled"], default: "sent" },
    deliveredAt: { type: Date, default: null },
    /** After this time the notice is no longer shown. */
    expiresAt: {
      type: Date,
      default: null,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

notificationSchema.index({ recipient: 1, isRead: 1, createdAt: -1 });
notificationSchema.index({ type: 1, createdAt: -1 });
notificationSchema.index({ delivery: 1, scheduledFor: 1 }, { partialFilterExpression: { delivery: "scheduled" } });
notificationSchema.index({ "metadata.emailPending": 1 }, { sparse: true });

const Notification = mongoose.model("Notification", notificationSchema);

export default Notification;
