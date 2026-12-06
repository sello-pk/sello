import PaymentOrder from "../models/paymentOrderModel.js";
import { createSafepayCheckout, getSafepayConfig } from "./safepayCheckout.js";

const closedTrackerStatuses = {
  TRACKER_CANCELLED: "cancelled",
  TRACKER_EXPIRED: "expired",
  TRACKER_VOIDED: "cancelled",
};
export const safepayAdjustmentStates = {
  TRACKER_REFUNDED: "refunded",
  TRACKER_PARTIAL_REFUND: "partial_refund",
  TRACKER_DISPUTED: "disputed",
};

export const fetchOrderTracker = async (order) => {
  const config = getSafepayConfig();
  if (!order.safepayTracker || !config || config.environment !== (order.safepayEnvironment || "sandbox")) return null;
  const tracker = await createSafepayCheckout(config).fetchTracker(order.safepayTracker);
  const quote = tracker?.purchase_totals?.quote_amount;
  return tracker?.token === order.safepayTracker && tracker.environment === config.environment &&
    tracker.mode === "payment" && quote?.amount === order.amountPaisas && quote.currency === order.currency ? tracker : null;
};

export const reconcilePendingFeaturedCheckout = async (order) => {
  if (order.status !== "awaiting_payment" || !order.safepayTracker) return order;
  let tracker;
  try {
    tracker = await fetchOrderTracker(order);
  } catch {
    return order;
  }
  const status = closedTrackerStatuses[tracker?.state];
  if (!status) return order;
  return await PaymentOrder.findOneAndUpdate({
    _id: order._id, status: "awaiting_payment", safepayTracker: order.safepayTracker,
  }, {
    $set: { status },
    $unset: { checkoutReserved: 1 },
  }, { new: true }) || await PaymentOrder.findById(order._id) || order;
};
