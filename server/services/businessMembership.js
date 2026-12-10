import mongoose from "mongoose";
import PaymentOrder from "../models/paymentOrderModel.js";
import { BusinessMembership } from "../models/businessMembershipModel.js";
import { hasActiveBusinessMembership } from "./businessMembershipRules.js";

export const fulfillBusinessMembership = async (id) => mongoose.connection.transaction(async (session) => {
  const order = await PaymentOrder.findOne({ _id: id, type: "business_membership", status: "paid" }).select("+checkoutReserved").session(session);
  if (!order || order.fulfillment?.status) return;
  const business = await BusinessMembership.findOne({ _id: order.target, owner: order.buyer }).session(session);
  if (!business || business.verification !== "approved" || business.membership !== "enabled" || business.requiresActivationApproval) return;
  const now = new Date();
  const startsAt = hasActiveBusinessMembership(business, now)
    ? new Date(Math.min(+business.startsAt, +now)) : now;
  const termStart = business.expiresAt > now ? business.expiresAt : now;
  const expiresAt = new Date(+termStart + order.productSnapshot.durationDays * 86400000);
  const graceUntil = new Date(+expiresAt + order.productSnapshot.graceDays * 86400000);
  business.set({ startsAt, expiresAt, graceUntil, planSnapshot: order.productSnapshot });
  order.fulfillment = { status: "active", activatedAt: now, expiresAt };
  order.checkoutReserved = undefined;
  await business.save({ session });
  await order.save({ session });
});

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
  }
  await order.save({ session });
});
