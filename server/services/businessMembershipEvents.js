import { createHash } from "node:crypto";
import Notification from "../models/notificationModel.js";

// Stable event identities make request retries and transaction retries harmless.
export async function notifyBusinessEvent(business, event, { reason = "", key, session = null, admin = false } = {}) {
  const last = business.history?.at(-1);
  const identity = key || String(last?._id || last?.at?.toISOString?.() || business._id);
  const _id = createHash("sha256").update(`business:${business._id}:${event}:${identity}:${admin}`).digest("hex").slice(0, 24);
  const messages = {
    payment_received: ["Membership payment received", "Payment received. Membership activates automatically after approved business verification while membership is enabled; please contact support if it does not."],
    payment_received_admin: ["Business Membership payment received", "A verified membership payment was received. Eligible orders activate automatically; review outstanding verification, membership status, or legacy activation holds."],
    application: ["New Business Membership application", "A business application is ready for review."],
    inspection_evidence_submitted: ["Business verification documents submitted", "New or updated business documents are ready for review."],
    inspection_evidence_requested: ["More information required", "Admin needs additional business verification documents."],
    document_renewal_submitted: ["Renewed business document", "A renewed business document is ready for review."],
    document_renewal_approved: ["Renewed document accepted", "SELLO accepted your renewed document."],
    document_renewal_rejected: ["Renewed document not accepted", "SELLO could not accept your renewed document. Your approval and bookings have not changed. Please upload a new copy."],
    verification_approved: ["Business verification approved", "Your business verification is approved. Open Business Membership to see your next step."],
    verification_rejected: ["Business verification rejected", "Review the reason and resubmit your business documents."],
    verification_pending: ["Business verification pending", "Your business verification is awaiting review."],
    verification_suspended: ["Business verification suspended", "Business feature access is suspended."],
    verification_revoked: ["Business verification revoked", "Business feature access has been revoked."],
    membership_suspended: ["Business Membership suspended", "Your Business Membership access is suspended."],
    membership_cancelled: ["Business Membership cancelled", "Your Business Membership has been cancelled."],
    membership_enabled: ["Business Membership reinstated", "Your membership was reinstated. Feature access follows verification and your current term."],
    membership_activated: ["Business Membership activated", "Your verified payment has activated your membership term."],
    membership_renewed: ["Business Membership renewed", "Your verified payment has extended your membership term."],
    complimentary_membership_granted: ["Free Business Membership granted", "Admin granted your account a free Business Membership. Open Business Membership to see the dates."],
    auction_partner_approved: ["Auction access approved", "Admin approved your business as an auction partner. Auctions work while your documents and membership are active."],
    auction_partner_removed: ["Auction access removed", "Admin removed your auction partner approval."],
  };
  const copy = messages[event];
  if (!copy) return;
  await Notification.updateOne({ _id }, { $setOnInsert: {
    title: copy[0], message: reason ? `${copy[1]} Reason: ${reason}` : copy[1], type: "info",
    recipient: admin ? null : business.owner, targetRole: admin ? "admin" : null,
    actionUrl: admin ? "/admin/dealers?tab=verification" : `/${business.kind}/dashboard?tab=membership`,
    actionText: admin ? "Review applications" : "Business Membership", metadata: { businessOwner: String(business.owner), business: String(business._id), event },
  } }, { upsert: true, session, setDefaultsOnInsert: true });
}
