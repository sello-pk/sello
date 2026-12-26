import Notification from "../models/notificationModel.js";
import User from "../models/userModel.js";
import { InspectionProvider } from "../models/inspectionMarketplaceModel.js";
import { publicRecordFilter } from "./publicRecordVisibility.js";
import { userHasPermission } from "../middlewares/permissionMiddleware.js";
import Logger from "../utils/logger.js";
import { sendEmail } from "../utils/helpers.js";

/** Tell the customer, the provider and Admin about one booking event. */
export const notifyInspection = async (booking, title, message, session, { provider: providerMessage = message, admin: adminMessage = providerMessage } = {}) => {
  const provider = await InspectionProvider.findById(booking.provider).select("owner kind name").session(session).lean();
  const metadata = { inspectionBooking: String(booking._id), businessOwner: String(booking.customer) };
  // Emails are sent by the background job, so a rolled back change never emails anyone.
  const emailed = { ...metadata, emailPending: true };
  return Notification.create([{
    metadata: emailed,
    recipient: booking.customer, title, message, actionUrl: "/car-inspection", actionText: "My Inspections",
  }, ...(provider?.owner ? [{
    metadata: emailed, recipient: provider.owner, title, message: providerMessage,
    actionUrl: provider.kind === "garage" ? "/garage/dashboard?tab=inspections" : "/dealer/dashboard?tab=inspections", actionText: "Inspection bookings",
  }] : []), {
    metadata, targetRole: "admin", title, message: provider?.name ? `${provider.name}: ${adminMessage}` : adminMessage,
    actionUrl: "/admin/inspection-marketplace", actionText: "Inspection bookings",
  }], { session, ordered: true });
};

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
const siteUrl = () => (process.env.CLIENT_URL || process.env.FRONTEND_URL || "https://sello.pk").split(",")[0].replace(/\/$/, "");

export const sendInspectionEmails = async () => {
  const rows = await Notification.find({ "metadata.emailPending": true }).sort({ createdAt: 1 }).limit(20).lean();
  for (const row of rows) {
    // Claim first: two servers must not email the same notice twice.
    const claim = await Notification.updateOne({ _id: row._id, "metadata.emailPending": true }, { $unset: { "metadata.emailPending": 1 } });
    if (!claim.modifiedCount) continue;
    // A notice for the Admin team is emailed only to staff whose role covers that area.
    const team = !row.recipient && row.targetRole === "admin" && row.metadata.emailPermission;
    const found = team
      ? await User.find({ ...publicRecordFilter(), role: "admin", status: "active" }).select("name email role adminRole roleId permissions")
      : row.recipient ? [await User.findOne({ ...publicRecordFilter(), _id: row.recipient, status: "active" }).select("name email").lean()] : [];
    const done = new Set(row.metadata.emailedTo || []);
    let failed = false;
    for (const user of found) {
      if (!user?.email || done.has(String(user._id)) || (team && !await userHasPermission(user, row.metadata.emailPermission))) continue;
      try {
        await sendEmail(user.email, `SELLO: ${row.title}`, `<p>Assalam o Alaikum ${escapeHtml(user.name || "")},</p><p>${escapeHtml(row.message)}</p><p><a href="${escapeHtml(siteUrl() + row.actionUrl)}">Open ${escapeHtml(row.actionText)}</a></p><p>SELLO</p>`);
        done.add(String(user._id));
      } catch (error) {
        failed = true;
        Logger.warn("Notification email failed", { notification: String(row._id), name: error.name });
      }
    }
    const attempts = (row.metadata.emailAttempts || 0) + 1;
    if (failed && attempts < 3) await Notification.updateOne({ _id: row._id }, { $set: {
      "metadata.emailPending": true, "metadata.emailAttempts": attempts, "metadata.emailedTo": [...done] } });
  }
};
