import Notification from "../models/notificationModel.js";
import Logger from "../utils/logger.js";

/** What customers may see now: nothing before its time, nothing after its end, nothing that staff cancelled. */
export const visibleNow = (now = new Date()) => ({ $and: [
  { $or: [{ scheduledFor: null }, { scheduledFor: { $lte: now } }] },
  { $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] },
  { delivery: { $ne: "cancelled" } },
] });

/** Tell open browsers about a notice at once. */
export const pushNotice = (io, notice) => {
  if (!io) return;
  const rooms = notice.recipient ? [`user:${notice.recipient}`] : (notice.targetRole ? [notice.targetRole] : ["individual", "dealer", "admin"]).map((role) => `role:${role}`);
  io.to(rooms).emit("new-notification", { title: notice.title, message: notice.message, actionUrl: notice.actionUrl });
};

/**
 * Runs every minute. A planned notice is already hidden or shown by its time, so customers get it on time even if this
 * job stops for a while. The job records the delivery and tells open browsers.
 */
export async function deliverScheduledNotices(io) {
  for (;;) {
    const now = new Date();
    // Claim first, so two servers never deliver the same notice twice.
    const notice = await Notification.findOneAndUpdate({ delivery: "scheduled", scheduledFor: { $lte: now } },
      { $set: { delivery: "sent", deliveredAt: now } }, { new: true, sort: { scheduledFor: 1 } }).lean();
    if (!notice) return;
    try { pushNotice(io, notice); } catch (error) { Logger.warn("A scheduled notice was shown but not pushed", { notice: String(notice._id), message: error.message }); }
  }
}
