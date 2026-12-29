import mongoose from "mongoose";
import PaymentOrder from "../models/paymentOrderModel.js";
import { isEligibleInspectionProvider } from "./inspectionProviderEligibility.js";
import { InspectionProvider, MarketplaceInspectionBooking as Booking } from "../models/inspectionMarketplaceModel.js";
import { canConfirmInspectionPaymentHold } from "./inspectionAvailability.js";
import { notifyInspection } from "./inspectionNotifications.js";
import { reverseInspectionWalletCredit } from "./inspectionWallet.js";
import { createSafepayCheckout, getSafepayConfig } from "./safepayCheckout.js";
import { fetchOrderTracker, safepayAdjustmentStates } from "./featuredSafepayStatus.js";
import { publicRecordFilter } from "./publicRecordVisibility.js";
import Logger from "../utils/logger.js";

export const fulfillInspectionOrder = async (orderId) => mongoose.connection.transaction(async (session) => {
  const order = await PaymentOrder.findOne({ _id: orderId, type: "inspection_booking", status: "paid" }).session(session);
  if (!order || order.fulfillment?.status) return;
  const booking = await Booking.findOne({ _id: order.target, order: order._id, customer: order.buyer }).session(session);
  if (!booking || !["held", "expired"].includes(booking.status)) return;
  const now = new Date();
  const provider = await InspectionProvider.findOneAndUpdate({ _id: booking.provider, status: "approved" }, {
    $inc: { scheduleVersion: 1, __v: 1 },
  }, { session, new: true });
  // A verified payment received after the hold expires is recorded for review,
  // never as confirmation, even if the slot happens to remain open.
  let available = Boolean(provider && canConfirmInspectionPaymentHold(booking, now) && booking.startsAt > now);
  if (available) available = await isEligibleInspectionProvider(provider, now, session);
  booking.status = available ? "confirmed" : "needs_reschedule";
  order.fulfillment = { status: available ? "active" : "needs_review", activatedAt: available ? now : undefined };
  await booking.save({ session });
  await order.save({ session });
  const awaitsProvider = booking.providerDecision?.status === "pending";
  const latePayment = booking.status === "needs_reschedule" && booking.holdUntil <= now;
  await notifyInspection(booking, available && !awaitsProvider ? "Inspection confirmed" : "Inspection payment received",
    available ? awaitsProvider ? "Your payment was verified and the provider will review the appointment." : "Your vehicle inspection appointment is confirmed."
      : latePayment ? "Payment was verified after the appointment hold expired. SELLO needs to arrange another appointment or a refund."
        : "The original slot is unavailable. SELLO needs to arrange another appointment or a refund.",
    session, {
      provider: available ? "You have a new paid inspection booking. Open it to accept or decline." : "A payment arrived for an appointment that is no longer available. SELLO is arranging it with the customer.",
      admin: available ? "Payment verified and the booking is confirmed." : "Payment verified, but the appointment is no longer available. A new appointment or a refund is needed.",
    });
});

/** SELLO could not find the money for a receipt: free the time, so the customer can book again. */
export const rejectInspectionPayment = async (orderId) => mongoose.connection.transaction(async (session) => {
  const booking = await Booking.findOne({ order: orderId, status: "held" }).session(session);
  if (!booking) return;
  await InspectionProvider.updateOne({ _id: booking.provider }, { $inc: { scheduleVersion: 1, __v: 1 } }, { session });
  booking.status = "expired";
  await booking.save({ session });
});

export const reconcileInspectionRefund = async (orderId, state, reference) => mongoose.connection.transaction(async (session) => {
  const order = await PaymentOrder.findOne({ _id: orderId, type: "inspection_booking", status: { $in: ["paid", "disputed"] } }).session(session);
  if (!order || (order.adjustment?.reference === reference && order.adjustment?.state === state)) return;
  const booking = await Booking.findOne({ _id: order.target, order: order._id }).session(session);
  if (!booking) return;
  const now = new Date();
  order.adjustment = { state, reference, recordedAt: now };
  if (state === "refunded" || state === "disputed") {
    await reverseInspectionWalletCredit(booking, session);
    if (order.inspectionRefund?.requestedAt) order.inspectionRefund.status = state === "refunded" ? "completed" : "disputed";
    order.status = state;
    order.fulfillment.status = "revoked";
    if (["held", "confirmed", "needs_reschedule"].includes(booking.status)) {
      await InspectionProvider.updateOne({ _id: booking.provider }, { $inc: { scheduleVersion: 1, __v: 1 } }, { session });
      booking.status = "cancelled";
    }
    if (state === "refunded") booking.set({ "cancellation.at": booking.cancellation?.at || now, "cancellation.refundRequired": false });
    await booking.save({ session });
    await notifyInspection(booking, "Inspection payment updated", state === "refunded"
      ? "Safepay confirmed a refund for your inspection." : "Your inspection payment is disputed.", session);
  }
  await order.save({ session });
});

const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };

