import mongoose from "mongoose";
import PaymentOrder from "../models/paymentOrderModel.js";
import User from "../models/userModel.js";
import { AuctionMembership } from "../models/auctionMembershipModel.js";
import { hasApprovedAuctionBidAccess } from "../utils/auctionAccess.js";

export const isEligibleAuctionMember = (user) => user?.status === "active" &&
  user.role === "dealer" && user.dealerInfo?.verified === true && hasApprovedAuctionBidAccess(user);

export const hasCurrentAuctionMembership = (member, now = new Date()) =>
  member?.status === "approved" && Boolean(member.startsAt && member.expiresAt) && member.startsAt <= now && member.expiresAt > now;

export async function passesAuctionMembershipGate(user, enforced = process.env.AUCTION_PAID_MEMBERSHIP_REQUIRED === "true") {
  if (!enforced || user?.role === "admin") return true;
  if (!isEligibleAuctionMember(user)) return false;
  return hasCurrentAuctionMembership(await AuctionMembership.findOne({ owner: user._id }).select("status startsAt expiresAt").lean());
}

export const fulfillAuctionMembership = async (id) => mongoose.connection.transaction(async (session) => {
  const order = await PaymentOrder.findOne({ _id: id, type: "auction_membership", status: "paid" })
    .select("+checkoutReserved").session(session);
  if (!order || order.fulfillment?.status) return;
  const member = await AuctionMembership.findOne({ _id: order.target, owner: order.buyer, status: "approved" }).session(session);
  const user = await User.findById(order.buyer).select("role status dealerInfo.verified auctionCapabilities").session(session);
  if (!member || !isEligibleAuctionMember(user)) return;
  const now = new Date();
  const current = member.expiresAt > now;
  member.startsAt = current ? member.startsAt : now;
  member.expiresAt = new Date(+(current ? member.expiresAt : now) + order.productSnapshot.durationDays * 86400000);
  order.fulfillment = { status: "active", activatedAt: now, expiresAt: member.expiresAt };
  order.checkoutReserved = undefined;
  await member.save({ session });
  await order.save({ session });
});

export const reconcileAuctionMembershipRefund = async (id, state, reference) => mongoose.connection.transaction(async (session) => {
  const order = await PaymentOrder.findOne({ _id: id, type: "auction_membership", status: { $in: ["paid", "disputed"] } })
    .select("+checkoutReserved").session(session);
  if (!order || order.adjustment?.reference === reference) return;
  order.adjustment = { state, reference, recordedAt: new Date() };
  if (state === "refunded" || state === "disputed") {
    if (order.fulfillment?.status === "active") await AuctionMembership.updateOne({ _id: order.target, owner: order.buyer },
      { $set: { status: "suspended" } }, { session });
    order.status = state;
    order.fulfillment = { ...order.fulfillment?.toObject?.(), status: "revoked" };
    order.checkoutReserved = undefined;
  }
  await order.save({ session });
});
