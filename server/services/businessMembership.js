import { notifyBusinessEvent } from "./businessMembershipEvents.js";
import mongoose from "mongoose";
import PaymentOrder from "../models/paymentOrderModel.js";
import { BusinessMembership } from "../models/businessMembershipModel.js";
import { hasActiveBusinessMembership } from "./businessMembershipRules.js";
import { ensureDealerInspectionProvider } from "./dealerInspectionProvisioning.js";

export const pendingBusinessFulfillment = {
  type: "business_membership", status: "paid", "fulfillment.status": { $exists: false },
  "membershipRefund.requestedAt": { $exists: false },
};

export const expireBusinessMemberships = (now = new Date(), membershipIds) => BusinessMembership.updateMany({
  ...(membershipIds && { _id: { $in: membershipIds } }),
  membership: "enabled",
  verification: "approved",
  expiresAt: { $type: "date", $lte: now },
  $expr: { $ne: [{ $ifNull: ["$expiryRecordedFor", null] }, "$expiresAt"] },
}, [{
  $set: {
    expiryRecordedFor: "$expiresAt",
    history: { $concatArrays: [{ $ifNull: ["$history", []] }, [{ action: "membership_expired", at: now }]] },
    __v: { $add: [{ $ifNull: ["$__v", 0] }, 1] },
  },
}], { updatePipeline: true });

export const fulfillBusinessMembership = async (id) => mongoose.connection.transaction(async (session) => {
  const pendingFulfillment = { ...pendingBusinessFulfillment, _id: id };
  const order = await PaymentOrder.findOne(pendingFulfillment).session(session);
  if (!order) return;
  const business = await BusinessMembership.findOne({ _id: order.target, owner: order.buyer }).session(session);
  if (!business || business.verification !== "approved" || business.membership !== "enabled" || business.noExpiry) return;
  const now = new Date();
  const renewal = Boolean(business.startsAt && business.expiresAt);
  const startsAt = hasActiveBusinessMembership(business, now)
    ? new Date(Math.min(+business.startsAt, +now)) : now;
  const termStart = business.expiresAt > now ? business.expiresAt : now;
  const expiresAt = new Date(+termStart + order.productSnapshot.durationDays * 86400000);
  const graceUntil = new Date(+expiresAt + order.productSnapshot.graceDays * 86400000);
  const claim = await PaymentOrder.updateOne(pendingFulfillment, {
    $set: { fulfillment: { status: "active", activatedAt: now, expiresAt } },
    $unset: { checkoutReserved: 1, fulfillmentRetryAfter: 1 },
  }, { session });
  if (!claim.modifiedCount) return;
  // Approved documents and a verified payment are the whole requirement, so an old hold ends here.
  business.set({ startsAt, expiresAt, graceUntil, requiresActivationApproval: false, planSnapshot: { ...order.productSnapshot, planId: order.product } });
  await business.save({ session });
  await ensureDealerInspectionProvider(business.owner, { session, now });
  await notifyBusinessEvent(business, renewal ? "membership_renewed" : "membership_activated", { session, key: String(order._id) });
});

export const reconcilePaidBusinessMemberships = async (now = new Date(), orderIds) => {
  const orders = await PaymentOrder.aggregate([
    { $match: { ...pendingBusinessFulfillment, ...(orderIds && { _id: { $in: orderIds } }),
      $or: [{ fulfillmentRetryAfter: null }, { fulfillmentRetryAfter: { $lte: now } }] } },
    { $lookup: { from: BusinessMembership.collection.name, localField: "target", foreignField: "_id", as: "business" } },
    { $unwind: "$business" },
    { $match: { "business.verification": "approved", "business.membership": "enabled",
      "business.noExpiry": { $ne: true }, $expr: { $eq: ["$business.owner", "$buyer"] } } },
    { $sort: { createdAt: 1, _id: 1 } },
    { $limit: 25 },
    { $project: { _id: 1 } },
  ]);
  const results = await Promise.allSettled(orders.map(async ({ _id }) => {
    try {
      await fulfillBusinessMembership(_id);
    } catch (error) {
      await PaymentOrder.updateOne({ ...pendingBusinessFulfillment, _id }, {
        $max: { fulfillmentRetryAfter: new Date(+now + 5 * 60_000) },
      });
      throw error;
    }
  }));
  return { attempted: orders.length, failed: results.filter(({ status }) => status === "rejected").length };
};

export const revokeRefundedBusinessMembership = async (orderId, state, reference) => mongoose.connection.transaction(async (session) => {
  const order = await PaymentOrder.findOne({ _id: orderId, type: "business_membership", status: { $in: ["paid", "disputed"] } })
    .select("+checkoutReserved").session(session);
  if (!order || order.adjustment?.reference === reference) return;
  order.adjustment = { state, reference, recordedAt: new Date() };
  if (state === "refunded" || state === "disputed") {
    if (order.fulfillment?.status === "active") {
      await BusinessMembership.updateOne({ _id: order.target, owner: order.buyer }, {
        $set: { membership: "suspended" },
        $push: { history: { action: "payment_review_required", reason: state, at: new Date() } },
        $inc: { __v: 1 },
      }, { session });
    }
    order.status = state;
    order.fulfillment.status = "revoked";
    order.checkoutReserved = undefined;
    if (state === "refunded" && order.membershipRefund?.requestedAt) order.membershipRefund.status = "completed";
  }
  await order.save({ session });
});