/** Ask Safepay to return the full customer payment for a cancelled booking, once. */
export const requestInspectionRefund = async (bookingId, requestedBy) => {
  const booking = await Booking.findOne({ _id: bookingId, status: "cancelled", "cancellation.refundRequired": true });
  if (!booking?.order) fail(409, "This booking has no cancellation awaiting a refund.");
  const order = await PaymentOrder.findOne({ _id: booking.order, target: booking._id, type: "inspection_booking", status: "paid" })
    .select("+safepayTracker");
  if (order?.manualPayment?.method) fail(409, "The customer did not pay by card. Send the money back, then record the transfer reference.");
  const config = getSafepayConfig();
  if (!order?.safepayTracker || !config || config.environment !== order.safepayEnvironment) fail(409, "Use Safepay dashboard reconciliation for this payment.");
  if (order.inspectionRefund?.requestedAt || order.adjustment?.state) fail(409, "A refund or adjustment already needs reconciliation.");
  const tracker = await fetchOrderTracker(order).catch(() => fail(502, "Could not verify the original Safepay payment."));
  if (tracker?.state !== "TRACKER_ENDED") fail(409, "Safepay does not report an unadjusted captured payment.");
  const claim = await PaymentOrder.updateOne({
    _id: order._id, status: "paid", "adjustment.state": { $exists: false },
    "inspectionRefund.requestedAt": { $exists: false },
  }, { $set: { inspectionRefund: { requestedAt: new Date(), requestedBy, amountPaisas: order.amountPaisas, status: "pending" } } });
  if (!claim.modifiedCount) fail(409, "This payment has a refund or adjustment already in progress.");
  try {
    await createSafepayCheckout(config).requestFullRefund(order);
  } catch {
    await PaymentOrder.updateOne({ _id: order._id, "inspectionRefund.status": "pending" }, { $set: { "inspectionRefund.status": "needs_review" } });
    fail(502, "The refund result is uncertain. Check Safepay before attempting any refund outside SELLO.");
  }
  return "pending";
};

const statusDue = (now) => ({ $or: [{ "payment.nextStatusCheckAt": null }, { "payment.nextStatusCheckAt": { $lte: now } }] });

// Safety net for missed Safepay webhooks and refunds that could not start when
// the customer chose. Only the authenticated Safepay API can settle an order.
export const reconcileInspectionPayments = async (now = new Date()) => {
  const config = getSafepayConfig();
  if (!config || mongoose.connection.readyState !== 1) return;
  const waiting = await Booking.find({ status: "cancelled", "cancellation.choice": { $exists: true }, "cancellation.refundRequired": true, order: { $exists: true } })
    .select("order").sort({ "cancellation.chosenAt": -1 }).limit(100).lean();
  const recent = new Date(+now - 86400000);
  const orders = await PaymentOrder.find({
    type: "inspection_booking", safepayEnvironment: config.environment, safepayTracker: { $type: "string" },
    "adjustment.state": { $exists: false },
    $or: [
      { status: { $in: ["awaiting_payment", "expired"] }, createdAt: { $gt: recent } },
      { status: "paid", "fulfillment.status": { $exists: false }, createdAt: { $gt: recent } },
      { status: "paid", "inspectionRefund.status": { $in: ["pending", "needs_review"] }, "inspectionRefund.manualReference": { $exists: false } },
      { status: "paid", _id: { $in: waiting.map((row) => row.order) }, "inspectionRefund.requestedAt": { $exists: false } },
    ],
    $and: [...publicRecordFilter().$and, statusDue(now)],
  }).sort({ "payment.nextStatusCheckAt": 1, _id: 1 }).limit(10).select("+safepayTracker");
  for (const order of orders) {
    const wait = order.status === "paid" ? 300000 : 60000;
    const claim = await PaymentOrder.updateOne({ _id: order._id, ...statusDue(now) }, { $set: { "payment.nextStatusCheckAt": new Date(+now + wait) } });
    if (!claim.modifiedCount) continue;
    try {
      if (order.status === "paid" && !order.fulfillment?.status) {
        await fulfillInspectionOrder(order._id);
      } else {
        const tracker = await fetchOrderTracker(order);
        if (order.status === "paid") {
          const state = safepayAdjustmentStates[tracker?.state];
          if (state) await reconcileInspectionRefund(order._id, state, tracker.token);
          else if (!order.inspectionRefund?.requestedAt) await requestInspectionRefund(order.target, order.buyer);
        } else if (tracker?.state === "TRACKER_ENDED") {
          await PaymentOrder.updateOne({ _id: order._id, status: { $in: ["awaiting_payment", "expired"] }, safepayTracker: order.safepayTracker }, {
            $set: { status: "paid", "payment.verifiedAt": new Date(), "payment.verificationSource": "safepay_tracker" },
          });
          await fulfillInspectionOrder(order._id);
        }
      }
    } catch (error) {
      Logger.warn("Inspection payment check will retry", { order: String(order._id), message: error.message });
    }
  }
};
