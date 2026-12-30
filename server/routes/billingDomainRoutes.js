import { requirePaymentsEnabled, platformPaymentsEnabled } from "../services/featuredPaymentSettings.js";
import express from "express";
import {
  getSubscriptionPlans, getMySubscription, purchaseSubscription, cancelSubscription, getPaymentHistory,
  createSubscriptionCheckout, stripeWebhook, verifyPaymentSession,
  createPromotion, getAllPromotions, getPromotionById, updatePromotion, deletePromotion, getPromotionStats, validatePromoCode, applyPromoCode, getActivePromotions,
  getAllSubscriptionPlans, getActiveSubscriptionPlans, getSubscriptionPlanById, createSubscriptionPlan, updateSubscriptionPlan, deleteSubscriptionPlan, toggleSubscriptionPlanStatus
} from "../controllers/billingDomainController.js";
import { auth, authorize } from "../middlewares/authMiddleware.js";
import { hasAnyPermission, hasPermission } from "../middlewares/permissionMiddleware.js";
import PaymentOrder from "../models/paymentOrderModel.js";
import { MarketplaceInspectionBooking } from "../models/inspectionMarketplaceModel.js";
import { Escrow, TokenPayment, WalletTransaction } from "../models/auctionModel.js";
import { Deposit, RefundRequest } from "../models/paymentModel.js";
import mongoose from "mongoose";
import User from "../models/userModel.js";
import Settings from "../models/settingsModel.js";
import { getSafepayConfig } from "../services/safepayCheckout.js";

const router = express.Router();
const legacySources = [
  ["wallet_ledger", WalletTransaction, "type reference referenceModel balance"],
  ["wallet_deposit", Deposit, "method transactionId processedAt"],
  ["wallet_refund", RefundRequest, "type paymentMethod paymentReference processedAt platformFee netRefund"],
  ["auction_token", TokenPayment, "paymentMethod transactionId verifiedAt refundedAt walletTransactionId"],
  ["auction_escrow", Escrow, "auctionCar amountDue tokenDeduction paidAt releasedAt"],
];
// Paid by card: the payment order is already in the list, so the wallet record is not shown twice.
const cardPaid = { wallet_deposit: "method", auction_token: "paymentMethod" };
const legacyFilterFields = {
  wallet_ledger: { owner: "user", references: ["reference"] },
  wallet_deposit: { owner: "user", method: "method", references: ["transactionId"] },
  wallet_refund: { owner: "user", method: "paymentMethod", references: ["paymentReference"] },
  auction_token: { owner: "user", method: "paymentMethod", references: ["transactionId", "walletTransactionId"] },
  auction_escrow: { owner: "buyer", references: ["auctionCar"] },
};

