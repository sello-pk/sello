/**
 * Auction engine – bid validation, anti-sniping, proxy bids, finalization, escrow.
 * Controller calls these; no HTTP or req/res here.
 */
import { AUCTION_CONFIG } from "../config/auctionConfig.js";
import mongoose from "mongoose";
import {
  Auction,
  AuctionCar,
  Bid,
  ProxyBid,
  TokenPayment,
  Escrow,
  AuctionSettings,
  WalletTransaction,
} from "../models/auctionModel.js";
import { Wallet } from "../models/paymentModel.js";
import User from "../models/userModel.js";
import Car from "../models/carModel.js";
import Notification from "../models/notificationModel.js";
import { evaluateAuctionBidAccess } from "../utils/auctionAccess.js";
import { passesAuctionMembershipGate } from "./auctionMembership.js";
import { loadAccountFeatureEligibility } from "./dealerFeatureEligibility.js";
import {
  changeWalletBalance, creditVerifiedTokenPayment, getHeldAmountForBid, parseMoney, releaseBidHold, runInTransaction,
} from "./auctionHolds.js";
import Logger from "../utils/logger.js";

const { MIN_BID_INCREMENT, ANTI_SNIPE_WINDOW_SECONDS, ANTI_SNIPE_EXTENSION_SECONDS, ESCROW_PAYMENT_DEADLINE_HOURS, MAX_PAYMENT_HOURS } = AUCTION_CONFIG;

const SETTINGS_DEFAULTS = {
  minBidIncrement: AUCTION_CONFIG.MIN_BID_INCREMENT ?? 50000,
  antiSnipeTriggerSeconds: AUCTION_CONFIG.ANTI_SNIPE_TRIGGER_SECONDS ?? AUCTION_CONFIG.ANTI_SNIPE_WINDOW_SECONDS ?? 120,
  antiSnipeExtensionSeconds: AUCTION_CONFIG.ANTI_SNIPE_EXTENSION_SECONDS ?? 120,
  paymentWindowHours: ESCROW_PAYMENT_DEADLINE_HOURS,
  tokenDepositPercent: 0,
  maxProxyBid: AUCTION_CONFIG.MAX_PROXY_BID ?? 100_000_000,
  activeBidderWindowMinutes: 15,
};
let settingsCache = null;
let settingsCacheAt = 0;
const SETTINGS_CACHE_MS = 60 * 1000;
const LOSER_PARTICIPATION_FEE = 500;

/** Get merged auction settings (DB overrides + config defaults). Cached briefly. */
export async function getAuctionSettings() {
  const now = Date.now();
  if (settingsCache && now - settingsCacheAt < SETTINGS_CACHE_MS) return settingsCache;
  const doc = await AuctionSettings.findOne().sort({ updatedAt: -1 }).lean();
  settingsCache = { ...SETTINGS_DEFAULTS, ...doc };
  // An older saved value, such as the former default of 72, is never used.
  settingsCache.paymentWindowHours = Math.min(Number(settingsCache.paymentWindowHours) || MAX_PAYMENT_HOURS, MAX_PAYMENT_HOURS);
  delete settingsCache._id;
  delete settingsCache.__v;
  delete settingsCache.updatedBy;
  delete settingsCache.createdAt;
  delete settingsCache.updatedAt;
  settingsCacheAt = now;
  return settingsCache;
}

const PAYMENT_METHOD_NAMES = { jazzcash: "JazzCash", easypaisa: "EasyPaisa", bank_transfer: "Bank Transfer" };

/** Payment accounts an Admin has entered and switched on. Nothing is shown until then. */
export async function getOpenPaymentMethods() {
  const { paymentAccounts = [] } = await getAuctionSettings();
  return paymentAccounts
    .filter(({ method, enabled, accountName, accountValue }) => PAYMENT_METHOD_NAMES[method] && enabled && accountName && accountValue)
    .map(({ method, accountName, accountValue }) => ({
      id: method, name: PAYMENT_METHOD_NAMES[method], accountName, accountLabel: "Account", accountValue,
    }));
}

