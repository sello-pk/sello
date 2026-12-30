import { createHash } from "node:crypto";
import mongoose from "mongoose";
import multer from "multer";
import Notification from "../models/notificationModel.js";
import PaymentOrder from "../models/paymentOrderModel.js";
import { Deposit } from "../models/paymentModel.js";
import { AuctionSettings, TokenPayment } from "../models/auctionModel.js";
import { getSafepayConfig, createSafepayCheckout } from "./safepayCheckout.js";
import { fetchOrderTracker } from "./featuredSafepayStatus.js";
import { platformPaymentsEnabled, readFeaturedPaymentSettings } from "./featuredPaymentSettings.js";
import { changeWalletBalance, creditVerifiedTokenPayment, logWalletTxn, runInTransaction } from "./auctionHolds.js";

/**
 * One payment configuration for every paid service: Featured Listings, Business Membership, inspections and auctions.
 * The accounts are the ones an Admin enters in Fees & Charges > Payment accounts. All four methods are always listed;
 * a method without a saved account is listed as unavailable, so no customer ever sees an invented number.
 */
export const MANUAL_METHODS = { jazzcash: "JazzCash", easypaisa: "Easypaisa", bank_transfer: "Bank Transfer" };

const fail = (status, message) => { throw Object.assign(new Error(message), { status, statusCode: status }); };

/**
 * Auction tokens and wallet deposits cannot be paid by card yet: the previous version of the website cannot read these payments,
 * so going back to it would lose them (CEO, 30 December 2026). Set to true only after that is solved and checked.
 */
export const AUCTION_CARD_OPEN = false;

export async function getPaymentMethods({ featured = false, auction = false } = {}) {
  // Read directly, not from the one-minute settings cache: a closed account must disappear at once.
  const [settings, saved, enabled] = await Promise.all([
    AuctionSettings.findOne().sort({ updatedAt: -1 }).select("paymentAccounts").lean(), readFeaturedPaymentSettings(), platformPaymentsEnabled(),
  ]);
  const paymentAccounts = settings?.paymentAccounts || [];
  const card = enabled && Boolean(getSafepayConfig()?.webhookSecret) && (!featured || saved.safepay === true) && (!auction || AUCTION_CARD_OPEN);
  return [{
    id: "safepay", name: "Safepay", detail: "Debit or credit card", available: card,
    ...(!card && { message: "Card payment is not open yet." }),
  }, ...Object.entries(MANUAL_METHODS).map(([id, name]) => {
    const account = paymentAccounts.find(({ method }) => method === id);
    if (account?.accountName && account.accountValue) {
      return account.enabled ? {
        id, name, available: true, accountName: account.accountName, accountLabel: id === "bank_transfer" ? "Bank and account" : "Account number",
        accountValue: account.accountValue, instructions: account.instructions || "",
      } : { id, name, available: false, message: "Not open yet." };
    }
    // Instructions saved earlier in Featured Orders stay in use until the account is entered in the shared list.
    const older = saved[id]?.enabled === true && saved[id].instructions;
    return older ? { id, name, available: true, instructions: older } : { id, name, available: false, message: "Not open yet." };
  })];
}

export const openManualMethods = async () => (await getPaymentMethods()).filter(({ id, available }) => id !== "safepay" && available);

