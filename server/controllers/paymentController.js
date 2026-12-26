import { Wallet, Deposit, RefundRequest, PlatformSettings } from "../models/paymentModel.js";
import { WalletTransaction, Bid } from "../models/auctionModel.js";
import Notification from "../models/notificationModel.js";
import {
  changeWalletBalance, logWalletTxn, parseMoney, refuse, runInTransaction,
  syncVerifiedTokenCredits as syncVerifiedTokenCreditsToWallet,
} from "../services/auctionHolds.js";
import { getOpenPaymentMethods } from "../services/auctionEngine.js";
import { AUCTION_CONFIG } from "../config/auctionConfig.js";
import { SaleFee, FEE_ACCOUNT_TYPES, FEE_CHANNELS } from "../models/saleFeeModel.js";
import { activeFeeRule, changeFeeStatus, describeFee, feeAccountType, getFeeSettings, saveFeeRule } from "../services/saleFees.js";
import User from "../models/userModel.js";
import Logger from "../utils/logger.js";
import { listPage, pageInfo } from "../utils/helpers.js";

// ─── Helpers ────────────────────────────────────────────────────────────────

async function getOrCreateWallet(userId) {
  let wallet = await Wallet.findOne({ user: userId });
  if (!wallet) {
    wallet = await Wallet.create({ user: userId });
  }
  return wallet;
}

