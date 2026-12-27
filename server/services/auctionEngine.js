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
import { sendAuctionReminders, sendExpiredPaymentNotices, sendResultNotices } from "./auctionNotices.js";
import { checkRepeatUnpaid } from "./riskEvents.js";
import { activeBlock, applyUnpaidPenalty, currentAuctionPolicy, lockAuctionTerms, lotTerms, recordBuyerFee, returnDeposits } from "./auctionFinance.js";
import { AuctionParticipation } from "../models/auctionFinanceModel.js";
import Logger from "../utils/logger.js";
import { invalidateCache } from "../middlewares/cacheMiddleware.js";

const { MIN_BID_INCREMENT, MAX_PAYMENT_HOURS } = AUCTION_CONFIG;

/** While the payment is in one of these states, the vehicle belongs to the winner's sale. */
export const OPEN_SALE = ["pending", "in_escrow", "disputed"];

/**
 * Show a won vehicle as "Sale in progress" until its payment is released, returned or expired.
 * It reads the payment records each time, so it can run again at any moment and also corrects older records.
 * Without cars it checks every vehicle.
 */
export async function syncSaleInProgress(cars = null, session = null) {
  const lots = cars && await AuctionCar.distinct("_id", { car: { $in: cars }, status: "sold" }).session(session);
  const paying = await Escrow.distinct("auctionCar", { status: { $in: OPEN_SALE }, ...(lots && { auctionCar: { $in: lots } }) }).session(session);
  const held = paying.length ? await AuctionCar.distinct("car", { _id: { $in: paying }, status: "sold" }).session(session) : [];
  const [started, ended] = [
    held.length ? await Car.updateMany({ _id: { $in: held }, saleInProgress: { $ne: true }, isSold: { $ne: true }, status: { $nin: ["sold", "deleted"] } }, { $set: { saleInProgress: true } }, { session }) : null,
    await Car.updateMany({ saleInProgress: true, _id: { ...(cars && { $in: cars }), $nin: held } }, { $unset: { saleInProgress: 1 } }, { session }),
  ];
  if (started?.modifiedCount || ended.modifiedCount) {
    await Promise.all([invalidateCache("cache:cars:list:*"), ...(cars || []).map((car) => invalidateCache(`cache:cars:${car}`))]).catch(() => {});
  }
}

const SETTINGS_DEFAULTS = {
  minBidIncrement: AUCTION_CONFIG.MIN_BID_INCREMENT ?? 50000,
  paymentWindowHours: MAX_PAYMENT_HOURS,
  maxProxyBid: AUCTION_CONFIG.MAX_PROXY_BID ?? 100_000_000,
  activeBidderWindowMinutes: 15,
  auctionDurationDays: null,
};
let settingsCache = null;
let settingsCacheAt = 0;
const SETTINGS_CACHE_MS = 60 * 1000;

