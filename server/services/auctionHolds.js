import mongoose from "mongoose";
import { AuctionCar, Bid, ProxyBid, TokenPayment, WalletTransaction } from "../models/auctionModel.js";
import { Wallet } from "../models/paymentModel.js";
import { returnDeposits } from "./auctionFinance.js";

/** Run one money action completely or not at all. */
export async function runInTransaction(work) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => { result = await work(session); });
    return result;
  } finally {
    await session.endSession();
  }
}

/** An expected refusal: the caller shows this message instead of a general error. */
export const refuse = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

/** A whole, positive PKR amount, or null. */
export const parseMoney = (value) => {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const amount = Number(value);
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
};

/**
 * Add one ledger entry. The balance shown is the wallet's real balance after the change,
 * so update the wallet first. currentBalance (before the change) may be passed instead.
 */
export async function logWalletTxn({
  user, type, amount, reference, referenceModel, description, status = "completed", currentBalance, session = null, staff = {},
}) {
  const balance = typeof currentBalance === "number"
    ? currentBalance + amount
    : Number((await Wallet.findOne({ user }).session(session).select("balance").lean())?.balance || 0);
  return new WalletTransaction({
    user, type, amount, balance, reference, referenceModel, description, status, ...staff,
  }).save({ session });
}

/** Change a wallet balance in one step. A debit is refused when the balance is too low. */
export async function changeWalletBalance(user, amount, { totals = {}, session = null, message } = {}) {
  const wallet = await Wallet.findOneAndUpdate(
    amount < 0 ? { user, balance: { $gte: -amount } } : { user },
    { $inc: { balance: amount, ...totals }, $set: { lastTransactionAt: new Date() } },
    { new: true, session, ...(amount < 0 ? {} : { upsert: true, setDefaultsOnInsert: true }) },
  );
  if (!wallet) throw refuse(message || "The wallet balance is too low for this action");
  return wallet;
}

/** Credit a verified token deposit to the wallet exactly once. */
export async function creditVerifiedTokenPayment(paymentId, user) {
  const pending = await TokenPayment.exists({ _id: paymentId, user, status: "verified", walletCreditedAt: null });
  if (!pending) return Wallet.findOne({ user }).lean();
  return runInTransaction(async (session) => {
    const payment = await TokenPayment.findOneAndUpdate(
      { _id: paymentId, user, status: "verified", walletCreditedAt: null },
      { $set: { walletCreditedAt: new Date(), walletCreditError: "" } },
      { new: true, session },
    );
    if (!payment) return Wallet.findOne({ user }).session(session).lean();
    const credited = await WalletTransaction.findOne({
      user, type: "token_deposit", reference: payment._id, referenceModel: "TokenPayment", amount: { $gt: 0 },
    }).session(session).lean();
    if (credited) {
      await TokenPayment.updateOne({ _id: payment._id }, { $set: {
        walletCreditedAt: credited.createdAt || new Date(), walletTransactionId: credited._id,
      } }, { session });
      return Wallet.findOne({ user }).session(session).lean();
    }
    const amount = Number(payment.amount || 0);
    const wallet = await changeWalletBalance(user, amount, { totals: { totalDeposited: amount }, session });
    const entry = await logWalletTxn({
      user, type: "token_deposit", amount, reference: payment._id, referenceModel: "TokenPayment",
      description: "Verified token deposit credited to wallet", session,
    });
    await TokenPayment.updateOne({ _id: payment._id }, { $set: { walletTransactionId: entry._id } }, { session });
    return wallet;
  });
}

/** Credit every verified token deposit that has not reached the wallet yet. */
export async function syncVerifiedTokenCredits(user) {
  const waiting = await TokenPayment.find({ user, status: "verified", walletCreditedAt: null })
    .select("_id").sort({ createdAt: 1 }).lean();
  for (const payment of waiting) await creditVerifiedTokenPayment(payment._id, user);
  return Wallet.findOne({ user }).lean();
}

/** Close a lot without a sale: return the held bid, stop automatic bids, then set the new status. */
export async function closeLotWithoutSale(lotId, status, { from, description }) {
  return runInTransaction(async (session) => {
    const lot = await AuctionCar.findOneAndUpdate(
      { _id: lotId, ...(from ? { status: { $in: from } } : {}) },
      { $set: { status } }, { new: true, session },
    );
    if (!lot) return null;
    const leading = await Bid.findOne({ auctionCar: lot._id, isWinning: true }).session(session);
    await releaseBidHold(leading, { logWalletTxn, description, session });
    await returnDeposits(lot._id, session);
    await ProxyBid.updateMany({ auctionCar: lot._id }, { $set: { isActive: false } }, { session });
    return lot;
  });
}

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
    description, session,
  });
  return held;
}