/** Invalidate settings cache (call after admin updates). */
export function invalidateAuctionSettingsCache() {
  settingsCache = null;
  settingsCacheAt = 0;
}

/**
 * Resolve bid increment for a lot: per-lot bidIncrement > settings > config default.
 */
function getBidIncrement(auctionCar, settingsMin) {
  if (auctionCar.bidIncrement != null && auctionCar.bidIncrement > 0) return auctionCar.bidIncrement;
  if (settingsMin != null && settingsMin > 0) return settingsMin;
  return MIN_BID_INCREMENT;
}

/**
 * Validate that a bid is allowed: auction live, car accepting bids, time window, amount >= current + increment.
 * @param {Object} auction - Auction doc (plain or populated)
 * @param {Object} auctionCar - AuctionCar doc
 * @param {number} amount - Bid amount
 * @param {number} [minIncrement] - Optional min bid increment (from settings or auctionCar.bidIncrement)
 * @returns {{ valid: boolean, message?: string }}
 */
export function validateBid(auction, auctionCar, amount, minIncrement) {
  if (!auction || !auctionCar) {
    return { valid: false, message: "Auction or auction car not found" };
  }
  if (auction.status !== "live") {
    return { valid: false, message: "Auction is not live" };
  }
  if (!["approved", "live"].includes(auctionCar.status)) {
    return { valid: false, message: "This car is not accepting bids" };
  }
  const now = new Date();
  if (new Date(auction.startTime) > now) {
    return { valid: false, message: "Auction has not started yet" };
  }
  if (new Date(auction.endTime) <= now) {
    return { valid: false, message: "Auction has already ended" };
  }
  if (!parseMoney(amount)) {
    return { valid: false, message: "Enter a valid bid amount in PKR" };
  }
  const minimum = getMinNextBid(auctionCar, minIncrement);
  if (Number(amount) < minimum) {
    return { valid: false, message: `Minimum bid is PKR ${minimum.toLocaleString()}` };
  }
  return { valid: true };
}

/**
 * True when this person listed or submitted the lot, so they may not bid on it.
 * The lot's car may be an ID or a populated document that includes postedBy.
 */
export async function isLotSeller(auctionCar, userId, session = null) {
  const id = String(userId);
  if (String(auctionCar?.submittedBy?._id || auctionCar?.submittedBy || "") === id) return true;
  const car = await Car.findById(auctionCar?.car?._id || auctionCar?.car).select("postedBy").session(session).lean();
  return String(car?.postedBy || "") === id;
}

/** A bid as other people may see it: never the bidder's name or account. */
export const publicLiveBid = (bid) => {
  if (!bid) return null;
  const { _id, auction, auctionCar, amount, bidType, isProxy, isWinning, createdAt } = bid;
  return { _id, auction, auctionCar, amount, bidType, isProxy, isWinning, createdAt, bidder: null, placedBy: null,
    bidderName: bidType === "offline" ? "Floor Bid" : "Bidder" };
};

/**
 * Get minimum next bid amount for an auction car.
 * The first bid must reach the starting price; later bids must add the increment.
 * @param {Object} auctionCar - AuctionCar doc
 * @param {number} [minIncrement] - Optional (from settings or auctionCar.bidIncrement)
 */
export function getMinNextBid(auctionCar, minIncrement) {
  const increment = getBidIncrement(auctionCar, minIncrement);
  const current = Number(auctionCar.currentBid || 0);
  return current > 0 ? current + increment : Number(auctionCar.startingBid || 0) || increment;
}

/**
 * If auction is within anti-snipe window of end, return new end time (extended). Otherwise return null.
 * @param {Object} auction - Auction doc with endTime
 * @returns {{ extended: boolean, newEndTime?: Date }}
 */
