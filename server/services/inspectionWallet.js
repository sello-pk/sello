import { Wallet } from "../models/paymentModel.js";
import { WalletTransaction } from "../models/auctionModel.js";
import PaymentOrder from "../models/paymentOrderModel.js";

export async function creditInspectionWallet(booking, owner, session) {
  const amount = booking.providerPayablePaisas;
  if (!(amount > 0) || booking.walletCredit?.creditedAt || booking.settlement?.reference) return false;
  if (!owner || booking.providerDecision?.status !== "accepted" || booking.cancellation?.refundRequired) return false;

  // Write the payment row so a concurrent dispute and report completion serialize.
  const payment = await PaymentOrder.updateOne({
    _id: booking.order, target: booking._id, buyer: booking.customer, type: "inspection_booking",
    status: "paid", "fulfillment.status": "active", "adjustment.state": { $exists: false },
  }, { $inc: { __v: 1 } }, { session });
  if (!payment.matchedCount) return false;

  const wallet = await Wallet.findOneAndUpdate({ user: owner }, {
    $inc: { inspectionBalancePaisas: amount },
    $set: { lastTransactionAt: new Date() },
  }, { upsert: true, new: true, session });
  await WalletTransaction.create([{
    user: owner, type: "inspection_credit", amount: amount / 100, balance: wallet.inspectionBalancePaisas / 100,
    reference: booking._id, referenceModel: "MarketplaceInspectionBooking",
    description: "Completed inspection earnings",
  }], { session });
  return true;
}

export async function reverseInspectionWalletCredit(booking, session) {
  if (!booking.walletCredit?.creditedAt || booking.walletCredit.reversedAt) return;
  const owner = booking.walletCredit.owner;
  const amount = booking.providerPayablePaisas;
  const wallet = await Wallet.findOneAndUpdate({ user: owner }, {
    $inc: { inspectionBalancePaisas: -amount },
  }, { new: true, session });
  if (!wallet) throw new Error("Inspection wallet missing for payment reversal.");
  await WalletTransaction.create([{
    user: owner, type: "inspection_reversal", amount: -amount / 100, balance: wallet.inspectionBalancePaisas / 100,
    reference: booking._id, referenceModel: "MarketplaceInspectionBooking",
    description: "Inspection payment refunded or disputed",
  }], { session });
  booking.walletCredit.reversedAt = new Date();
}
