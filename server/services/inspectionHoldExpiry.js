import mongoose from "mongoose";
import PaymentOrder from "../models/paymentOrderModel.js";
import { InspectionProvider, MarketplaceInspectionBooking as Booking } from "../models/inspectionMarketplaceModel.js";
import { inspectionHoldExpiryOutcome } from "./inspectionAvailability.js";
import { notifyInspection } from "./inspectionNotifications.js";

const batchSize = 100;

/** Transition elapsed payment holds without relying on an availability request. */
export const expireInspectionPaymentHolds = async (now = new Date()) => {
  if (mongoose.connection.readyState !== 1) return { scanned: 0, transitioned: 0 };
  const candidates = await Booking.find({ status: "held", holdUntil: { $lte: now } })
    .select("_id").sort({ holdUntil: 1 }).limit(batchSize).lean();
  let transitioned = 0;

  for (const { _id } of candidates) {
    const changed = await mongoose.connection.transaction(async (session) => {
      const booking = await Booking.findOne({ _id, status: "held", holdUntil: { $lte: now } }).session(session);
      if (!booking) return false;
      const order = booking.order
        ? await PaymentOrder.findOne({ _id: booking.order, target: booking._id, type: "inspection_booking" }).session(session)
        : null;
      const outcome = inspectionHoldExpiryOutcome(booking, order?.status, now);
      if (!outcome) return false;

      await InspectionProvider.updateOne({ _id: booking.provider }, { $inc: { scheduleVersion: 1, __v: 1 } }, { session });
      if (outcome === "needs_reschedule") {
        order.fulfillment = { status: "needs_review" };
        await order.save({ session });
        booking.status = "needs_reschedule";
      } else {
        booking.status = "expired";
        if (order && ["draft", "awaiting_payment"].includes(order.status)) {
          order.status = "expired";
          await order.save({ session });
        }
      }
      await booking.save({ session });
      const checking = outcome === "expired" && order?.status === "manual_review";
      await notifyInspection(booking, checking ? "Inspection time passed" : outcome === "expired" ? "Inspection payment hold expired" : "Inspection payment needs review",
        checking ? "The booked time passed while SELLO was checking your receipt. When the payment is confirmed, you can choose another time or a full refund."
        : outcome === "expired"
          ? "Your payment hold expired before payment was verified. Choose another available appointment to book."
          : "Payment was recorded after the appointment hold expired. SELLO needs to arrange another appointment or a refund.",
        session);
      return true;
    });
    if (changed) transitioned += 1;
  }
  return { scanned: candidates.length, transitioned };
};
