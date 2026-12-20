import mongoose from "mongoose";
import PaymentOrder from "../models/paymentOrderModel.js";
import { BusinessMembership } from "../models/businessMembershipModel.js";
import { fetchOrderTracker } from "./featuredSafepayStatus.js";
import { getSafepayConfig } from "./safepayCheckout.js";
import { fulfillBusinessMembership } from "./businessMembership.js";
import { notifyBusinessEvent } from "./businessMembershipEvents.js";
import Logger from "../utils/logger.js";
import { publicRecordFilter } from "./publicRecordVisibility.js";

const closed = { TRACKER_CANCELLED: "cancelled", TRACKER_VOIDED: "cancelled", TRACKER_EXPIRED: "expired" };

// A return URL is never proof of payment. Only the authenticated reporter API,
// matching the saved reference, environment, currency and amount, can settle it.
export async function reconcileBusinessPayment(order, { readTracker = fetchOrderTracker } = {}) {
  if (!order || order.type !== "business_membership") return order;
  if (order.status === "awaiting_payment" && order.safepayTracker) {
    const tracker = await readTracker(order);
    const quote = tracker?.purchase_totals?.quote_amount;
    if (!tracker || tracker.token !== order.safepayTracker || tracker.environment !== order.safepayEnvironment ||
        tracker.mode !== "payment" || quote?.amount !== order.amountPaisas || quote.currency !== order.currency) return order;
    const match = { _id: order._id, type: "business_membership", status: "awaiting_payment",
      safepayTracker: order.safepayTracker, safepayEnvironment: order.safepayEnvironment };
    if (tracker.state === "TRACKER_ENDED") {
      await mongoose.connection.transaction(async session => {
        const paid = await PaymentOrder.findOneAndUpdate(match, { $set: {
          status: "paid", "payment.verifiedAt": new Date(), "payment.verificationSource": "safepay_tracker",
        } }, { new: true, session });
        if (!paid) return;
        const business = await BusinessMembership.findOne({ _id: paid.target, owner: paid.buyer }).session(session);
        if (business) {
          await notifyBusinessEvent(business, "payment_received", { key: String(paid._id), session });
          await notifyBusinessEvent(business, "payment_received_admin", { key: String(paid._id), session, admin: true });
        }
      });
    } else if (closed[tracker.state]) {
      await PaymentOrder.updateOne(match, { $set: { status: closed[tracker.state] }, $unset: { checkoutReserved: 1 } });
    }
  }
  const current = await PaymentOrder.findById(order._id).select("+safepayTracker");
  if (current?.status === "paid") {
    try { await fulfillBusinessMembership(current._id); }
    catch (error) {
      // Keep the verified payment visible. The existing paid-order retry job
      // recovers activation; a fulfillment failure must never ask for repayment.
      Logger.warn("Verified membership payment awaits activation retry", { name: error.name });
    }
  }
  return current || order;
}

export async function reconcileAwaitingBusinessPayments(now = new Date(), orderIds, options = {}) {
  const config = getSafepayConfig();
  if (!config) return { attempted: 0, failed: 0 };
  const orders = await PaymentOrder.find({ type: "business_membership", status: "awaiting_payment",
    safepayEnvironment: config.environment, safepayTracker: { $type: "string" },
    // Background scans must not send synthetic fixture references to a real
    // gateway. Explicit owner-scoped checks still work in local QA. These are
    // exact internal marker fields, never email/name/title heuristics.
    ...(orderIds ? { _id: { $in: orderIds } } : publicRecordFilter()),
    $or: [{ "payment.nextStatusCheckAt": null }, { "payment.nextStatusCheckAt": { $lte: now } }],
  }).sort({ "payment.nextStatusCheckAt": 1, createdAt: 1, _id: 1 }).limit(10).select("+safepayTracker");
  const results = await Promise.allSettled(orders.map(async order => {
    const claim = await PaymentOrder.updateOne({ _id: order._id, status: "awaiting_payment",
      $or: [{ "payment.nextStatusCheckAt": null }, { "payment.nextStatusCheckAt": { $lte: now } }] },
    { $set: { "payment.nextStatusCheckAt": new Date(+now + 60000) } });
    if (claim.modifiedCount) await reconcileBusinessPayment(order, options);
  }));
  return { attempted: orders.length, failed: results.filter(result => result.status === "rejected").length };
}
