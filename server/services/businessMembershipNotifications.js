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