/** Show the real reason for an expected refusal, and a general message for anything else. */
const sendPaymentError = (res, error, name, message) => {
  if (error?.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
  Logger.error(`${name} error`, error);
  return res.status(500).json({ success: false, message });
};

/** A failed notice must never undo or hide a finished money action. */
const notify = (notice) => Notification.create(notice).catch((error) => Logger.error("Wallet notification error", error));

async function getSettings() {
  let settings = await PlatformSettings.findOne();
  if (!settings) {
    settings = await PlatformSettings.create({
      depositTiers: [
        { minDeposit: 10000, maxBidLimit: 500000, label: "Basic" },
        { minDeposit: 50000, maxBidLimit: 2000000, label: "Standard" },
        { minDeposit: 100000, maxBidLimit: 5000000, label: "Premium" },
        { minDeposit: 500000, maxBidLimit: 50000000, label: "VIP" },
      ],
    });
  }
  return settings;
}

// ═══════════════════════════════════════════════════════════════════════════
// USER  –  Wallet
// ═══════════════════════════════════════════════════════════════════════════

export const getMyWallet = async (req, res) => {
  try {
    await syncVerifiedTokenCreditsToWallet(req.user._id);
    const wallet = await getOrCreateWallet(req.user._id);

    const activeBids = await Bid.find({
      bidder: req.user._id,
      isWinning: true,
    }).select("amount auctionCar").lean();

    const settings = await getSettings();

    let maxBidLimit = 0;
    if (settings.depositTiers?.length > 0) {
      const sorted = [...settings.depositTiers].sort((a, b) => b.minDeposit - a.minDeposit);
      const tier = sorted.find((t) => wallet.totalDeposited >= t.minDeposit);
      maxBidLimit = tier?.maxBidLimit || 0;
    }

    res.json({
      success: true,
      data: {
        wallet: {
          ...wallet.toObject?.() || wallet,
          // Held bid money has already left the balance, so it is not subtracted again.
          availableBalance: Math.max(0, wallet.balance || 0),
          lockedTokens: wallet.totalBidHeld || 0,
        },
        activeBids,
        maxBidLimit,
        isFrozen: wallet.isActive === false,
        settings: {
          minDeposit: settings.minDeposit,
          maxDeposit: settings.maxDeposit,
          minDepositPercent: settings.minDepositPercent,
          platformFeePercent: settings.platformFeePercent,
          refundPenaltyPercent: settings.refundPenaltyPercent,
          depositTiers: settings.depositTiers,
          isWalletSystemEnabled: settings.isWalletSystemEnabled,
        },
      },
    });
  } catch (error) {
    Logger.error("getMyWallet error", error);
    res.status(500).json({ success: false, message: "Failed to fetch wallet" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// USER  –  Deposits
// ═══════════════════════════════════════════════════════════════════════════

/** Another deposit that is not rejected already uses this transaction ID. */
const depositTransactionInUse = (transactionId, exceptId = null) => Deposit.exists({
  transactionId: new RegExp(`^${transactionId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"),
  status: { $ne: "rejected" },
  ...(exceptId ? { _id: { $ne: exceptId } } : {}),
});

export const createDeposit = async (req, res) => {
  try {
    const { method, notes } = req.body;
    const amount = parseMoney(req.body.amount);
    const transactionId = String(req.body.transactionId || "").trim();
    if (!amount || !method) {
      return res.status(400).json({ success: false, message: "A valid amount in PKR and a payment method are required" });
    }
    if (method !== "cash_office") {
      if (!(await getOpenPaymentMethods()).some(({ id }) => id === method)) {
        return res.status(400).json({ success: false, message: "This payment method is not available right now" });
      }
      if (transactionId.length < 4 || transactionId.length > 64) {
        return res.status(400).json({ success: false, message: "Enter the transaction ID from your payment (4 to 64 characters)" });
      }
      if (await depositTransactionInUse(transactionId)) {
        return res.status(400).json({ success: false, message: "This transaction ID has already been submitted" });
      }
    }

    const settings = await getSettings();
    if (amount < settings.minDeposit) {
      return res.status(400).json({ success: false, message: `Minimum deposit is PKR ${settings.minDeposit.toLocaleString()}` });
    }
    if (amount > settings.maxDeposit) {
      return res.status(400).json({ success: false, message: `Maximum deposit is PKR ${settings.maxDeposit.toLocaleString()}` });
    }

    const pendingDeposit = await Deposit.findOne({ user: req.user._id, status: "pending" });
    if (pendingDeposit) {
      return res.status(400).json({ success: false, message: "You already have a pending deposit. Wait for it to be processed." });
    }

    const deposit = await Deposit.create({
      user: req.user._id,
      amount,
      method,
      transactionId,
      receiptUrl: /^https:\/\/\S{4,2000}$/.test(req.body.receiptUrl || "") ? req.body.receiptUrl : "",
      notes: String(notes || "").slice(0, 1000),
    });

    res.status(201).json({ success: true, data: deposit, message: "Deposit submitted for approval" });
  } catch (error) {
    Logger.error("createDeposit error", error);
    res.status(500).json({ success: false, message: "Failed to submit deposit" });
  }
};

export const getMyDeposits = async (req, res) => {
  try {
    const deposits = await Deposit.find({ user: req.user._id })
      .sort({ createdAt: -1 })
      .lean();
    res.json({ success: true, data: deposits });
  } catch (error) {
    Logger.error("getMyDeposits error", error);
    res.status(500).json({ success: false, message: "Failed to fetch deposits" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// USER  –  Refund Requests
// ═══════════════════════════════════════════════════════════════════════════

const OPEN_REFUNDS = ["pending", "approved"];
const refundTargetMs = AUCTION_CONFIG.REFUND_TARGET_HOURS * 3600000;
/** Adds the 48-hour target. It is only a target for SELLO: missing it never changes any money. */
const withRefundTarget = ({ history, lastFailure, failedAttempts, ...refund }, admin = false) => {
  const dueAt = new Date(+new Date(refund.createdAt) + refundTargetMs);
  const open = OPEN_REFUNDS.includes(refund.status);
  return { ...refund, dueAt, overdue: open && dueAt < new Date(),
    ...(refund.status === "processed" && { withinTarget: new Date(refund.processedAt) <= dueAt }),
    history: (history || []).map(({ status, at, by, note }) => admin ? { status, at, by, note } : { status, at }),
    ...(admin && { failedAttempts: failedAttempts || 0, lastFailure: lastFailure || "" }) };
};

export const createRefundRequest = async (req, res) => {
  try {
    const { reason, type } = req.body;
    const amount = parseMoney(req.body.amount);
    if (!amount || !reason || !type) {
      return res.status(400).json({ success: false, message: "A valid amount in PKR, reason, and type are required" });
    }
    if (!RefundRequest.schema.path("type").enumValues.includes(type)) {
      return res.status(400).json({ success: false, message: "Choose a valid refund reason" });
    }

    const wallet = await getOrCreateWallet(req.user._id);
    if (amount > wallet.balance) {
      return res.status(400).json({ success: false, message: "Refund amount exceeds your available balance" });
    }

    const pendingRefund = await RefundRequest.findOne({ user: req.user._id, status: { $in: ["pending", "approved"] } });
    if (pendingRefund) {
      return res.status(400).json({ success: false, message: "You already have a pending refund request" });
    }

    const settings = await getSettings();
    const feePercent = type === "declined_car" ? settings.refundPenaltyPercent : settings.platformFeePercent;
    const fee = Math.round(amount * (feePercent / 100));
    const net = amount - fee;

    const refund = await RefundRequest.create({
      history: [{ status: "pending", at: new Date(), by: req.user._id, note: "Requested" }],
      user: req.user._id,
      amount,
      reason,
      type,
      platformFee: fee,
      platformFeePercent: feePercent,
      netRefund: net,
    });

    await Notification.create({
      targetRole: "admin", title: "New refund request", type: "info",
      message: `A refund of PKR ${amount.toLocaleString()} was requested. Complete it within ${AUCTION_CONFIG.REFUND_TARGET_HOURS} hours.`,
      actionUrl: "/admin/payments?tab=refunds", actionText: "Refunds", metadata: { emailPending: true, emailPermission: "managePayments" },
    }).catch((error) => Logger.error("Refund notice failed", error));

    res.status(201).json({ success: true, data: withRefundTarget(refund.toObject()), message: "Refund request submitted for review" });
  } catch (error) {
    Logger.error("createRefundRequest error", error);
    res.status(500).json({ success: false, message: "Failed to submit refund request" });
  }
};

export const getMyRefundRequests = async (req, res) => {
  try {
    const refunds = await RefundRequest.find({ user: req.user._id })
      .sort({ createdAt: -1 })
      .lean();
    res.json({ success: true, data: refunds.map((refund) => withRefundTarget(refund)) });
  } catch (error) {
    Logger.error("getMyRefundRequests error", error);
    res.status(500).json({ success: false, message: "Failed to fetch refund requests" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// ADMIN  –  Wallets
// ═══════════════════════════════════════════════════════════════════════════

export const adminGetAllWallets = async (req, res) => {
  try {
    const { search, page = 1, limit = 50 } = req.query;
    const wallets = await Wallet.find()
      .populate("user", "name email phone role")
      .sort({ balance: -1 })
      .skip((page - 1) * limit)
      .limit(Number(limit))
      .lean();

    const total = await Wallet.countDocuments();
    res.json({ success: true, data: { wallets, pagination: { page: Number(page), limit: Number(limit), total } } });
  } catch (error) {
    Logger.error("adminGetAllWallets error", error);
    res.status(500).json({ success: false, message: "Failed to fetch wallets" });
  }
};

export const adminUpdateWalletBalance = async (req, res) => {
  try {
    const { userId } = req.params;
    const { amount, type, notes, isActive } = req.body;
    const wallet = await getOrCreateWallet(userId);

    if (typeof isActive === "boolean") {
      wallet.isActive = isActive;
      wallet.lastTransactionAt = new Date();
      await wallet.save();
      return res.json({
        success: true,
        data: wallet,
        message: wallet.isActive ? "Wallet unfrozen" : "Wallet frozen",
      });
    }

    const numAmount = parseMoney(amount);
    if (!numAmount || !["credit", "debit"].includes(type)) {
      throw refuse("A valid amount in PKR and a type (credit or debit) are required");
    }
    const updatedWallet = await runInTransaction(async (session) => {
      const changed = type === "credit"
        ? await changeWalletBalance(userId, numAmount, { totals: { totalDeposited: numAmount }, session })
        : await changeWalletBalance(userId, -numAmount, {
          totals: { totalWithdrawn: numAmount }, session, message: "Insufficient wallet balance",
        });
      await logWalletTxn({
        user: userId,
        type: type === "credit" ? "admin_credit" : "admin_debit",
        amount: type === "credit" ? numAmount : -numAmount,
        reference: changed._id,
        referenceModel: "Wallet",
        description: notes || `Admin ${type} by ${req.user.name}`,
        session,
      });
      return changed;
    });

    await notify({
      title: type === "credit" ? "Wallet Credited" : "Wallet Debited",
      message: `Your wallet has been ${type === "credit" ? "credited with" : "debited by"} PKR ${numAmount.toLocaleString()}.${notes ? ` Note: ${notes}` : ""}`,
      type: type === "credit" ? "success" : "warning",
      recipient: userId,
      actionUrl: "/auctions/transactions",
    });

    res.json({ success: true, data: updatedWallet, message: `Wallet ${type}ed successfully` });
  } catch (error) {
    sendPaymentError(res, error, "adminUpdateWalletBalance", "Failed to update wallet");
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// ADMIN  –  Deposits
// ═══════════════════════════════════════════════════════════════════════════

export const adminGetAllDeposits = async (req, res) => {
  try {
    const { status } = req.query;
    const filter = {};
    if (status && status !== "all") filter.status = status;

    const paging = listPage(req.query);
    const [deposits, total] = await Promise.all([
      Deposit.find(filter)
        .populate("user", "name email phone")
        .populate("processedBy", "name")
        .sort({ createdAt: -1 })
        .skip(paging.skip)
        .limit(paging.limit)
        .lean(),
      Deposit.countDocuments(filter),
    ]);

    res.json({ success: true, data: deposits, pagination: pageInfo(paging, total) });
  } catch (error) {
    Logger.error("adminGetAllDeposits error", error);
    res.status(500).json({ success: false, message: "Failed to fetch deposits" });
  }
};

export const adminProcessDeposit = async (req, res) => {
  try {
    const { action, rejectionReason } = req.body;
    if (!["approve", "reject"].includes(action)) throw refuse("Invalid action. Use 'approve' or 'reject'.");
    const current = await Deposit.findById(req.params.id);
    if (!current) throw refuse("Deposit not found", 404);
    if (action === "approve" && current.transactionId && await depositTransactionInUse(current.transactionId, current._id)) {
      throw refuse("This transaction ID is already used by another deposit. Check the payments before approving.");
    }

    const deposit = await runInTransaction(async (session) => {
      const claimed = await Deposit.findOneAndUpdate(
        { _id: current._id, status: "pending" },
        { $set: {
          status: action === "approve" ? "approved" : "rejected",
          rejectionReason: action === "reject" ? String(rejectionReason || "") : "",
          processedBy: req.user._id,
          processedAt: new Date(),
        } },
        { new: true, session },
      );
      if (!claimed) throw refuse(`Deposit already ${current.status === "pending" ? "processed" : current.status}`);
      if (action === "approve") {
        await changeWalletBalance(claimed.user, claimed.amount, { totals: { totalDeposited: claimed.amount }, session });
        await logWalletTxn({
          user: claimed.user,
          type: "deposit",
          amount: claimed.amount,
          reference: claimed._id,
          referenceModel: "Deposit",
          description: `Deposit approved (${claimed.method})`,
          session,
        });
      }
      return claimed;
    });

    await notify(action === "approve" ? {
      title: "Deposit Approved",
      message: `Your deposit of PKR ${deposit.amount.toLocaleString()} has been approved and added to your wallet.`,
      type: "success",
      recipient: deposit.user,
      actionUrl: "/auctions/transactions",
    } : {
      title: "Deposit Rejected",
      message: `Your deposit of PKR ${deposit.amount.toLocaleString()} was rejected.${rejectionReason ? ` Reason: ${rejectionReason}` : ""}`,
      type: "error",
      recipient: deposit.user,
      actionUrl: "/auctions/transactions",
    });
    await deposit.populate("user", "name email");
    res.json({ success: true, data: deposit, message: `Deposit ${action === "approve" ? "approved" : "rejected"}` });
  } catch (error) {
    sendPaymentError(res, error, "adminProcessDeposit", "Failed to process deposit");
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// ADMIN  –  Refund Requests
// ═══════════════════════════════════════════════════════════════════════════

export const adminGetAllRefunds = async (req, res) => {
  try {
    const { status } = req.query;
    const filter = {};
    const overdue = { status: { $in: OPEN_REFUNDS }, createdAt: { $lt: new Date(Date.now() - refundTargetMs) } };
    if (status === "overdue") Object.assign(filter, overdue);
    else if (status === "failed") Object.assign(filter, { status: { $in: OPEN_REFUNDS }, failedAttempts: { $gt: 0 } });
    else if (status && status !== "all") filter.status = status;

    const paging = listPage(req.query);
    const [refunds, total] = await Promise.all([
      RefundRequest.find(filter)
        .populate("user", "name email phone")
        .populate("processedBy", "name")
        .populate("history.by", "name")
        .sort({ createdAt: -1 })
        .skip(paging.skip)
        .limit(paging.limit)
        .lean(),
      RefundRequest.countDocuments(filter),
    ]);
    const [openCount, overdueCount] = await Promise.all([
      RefundRequest.countDocuments({ status: { $in: OPEN_REFUNDS } }), RefundRequest.countDocuments(overdue),
    ]);

    res.json({ success: true, data: refunds.map((refund) => withRefundTarget(refund, true)), pagination: pageInfo(paging, total),
      summary: { open: openCount, overdue: overdueCount, targetHours: AUCTION_CONFIG.REFUND_TARGET_HOURS } });
  } catch (error) {
    Logger.error("adminGetAllRefunds error", error);
    res.status(500).json({ success: false, message: "Failed to fetch refunds" });
  }
};

export const adminProcessRefund = async (req, res) => {
  try {
    const { action, adminNotes, paymentMethod, paymentReference } = req.body;
    const nextStatus = { approve: "approved", reject: "rejected", process: "processed" }[action];
    if (!nextStatus) throw refuse("Invalid action. Use 'approve', 'reject' or 'process'.");

    const refund = await runInTransaction(async (session) => {
      const claimed = await RefundRequest.findOneAndUpdate(
        { _id: req.params.id, status: { $in: action === "approve" ? ["pending"] : ["pending", "approved"] } },
        { $set: {
          status: nextStatus,
          processedBy: req.user._id,
          processedAt: new Date(),
          ...(adminNotes ? { adminNotes } : {}),
          ...(paymentMethod ? { paymentMethod } : {}),
          ...(paymentReference ? { paymentReference } : {}),
        }, $push: { history: { status: nextStatus, at: new Date(), by: req.user._id, note: String(paymentReference || adminNotes || "").slice(0, 300) } } },
        { new: true, session },
      );
      if (!claimed) {
        const current = await RefundRequest.findById(req.params.id).session(session);
        throw current ? refuse(`Cannot process a ${current.status} refund`) : refuse("Refund not found", 404);
      }
      if (action === "process") {
        // One entry for the whole amount. The fee is part of it, so it is never deducted twice.
        await changeWalletBalance(claimed.user, -claimed.amount, {
          totals: { totalWithdrawn: claimed.netRefund }, session,
          message: "User has insufficient balance for this refund",
        });
        await logWalletTxn({
          user: claimed.user,
          type: "refund",
          amount: -claimed.amount,
          reference: claimed._id,
          referenceModel: "RefundRequest",
          description: `Refund processed – net PKR ${claimed.netRefund.toLocaleString()}, includes fee PKR ${claimed.platformFee.toLocaleString()} (${claimed.platformFeePercent}%)`,
          session,
        });
      }
      return claimed;
    });

    const notices = {
      approve: ["Refund Approved", "success", `Your refund request of PKR ${refund.amount.toLocaleString()} has been approved. Net refund: PKR ${refund.netRefund.toLocaleString()} (fee: PKR ${refund.platformFee.toLocaleString()}).`],
      reject: ["Refund Rejected", "error", `Your refund request of PKR ${refund.amount.toLocaleString()} was rejected.${adminNotes ? ` Note: ${adminNotes}` : ""}`],
      process: ["Refund Processed", "success", `Your refund of PKR ${refund.netRefund.toLocaleString()} has been processed.`],
    };
    const [title, type, message] = notices[action];
    await notify({ title, type, message, recipient: refund.user, actionUrl: "/auctions/transactions" });
    await refund.populate("user", "name email");
    res.json({ success: true, data: refund, message: `Refund ${nextStatus}` });
  } catch (error) {
    // The whole step was undone, so the request stays open and can be tried again. Only the failure is recorded.
    if (req.body?.action === "process" && !/^Cannot process/.test(error?.message || "")) {
      const reason = error?.statusCode ? error.message : "The refund could not be completed. No money moved.";
      await RefundRequest.updateOne({ _id: req.params.id, status: { $in: OPEN_REFUNDS } }, {
        $inc: { failedAttempts: 1 }, $set: { lastFailure: reason },
        $push: { history: { status: "failed", at: new Date(), by: req.user._id, note: reason } },
      }).catch(() => {});
    }
    sendPaymentError(res, error, "adminProcessRefund", "Failed to process refund");
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// ADMIN  –  Platform Settings
// ═══════════════════════════════════════════════════════════════════════════

export const adminGetPlatformSettings = async (req, res) => {
  try {
    const settings = await getSettings();
    res.json({ success: true, data: settings });
  } catch (error) {
    Logger.error("adminGetPlatformSettings error", error);
    res.status(500).json({ success: false, message: "Failed to fetch settings" });
  }
};

export const adminUpdatePlatformSettings = async (req, res) => {
  try {
    const updates = req.body;
    updates.updatedBy = req.user._id;
    let settings = await PlatformSettings.findOne();
    if (!settings) settings = new PlatformSettings();

    const allowed = ["platformFeePercent", "platformFeeFixed", "minDeposit", "maxDeposit", "minDepositPercent", "depositTiers", "refundPenaltyPercent", "isWalletSystemEnabled", "updatedBy"];
    allowed.forEach((key) => {
      if (updates[key] !== undefined) settings[key] = updates[key];
    });

    await settings.save();
    res.json({ success: true, data: settings, message: "Settings updated" });
  } catch (error) {
    Logger.error("adminUpdatePlatformSettings error", error);
    res.status(500).json({ success: false, message: "Failed to update settings" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// ADMIN  –  Audit Log
// ═══════════════════════════════════════════════════════════════════════════

export const adminGetAuditLog = async (req, res) => {
  try {
    const { page = 1, limit = 50, type, userId } = req.query;
    const filter = {};
    if (type && type !== "all") filter.type = type;
    if (userId) filter.user = userId;

    const [transactions, total] = await Promise.all([
      WalletTransaction.find(filter)
        .populate("user", "name email")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(Number(limit))
        .lean(),
      WalletTransaction.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: { transactions, pagination: { page: Number(page), limit: Number(limit), total } },
    });
  } catch (error) {
    Logger.error("adminGetAuditLog error", error);
    res.status(500).json({ success: false, message: "Failed to fetch audit log" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// SELLER FEES  –  Normal Users and Dealers have separate settings and ledgers
// ═══════════════════════════════════════════════════════════════════════════

export const adminGetSaleFeeSettings = async (_req, res) => {
  try {
    res.json({ success: true, data: await getFeeSettings() });
  } catch (error) {
    sendPaymentError(res, error, "adminGetSaleFeeSettings", "Failed to load the fee settings");
  }
};

export const adminSaveSaleFeeRule = async (req, res) => {
  try {
    const data = await saveFeeRule(req.params.accountType, req.params.channel, req.body, req.user._id);
    res.json({ success: true, data, message: "Fee saved" });
  } catch (error) {
    sendPaymentError(res, error, "adminSaveSaleFeeRule", "Failed to save the fee");
  }
};

export const adminGetSaleFees = async (req, res) => {
  try {
    const { accountType, channel, status, search } = req.query;
    if (!FEE_ACCOUNT_TYPES.includes(accountType)) throw refuse("Choose Normal User or Dealer fees");
    const filter = { accountType };
    if (FEE_CHANNELS.includes(channel)) filter.channel = channel;
    if (["pending", "payable", "paid", "waived", "reversed"].includes(status)) filter.status = status;
    if (typeof search === "string" && search.trim()) {
      const pattern = new RegExp(search.trim().slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      filter.account = { $in: await User.find({ $or: [{ name: pattern }, { email: pattern }] }).limit(500).distinct("_id") };
    }
    const paging = listPage(req.query, 100);
    const [rows, total, totals] = await Promise.all([
      SaleFee.find(filter).populate("account", "name email phone role").populate("history.by", "name")
        .sort({ createdAt: -1 }).skip(paging.skip).limit(paging.limit).lean(),
      SaleFee.countDocuments(filter),
      SaleFee.aggregate([{ $match: { accountType } }, { $group: { _id: "$status", count: { $sum: 1 }, amount: { $sum: { $ifNull: ["$amount", 0] } } } }]),
    ]);
    res.json({ success: true, data: { rows, totals: Object.fromEntries(totals.map((row) => [row._id, { count: row.count, amount: row.amount }])) }, pagination: pageInfo(paging, total) });
  } catch (error) {
    sendPaymentError(res, error, "adminGetSaleFees", "Failed to load the fee records");
  }
};

export const adminChangeSaleFee = async (req, res) => {
  try {
    const fee = await changeFeeStatus(req.params.id, req.body, req.user._id);
    if (["payable", "waived", "reversed"].includes(fee.status)) await notify({
      recipient: fee.account, type: "info", title: "SELLO fee updated",
      message: fee.status === "payable" ? `A SELLO fee of PKR ${fee.amount.toLocaleString()} is payable for ${fee.vehicle}.`
        : `The SELLO fee for ${fee.vehicle} was ${fee.status === "waived" ? "waived" : "cancelled"}. You do not owe it.`,
      actionUrl: "/auctions/transactions?tab=fees", actionText: "SELLO fees",
    });
    res.json({ success: true, data: fee, message: `Fee is now ${fee.status}` });
  } catch (error) {
    if (error.name === "CastError") error.statusCode = 404;
    sendPaymentError(res, error, "adminChangeSaleFee", "Failed to update the fee");
  }
};

/** Only this account's own charges, and only the fees that are switched on for its own account type. */
export const getMySaleFees = async (req, res) => {
  try {
    const accountType = await feeAccountType(req.user);
    const rules = await Promise.all(FEE_CHANNELS.map((channel) => activeFeeRule(accountType, channel)));
    const rows = await SaleFee.find({ account: req.user._id }).select("-saleKey -history.by -history.note").sort({ createdAt: -1 }).limit(500).lean();
    res.json({ success: true, data: { accountType, current: rules.filter(Boolean).map((rule) => ({ channel: rule.channel, fee: describeFee(rule) })), rows } });
  } catch (error) {
    sendPaymentError(res, error, "getMySaleFees", "Failed to load your fees");
  }
};
