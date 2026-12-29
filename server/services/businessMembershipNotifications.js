import mongoose from "mongoose";
import Notification from "../models/notificationModel.js";
import { BusinessMembership } from "../models/businessMembershipModel.js";

export const sendBusinessMembershipNotices = async (now = new Date()) => {
  const base = { membership: "enabled", verification: "approved" };
  const notices = [
    { field: "renewalNoticeFor", expiresAt: { $gt: now, $lte: new Date(+now + 7 * 86400000) },
      title: "Business Membership renewal", message: "Your Business Membership expires within seven days. Renew from your dashboard." },
    { field: "expiryNoticeFor", expiresAt: { $lte: now },
      title: "Business Membership expired", message: "Your term ended. Renew to restore premium tools and your Verified Business badge." },
  ];
  for (const notice of notices) {
    const matches = { ...base, expiresAt: notice.expiresAt, $expr: { $ne: [{ $ifNull: [`$${notice.field}`, null] }, "$expiresAt"] } };
    for await (const member of BusinessMembership.find(matches).select("owner expiresAt").lean().cursor()) {
      await mongoose.connection.transaction(async (session) => {
        const result = await BusinessMembership.updateOne({ ...matches, _id: member._id, expiresAt: member.expiresAt },
          { $set: { [notice.field]: member.expiresAt } }, { session });
        if (!result.modifiedCount) return;
        await Notification.create([{ recipient: member.owner, title: notice.title, message: notice.message,
          actionText: "Business Membership", actionUrl: "/business-membership" }], { session });
      });
    }
  }
};

const DAY = 86400000;
/** Days from today to a date, counted as calendar days in Pakistan. */
export const daysUntil = (date, now = new Date()) => {
  const day = (value) => Math.floor((+new Date(value) + 5 * 3600000) / DAY);
  return day(date) - day(now);
};
/** 30, 7 or 0: the reminder that is due now, or null. */
export const documentReminderStage = (expiresOn, now = new Date()) => {
  const days = daysUntil(expiresOn, now);
  return days <= 0 ? 0 : days <= 7 ? 7 : days <= 30 ? 30 : null;
};
const documentNames = { proof: "registration or identity proof", video: "business video", support: "legal document" };

/**
 * Tells Admin 30 days before, 7 days before and on the last day of a document. Each reminder is sent once.
 * It only informs: a business is never suspended here and its bookings go on.
 */
export const sendDocumentExpiryReminders = async (now = new Date()) => {
  let sent = 0;
  const soon = { verification: "approved", "inspectionApplication.expiry": { $elemMatch: { expiresOn: { $type: "date", $lte: new Date(+now + 31 * DAY) } } } };
  for (const { _id } of await BusinessMembership.find(soon).select("_id").limit(2000).lean()) {
    await mongoose.connection.transaction(async (session) => {
      const business = await BusinessMembership.findById(_id).select("name owner inspectionApplication.expiry __v").session(session).lean();
      const due = (business?.inspectionApplication?.expiry || []).flatMap((row) => {
        const stage = row.expiresOn ? documentReminderStage(row.expiresOn, now) : null;
        const told = row.remindedFor && +row.remindedFor === +row.expiresOn && row.remindedStage <= stage;
        return stage == null || told ? [] : [{ ...row, stage }];
      });
      if (!due.length) return;
      // The version check lets only one server send a reminder. If the business changed just now, the next run sends it.
      const claimed = await BusinessMembership.updateOne({ _id, __v: business.__v ?? null }, { $inc: { __v: 1 }, $set: { "inspectionApplication.expiry": business.inspectionApplication.expiry.map((row) => {
        const reminder = due.find(({ kind }) => kind === row.kind);
        return reminder ? { ...row, remindedFor: row.expiresOn, remindedStage: reminder.stage } : row;
      }) } }, { session });
      if (!claimed.modifiedCount) return;
      await Notification.create(due.map(({ kind, expiresOn, stage }) => {
        const days = daysUntil(expiresOn, now), day = new Date(expiresOn).toLocaleDateString("en-PK", { dateStyle: "medium", timeZone: "Asia/Karachi" });
        return { targetRole: "admin", type: "warning", title: days < 0 ? "Business document has expired" : days === 0 ? "Business document expires today" : `Business document expires in ${days} ${days === 1 ? "day" : "days"}`,
          message: `${business.name}: the ${documentNames[kind] || kind} is valid until ${day}. Ask for a renewed document. Bookings continue.`,
          actionUrl: `/admin/dealers?tab=verification&owner=${business.owner}`, actionText: "Open documents", metadata: { businessOwner: String(business.owner), document: kind, stage } };
      }), { session, ordered: true });
      sent += due.length;
    });
  }
  return sent;
};
