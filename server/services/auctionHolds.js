import { WalletTransaction } from "../models/auctionModel.js";
import { Wallet } from "../models/paymentModel.js";

/**
 * Money still held for one bid, from the ledger: holds minus refunds already made.
 * A bid may be accepted without enough wallet balance, and then nothing is held.
 * Never infer a hold from the bid amount or from the wallet's combined total.
 */
export async function getHeldAmountForBid(bidId, session = null) {
  if (!bidId) return 0;
  const rows = await WalletTransaction.aggregate([
    { $match: { reference: bidId, referenceModel: "Bid", type: { $in: ["bid_hold", "bid_refund"] }, status: "completed" } },
    { $group: { _id: "$type", total: { $sum: { $abs: "$amount" } } } },
  ]).session(session);
  const total = (type) => Number(rows.find((row) => row._id === type)?.total || 0);
  return Math.max(0, total("bid_hold") - total("bid_refund"));
}

/** Return only what was really held for this bid. Safe to call twice. */
export async function releaseBidHold(bid, { logWalletTxn, description, session = null }) {
  const user = bid?.bidder?._id || bid?.bidder;
  if (!user) return 0;
  const held = await getHeldAmountForBid(bid._id, session);
  if (!held) return 0;
  const wallet = await Wallet.findOneAndUpdate({ user }, {
    $inc: { balance: held, totalBidHeld: -held },
    $set: { lastTransactionAt: new Date() },
  }, { new: true, session });
  if (!wallet) return 0;
  if (wallet.totalBidHeld < 0) await Wallet.updateOne({ _id: wallet._id, totalBidHeld: { $lt: 0 } }, { $set: { totalBidHeld: 0 } }, { session });
  await logWalletTxn({
    user, type: "bid_refund", amount: held, reference: bid._id, referenceModel: "Bid",
    description, currentBalance: wallet.balance - held, session,
  });
  return held;
}
