import Notification from "../models/notificationModel.js";
import User from "../models/userModel.js";
import { InspectionProvider } from "../models/inspectionMarketplaceModel.js";
import { publicRecordFilter } from "./publicRecordVisibility.js";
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
    const user = await User.findOne({ ...publicRecordFilter(), _id: row.recipient, status: "active" }).select("name email").lean();
    if (!user?.email) continue;
    try {
      await sendEmail(user.email, `SELLO: ${row.title}`, `<p>Assalam o Alaikum ${escapeHtml(user.name || "")},</p><p>${escapeHtml(row.message)}</p><p><a href="${escapeHtml(siteUrl() + row.actionUrl)}">Open ${escapeHtml(row.actionText)}</a></p><p>SELLO</p>`);
    } catch (error) {
      const attempts = (row.metadata.emailAttempts || 0) + 1;
      Logger.warn("Inspection email failed", { notification: String(row._id), attempts, name: error.name });
      if (attempts < 3) await Notification.updateOne({ _id: row._id }, { $set: { "metadata.emailPending": true, "metadata.emailAttempts": attempts } });
    }
  }
};
