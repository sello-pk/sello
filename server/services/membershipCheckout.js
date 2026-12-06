import PaymentOrder from "../models/paymentOrderModel.js";
import { createSafepayCheckout } from "./safepayCheckout.js";

const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };

export const hostedMembershipCheckout = async (order, config, returnPath) => {
  if (order.safepayTracker && order.safepayEnvironment !== config.environment) fail(409, "This order belongs to a different payment environment.");
  const gateway = createSafepayCheckout(config);
  let tracker = order.safepayTracker;
  if (!tracker) {
    const at = new Date();
    const claim = await PaymentOrder.updateOne({
      _id: order._id, status: "draft", $or: [{ checkoutClaimedAt: { $exists: false } }, { checkoutClaimedAt: { $lt: new Date(+at - 60000) } }],
    }, { $set: { checkoutClaimedAt: at } });
    if (!claim.modifiedCount) fail(409, "Checkout is being prepared. Try again shortly.");
    const claimed = { _id: order._id, status: "draft", checkoutClaimedAt: at };
    try { tracker = await gateway.createTracker(order); }
    catch {
      await PaymentOrder.updateOne(claimed, { $unset: { checkoutClaimedAt: 1 } });
      fail(502, "Safepay could not prepare checkout.");
    }
    const result = await PaymentOrder.updateOne(claimed, {
      $set: { safepayTracker: tracker, safepayEnvironment: config.environment, status: "awaiting_payment" },
      $unset: { checkoutClaimedAt: 1 },
    });
    if (!result.modifiedCount) fail(409, "Checkout changed. Reload the page.");
  }
  return gateway.getHostedUrl(order, tracker, returnPath);
};