export function extendAuctionIfNeeded(auction) {
  const now = new Date();
  const endTime = new Date(auction.endTime);
  const windowMs = ANTI_SNIPE_WINDOW_SECONDS * 1000;
  if (endTime.getTime() - now.getTime() > windowMs) {
    return { extended: false };
  }
  const newEndTime = new Date(endTime.getTime() + ANTI_SNIPE_EXTENSION_SECONDS * 1000);
  return { extended: true, newEndTime };
}

/**
 * Create escrow for a winner. Caller is responsible for wallet/ledger/notify.
 * Uses paymentWindowHours from AuctionSettings (never more than 48).
 * @returns {Promise<import('../models/auctionModel.js').Escrow>}
 */
export async function createEscrowForWinner(
  auctionCarId,
  buyerId,
  amount,
  tokenDeduction,
  amountDue,
  options = {},
) {
  const { session = null, paymentHours } = options;
  const settings = await getAuctionSettings();
  const hours = paymentHours ?? settings.paymentWindowHours;
  const paymentDeadline = new Date(Date.now() + hours * 60 * 60 * 1000);
  const escrows = await Escrow.create(
    [
      {
        auctionCar: auctionCarId,
        buyer: buyerId,
        amount,
        tokenDeduction,
        amountDue,
        paymentDeadline,
        // Nothing left to pay: the money is already in escrow.
        ...(amountDue > 0 ? {} : { status: "in_escrow", paidAt: new Date() }),
      },
    ],
    { session },
  );
  return escrows[0];
}

/**
 * Apply proxy bids after a manual bid. Finds highest eligible proxy and places one bid (eBay-style).
 * @param {string} auctionCarId
 * @param {number} currentAmount
 * @param {*} excludeUserId - Bidder who just placed the bid
 * @param {*} auctionId
 * @param {{ logWalletTxn: Function, getIo?: () => any }} deps
 */
export async function applyProxyBids(auctionCarId, currentAmount, excludeUserId, auctionId, deps) {
  const { logWalletTxn, getIo } = deps || {};
  try {
    const placed = await runInTransaction(async (session) => {
      const lot = await AuctionCar.findOne({
        _id: auctionCarId, currentBid: currentAmount, status: { $in: ["approved", "live"] },
      }).session(session);
      // A newer bid already moved the price, or the lot closed. That bid runs its own proxy step.
      if (!lot) return null;
      const proxies = await ProxyBid.find({
        auctionCar: auctionCarId,
        isActive: true,
        bidder: { $ne: excludeUserId },
        maxAmount: { $gt: currentAmount },
      }).sort({ maxAmount: -1 }).session(session);

      for (const proxy of proxies) {
        const stop = () => ProxyBid.updateOne({ _id: proxy._id }, { $set: { isActive: false } }, { session });
        const proxyUser = await User.findById(proxy.bidder)
          .select("role status dealerInfo auctionCapabilities dealerFeatureBlocks").session(session);
        const access = evaluateAuctionBidAccess(proxyUser);
        const eligibility = await loadAccountFeatureEligibility(proxyUser);
        if (!proxyUser || (eligibility ? !eligibility.auctions :
            (!access.allowed || !await passesAuctionMembershipGate(proxyUser))) ||
            await isLotSeller(lot, proxy.bidder, session)) {
          await stop();
          continue;
        }
        const amount = Math.min(currentAmount + MIN_BID_INCREMENT, proxy.maxAmount);
        const wallet = await Wallet.findOne({ user: proxy.bidder }).session(session);
        if (wallet && (wallet.isActive === false || wallet.balance < amount)) {
          await stop();
          continue;
        }

        const previous = await Bid.findOne({ auctionCar: auctionCarId, isWinning: true }).session(session);
        await releaseBidHold(previous, { logWalletTxn, description: "Outbid refund (proxy)", session });
        await Bid.updateMany({ auctionCar: auctionCarId, isWinning: true }, { isWinning: false }, { session });
        const [bid] = await Bid.create([{
          auction: auctionId,
          auctionCar: auctionCarId,
          bidder: proxy.bidder,
          bidderName: "Proxy Bid",
          amount,
          bidType: "online",
          isProxy: true,
          isWinning: true,
        }], { session });
        if (wallet) {
          await changeWalletBalance(proxy.bidder, -amount, { totals: { totalBidHeld: amount }, session });
          await logWalletTxn({
            user: proxy.bidder,
            type: "bid_hold",
            amount: -amount,
            reference: bid._id,
            referenceModel: "Bid",
            description: `Proxy bid – PKR ${amount.toLocaleString()}`,
            session,
          });
        }
        const updated = await AuctionCar.findOneAndUpdate(
          { _id: auctionCarId, currentBid: currentAmount },
          { $set: { currentBid: amount, currentBidder: proxy.bidder }, $inc: { bidCount: 1 } },
          { new: true, session },
        );
        await Auction.updateOne({ _id: auctionId }, { $inc: { totalBids: 1 } }, { session });
        if (amount >= proxy.maxAmount) await stop();
        return { bid: bid.toObject(), bidCount: updated?.bidCount };
      }
      return null;
    });
    if (!placed) return;

    const io = getIo && getIo();
    if (io) {
      const event = {
        auctionCarId, auctionId, bid: publicLiveBid(placed.bid), currentBid: placed.bid.amount, bidCount: placed.bidCount,
      };
      io.to(`auction:${auctionId}`).emit("new-bid", event);
      io.to(`auction:${auctionId}`).emit("auction:bid", event);
    }
  } catch (err) {
    Logger.error("applyProxyBids error", err);
  }
}

