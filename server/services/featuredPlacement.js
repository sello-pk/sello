import mongoose from "mongoose";
import Car from "../models/carModel.js";
import PaymentOrder from "../models/paymentOrderModel.js";
import { invalidateCache } from "../middlewares/cacheMiddleware.js";

export const hasPaidFeatured = (car, now = new Date()) =>
  car.status === "active" && !car.isSold && !car.saleInProgress && car.isApproved !== false &&
  car.paidFeatured?.expiresAt > now;

const invalidatePlacement = (carId) => Promise.all([
  invalidateCache("cache:cars:list:*"),
  invalidateCache(`cache:cars:${carId}`),
]);

export const fulfillFeaturedOrder = async (orderId) => {
  const session = await mongoose.startSession();
  let carId;
  try {
    await session.withTransaction(async () => {
      carId = undefined;
      const order = await PaymentOrder.findOne({
        _id: orderId, type: "featured_listing", status: "paid",
      }).select("+checkoutReserved").session(session);
      if (!order) return;
      if (order.fulfillment?.status === "active") {
        carId = order.target;
        return;
      }
      if (order.fulfillment?.status === "needs_review") return;

      const { durationDays, placements } = order.productSnapshot;
      const now = new Date();
      const expiresAt = new Date(now.getTime() + durationDays * 86_400_000);
      const car = await Car.updateOne({
        _id: order.target, postedBy: order.buyer, status: "active",
        isSold: { $ne: true }, saleInProgress: { $ne: true }, isApproved: { $ne: false }, featured: { $ne: true },
        $or: [
          { "paidFeatured.expiresAt": { $exists: false } },
          { "paidFeatured.expiresAt": { $lte: now } },
        ],
      }, {
        $set: { paidFeatured: { order: order._id, expiresAt, placements } },
      }, { session });

      order.fulfillment = car.modifiedCount
        ? { status: "active", activatedAt: now, expiresAt }
        : { status: "needs_review" };
      order.checkoutReserved = undefined;
      await order.save({ session });
      if (car.modifiedCount) carId = order.target;
    });
  } finally {
    await session.endSession();
  }
  if (carId) await invalidatePlacement(carId);
};

export const recordFeaturedAdjustment = async (orderId, adjustment) => {
  const session = await mongoose.startSession();
  let target;
  try {
    await session.withTransaction(async () => {
      target = undefined;
      const order = await PaymentOrder.findOne({
        _id: orderId, type: "featured_listing", status: { $in: ["paid", "disputed"] },
      }).session(session);
      if (!order || order.adjustment?.state === adjustment.state) return;
      if (adjustment.state === "partial_refund" && order.status !== "paid") return;
      order.adjustment = { ...adjustment, recordedAt: new Date() };
      if (adjustment.state !== "partial_refund") {
        await Car.updateOne({ _id: order.target, "paidFeatured.order": order._id }, {
          $unset: { paidFeatured: 1 },
        }, { session });
        order.status = adjustment.state;
        order.fulfillment.status = "revoked";
        target = order.target;
      }
      await order.save({ session });
    });
  } finally {
    await session.endSession();
  }
  if (target) await invalidatePlacement(target);
};
