import mongoose from "mongoose";
import PaymentOrder from "../models/paymentOrderModel.js";
import { isEligibleInspectionProvider } from "./inspectionProviderEligibility.js";
import { InspectionProvider, MarketplaceInspectionBooking as Booking } from "../models/inspectionMarketplaceModel.js";
import { canConfirmInspectionPaymentHold } from "./inspectionAvailability.js";
import { notifyInspection } from "./inspectionNotifications.js";
import { reverseInspectionWalletCredit } from "./inspectionWallet.js";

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
    session, available ? provider.owner : undefined);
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
    if (state === "refunded") booking.cancellation = { at: booking.cancellation?.at || now, refundRequired: false };
    await booking.save({ session });
    await notifyInspection(booking, "Inspection payment updated", state === "refunded"
      ? "Safepay confirmed a refund for your inspection." : "Your inspection payment is disputed.", session);
  }
  await order.save({ session });
});