/**
 * Settle one lot in a single transaction: sold with an escrow, or unsold with the hold returned.
 * Claiming the lot first makes a repeat safe, so an interrupted auction can be finished later.
 * @returns {Promise<{ sold: boolean, lot?: Object, escrow?: Object }>}
 */
export async function settleLot(lotId, deps) {
  const { logWalletTxn, onSold, paymentHours } = deps || {};
  const result = await runInTransaction(async (session) => {
    const lot = await AuctionCar.findOne({ _id: lotId, status: { $in: ["approved", "live"] } }).session(session);
    if (!lot) return { sold: false };
    const topBid = await Bid.findOne({ auctionCar: lot._id, isWinning: true }).sort({ amount: -1 }).session(session);
    await ProxyBid.updateMany({ auctionCar: lot._id }, { $set: { isActive: false } }, { session });

    if (!topBid?.bidder || (lot.reservePrice && topBid.amount < lot.reservePrice)) {
      lot.status = "unsold";
      await lot.save({ session });
      await releaseBidHold(topBid, { logWalletTxn, description: "Bid refund – car unsold (reserve not met)", session });
      return { sold: false, lot };
    }

    lot.status = "sold";
    lot.winner = topBid.bidder;
    lot.finalPrice = topBid.amount;
    lot.soldAt = new Date();
    await lot.save({ session });

    const held = Math.min(topBid.amount, await getHeldAmountForBid(topBid._id, session));
    const escrow = await createEscrowForWinner(
      lot._id, topBid.bidder, topBid.amount, held, Math.max(0, topBid.amount - held), { session, paymentHours },
    );
    if (held > 0) {
      // The hold already left the balance, so only the held total changes here.
      await Wallet.updateOne({ user: topBid.bidder }, { $inc: { totalBidHeld: -held } }, { session });
      await Wallet.updateOne({ user: topBid.bidder, totalBidHeld: { $lt: 0 } }, { $set: { totalBidHeld: 0 } }, { session });
      await logWalletTxn({
        user: topBid.bidder,
        type: "escrow_payment",
        amount: -held,
        reference: escrow._id,
        referenceModel: "Escrow",
        description: "Winning bid moved to escrow",
        session,
      });
    }
    return { sold: true, lot, escrow };
  });

  if (result.sold) {
    const { lot, escrow } = result;
    try {
      const { paymentWindowHours } = await getAuctionSettings();
      await Notification.create({
        title: "Auction Won!",
        message: escrow.amountDue > 0
          ? `Congratulations! You won. Remaining payment: PKR ${escrow.amountDue.toLocaleString()} due within ${paymentHours ?? paymentWindowHours} hours.`
          : "Congratulations! You won. Your wallet balance covered the full amount.",
        type: "success",
        recipient: lot.winner,
        actionUrl: `/auctions/result?car_id=${lot._id}`,
      });
      onSold?.(lot);
    } catch (error) {
      Logger.error("settleLot notification error", error);
    }
  }
  return result;
}