/** Get merged auction settings (DB overrides + config defaults). Cached briefly. */
export async function getAuctionSettings() {
  const now = Date.now();
  if (settingsCache && now - settingsCacheAt < SETTINGS_CACHE_MS) return settingsCache;
  const doc = await AuctionSettings.findOne().sort({ updatedAt: -1 }).lean();
  settingsCache = { ...SETTINGS_DEFAULTS, ...doc };
  // Winners always get the published 48 hours. An older saved value is never used.
  settingsCache.paymentWindowHours = MAX_PAYMENT_HOURS;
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
 * Bidding closes at the scheduled time. A bid near the end moves it only when the Super Admin had turned
 * last-second extensions on before this auction opened. Changing the setting never affects an open auction.
 * @returns {Promise<{ extended: boolean, newEndTime?: Date }>}
 */
export async function extendAuctionIfNeeded(auction, session = null) {
  const rule = (await Auction.findById(auction._id).select("financePolicy").session(session).lean())?.financePolicy?.extension;
  if (rule?.enabled !== true) return { extended: false };
  const endTime = new Date(auction.endTime);
  if (endTime.getTime() - Date.now() > Number(rule.triggerSeconds || 0) * 1000) return { extended: false };
  return { extended: true, newEndTime: new Date(endTime.getTime() + Number(rule.extendSeconds || 0) * 1000) };
}

/**
 * Open an auction. With a duration, the end time is counted in full days from this moment on the server clock.
 * Only one caller can open it. Returns null when it was already opened or closed.
 */
export async function activateAuction(auctionId, { restartClock = false } = {}) {
  const current = await Auction.findOne({ _id: auctionId, status: { $in: ["draft", "scheduled"] } }).select("durationDays").lean();
  if (!current) return null;
  const now = new Date();
  const financePolicy = await currentAuctionPolicy();
  const auction = await Auction.findOneAndUpdate({ _id: auctionId, status: { $in: ["draft", "scheduled"] } }, { $set: {
    status: "live", financePolicy,
    ...(current.durationDays ? { startTime: now, endTime: new Date(+now + current.durationDays * 86400000) } : restartClock ? { startTime: now } : {}),
  } }, { new: true });
  if (auction) {
    await AuctionCar.updateMany({ auction: auction._id, status: "approved" }, { status: "live" });
    await lockAuctionTerms(auction._id);
  }
  return auction;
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
  const { session = null, paymentHours, floorBuyer } = options;
  const settings = await getAuctionSettings();
  const hours = paymentHours ?? settings.paymentWindowHours;
  const paymentDeadline = new Date(Date.now() + hours * 60 * 60 * 1000);
  const escrows = await Escrow.create(
    [
      {
        auctionCar: auctionCarId,
        ...(buyerId ? { buyer: buyerId } : { floorBuyer }),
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
 * Let automatic (proxy) bids answer the current price. The person with the highest maximum leads, and pays only one
 * increment more than the next highest maximum. Equal maximums: the one set first leads.
 * @param {string} auctionCarId
 * @param {number} currentAmount - Current highest bid (0 when there is none)
 * @param {*} leaderId - Person who holds the current highest bid, or null
 * @param {*} auctionId
 * @param {{ logWalletTxn: Function, getIo?: () => any }} deps
 */
export async function applyProxyBids(auctionCarId, currentAmount, leaderId, auctionId, deps) {
  const { logWalletTxn, getIo } = deps || {};
  try {
    const settings = await getAuctionSettings();
    const placed = await runInTransaction(async (session) => {
      const lot = await AuctionCar.findOne({
        _id: auctionCarId, currentBid: currentAmount, status: { $in: ["approved", "live"] },
      }).session(session);
      // A newer bid already moved the price, or the lot closed. That bid runs its own proxy step.
      if (!lot || !await Auction.exists({ _id: auctionId, status: "live", endTime: { $gt: new Date() } }).session(session)) return null;
      const increment = getBidIncrement(lot, settings.minBidIncrement);
      const minimum = getMinNextBid(lot, settings.minBidIncrement);
      const previous = await Bid.findOne({ auctionCar: auctionCarId, isWinning: true }).session(session);
      const isLeader = (proxy) => Boolean(leaderId) && String(proxy.bidder) === String(leaderId);
      let proxies = await ProxyBid.find({ auctionCar: auctionCarId, isActive: true, maxAmount: { $gte: minimum } })
        .sort({ maxAmount: -1, updatedAt: 1, _id: 1 }).session(session);

      while (proxies.some((proxy) => !isLeader(proxy))) {
        const best = proxies.find((proxy) => proxy.maxAmount === proxies[0].maxAmount && isLeader(proxy)) || proxies[0];
        const next = proxies.find((proxy) => proxy !== best);
        const amount = Math.max(minimum, Math.min(best.maxAmount, next ? next.maxAmount + increment : minimum));
        const proxyUser = await User.findById(best.bidder)
          .select("role status dealerInfo auctionCapabilities dealerFeatureBlocks").session(session);
        const access = evaluateAuctionBidAccess(proxyUser);
        const eligibility = await loadAccountFeatureEligibility(proxyUser);
        const wallet = await Wallet.findOne({ user: best.bidder }).session(session);
        const ownHold = isLeader(best) ? await getHeldAmountForBid(previous?._id, session) : 0;
        const joined = !await lotTerms(lot, session) || await AuctionParticipation.exists({ user: best.bidder, auctionCar: lot._id }).session(session);
        const allowed = proxyUser && joined && !await activeBlock(best.bidder, session) && (eligibility ? eligibility.auctions : access.allowed && await passesAuctionMembershipGate(proxyUser)) &&
          !await isLotSeller(lot, best.bidder, session) &&
          !(wallet && (wallet.isActive === false || wallet.balance + ownHold < amount));
        if (!allowed) {
          await ProxyBid.updateOne({ _id: best._id }, { $set: { isActive: false } }, { session });
          proxies = proxies.filter((proxy) => proxy !== best);
          continue;
        }

        await releaseBidHold(previous, { logWalletTxn, description: "Outbid refund (proxy)", session });
        await Bid.updateMany({ auctionCar: auctionCarId, isWinning: true }, { isWinning: false }, { session });
        const [bid] = await Bid.create([{
          auction: auctionId,
          auctionCar: auctionCarId,
          bidder: best.bidder,
          bidderName: "Proxy Bid",
          amount,
          bidType: "online",
          isProxy: true,
          isWinning: true,
        }], { session });
        if (wallet) {
          await changeWalletBalance(best.bidder, -amount, { totals: { totalBidHeld: amount }, session });
          await logWalletTxn({
            user: best.bidder,
            type: "bid_hold",
            amount: -amount,
            reference: bid._id,
            referenceModel: "Bid",
            description: `Proxy bid – PKR ${amount.toLocaleString()}`,
            session,
          });
        }
        lot.currentBid = amount;
        lot.currentBidder = best.bidder;
        lot.bidCount += 1;
        await lot.save({ session });
        await Auction.updateOne({ _id: auctionId }, { $inc: { totalBids: 1 } }, { session });
        if (amount >= best.maxAmount) await ProxyBid.updateOne({ _id: best._id }, { $set: { isActive: false } }, { session });
        return { bid: bid.toObject(), bidCount: lot.bidCount,
          outbid: previous?.bidder && String(previous.bidder) !== String(best.bidder) ? previous.bidder : null };
      }
      return null;
    });
    if (!placed) return null;
    if (!placed) return;

    const io = getIo && getIo();
    if (io) {
      const event = {
        auctionCarId, auctionId, bid: publicLiveBid(placed.bid), currentBid: placed.bid.amount, bidCount: placed.bidCount,
      };
      io.to(`auction:${auctionId}`).emit("new-bid", event);
      io.to(`auction:${auctionId}`).emit("auction:bid", event);
    }
    return placed;
  } catch (err) {
    Logger.error("applyProxyBids error", err);
    return null;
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

    lot.closedAt = new Date();
    // A yard bid has no account, but it can win like any other bid. An online bid without an account cannot.
    const floor = topBid && !topBid.bidder && topBid.bidType === "offline";
    if (!(topBid?.bidder || floor) || (lot.reservePrice && topBid.amount < lot.reservePrice)) {
      lot.status = "unsold";
      await lot.save({ session });
      await releaseBidHold(topBid, { logWalletTxn, description: "Bid refund – car unsold (reserve not met)", session });
      await returnDeposits(lot._id, session);
      return { sold: false, lot };
    }

    lot.status = "sold";
    if (floor) {
      const { bidderPhone } = await Bid.findById(topBid._id).select("+bidderPhone").session(session).lean();
      lot.floorWinner = { name: topBid.bidderName || "Floor Bid", phone: bidderPhone || "" };
    } else lot.winner = topBid.bidder;
    lot.finalPrice = topBid.amount;
    lot.soldAt = new Date();
    await lot.save({ session });

    const held = Math.min(topBid.amount, await getHeldAmountForBid(topBid._id, session));
    const escrow = await createEscrowForWinner(
      lot._id, topBid.bidder, topBid.amount, held, Math.max(0, topBid.amount - held),
      { session, paymentHours, ...(floor && { floorBuyer: { name: lot.floorWinner.name, phone: lot.floorWinner.phone } }) },
    );
    await recordBuyerFee(lot, escrow, session, { floorAccepted: topBid.floorTermsAccepted });
    await syncSaleInProgress([lot.car], session);
    // Everyone else's deposit returns now. The winner's stays until the winning payment is made.
    await returnDeposits(lot._id, session, escrow.amountDue > 0 ? { except: topBid.bidder } : {});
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

  if (result.lot) {
    await sendResultNotices(result.lot._id, deps?.io).catch((error) => Logger.error("Auction result notice failed", error));
    if (result.sold) onSold?.(result.lot);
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
 * After an auction completes, take the losing bidder deduction once from each bidder who won nothing.
 * It exists only when the Super Admin had turned it on before this auction opened, and only for bidders who accepted it.
 * @param {Object} auction
 * @param {{ logWalletTxn: Function }} deps
 * @returns {Promise<{ settled: number, skipped: number, failed: number }>}
 */
export async function settleAuctionParticipantTokens(auction, deps) {
  const LOSER_PARTICIPATION_FEE = Number((auction?._id && await Auction.findById(auction._id).select("financePolicy").lean())?.financePolicy?.losingBidderPkr || 0);
  if (!LOSER_PARTICIPATION_FEE) return { settled: 0, skipped: 0, failed: 0 };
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
  const accepted = await AuctionParticipation.distinct("user", { auction: auction._id, "terms.losingBidderPkr": { $gt: 0 } });
  const participantIds = await Bid.distinct("bidder", { auctionCar: { $in: auctionCarIds }, bidder: { $in: accepted } });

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
      deps?.io?.emit("auction-status-change", { auctionId: auction._id, status: "completed" });
      deps?.io?.emit("auction:ended", { auctionId: auction._id, totalSold: result.sold, status: "completed" });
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
 * Mark winners who still owe money after the deadline as expired. Paid winners are never selected.
 * The penalty comes only from the terms the winner accepted, and only from the deposit held for that vehicle.
 * Expiry, penalty and shares are one transaction, so a retry or a second server repeats nothing.
 * @returns {Promise<{ expired: number }>}
 */
export async function processExpiredEscrows({ io } = {}) {
  const now = new Date();
  const unpaid = { status: "pending", amountDue: { $gt: 0 }, paidAt: null, paymentDeadline: { $lte: now } };
  let expired = 0;
  for (const { _id } of await Escrow.find(unpaid).select("_id").lean()) {
    try {
      const done = await runInTransaction(async (session) => {
        const escrow = await Escrow.findOneAndUpdate({ _id, ...unpaid }, { $set: { status: "expired", expiredAt: now } }, { new: true, session }).lean();
        if (!escrow) return null;
        const penalty = await applyUnpaidPenalty(escrow, session);
        await syncSaleInProgress([(await AuctionCar.findById(escrow.auctionCar).select("car").session(session).lean())?.car].filter(Boolean), session);
        return { escrow, penalty };
      });
      if (!done) continue;
      expired++;
      await checkRepeatUnpaid(done.escrow.buyer, done.escrow.auctionCar);
      Logger.warn(`Escrow ${_id} expired: the winner did not pay before the deadline`);
      await sendExpiredPaymentNotices(done.escrow, io, done.penalty).catch((error) => Logger.error("Payment expiry notice failed", error));
    } catch (error) {
      Logger.error("Payment expiry failed and will be tried again", { escrowId: String(_id), error: error?.message });
    }
  }
  return { expired };
}

/** Reminders for live auctions that end within 48 hours. */
export async function remindEndingAuctions({ io } = {}) {
  const now = new Date();
  const auctions = await Auction.find({ status: "live", endTime: { $gt: now, $lte: new Date(+now + 48 * 3600000) } })
    .select("startTime endTime").lean();
  return sendAuctionReminders(auctions, io, now);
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
