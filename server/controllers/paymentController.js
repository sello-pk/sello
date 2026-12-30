import { Wallet, WalletAdjustment, Deposit, RefundRequest, PlatformSettings } from "../models/paymentModel.js";
import { WalletTransaction, Bid } from "../models/auctionModel.js";
import Notification from "../models/notificationModel.js";
import {
  changeWalletBalance, logWalletTxn, parseMoney, refuse, runInTransaction,
  syncVerifiedTokenCredits as syncVerifiedTokenCreditsToWallet,
} from "../services/auctionHolds.js";
import { openManualMethods, paymentReferenceInUse, reconcileAuctionFunds, startAuctionCheckout } from "../services/paymentMethods.js";
import { AUCTION_CONFIG } from "../config/auctionConfig.js";
import { SaleFee, FEE_ACCOUNT_TYPES, FEE_CHANNELS } from "../models/saleFeeModel.js";
import { activeFeeRule, changeFeeStatus, describeFee, feeAccountType } from "../services/saleFees.js";
import { refundDeductionPercent } from "../services/auctionFinance.js";
import User from "../models/userModel.js";
import Logger from "../utils/logger.js";
import { createAuditLog, escapeRegex, listPage, pageInfo, uploadPrivateDocument } from "../utils/helpers.js";
import { firstConfirmation, moneyApprovalLimit, needsSecondPerson, refuseOwnMoney, sameAccount, stillHandlesMoney } from "../services/staffControls.js";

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
          lockedTokens: (wallet.totalBidHeld || 0) + (wallet.totalDepositHeld || 0),
        },
        activeBids,
        maxBidLimit,
        isFrozen: wallet.isActive === false,
        settings: {
          minDeposit: settings.minDeposit,
          maxDeposit: settings.maxDeposit,
          minDepositPercent: settings.minDepositPercent,
          platformFeePercent: await refundDeductionPercent("other"),
          refundPenaltyPercent: await refundDeductionPercent("declined_car"),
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
const depositTransactionInUse = (transactionId, exceptId = null) => paymentReferenceInUse(transactionId, { deposit: exceptId });

export const createDeposit = async (req, res) => {
  try {
    const { method, notes } = req.body;
    const amount = parseMoney(req.body.amount);
    const transactionId = String(req.body.transactionId || "").trim();
    if (!amount || !method) {
      return res.status(400).json({ success: false, message: "A valid amount in PKR and a payment method are required" });
    }
    if (!["cash_office", "safepay"].includes(method)) {
      if (!(await openManualMethods()).some(({ id }) => id === method)) {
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

    // Paid by card: the wallet entry is made only after Safepay confirms the payment.
    if (method === "safepay") {
      const url = await startAuctionCheckout({ user: req.user._id, type: "wallet_deposit_card", amount, returnPath: "/auctions/transactions" });
      return res.json({ success: true, data: { url } });
    }
    const receipt = /^data:(?:image\/(?:jpe?g|png|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/.exec(req.body.receipt || "");
    if (method !== "cash_office" && !receipt) return res.status(400).json({ success: false, message: "Upload your payment receipt (JPG, PNG, WebP or PDF)" });
    // The receipt is stored as a private file. The database keeps only its reference.
    const receiptUrl = receipt ? await uploadPrivateDocument(Buffer.from(receipt[1], "base64"), { folder: "auction_receipts" }) : "";

    const deposit = await Deposit.create({
      user: req.user._id,
      amount,
      method,
      transactionId,
      receiptUrl,
      notes: String(notes || "").slice(0, 1000),
    });

    res.status(201).json({ success: true, data: deposit, message: "Deposit submitted for approval" });
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
    Logger.error("createDeposit error", error);
    res.status(500).json({ success: false, message: "Failed to submit deposit" });
  }
};

export const getMyDeposits = async (req, res) => {
  try {
    await reconcileAuctionFunds(req.user._id);
    const deposits = await Deposit.find({ user: req.user._id }).select("-firstApproval -processedBy")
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

    // No deduction exists until the Super Admin approves one, and the customer must have seen this exact amount.
    const feePercent = await refundDeductionPercent(type);
    const fee = Math.round(amount * (feePercent / 100));
    if (fee > 0 && Number(req.body.acceptDeduction) !== fee) {
      return res.status(409).json({ success: false, code: "REFUND_DEDUCTION", deduction: fee,
        message: `PKR ${fee.toLocaleString()} (${feePercent}%) will be deducted, so you will receive PKR ${(amount - fee).toLocaleString()}. Do you accept?` });
    }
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
    const { page, limit, skip } = listPage({ limit: 50, ...req.query }, 100);
    const search = String(req.query.search || "").trim().slice(0, 100);
    const pattern = search && new RegExp(escapeRegex(search), "i");
    const filter = search ? { user: { $in: await User.find({ $or: [{ name: pattern }, { email: pattern }, { phone: pattern }] }).limit(500).distinct("_id") } } : {};
    const wallets = await Wallet.find(filter)
      .populate("user", "name email phone role")
      .sort({ balance: -1 })
      .skip(skip)
      .limit(limit)
      .lean();

    const total = await Wallet.countDocuments(filter);
    res.json({ success: true, data: { wallets, pagination: { page, limit, total } } });
  } catch (error) {
    Logger.error("adminGetAllWallets error", error);
    res.status(500).json({ success: false, message: "Failed to fetch wallets" });
  }
};

/** Move the money of one adjustment, with who asked for it, who confirmed it and why. */
const applyWalletAdjustment = async (adjustment, session) => {
  const credit = adjustment.type === "credit";
  const changed = await changeWalletBalance(adjustment.user, credit ? adjustment.amount : -adjustment.amount, {
    totals: { [credit ? "totalDeposited" : "totalWithdrawn"]: adjustment.amount }, session,
    message: "Insufficient wallet balance",
  });
  await logWalletTxn({
    user: adjustment.user, type: credit ? "admin_credit" : "admin_debit",
    amount: credit ? adjustment.amount : -adjustment.amount,
    reference: adjustment._id, referenceModel: "WalletAdjustment", session,
    description: `Wallet ${credit ? "credit" : "debit"} by SELLO: ${adjustment.reason}`,
    staff: {
      actor: adjustment.requested.by, actorName: adjustment.requested.name, actorRole: adjustment.requested.role, reason: adjustment.reason,
      ...(adjustment.decided?.by ? { approvedBy: adjustment.decided.by, approvedByName: adjustment.decided.name } : {}),
    },
  });
  return changed;
};

const adjustmentDetails = (row) => ({
  operation: `wallet_adjustment_${row.status}`, walletOwner: String(row.user), type: row.type, amount: row.amount, currency: "PKR",
  reason: row.reason, requestedBy: row.requested?.name, decidedBy: row.decided?.name, adjustment: String(row._id),
});
const tellWalletOwner = (row) => notify({
  title: row.type === "credit" ? "Wallet Credited" : "Wallet Debited",
  message: `Your wallet has been ${row.type === "credit" ? "credited with" : "debited by"} PKR ${row.amount.toLocaleString()}. Reason: ${row.reason}`,
  type: row.type === "credit" ? "success" : "warning", recipient: row.user, actionUrl: "/auctions/transactions",
});

export const adminUpdateWalletBalance = async (req, res) => {
  try {
    const { userId } = req.params;
    const { type, isActive } = req.body;
    refuseOwnMoney(req.user, userId);
    const reason = String(req.body.reason || req.body.notes || "").trim();
    if (reason.length < 10 || reason.length > 300) throw refuse("Write the reason for this change (10 to 300 characters).");
    const owner = await User.findById(userId).select("role").lean();
    if (!owner) throw refuse("User not found", 404);

    if (typeof isActive === "boolean") {
      const wallet = await getOrCreateWallet(userId);
      const previous = wallet.isActive;
      wallet.isActive = isActive;
      await wallet.save();
      await createAuditLog(req.user, "financial_access", { operation: isActive ? "wallet_unfrozen" : "wallet_frozen", walletOwner: userId, previous, next: isActive, reason }, null, req);
      return res.json({ success: true, data: wallet, message: wallet.isActive ? "Wallet unfrozen" : "Wallet frozen" });
    }

    const amount = parseMoney(req.body.amount);
    if (!amount || !["credit", "debit"].includes(type)) {
      throw refuse("A valid amount in PKR and a type (credit or debit) are required");
    }
    const row = { user: userId, type, amount, reason, requested: { by: req.user._id, name: req.user.name, role: req.user.adminRole, at: new Date() } };

    // Always two people, whatever the amount.
    const adjustment = await WalletAdjustment.create(row);
    await createAuditLog(req.user, "financial_access", adjustmentDetails(adjustment), null, req);
    return res.status(202).json({ success: true, data: { adjustment }, pendingApproval: true,
      message: "Saved. No money has moved yet: a second staff member must confirm it." });
  } catch (error) {
    sendPaymentError(res, error, "adminUpdateWalletBalance", "Failed to update wallet");
  }
};

export const adminGetWalletAdjustments = async (req, res) => {
  try {
    const filter = ["pending", "applied", "rejected"].includes(req.query.status) ? { status: req.query.status } : {};
    const paging = listPage(req.query, 100);
    const [rows, total, limit] = await Promise.all([
      WalletAdjustment.find(filter).populate("user", "name email").sort({ createdAt: -1 }).skip(paging.skip).limit(paging.limit).lean(),
      WalletAdjustment.countDocuments(filter), moneyApprovalLimit(),
    ]);
    res.json({ success: true, data: { adjustments: rows, limit, pagination: pageInfo(paging, total) } });
  } catch (error) {
    sendPaymentError(res, error, "adminGetWalletAdjustments", "Failed to load wallet changes");
  }
};

/** A second person confirms or rejects a wallet change. The person who asked for it can only withdraw it. */
export const adminDecideWalletAdjustment = async (req, res) => {
  try {
    const { action } = req.body;
    if (!["approve", "reject"].includes(action)) throw refuse("Choose approve or reject.");
    const current = await WalletAdjustment.findById(req.params.id).lean();
    if (!current) throw refuse("Wallet change not found", 404);
    refuseOwnMoney(req.user, current.user);
    if (action === "approve" && sameAccount(req.user, current.requested?.by)) throw refuse("You asked for this change, so another staff member must confirm it.", 403);
    if (action === "approve" && !await stillHandlesMoney(current.requested?.by)) throw refuse("The person who asked for this can no longer handle payments. Reject it and ask again.", 409);
    const decided = { by: req.user._id, name: req.user.name, role: req.user.adminRole, at: new Date(), note: String(req.body.note || "").slice(0, 300) };
    const { row, wallet } = await runInTransaction(async (session) => {
      const row = await WalletAdjustment.findOneAndUpdate({ _id: current._id, status: "pending" },
        { $set: { status: action === "approve" ? "applied" : "rejected", decided } }, { new: true, session });
      if (!row) throw refuse("This change was already decided", 409);
      return { row, wallet: action === "approve" ? await applyWalletAdjustment(row, session) : null };
    });
    await createAuditLog(req.user, "financial_access", { ...adjustmentDetails(row), ...(wallet ? { balanceAfter: wallet.balance } : {}) }, null, req);
    if (wallet) await tellWalletOwner(row);
    res.json({ success: true, data: row, message: wallet ? "Confirmed. The wallet was updated." : "Rejected. No money moved." });
  } catch (error) {
    sendPaymentError(res, error, "adminDecideWalletAdjustment", "Failed to decide on this wallet change");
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
    refuseOwnMoney(req.user, current.user);
    if (action === "approve" && current.transactionId && await depositTransactionInUse(current.transactionId, current._id)) {
      throw refuse("This transaction ID is already used by another deposit. Check the payments before approving.");
    }
    if (action === "approve" && current.status === "pending") {
      const firstApproval = await firstConfirmation(req.user, current);
      if (firstApproval) {
        const saved = await Deposit.findOneAndUpdate({ _id: current._id, status: "pending", "firstApproval.by": current.firstApproval?.by || null }, { $set: { firstApproval } }, { new: true }).populate("user", "name email");
        if (!saved) throw refuse("Another staff member just reviewed this deposit. Refresh and look again.", 409);
        await createAuditLog(req.user, "financial_access", { operation: "deposit_first_confirmation", deposit: String(saved._id), amount: saved.amount, method: saved.method }, saved.user?._id, req);
        return res.status(202).json({ success: true, data: saved, pendingApproval: true, message: "Confirmed by you. No money has moved yet: a second staff member must confirm it." });
      }
    }

    const deposit = await runInTransaction(async (session) => {
      const claimed = await Deposit.findOneAndUpdate(
        { _id: current._id, status: "pending", amount: current.amount },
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
    await createAuditLog(req.user, "financial_access", { operation: `deposit_${deposit.status}`, deposit: String(deposit._id), amount: deposit.amount, method: deposit.method, firstApproval: deposit.firstApproval?.name || null }, deposit.user, req);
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

/** The bank or payment company is late. The request stays open and the customer sees why. */
const markRefundDelayed = async (req, res) => {
  const note = String(req.body.adminNotes || "").trim().slice(0, 300);
  if (note.length < 5) throw refuse("Write what is causing the delay");
  const refund = await RefundRequest.findOneAndUpdate({ _id: req.params.id, status: { $in: OPEN_REFUNDS } }, {
    $set: { delayedAt: new Date(), delayNote: note }, $push: { history: { status: "delayed", at: new Date(), by: req.user._id, note } },
  }, { new: true }).populate("user", "name email");
  if (!refund) throw refuse("This refund is no longer open", 409);
  await notify({ title: "Refund delayed", type: "warning", recipient: refund.user, actionUrl: "/auctions/transactions?tab=refunds",
    message: `Your refund of PKR ${refund.netRefund.toLocaleString()} is still in progress. ${note}` });
  return res.json({ success: true, data: refund, message: "The customer now sees that this refund is delayed" });
};

export const adminProcessRefund = async (req, res) => {
  try {
    const { action, adminNotes, paymentMethod, paymentReference } = req.body;
    if (!["approve", "reject", "process", "delay"].includes(action)) throw refuse("Invalid action. Use 'approve', 'reject' or 'process'.");
    if (action === "delay") return await markRefundDelayed(req, res);
    if (action === "process" && paymentMethod !== "cash" && String(paymentReference || "").trim().length < 3) {
      throw refuse("Enter the payment reference. A refund is complete only after the money has been sent.");
    }
    const nextStatus = { approve: "approved", reject: "rejected", process: "processed" }[action];
    const request = await RefundRequest.findById(req.params.id).select("user amount status history").lean();
    if (request && action !== "reject") {
      refuseOwnMoney(req.user, request.user);
      if (action === "process" && ["pending", "approved"].includes(request.status) && await needsSecondPerson(request.amount)) {
        const approver = [...(request.history || [])].reverse().find(({ status }) => status === "approved")?.by;
        if (request.status !== "approved") throw refuse("This amount needs two people. One staff member approves the refund, then another one completes it.", 403);
        if (sameAccount(req.user, approver)) throw refuse("You approved this refund, so another staff member must complete it.", 403);
        if (!await stillHandlesMoney(approver)) {
          await RefundRequest.updateOne({ _id: request._id, status: "approved" }, { $push: { history: { status: "approved", at: new Date(), by: req.user._id, note: "Approved again: the first person can no longer handle payments." } } });
          throw refuse("The person who approved this refund can no longer handle payments. Your approval is saved now, so another staff member must complete it.", 409);
        }
      }
    }

    const refund = await runInTransaction(async (session) => {
      const claimed = await RefundRequest.findOneAndUpdate(
        { _id: req.params.id, status: { $in: action === "approve" ? ["pending"] : ["pending", "approved"] } },
        { $set: {
          status: nextStatus,
          delayedAt: null,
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
// ADMIN  –  Audit Log
// ═══════════════════════════════════════════════════════════════════════════

export const adminGetAuditLog = async (req, res) => {
  try {
    const { type, userId } = req.query;
    const { page, limit, skip } = listPage({ limit: 50, ...req.query }, 200);
    const filter = {};
    if (type && type !== "all") filter.type = type;
    if (userId) filter.user = userId;

    const [transactions, total] = await Promise.all([
      WalletTransaction.find(filter)
        .populate("user", "name email")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      WalletTransaction.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: { transactions, pagination: { page, limit, total } },
    });
  } catch (error) {
    Logger.error("adminGetAuditLog error", error);
    res.status(500).json({ success: false, message: "Failed to fetch audit log" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// SELLER FEES  –  Normal Users and Dealers have separate settings and ledgers
// ═══════════════════════════════════════════════════════════════════════════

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
    const fee = await changeFeeStatus(req.params.id, req.body, req.user._id, (owner) => refuseOwnMoney(req.user, owner));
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