/**
 * Settle every open lot, then the losing bidders' tokens, and only then complete the auction.
 * If a lot fails, the others still settle and the auction stays open for the next attempt.
 * @returns {Promise<{ completed: boolean, sold: number, failed: number, settlement: Object }>}
 */
export async function completeAuction(auction, deps) {
  const lots = await AuctionCar.find({ auction: auction._id, status: { $in: ["approved", "live"] } }).distinct("_id");
  let failed = 0;
  for (const lotId of lots) {
    try {
      await settleLot(lotId, deps);
    } catch (error) {
      failed++;
      Logger.error("Auction lot settlement failed", { auctionId: String(auction._id), lotId: String(lotId), error: error?.message });
    }
  }
  const sold = await AuctionCar.countDocuments({ auction: auction._id, status: "sold" });
  if (failed) return { completed: false, sold, failed, settlement: { settled: 0, skipped: 0, failed: 0 } };
  const settlement = await settleAuctionParticipantTokens(auction, deps);
  await Auction.updateOne({ _id: auction._id, status: "live" }, { $set: { status: "completed", totalSold: sold } });
  return { completed: true, sold, failed, settlement };
}

/**
 * After an auction completes, charge the participation fee once for each losing bidder.
 * The verified token amount is already credited to the wallet earlier in the flow, so the
 * settlement here only deducts the non-refundable PKR 500 fee and records the remaining
 * token amount as the bidder's refunded/retained amount for UI visibility.
 * @param {Object} auction
 * @param {{ logWalletTxn: Function }} deps
 * @returns {Promise<{ settled: number, skipped: number, failed: number }>}
 */