// A read-only projection over existing ledgers. Historical records, currencies,
// gateway fulfillment and wallet balances keep their original owners and meaning.
router.get("/billing/admin/transactions", auth, authorize("admin"), hasAnyPermission("viewFinancialReports", "managePayments"), async (req, res, next) => {
  try {
    const { type, status, owner, search, from, to } = req.query;
    if ((owner && !mongoose.isObjectIdOrHexString(owner)) ||
        (search && (typeof search !== "string" || search.length > 100))) return res.status(400).json({ message: "Choose a valid owner and search." });
    const page = Math.max(1, Math.min(10000, Number.parseInt(req.query.page, 10) || 1));
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 25));
    const common = { ...(type && { type }), ...(status && { status }), ...(owner && { owner: new mongoose.Types.ObjectId(owner) }) };
    if (req.query.needsActivation === "true") Object.assign(common, { type: "business_membership", status: "paid", fulfillmentStatus: null });
    if (from || to) {
      const date = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00+05:00`) : new Date(NaN);
      const start = from ? date(from) : null, end = to ? date(to) : null;
      if ((start && !Number.isFinite(+start)) || (end && !Number.isFinite(+end)) || (start && end && end < start)) return res.status(400).json({ message: "Choose valid dates." });
      common.createdAt = { ...(start && { $gte: start }), ...(end && { $lt: new Date(+end + 86400000) }) };
    }
    const id = { $toString: "$_id" };
    const pipeline = [{ $project: { _id: 0, recordId: id, source: { $literal: "payment_order" }, type: 1, status: 1,
      owner: "$buyer", target: 1, amountMinor: "$amountPaisas", currency: 1, createdAt: 1,
      productName: "$productSnapshot.name", verifiedAt: "$payment.verifiedAt",
      fulfillmentStatus: { $ifNull: ["$fulfillment.status", null] },
      reference: { $ifNull: ["$manualPayment.reference", { $ifNull: ["$safepayTracker", id] }] },
    } }];
    for (const [source, model] of legacySources) {
      pipeline.push({ $unionWith: { coll: model.collection.name, pipeline: [...(cardPaid[source] ? [{ $match: { [cardPaid[source]]: { $ne: "safepay" } } }] : []), { $project: { _id: 0, recordId: id,
        source: { $literal: source }, type: { $literal: source }, status: { $ifNull: ["$status", "recorded"] },
        owner: source === "auction_escrow" ? "$buyer" : "$user", createdAt: 1, currency: { $literal: "PKR" },
        amountMinor: { $cond: [{ $isNumber: "$amount" }, { $round: [{ $multiply: ["$amount", 100] }, 0] }, null] },
        reference: { $ifNull: ["$transactionId", { $ifNull: ["$paymentReference", { $convert: { input: "$reference", to: "string", onNull: null, onError: null } }] }] },
        productName: "$type",
      } }] } });
    }
    pipeline.push({ $unionWith: { coll: User.collection.name, pipeline: [
      { $match: { "paymentHistory.0": { $exists: true } } }, { $unwind: "$paymentHistory" },
      { $project: { _id: 0, recordId: { $toString: "$paymentHistory._id" }, source: { $literal: "legacy_subscription" },
        type: { $cond: [{ $eq: ["$paymentHistory.purpose", "credits"] }, "legacy_credits", "legacy_subscription"] },
        owner: "$_id", status: "$paymentHistory.status", createdAt: "$paymentHistory.createdAt",
        currency: { $ifNull: ["$paymentHistory.currency", "USD"] }, amountMinor: { $round: [{ $multiply: ["$paymentHistory.amount", 100] }, 0] },
        reference: "$paymentHistory.transactionId", productName: "$paymentHistory.purpose",
      } },
    ] } });
    if (search?.trim()) {
      const expression = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      const owners = await User.find({ $or: [{ name: expression }, { email: expression }] }).distinct("_id");
      common.$or = [{ reference: expression }, { productName: expression }, { owner: { $in: owners } }];
    }
    pipeline.push({ $match: common }, { $facet: {
      count: [{ $count: "total" }],
      rows: [{ $sort: { createdAt: -1, source: 1, recordId: -1 } }, { $skip: (page - 1) * limit }, { $limit: limit },
        { $lookup: { from: User.collection.name, let: { ownerId: "$owner" }, pipeline: [{ $match: { $expr: { $eq: ["$_id", "$$ownerId"] } } }, { $project: { name: 1, email: 1 } }], as: "account" } },
        { $set: { account: { $first: "$account" } } }],
    } });
    const [result] = await PaymentOrder.aggregate(pipeline).allowDiskUse(true).option({ maxTimeMS: 15000 });
    const total = result.count[0]?.total || 0;
    const [pendingActivationCount, paymentSetting] = await Promise.all([
      PaymentOrder.countDocuments({ type: "business_membership", status: "paid", "fulfillment.status": { $exists: false }, "membershipRefund.requestedAt": { $exists: false } }),
      Settings.findOne({ key: "businessMembershipSafepayEnabled" }).lean(),
    ]);
    res.set("Cache-Control", "no-store").json({ success: true, data: { rows: result.rows,
      pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) }, pendingActivationCount,
      platformPaymentsEnabled: await platformPaymentsEnabled(), businessCheckoutEnabled: paymentSetting?.value !== false, checkoutAvailable: Boolean(getSafepayConfig()?.webhookSecret),
    } });
  } catch (error) { next(error); }
});

router.get("/billing/admin/order-export", auth, authorize("admin"), hasPermission("managePayments"), async (req, res, next) => {
  try {
    const day = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? new Date(`${value}T00:00:00+05:00`) : new Date(NaN);
    const start = day(req.query.from);
    const end = day(req.query.to);
    const { status, type, method, owner, reference } = req.query;
    const orderTypes = PaymentOrder.schema.path("type").enumValues;
    const sources = legacySources.map(([source]) => source);
    const methods = ["safepay", "jazzcash", "easypaisa", "bank_transfer", "stripe", "cash_office", "other"];
    const validId = mongoose.isObjectIdOrHexString;
    if (!Number.isFinite(+start) || !Number.isFinite(+end) || end < start || +end - +start >= 93 * 86400000 ||
      (type && ![...orderTypes, ...sources].includes(type)) || (method && !methods.includes(method)) ||
      (owner && !validId(owner)) || (reference && (typeof reference !== "string" || reference.length > 128)) ||
      (status && ![PaymentOrder, ...legacySources.map(([, model]) => model)]
        .some((model) => model.schema.path("status").enumValues.includes(status)))) {
      return res.status(400).json({ message: "Choose valid dates within a 93-day range and a valid status." });
    }
    const filter = {
      createdAt: { $gte: start, $lt: new Date(+end + 86400000) }, ...(status && { status }),
    };
    const referenceFilter = (fields, model) => {
      if (!reference) return {};
      const matches = fields.flatMap((field) => {
        if (model.schema.path(field)?.instance !== "ObjectId") return [{ [field]: reference }];
        return validId(reference) ? [{ [field]: reference }] : [];
      });
      return matches.length ? { $or: matches } : { _id: null };
    };
    const orderFilter = {
      ...filter, ...(type && { type }), ...(owner && { buyer: owner }),
      ...(method === "safepay" ? { safepayTracker: { $type: "string" } } : method ? { "manualPayment.method": method } : {}),
      ...referenceFilter(["_id", "safepayTracker", "manualPayment.reference", "adjustment.reference", "inspectionRefund.manualReference"], PaymentOrder),
    };
    const [orders, ...legacy] = await Promise.all([
      sources.includes(type) ? [] : PaymentOrder.find(orderFilter)
        .select("type status target createdAt amountPaisas currency payment.verifiedAt payment.lastFailureAt safepayEnvironment manualPayment.method manualPayment.reference adjustment.state adjustment.reference inspectionRefund")
        .sort({ createdAt: -1, _id: -1 }).limit(5001).lean(),
      ...legacySources.map(async ([source, model, fields]) => {
        const mapping = legacyFilterFields[source];
        if ((type && type !== source) || method === "safepay" || (method && !mapping.method)) return [];
        const rows = await model.find({ ...filter, ...(cardPaid[source] && { [cardPaid[source]]: { $ne: "safepay" } }), ...(owner && { [mapping.owner]: owner }), ...(method && { [mapping.method]: method }),
          ...referenceFilter(["_id", ...mapping.references], model) }).select(`createdAt status amount ${fields}`)
          .sort({ createdAt: -1, _id: -1 }).limit(5001).lean();
        return rows.map(({ _id, amount, ...row }) => {
          const { balance, platformFee, netRefund, amountDue, tokenDeduction, ...details } = row;
          return { source, recordId: _id, currency: "PKR", amountPKR: amount, ...details,
            balancePKR: balance, platformFeePKR: platformFee, netRefundPKR: netRefund, amountDuePKR: amountDue,
            tokenDeductionPKR: tokenDeduction };
        });
      }),
    ]);
    const legacyRows = legacy.flat();
    if (orders.length + legacyRows.length > 5000) return res.status(400).json({ message: "Over 5,000 records match. Choose a shorter date range." });
    const bookings = await MarketplaceInspectionBooking.find({
      order: { $in: orders.filter((order) => order.type === "inspection_booking").map((order) => order._id) },
    }).select("order commissionPaisas taxPaisas providerPayablePaisas settlement").lean();
    const byOrder = new Map(bookings.map((booking) => [String(booking.order), booking]));
    const orderRows = orders.map((order) => {
      const booking = byOrder.get(String(order._id));
      return {
        source: "payment_order", recordId: order._id, targetId: order.target, type: order.type, status: order.status, createdAt: order.createdAt,
        verifiedAt: order.payment?.verifiedAt, currency: order.currency, orderAmountPaisas: order.amountPaisas,
        environment: order.safepayEnvironment, manualMethod: order.manualPayment?.method, manualReference: order.manualPayment?.reference,
        adjustment: order.adjustment?.state, adjustmentReference: order.adjustment?.reference,
        externalRefundReference: order.inspectionRefund?.manualReference,
        externalRefundReviewedAt: order.inspectionRefund?.manualReviewedAt,
        externalRefundPaisas: order.inspectionRefund?.manualReviewedAt ? order.inspectionRefund.amountPaisas : undefined,
        inspectionCommissionPaisas: booking?.commissionPaisas, inspectionTaxPaisas: booking?.taxPaisas,
        providerPayablePaisas: booking?.providerPayablePaisas, payoutReference: booking?.settlement?.reference,
        payoutRecordedAt: booking?.settlement?.recordedAt,
      };
    });
    const summary = orders.reduce((totals, order) => {
      const amount = order.amountPaisas;
      const booking = byOrder.get(String(order._id));
      if (order.payment?.verifiedAt) totals.verifiedGrossPaisas += amount;
      if (order.status === "refunded") totals.fullRefundsPaisas += amount;
      if (order.inspectionRefund?.manualReviewedAt) totals.externalRefundsPaisas += order.inspectionRefund.amountPaisas;
      if (["draft", "awaiting_payment", "manual_review"].includes(order.status)) totals.pendingPaisas += amount;
      if (order.payment?.lastFailureAt && order.status !== "paid") totals.ordersWithFailedAttempts += 1;
      if (order.status === "disputed" || order.adjustment?.state === "partial_refund") totals.ordersRequiringReconciliation += 1;
      if (booking?.settlement?.recordedAt) totals.recordedPayoutsPaisas += booking.settlement.amountPaisas;
      if (order.status === "paid" && !order.adjustment?.state && !order.inspectionRefund?.manualReviewedAt && booking) {
        totals.inspectionCommissionPaisas += booking.commissionPaisas || 0;
        if (!booking.settlement?.recordedAt) totals.outstandingProviderPaisas += booking.providerPayablePaisas || 0;
      }
      return totals;
    }, { verifiedGrossPaisas: 0, fullRefundsPaisas: 0, externalRefundsPaisas: 0, pendingPaisas: 0, ordersWithFailedAttempts: 0,
      ordersRequiringReconciliation: 0, recordedPayoutsPaisas: 0, inspectionCommissionPaisas: 0, outstandingProviderPaisas: 0 });
    res.set("Cache-Control", "no-store").json({ summary, data: [...orderRows, ...legacyRows].sort((a, b) => b.createdAt - a.createdAt) });
  } catch (error) {
    next(error);
  }
});

/* ------------------------------- STRIPE WEBHOOKS --------------------------- */
// These must be defined before any body-parsing middleware that consumes the raw body
router.post("/billing/webhook/stripe", express.raw({ type: "application/json" }), stripeWebhook);

/* ------------------------------ SUBSCRIPTIONS ----------------------------- */
router.get("/billing/plans", getSubscriptionPlans);
router.get("/billing/my-subscription", auth, getMySubscription);
router.post("/billing/purchase", auth, purchaseSubscription);
router.post("/billing/cancel", auth, cancelSubscription);
router.get("/billing/payment-history", auth, getPaymentHistory);
router.post("/billing/checkout", auth, requirePaymentsEnabled, createSubscriptionCheckout);
router.get("/billing/verify-payment/:sessionId", auth, verifyPaymentSession);

/* ------------------------------ SUBSCRIPTIONS (alias for frontend) --------- */
router.get("/subscriptions/plans", getSubscriptionPlans);
router.get("/subscriptions/my-subscription", auth, getMySubscription);
router.post("/subscriptions/purchase", auth, purchaseSubscription);
router.post("/subscriptions/cancel", auth, cancelSubscription);
router.get("/subscriptions/payment-history", auth, getPaymentHistory);
router.post("/subscriptions/checkout", auth, requirePaymentsEnabled, createSubscriptionCheckout);
router.get("/subscriptions/verify-payment/:sessionId", auth, verifyPaymentSession);
router.post("/subscriptions/boost-checkout", auth, requirePaymentsEnabled, createSubscriptionCheckout);

/* ------------------------------- PROMOTIONS ------------------------------- */
router.post("/billing/promotions/validate", auth, validatePromoCode);
router.post("/billing/promotions/apply", auth, applyPromoCode);
router.get("/billing/promotions/active", getActivePromotions);
// Admin
router.post("/billing/promotions", auth, authorize("admin"), hasAnyPermission("createPromotions", "managePromotions"), createPromotion);
router.get("/billing/promotions", auth, authorize("admin"), hasAnyPermission("viewPromotions", "managePromotions"), getAllPromotions);
router.get("/billing/promotions/statistics", auth, authorize("admin"), hasAnyPermission("viewPromotions", "viewAnalytics"), getPromotionStats);
router.put("/billing/promotions/:promotionId", auth, authorize("admin"), hasAnyPermission("editPromotions", "managePromotions"), updatePromotion);
router.get("/billing/promotions/:promotionId", auth, authorize("admin"), hasAnyPermission("viewPromotions", "managePromotions"), getPromotionById);
router.delete("/billing/promotions/:promotionId", auth, authorize("admin"), hasAnyPermission("deletePromotions", "managePromotions"), deletePromotion);

/* --------------------------- SUBSCRIPTION PLANS --------------------------- */
router.get("/billing/subscription-plans/active", getActiveSubscriptionPlans);
// Admin
router.get("/billing/subscription-plans", auth, authorize("admin"), hasAnyPermission("viewFinancialReports", "managePlatformSettings"), getAllSubscriptionPlans);
router.get("/billing/subscription-plans/:planId", auth, authorize("admin"), hasAnyPermission("viewFinancialReports", "managePlatformSettings"), getSubscriptionPlanById);
router.post("/billing/subscription-plans", auth, authorize("admin"), hasAnyPermission("managePlatformSettings", "manageCommission"), createSubscriptionPlan);
router.put("/billing/subscription-plans/:planId", auth, authorize("admin"), hasAnyPermission("managePlatformSettings", "manageCommission"), updateSubscriptionPlan);
router.delete("/billing/subscription-plans/:planId", auth, authorize("admin"), hasAnyPermission("managePlatformSettings", "manageCommission"), deleteSubscriptionPlan);
router.patch("/billing/subscription-plans/:planId/toggle", auth, authorize("admin"), hasAnyPermission("managePlatformSettings", "manageCommission"), toggleSubscriptionPlanStatus);

// Admin Payment & Subscription Management
import { getAllPayments, getAllSubscriptions, adminUpdateSubscription, getRecurringSubscriptionsMissingStripeId } from "../controllers/billingDomainController.js";
router.get(
  "/billing/admin/payments",
  auth,
  authorize("admin"),
  hasAnyPermission("viewFinancialReports", "managePayments"),
  getAllPayments,
);
router.get(
  "/billing/admin/subscriptions",
  auth,
  authorize("admin"),
  hasAnyPermission("viewFinancialReports", "managePayments"),
  getAllSubscriptions,
);
router.get(
  "/billing/admin/subscriptions/recurring-missing-stripe-id",
  auth,
  authorize("admin"),
  hasAnyPermission("viewFinancialReports", "managePayments"),
  getRecurringSubscriptionsMissingStripeId,
);
router.put(
  "/billing/admin/subscriptions/:userId",
  auth,
  authorize("admin"),
  hasAnyPermission("manageCommission", "managePayments"),
  adminUpdateSubscription,
);

export default router;