/** One transfer pays for one thing. Rejected payments do not count, so a customer can send a clearer receipt. */
export async function paymentReferenceInUse(reference, { order, deposit, token } = {}) {
  const same = new RegExp(`^${String(reference).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
  const found = await Promise.all([
    PaymentOrder.exists({ "manualPayment.reference": same, status: { $ne: "rejected" }, ...(order && { _id: { $ne: order } }) }),
    Deposit.exists({ transactionId: same, status: { $ne: "rejected" }, ...(deposit && { _id: { $ne: deposit } }) }),
    TokenPayment.exists({ transactionId: same, status: { $ne: "rejected" }, ...(token && { _id: { $ne: token } }) }),
  ]);
  return found.some(Boolean);
}

const upload = multer({ limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 5, fieldSize: 1024 } }).single("receipt");
export const receiptUpload = (req, res, next) => upload(req, res, (error) => error
  ? res.status(400).json({ success: false, message: "Upload one JPEG, PNG or PDF receipt up to 2 MB." }) : next());

const receiptType = (file) => {
  if (file?.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) return "image/png";
  if (file?.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"))) return "image/jpeg";
  return file?.subarray(0, 5).toString("latin1") === "%PDF-" ? "application/pdf" : null;
};

/** Check the method, the reference and the receipt before any order is touched. */
export async function readManualPayment(req) {
  const { method } = req.body ?? {};
  const reference = typeof req.body?.reference === "string" ? req.body.reference.trim() : "";
  if (!Object.hasOwn(MANUAL_METHODS, method || "") || reference.length < 4 || reference.length > 120) {
    fail(400, "Choose a payment method and enter the transaction ID (at least 4 characters).");
  }
  if (!(await openManualMethods()).some(({ id }) => id === method)) fail(409, "This payment method is not available right now.");
  const receipt = req.file?.buffer;
  const contentType = receiptType(receipt);
  if (!contentType) fail(400, "Upload a valid JPEG, PNG or PDF receipt.");
  if (await paymentReferenceInUse(reference)) fail(409, "This transaction ID was already submitted.");
  return { method, reference, receipt, contentType, receiptHash: createHash("sha256").update(receipt).digest("hex"), submittedAt: new Date() };
}

/** Save the receipt on an unpaid order. Nothing is activated: an authorised Admin must check the money first. */
export async function saveManualPayment(lookup, manualPayment, { reserve = false, session = null } = {}) {
  await PaymentOrder.init();
  try {
    const order = await PaymentOrder.findOneAndUpdate({ ...lookup, status: "draft", checkoutClaimedAt: { $exists: false } }, {
      $set: { status: "manual_review", manualPayment, ...(reserve && { checkoutReserved: true }) },
    }, { new: true, session });
    if (!order) fail(409, "A payment was already started for this order. Check its status before paying again.");
    return order;
  } catch (error) {
    if (error.code === 11000) fail(409, "This receipt was already submitted, or a payment is already waiting for a check.");
    throw error;
  }
}

const orderNames = { featured_listing: "Featured listing", business_membership: "Business Membership", inspection_booking: "Vehicle inspection" };
export const notifyManualPayment = async (order, state, reason = "") => {
  const name = orderNames[order.type] || "Order";
  const actionUrl = order.type === "inspection_booking" ? "/car-inspection#my-inspections"
    : order.type === "business_membership" ? "/business-membership" : "/profile";
  const text = {
    submitted: ["Payment receipt received", `We received your ${MANUAL_METHODS[order.manualPayment.method]} receipt for ${name}. It stays pending until SELLO checks the money.`, "info"],
    approved: ["Payment confirmed", `SELLO confirmed your ${MANUAL_METHODS[order.manualPayment.method]} payment for ${name}.`, "success"],
    rejected: ["Payment not confirmed", `SELLO could not confirm your ${MANUAL_METHODS[order.manualPayment.method]} payment for ${name}. Reason: ${reason}`, "warning"],
  }[state];
  // The customer hears nothing until the second person has decided.
  if (state === "recorded") return Notification.create({ title: "Payment receipt needs a second person", type: "info", targetRole: "admin", actionUrl: "/admin/payments?tab=receipts", actionText: "Check receipts",
    message: `${name}: ${order.manualPayment.received.name || "A staff member"} recorded the payment. Another staff member must check and approve it.` });
  await Notification.create([{ title: text[0], message: text[1], type: text[2], recipient: order.buyer, actionUrl, actionText: "Open" },
    ...(state === "submitted" ? [{ title: "Payment receipt to check", message: `${name}: a ${MANUAL_METHODS[order.manualPayment.method]} receipt is waiting for a check.`,
      targetRole: "admin", actionUrl: "/admin/payments?tab=receipts", actionText: "Check receipts" }] : [])]);
};

// ── Auction token and wallet money paid by card ─────────────────────────────
export const AUCTION_FUND_TYPES = ["auction_token_card", "wallet_deposit_card"];

/** The wallet entry is written only after Safepay itself confirms the payment, and only once. */
export async function fulfillAuctionFunds(orderId) {
  const token = await runInTransaction(async (session) => {
    const order = await PaymentOrder.findOneAndUpdate(
      { _id: orderId, type: { $in: AUCTION_FUND_TYPES }, status: "paid", "fulfillment.status": { $exists: false } },
      { $set: { fulfillment: { status: "active", activatedAt: new Date() } } }, { new: true, session },
    ).select("+safepayTracker");
    if (!order) return null;
    const amount = order.amountPaisas / 100, transactionId = order.safepayTracker || order.id, now = new Date();
    if (order.type === "auction_token_card") {
      const [payment] = await TokenPayment.create([{ user: order.buyer, amount, paymentMethod: "safepay", transactionId, status: "verified", verifiedAt: now }], { session });
      return payment;
    }
    const [deposit] = await Deposit.create([{ user: order.buyer, amount, method: "safepay", transactionId, status: "approved", processedAt: now }], { session });
    await changeWalletBalance(order.buyer, amount, { totals: { totalDeposited: amount }, session });
    await logWalletTxn({ user: order.buyer, type: "deposit", amount, reference: deposit._id, referenceModel: "Deposit", description: "Deposit paid by card (Safepay)", session });
    return null;
  });
  if (token) await creditVerifiedTokenPayment(token._id, token.user);
}

/** A refund or dispute reported by Safepay is recorded for Finance. A wallet is never debited automatically. */
export const recordAuctionFundsAdjustment = (orderId, state, reference) => PaymentOrder.updateOne(
  { _id: orderId, type: { $in: AUCTION_FUND_TYPES }, status: { $in: ["paid", "disputed"] } },
  { $set: { adjustment: { state, reference, recordedAt: new Date() }, "fulfillment.status": "needs_review", ...(state !== "partial_refund" && { status: state }) } },
);

/** The page asks Safepay again when the customer returns, so a late webhook never hides a real payment. */
export async function reconcileAuctionFunds(user) {
  const config = getSafepayConfig();
  if (!config) return;
  const orders = await PaymentOrder.find({ buyer: user, type: { $in: AUCTION_FUND_TYPES }, safepayEnvironment: config.environment, safepayTracker: { $type: "string" },
    $or: [{ status: "awaiting_payment" }, { status: "paid", "fulfillment.status": { $exists: false } }],
    "payment.nextStatusCheckAt": { $not: { $gt: new Date() } } }).sort({ createdAt: -1 }).limit(5).select("+safepayTracker");
  for (const order of orders) {
    if (order.status === "awaiting_payment") {
      await PaymentOrder.updateOne({ _id: order._id }, { $set: { "payment.nextStatusCheckAt": new Date(Date.now() + 30000) } });
      const tracker = await fetchOrderTracker(order).catch(() => null);
      const closed = { TRACKER_CANCELLED: "cancelled", TRACKER_VOIDED: "cancelled", TRACKER_EXPIRED: "expired" }[tracker?.state];
      if (tracker?.state !== "TRACKER_ENDED" && !closed) continue;
      await PaymentOrder.updateOne({ _id: order._id, status: "awaiting_payment" }, { $set: closed ? { status: closed }
        : { status: "paid", "payment.verifiedAt": new Date(), "payment.verificationSource": "safepay_tracker" } });
      if (closed) continue;
    }
    await fulfillAuctionFunds(order._id);
  }
}

export async function startAuctionCheckout({ user, type, amount, returnPath }) {
  const config = getSafepayConfig();
  if (!AUCTION_CARD_OPEN || !config?.webhookSecret || !await platformPaymentsEnabled()) fail(503, "Card payment is not open yet. No money was taken.");
  const _id = new mongoose.Types.ObjectId();
  const order = await PaymentOrder.create({
    _id, buyer: user, type, target: user, product: user, amountPaisas: amount * 100, idempotencyKey: `${type}:${_id}`,
    productSnapshot: { name: type === "auction_token_card" ? "Auction token" : "Wallet deposit" },
  });
  const gateway = createSafepayCheckout(config);
  try {
    const tracker = await gateway.createTracker(order);
    await PaymentOrder.updateOne({ _id }, { $set: { safepayTracker: tracker, safepayEnvironment: config.environment, status: "awaiting_payment" } });
    return await gateway.getHostedUrl(order, tracker, returnPath);
  } catch {
    await PaymentOrder.updateOne({ _id, status: "draft" }, { $set: { status: "cancelled" } });
    return fail(502, "Safepay could not prepare the payment. No money was taken.");
  }
}