export async function settleAuctionParticipantTokens(auction, deps) {
  const { logWalletTxn } = deps || {};
  if (!auction?._id || !logWalletTxn) {
    return { settled: 0, skipped: 0, failed: 0 };
  }

  const auctionCars = await AuctionCar.find({ auction: auction._id })
    .select("_id winner status")
    .lean();

  if (!auctionCars.length) {
    return { settled: 0, skipped: 0, failed: 0 };
  }

  const auctionCarIds = auctionCars.map((row) => row._id);
  const winnerIds = new Set(
    auctionCars
      .filter((row) => row.status === "sold" && row.winner)
      .map((row) => String(row.winner)),
  );
  const participantIds = await Bid.distinct("bidder", {
    auctionCar: { $in: auctionCarIds },
    bidder: { $exists: true, $ne: null },
  });

  let settled = 0;
  let skipped = 0;
  let failed = 0;

  for (const bidderId of participantIds.map((id) => String(id))) {
    if (winnerIds.has(bidderId)) {
      skipped++;
      continue;
    }

    try {
      let payment = await TokenPayment.findOne({
        user: bidderId,
        status: "verified",
      }).sort({ verifiedAt: -1, createdAt: -1 });

      if (!payment) {
        Logger.warn("No verified token payment found for losing bidder", {
          auctionId: String(auction._id),
          userId: bidderId,
        });
        skipped++;
        continue;
      }

      const settlementExists = (payment.auctionSettlements || []).some(
        (entry) =>
          String(entry?.auction) === String(auction._id) &&
          entry?.outcome === "loser" &&
          entry?.processedAt,
      );

      if (settlementExists) {
        skipped++;
        continue;
      }

      const existingFeeTxn = await WalletTransaction.findOne({
        user: bidderId,
        type: "platform_fee",
        reference: auction._id,
        referenceModel: "Auction",
      })
        .sort({ createdAt: -1 })
        .lean();

      if (existingFeeTxn) {
        payment.auctionSettlements = [
          ...(payment.auctionSettlements || []),
          {
            auction: auction._id,
            outcome: "loser",
            tokenAmount: Number(payment.amount || 0),
            feeAmount: LOSER_PARTICIPATION_FEE,
            refundAmount: Math.max(
              Number(payment.amount || 0) - LOSER_PARTICIPATION_FEE,
              0,
            ),
            processedAt: existingFeeTxn.createdAt || new Date(),
            feeTransactionId: existingFeeTxn._id,
            note: "Recovered from existing settlement ledger entry",
          },
        ];
        await payment.save();
        skipped++;
        continue;
      }

      if (!payment.walletCreditedAt) {
        await creditVerifiedTokenPayment(payment._id, payment.user);
        payment = await TokenPayment.findById(payment._id);
      }

      await runInTransaction(async (session) => {
        const charged = await WalletTransaction.exists({
          user: bidderId, type: "platform_fee", reference: auction._id, referenceModel: "Auction",
        }).session(session);
        if (charged) return;
        await changeWalletBalance(bidderId, -LOSER_PARTICIPATION_FEE, {
          totals: { totalWithdrawn: LOSER_PARTICIPATION_FEE }, session,
          message: `Wallet balance is too low to deduct PKR ${LOSER_PARTICIPATION_FEE}.`,
        });
        const feeTxn = await logWalletTxn({
          user: bidderId,
          type: "platform_fee",
          amount: -LOSER_PARTICIPATION_FEE,
          reference: auction._id,
          referenceModel: "Auction",
          description: `Participation fee retained after auction "${auction.title || "Auction"}" ended`,
          session,
        });
        await TokenPayment.updateOne({ _id: payment._id }, { $push: { auctionSettlements: {
          auction: auction._id,
          outcome: "loser",
          tokenAmount: Number(payment.amount || 0),
          feeAmount: LOSER_PARTICIPATION_FEE,
          refundAmount: Math.max(Number(payment.amount || 0) - LOSER_PARTICIPATION_FEE, 0),
          processedAt: new Date(),
          feeTransactionId: feeTxn?._id || null,
          note: "Auto-settled after auction completion",
        } } }, { session });
      });

      try {
        await Notification.create({
          title: "Auction Token Settled",
          message: `Auction ended. PKR ${Math.max(Number(payment.amount || 0) - LOSER_PARTICIPATION_FEE, 0).toLocaleString()} remains in your wallet after a PKR ${LOSER_PARTICIPATION_FEE.toLocaleString()} participation fee.`,
          type: "info",
          recipient: bidderId,
          actionUrl: "/auctions/transactions",
        });
      } catch (notifyError) {
        Logger.error("settleAuctionParticipantTokens notification error", {
          auctionId: String(auction._id),
          bidderId,
          error: notifyError?.message || notifyError,
        });
      }

      settled++;
    } catch (error) {
      failed++;
      Logger.error("settleAuctionParticipantTokens error", {
        auctionId: String(auction._id),
        bidderId,
        error: error?.message || error,
      });
    }
  }

  return { settled, skipped, failed };
}

/**
 * Process expired live auctions. Call from cron. Expects logWalletTxn in deps.
 * @returns {Promise<{ ended: number, sold: number }>}
 */
