import { createHmac, timingSafeEqual } from "node:crypto";
import mongoose from "mongoose";
import PaymentOrder from "../models/paymentOrderModel.js";
import { fulfillFeaturedOrder, recordFeaturedAdjustment } from "../services/featuredPlacement.js";
import { fulfillInspectionOrder, reconcileInspectionRefund } from "../services/inspectionPayment.js";
import { fulfillBusinessMembership, revokeRefundedBusinessMembership } from "../services/businessMembership.js";
import { fulfillAuctionMembership, reconcileAuctionMembershipRefund } from "../services/auctionMembership.js";
import { AUCTION_FUND_TYPES, fulfillAuctionFunds, recordAuctionFundsAdjustment } from "../services/paymentMethods.js";
import { fetchOrderTracker, safepayAdjustmentStates } from "../services/featuredSafepayStatus.js";
import { createSafepayCheckout, getSafepayConfig } from "../services/safepayCheckout.js";

export const safepayWebhook = async (req, res, next) => {
  const config = getSafepayConfig();
  const secret = config?.webhookSecret;
  if (!config || !secret) return res.sendStatus(503);

  const signature = req.get("X-SFPY-SIGNATURE");
  if (!Buffer.isBuffer(req.body) || !/^[\da-f]{128}$/i.test(signature || "")) {
    return res.sendStatus(400);
  }
  const expected = createHmac("sha512", secret).update(req.body).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, "hex"))) return res.sendStatus(400);

  let event;
  try {
    event = JSON.parse(req.body.toString("utf8"));
  } catch {
    return res.sendStatus(400);
  }
  if (!event || typeof event.type !== "string") return res.sendStatus(400);
  if (!["payment.succeeded", "payment.failed", "payment.refunded"].includes(event.type)) return res.sendStatus(204);

  const payment = event.data;
  const orderId = payment?.metadata?.order_id;
  if (typeof payment?.tracker !== "string" || !/^track_[\w-]{1,100}$/.test(payment.tracker) ||
      typeof event.token !== "string" || !/^evt_[\w-]{1,100}$/.test(event.token)) return res.sendStatus(400);
  const trackerMatch = {
    safepayTracker: payment.tracker,
    safepayEnvironment: config.environment === "sandbox" ? { $in: ["sandbox", null] } : "production",
  };
  if (event.type === "payment.failed") {
    try {
      const occurredAt = new Date(Number(event.created_at?.seconds) * 1000);
      if (!Number.isFinite(occurredAt.getTime())) return res.sendStatus(400);
      await PaymentOrder.updateOne({
        ...trackerMatch, status: "awaiting_payment",
        $or: [{ "payment.lastFailureAt": { $exists: false } }, { "payment.lastFailureAt": { $lt: occurredAt } }],
      }, { $set: { "payment.lastFailureAt": occurredAt, "payment.lastFailureEvent": event.token } });
      return res.sendStatus(204);
    } catch (error) {
      return next(error);
    }
  }
  if (event.type === "payment.refunded") {
    try {
      const order = await PaymentOrder.findOne(trackerMatch).select("+safepayTracker");
      if (!order) return res.sendStatus(204);
      if (event.data.currency !== order.currency) return res.sendStatus(400);
      const tracker = await fetchOrderTracker(order);
      const state = safepayAdjustmentStates[tracker?.state];
      if (!state) return res.sendStatus(409);
      if (order.type === "inspection_booking") await reconcileInspectionRefund(order._id, state, event.token);
      else if (order.type === "business_membership") await revokeRefundedBusinessMembership(order._id, state, event.token);
      else if (order.type === "auction_membership") await reconcileAuctionMembershipRefund(order._id, state, event.token);
      else if (AUCTION_FUND_TYPES.includes(order.type)) await recordAuctionFundsAdjustment(order._id, state, event.token);
      else await recordFeaturedAdjustment(order._id, { state, reference: event.token });
      return res.sendStatus(204);
    } catch (error) {
      return next(error);
    }
  }
  if ((orderId != null && !mongoose.isObjectIdOrHexString(orderId)) ||
      payment.state !== "TRACKER_ENDED" || !Number.isSafeInteger(payment.amount)) {
    return res.sendStatus(400);
  }

  try {
    const match = orderId == null ? trackerMatch : { _id: orderId, ...trackerMatch };
    const order = await PaymentOrder.findOne(match).select("amountPaisas currency status type fulfillment.status").lean();
    if (!order) return res.sendStatus(204);
    if (order.amountPaisas !== payment.amount || order.currency !== payment.currency) {
      return res.sendStatus(400);
    }
    const fulfill = { inspection_booking: fulfillInspectionOrder, business_membership: fulfillBusinessMembership,
      featured_listing: fulfillFeaturedOrder, auction_membership: fulfillAuctionMembership,
      auction_token_card: fulfillAuctionFunds, wallet_deposit_card: fulfillAuctionFunds }[order.type];
    if (!fulfill) return res.sendStatus(204);
    if (order.status === "paid") {
      if (order.type === "business_membership" && order.fulfillment?.status) return res.sendStatus(204);
      await fulfill(order._id);
      return res.sendStatus(204);
    }

    let tracker;
    try {
      tracker = await createSafepayCheckout(config).fetchTracker(payment.tracker);
    } catch {
      return res.sendStatus(502);
    }
    const quote = tracker?.purchase_totals?.quote_amount;
    if (tracker?.token !== payment.tracker || tracker.environment !== config.environment ||
        tracker.mode !== "payment" || tracker.state !== "TRACKER_ENDED" ||
        quote?.amount !== order.amountPaisas || quote?.currency !== order.currency) {
      return res.sendStatus(409);
    }

    const payableStatus = order.type === "inspection_booking"
      ? { $in: ["awaiting_payment", "expired"] }
      : "awaiting_payment";
    await PaymentOrder.updateOne({ ...match, status: payableStatus }, {
      $set: { status: "paid", "payment.eventId": event.token, "payment.verifiedAt": new Date() },
    });
    await fulfill(order._id);
    return res.sendStatus(204);
  } catch (error) {
    if (error.code === 11000 && error.keyPattern?.["payment.eventId"]) return res.sendStatus(409);
    return next(error);
  }
};