export async function processExpiredAuctions(deps) {
  const toEnd = await Auction.find({ status: "live", endTime: { $lte: new Date() } });
  let ended = 0;
  let sold = 0;
  for (const auction of toEnd) {
    try {
      const result = await completeAuction(auction, deps);
      if (!result.completed) continue;
      ended++;
      sold += result.sold;
      Logger.info(
        `Auction ${auction._id} auto-completed. ${result.sold} cars sold. ` +
          `Loser settlements: ${result.settlement.settled} settled, ${result.settlement.skipped} skipped, ${result.settlement.failed} failed.`,
      );
    } catch (error) {
      Logger.error("Auction completion failed", { auctionId: String(auction._id), error: error?.message });
    }
  }
  return { ended, sold };
}

/**
 * Penalise winners who still owe money after the deadline. Paid winners are never selected.
 * The token already left the wallet when the lot was won, so the entry records it without a new deduction.
 * @returns {Promise<{ penalized: number }>}
 */
export async function processExpiredEscrows(deps) {
  const { logWalletTxn } = deps || {};
  const unpaid = { status: "pending", amountDue: { $gt: 0 }, paidAt: null };
  const overdue = await Escrow.find({ ...unpaid, paymentDeadline: { $lt: new Date() } }).populate("buyer", "name email");
  let penalized = 0;
  for (const escrow of overdue) {
    const buyerId = escrow.buyer?._id || escrow.buyer;
    try {
      const claimed = await runInTransaction(async (session) => {
        const row = await Escrow.findOneAndUpdate(
          { _id: escrow._id, ...unpaid, paymentDeadline: { $lt: new Date() } },
          { $set: { status: "penalized" } }, { new: true, session },
        );
        if (row && buyerId && row.tokenDeduction > 0) await logWalletTxn({
          user: buyerId,
          type: "penalty",
          amount: -row.tokenDeduction,
          reference: row._id,
          referenceModel: "Escrow",
          description: "Token confiscated – payment not completed within deadline",
          session,
        });
        return row;
      });
      if (!claimed) continue;
      penalized++;
      Logger.warn(`Escrow ${escrow._id} penalized (payment deadline exceeded)`);
    } catch (error) {
      Logger.error("Escrow penalty failed", { escrowId: String(escrow._id), error: error?.message });
      continue;
    }
    try {
      if (buyerId) await Notification.create({
        title: "Payment Overdue – Token Confiscated",
        message: `You did not complete payment within the deadline. PKR ${Number(escrow.tokenDeduction || 0).toLocaleString()} has been recorded as a penalty.`,
        type: "error",
        recipient: buyerId,
        actionUrl: "/auctions/transactions",
      });
      const adminUsers = await User.find({ role: "admin" }).select("_id").lean();
      for (const admin of adminUsers) {
        await Notification.create({
          title: "Escrow Penalized – Admin",
          message: `Buyer ${escrow.buyer?.name || "(deleted account)"} did not pay. Escrow ${escrow._id} marked penalized.`,
          type: "warning",
          recipient: admin._id,
          actionUrl: "/admin/escrows",
        });
      }
    } catch (e) {
      Logger.error("processExpiredEscrows notification error", e);
    }
  }
  return { penalized };
}

/**
 * Count distinct bidders who placed a bid in the last N minutes for an auction.
 * @param {string} auctionId
 * @param {number} [windowMinutes] - default 15
 * @returns {Promise<number>}
 */
export async function getActiveBidderCount(auctionId, windowMinutes = 15) {
  const since = new Date(Date.now() - (windowMinutes * 60 * 1000));
  const result = await Bid.aggregate([
    {
      $match: {
        auction: new mongoose.Types.ObjectId(auctionId),
        createdAt: { $gte: since },
        bidder: { $exists: true, $ne: null },
      },
    },
    { $group: { _id: "$bidder" } },
    { $count: "count" },
  ]);
  return result[0]?.count ?? 0;
}
