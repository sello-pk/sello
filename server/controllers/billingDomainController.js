import Stripe from "stripe";
import User from "../models/userModel.js";
import SubscriptionPlan from "../models/subscriptionPlanModel.js";
import Promotion from "../models/promotionModel.js";
import Notification from "../models/notificationModel.js";
import Settings from "../models/settingsModel.js";
import PaymentOrder from "../models/paymentOrderModel.js";
import { checkPromotion, priceWithPromotion, promotionInput, promotionUses } from "../services/promotions.js";
import { Logger, sendEmail, createAuditLog, listPage, pageInfo } from "../utils/helpers.js";
import { EMAIL_CONFIG } from "../config/index.js";
import mongoose from "mongoose";
import {
  recurringSubscriptionsEnabled,
  canStartRecurringCheckout,
  cancelStripeSubscriptionAtPeriodEnd,
  cancelAdminSubscriptionRenewal,
  applyStripeSubscriptionState,
  applyStripeInvoiceEvent,
  stripeSubscriptionMissingIdReport,
} from "../services/recurringSubscriptionPolicy.js";
import { legacyPurchaseRequiresVerifiedPayment, legacyUsdSalesEnabled } from "../services/legacySubscriptionPolicy.js";

// Legacy hardcoded plans (fallback)
export const SUBSCRIPTION_PLANS = {
  free: {
    name: "Free",
    price: 0,
    duration: 0,
    features: ["Unlimited listings", "Standard support"],
    maxListings: -1,
    boostCredits: 0,
  },
  basic: {
    name: "Basic",
    price: 29.99,
    duration: 30,
    features: ["Unlimited listings", "Priority support", "5 boost credits/month", "Featured listing badge"],
    maxListings: -1,
    boostCredits: 5,
  },
  premium: {
    name: "Premium",
    price: 59.99,
    duration: 30,
    features: ["Unlimited listings", "Priority support", "20 boost credits/month", "Featured listing badge", "Analytics dashboard", "Advanced search filters"],
    maxListings: -1,
    boostCredits: 20,
  },
  dealer: {
    name: "Dealer",
    price: 149.99,
    duration: 30,
    features: ["Unlimited listings", "Priority support", "50 boost credits/month", "Featured listing badge", "Analytics dashboard", "Advanced search filters", "Dealer verification badge", "Bulk listing tools"],
    maxListings: -1,
    boostCredits: 50,
  },
};

// Initialize Stripe
let stripe = null;
if (process.env.STRIPE_SECRET_KEY) {
  try {
    stripe = new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: "2024-12-18.acacia" });
  } catch (error) { Logger.warn("Stripe init failed:", error.message); }
}

/* -------------------------------------------------------------------------- */
/*                            SUBSCRIPTION SECTION                            */
/* -------------------------------------------------------------------------- */

export const getSubscriptionPlans = async (req, res) => {
  try {
    const paymentEnabled = await Settings.findOne({ key: "paymentSystemEnabled" });
    const isPaymentEnabled = paymentEnabled?.value !== false && paymentEnabled?.value !== "false";
    const showTab = await Settings.findOne({ key: "showSubscriptionTab" });
    const showTabEnabled = showTab?.value !== false && showTab?.value !== "false";

    if (!isPaymentEnabled) {
      return res.status(200).json({ success: true, data: {}, paymentSystemEnabled: false, showSubscriptionTab: showTabEnabled, salesEnabled: legacyUsdSalesEnabled(),
        recurringSubscriptionsEnabled: recurringSubscriptionsEnabled() });
    }

    const dbPlans = await SubscriptionPlan.find({ isActive: true, visible: { $ne: false } }).sort({ order: 1 });
    const userRole = req.user?.role || "user";

    const filteredPlans = dbPlans.filter(plan => {
      if (plan.allowedRoles?.length > 0 && !plan.allowedRoles.includes("all") && !plan.allowedRoles.includes(userRole)) return false;
      return true;
    });

    if (filteredPlans.length > 0) {
      const plansObject = {};
      filteredPlans.forEach(plan => {
        plansObject[plan.name] = {
          name: plan.displayName,
          price: plan.price,
          duration: plan.duration,
          features: plan.features,
          maxListings: plan.maxListings,
          boostCredits: plan.boostCredits,
          requiresApproval: plan.requiresApproval || false,
        };
      });
      return res.status(200).json({ success: true, data: plansObject, paymentSystemEnabled: true, showSubscriptionTab: showTabEnabled, salesEnabled: legacyUsdSalesEnabled(),
        recurringSubscriptionsEnabled: recurringSubscriptionsEnabled() });
    }

    return res.status(200).json({ success: true, data: SUBSCRIPTION_PLANS, paymentSystemEnabled: true, showSubscriptionTab: showTabEnabled, salesEnabled: legacyUsdSalesEnabled(),
      recurringSubscriptionsEnabled: recurringSubscriptionsEnabled() });
  } catch (error) {
    Logger.error("Get Subscription Plans Error", error);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

export const getMySubscription = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select("subscription boostCredits");
    let planDetails = SUBSCRIPTION_PLANS.free;
    if (user.subscription?.plan) {
      const dbPlan = await SubscriptionPlan.findOne({ name: user.subscription.plan });
      planDetails = dbPlan ? {
        name: dbPlan.displayName, price: dbPlan.price, duration: dbPlan.duration, 
        features: dbPlan.features, maxListings: dbPlan.maxListings, boostCredits: dbPlan.boostCredits
      } : (SUBSCRIPTION_PLANS[user.subscription.plan] || SUBSCRIPTION_PLANS.free);
    }
    return res.status(200).json({ success: true, data: { subscription: user.subscription, boostCredits: user.boostCredits, planDetails } });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

export const purchaseSubscription = async (req, res) => {
    try {
      const { plan, paymentMethod, transactionId, autoRenew } = req.body;
      const selectedPlan = (await SubscriptionPlan.findOne({ name: plan, isActive: true })) || SUBSCRIPTION_PLANS[plan];
      if (!selectedPlan) return res.status(400).json({ success: false, message: "Invalid plan" });

      // A client-supplied reference is not proof of payment. Paid legacy plans
      // must use the existing verified checkout/webhook path, just like orders.
      if (!Number.isFinite(selectedPlan.price) || selectedPlan.price < 0) {
        return res.status(400).json({ success: false, message: "Invalid plan price" });
      }
      if (legacyPurchaseRequiresVerifiedPayment(selectedPlan)) {
        return res.status(409).json({ success: false, code: "PAYMENT_VERIFICATION_REQUIRED",
          message: "Paid subscriptions require verified checkout. Continue through the payment checkout." });
      }

      const user = await User.findById(req.user._id);
      const endDate = new Date();
      endDate.setDate(endDate.getDate() + (selectedPlan.duration || 30));

      user.subscription = { plan, startDate: new Date(), endDate, isActive: true, autoRenew: !!autoRenew };
      if (selectedPlan.boostCredits > 0) user.boostCredits += selectedPlan.boostCredits;

      user.paymentHistory.push({
        amount: selectedPlan.price, currency: "USD", paymentMethod: paymentMethod || "card",
        transactionId: transactionId || `TXN-${Date.now()}`, purpose: "subscription", status: "completed", createdAt: new Date()
      });
      user.totalSpent += (selectedPlan.price || 0);
      await user.save({ validateBeforeSave: false });

      return res.status(200).json({ success: true, message: "Subscribed successfully", data: { subscription: user.subscription, boostCredits: user.boostCredits } });
    } catch (error) {
      return res.status(500).json({ success: false, message: "Server error" });
    }
};

export const cancelSubscription = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select("+subscription.stripeSubscriptionId");
    if (!user) return res.status(404).json({ success: false, message: "Account not found" });
    if (!user.subscription.isActive) return res.status(400).json({ success: false, message: "No active subscription" });
    if (user.subscription.autoRenew) {
      try {
        await cancelStripeSubscriptionAtPeriodEnd(stripe, user.subscription.stripeSubscriptionId);
      } catch (error) {
        const status = error.code === "STRIPE_SUBSCRIPTION_ID_MISSING" ? 409 : 503;
        return res.status(status).json({ success: false, message: error.message });
      }
    }
    user.subscription.autoRenew = false;
    await user.save({ validateBeforeSave: false });
    return res.status(200).json({ success: true, message: "Auto-renew cancelled" });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

export const getPaymentHistory = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select("paymentHistory totalSpent");
    return res.status(200).json({ success: true, data: { payments: user.paymentHistory || [], totalSpent: user.totalSpent || 0 } });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

/* -------------------------------------------------------------------------- */
/*                               PAYMENT SECTION                              */
/* -------------------------------------------------------------------------- */

export const createSubscriptionCheckout = async (req, res) => {
  try {
    const { plan, autoRenew = false } = req.body;
    const recurringEnabled = recurringSubscriptionsEnabled();
    if (typeof autoRenew !== "boolean") return res.status(400).json({ success: false, message: "Choose a valid recurring option." });
    if (!canStartRecurringCheckout({ enabled: recurringEnabled, autoRenew })) {
      return res.status(409).json({ success: false, message: "Recurring checkout is currently disabled. Choose a one-time subscription payment." });
    }
    const dbPlan = await SubscriptionPlan.findOne({ name: plan, isActive: true });
    const selectedPlan = dbPlan ? { name: dbPlan.displayName, price: dbPlan.price, duration: dbPlan.duration, features: dbPlan.features } : SUBSCRIPTION_PLANS[plan];
    
    if (!selectedPlan) return res.status(400).json({ success: false, message: "Invalid plan" });
    if (selectedPlan.price > 0 && !legacyUsdSalesEnabled()) {
      return res.status(409).json({ success: false, code: "LEGACY_SALES_CLOSED",
        message: "This older package is no longer sold. Dealers and garages can buy Business Membership in PKR." });
    }
    if (!stripe) return res.status(503).json({ success: false, message: "Stripe not configured" });

    const clientUrl = process.env.PRODUCTION_URL || process.env.CLIENT_URL?.split(",")[0]?.trim() || "http://localhost:5173";
    
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ["card"],
      line_items: [{
        price_data: {
          currency: "usd",
          product_data: { name: `${selectedPlan.name} Subscription`, description: selectedPlan.features.join(", ") },
          unit_amount: Math.round(selectedPlan.price * 100),
          recurring: autoRenew ? { interval: "month" } : undefined,
        },
        quantity: 1,
      }],
      mode: autoRenew ? "subscription" : "payment",
      success_url: `${clientUrl}/subscription/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${clientUrl}/profile`,
      customer_email: req.user.email,
      metadata: { userId: req.user._id.toString(), plan, autoRenew: autoRenew.toString() },
    });

    return res.status(200).json({ success: true, data: { sessionId: session.id, url: session.url } });
  } catch (error) {
    Logger.error("Checkout Error", error);
    return res.status(500).json({ success: false, message: "Checkout failed" });
  }
};

export const stripeWebhook = async (req, res) => {
  const sig = req.headers["stripe-signature"];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!stripe || !webhookSecret) return res.status(400).send("Webhook config missing");

  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
  } catch (err) { return res.status(400).send(`Webhook Error: ${err.message}`); }

  if (event.type === "checkout.session.completed") {
    const session = event.data.object;
    if (session.payment_status === "paid") {
      const { userId, plan } = session.metadata;
      const user = await User.findById(userId);
      if (user) {
        const stripeSubscriptionId = typeof session.subscription === "string" ? session.subscription : session.subscription?.id;
        if (!user.paymentHistory.some((payment) => payment.transactionId === session.id)) {
          const dbPlan = await SubscriptionPlan.findOne({ name: plan });
          const p = dbPlan || SUBSCRIPTION_PLANS[plan];
          const endDate = new Date();
          endDate.setDate(endDate.getDate() + (p.duration || 30));
          user.subscription = { plan, startDate: new Date(), endDate, isActive: true, autoRenew: session.metadata.autoRenew === "true",
            stripeSubscriptionId: session.metadata.autoRenew === "true" ? stripeSubscriptionId : null };
          user.paymentHistory.push({ amount: p.price, currency: "USD", paymentMethod: "stripe", transactionId: session.id, purpose: "subscription", status: "completed", createdAt: new Date() });
          user.totalSpent = (user.totalSpent || 0) + (p.price || 0);
        } else if (session.metadata.autoRenew === "true" && stripeSubscriptionId && !user.subscription.stripeSubscriptionId) {
          user.subscription.stripeSubscriptionId = stripeSubscriptionId;
          user.subscription.autoRenew = true;
        }
        await user.save();
      }
    }
  } else if (["invoice.paid", "invoice.payment_succeeded", "invoice.payment_failed", "invoice.payment_action_required"].includes(event.type)) {
    const invoice = event.data.object;
    const rawSubscriptionId = invoice.subscription || invoice.parent?.subscription_details?.subscription;
    const subscriptionId = typeof rawSubscriptionId === "string" ? rawSubscriptionId : rawSubscriptionId?.id;
    const outcome = ["invoice.paid", "invoice.payment_succeeded"].includes(event.type) ? "paid" : "failed";
    if (subscriptionId && (outcome !== "paid" || invoice.billing_reason !== "subscription_create")) {
      const user = await User.findOne({ "subscription.stripeSubscriptionId": subscriptionId }).select("+subscription.stripeSubscriptionId");
      if (user && applyStripeInvoiceEvent(user, invoice, outcome)) {
        user.totalSpent = user.totalSpent || 0;
        await user.save();
      }
    }
  } else if (event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted") {
    const subscription = event.data.object;
    const user = await User.findOne({ "subscription.stripeSubscriptionId": subscription.id }).select("+subscription.stripeSubscriptionId");
    if (user) {
      applyStripeSubscriptionState(user, subscription, event.type);
      await user.save();
    }
  }
  res.json({ received: true });
};

export const getRecurringSubscriptionsMissingStripeId = async (_req, res) => {
  try {
    const users = await User.find({ "subscription.autoRenew": true, $or: [
      { "subscription.stripeSubscriptionId": { $exists: false } },
      { "subscription.stripeSubscriptionId": null },
      { "subscription.stripeSubscriptionId": "" },
    ] }).select("name email subscription.plan subscription.endDate +subscription.stripeSubscriptionId")
      .sort({ _id: 1 }).limit(500).lean();
    const rows = stripeSubscriptionMissingIdReport(users);
    return res.status(200).json({ success: true, data: { rows, total: rows.length } });
  } catch {
    return res.status(500).json({ success: false, message: "Could not load recurring subscriptions needing Stripe review." });
  }
};

export const verifyPaymentSession = async (req, res) => {
  try {
    const { sessionId } = req.params;
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (session.metadata?.userId !== req.user._id.toString()) return res.status(403).json({ success: false, message: "Unauthorized" });
    return res.status(200).json({ success: true, data: { paymentStatus: session.payment_status, isPaid: session.payment_status === "paid" } });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Verification failed" });
  }
};

/* -------------------------------------------------------------------------- */
/*                             PROMOTIONS SECTION                             */
/* -------------------------------------------------------------------------- */

const promotionAnswer = (work, message) => async (req, res) => {
  try { await work(req, res); } catch (error) {
    if (error.code === 11000) return res.status(409).json({ success: false, message: "This promo code already exists." });
    if (error.name === "ValidationError" || error.name === "CastError") return res.status(400).json({ success: false, message: "Check the promotion details." });
    if (error.status) return res.status(error.status).json({ success: false, message: error.message });
    Logger.error("Promotion error", error);
    return res.status(500).json({ success: false, message });
  }
};
const withUses = async (rows) => {
  const uses = await promotionUses(rows.map(({ _id }) => _id));
  const now = new Date();
  return rows.map((row) => ({ ...row, usedCount: uses.get(String(row._id))?.used || 0, discountGivenPkr: uses.get(String(row._id))?.discountPkr || 0,
    state: row.status === "inactive" || !row.isActive ? "off" : row.endDate < now ? "ended" : row.startDate > now ? "planned" : "active" }));
};
const promotionLog = (req, operation, before, after) => createAuditLog(req.user, "promotion_changed", { operation, code: (after || before).promoCode, before, after }, null, req);

export const createPromotion = promotionAnswer(async (req, res) => {
  const promotion = new Promotion({ ...promotionInput(req.body), createdBy: req.user._id });
  await promotion.validate();
  checkPromotion(promotion);
  await promotion.save();
  await promotionLog(req, "promotion_created", null, promotion.toObject());
  return res.status(201).json({ success: true, data: promotion });
}, "Failed to create the promotion");

export const getAllPromotions = promotionAnswer(async (req, res) => {
  const paging = listPage({ limit: 50, ...req.query }, 100);
  const [rows, total] = await Promise.all([Promotion.find().sort({ createdAt: -1 }).skip(paging.skip).limit(paging.limit).lean(), Promotion.countDocuments()]);
  return res.status(200).json({ success: true, data: await withUses(rows), pagination: pageInfo(paging, total) });
}, "Failed to load promotions");

/** Shows the customer the price with a code before paying. The real price is worked out again when the order is made. */
export const validatePromoCode = promotionAnswer(async (req, res) => {
  const amountPaisas = Math.round(Number(req.body.amount) * 100);
  if (!(amountPaisas > 0) || !req.body.promoCode) return res.status(400).json({ success: false, message: "Enter a promo code." });
  const price = await priceWithPromotion({ code: req.body.promoCode, user: req.user, product: req.body.product, amountPaisas });
  return res.status(200).json({ success: true, data: { discount: price.promotion.discountPaisas / 100, finalAmount: price.amountPaisas / 100 } });
}, "Failed to check the code");
export const applyPromoCode = validatePromoCode;

export const getActivePromotions = promotionAnswer(async (_req, res) => {
  const now = new Date();
  const promos = await Promotion.find({ status: "active", isActive: true, startDate: { $lte: now }, endDate: { $gte: now }, "appliesTo.0": { $exists: true } })
    .select("title description discountType discountValue startDate endDate targetAudience minPurchaseAmount maxDiscountAmount appliesTo").limit(50).lean();
  return res.status(200).json({ success: true, data: promos });
}, "Failed to load promotions");

export const getPromotionById = promotionAnswer(async (req, res) => {
  const promotion = await Promotion.findById(req.params.promotionId).lean();
  if (!promotion) return res.status(404).json({ success: false, message: "Promotion not found." });
  return res.status(200).json({ success: true, data: (await withUses([promotion]))[0] });
}, "Failed to load the promotion");

export const updatePromotion = promotionAnswer(async (req, res) => {
  const promotion = await Promotion.findById(req.params.promotionId);
  if (!promotion) return res.status(404).json({ success: false, message: "Promotion not found." });
  const before = promotion.toObject();
  promotion.set(promotionInput(req.body));
  if (promotion.isModified("promoCode") && await PaymentOrder.exists({ "promotion.id": promotion._id })) return res.status(409).json({ success: false, message: "This code was already used, so it cannot be renamed." });
  await promotion.validate();
  if (promotion.status !== "inactive") checkPromotion(promotion);
  await promotion.save();
  await promotionLog(req, "promotion_updated", before, promotion.toObject());
  return res.status(200).json({ success: true, data: promotion });
}, "Failed to save the promotion");

export const getPromotionStats = promotionAnswer(async (_req, res) => {
  const rows = await withUses(await Promotion.find().lean());
  return res.status(200).json({ success: true, data: { total: rows.length, active: rows.filter(({ state }) => state === "active").length, used: rows.reduce((sum, row) => sum + row.usedCount, 0), discountGivenPkr: rows.reduce((sum, row) => sum + row.discountGivenPkr, 0) } });
}, "Failed to load promotion numbers");

export const deletePromotion = promotionAnswer(async (req, res) => {
  const promotion = await Promotion.findById(req.params.promotionId).lean();
  if (!promotion) return res.status(404).json({ success: false, message: "Promotion not found." });
  if (await PaymentOrder.exists({ "promotion.id": promotion._id })) return res.status(409).json({ success: false, message: "This code is part of real payments. Turn it off instead of deleting it." });
  await Promotion.deleteOne({ _id: promotion._id });
  await promotionLog(req, "promotion_deleted", promotion, null);
  return res.status(200).json({ success: true, message: "Promotion deleted" });
}, "Failed to delete the promotion");

/* -------------------------------------------------------------------------- */
/*                          SUBSCRIPTION PLANS SECTION                        */
/* -------------------------------------------------------------------------- */

export const getAllSubscriptionPlans = async (req, res) => {
  try {
    const plans = await SubscriptionPlan.find().sort({ order: 1 });
    return res.status(200).json({ success: true, data: plans });
  } catch (error) { return res.status(500).json({ success: false }); }
};

export const getActiveSubscriptionPlans = async (req, res) => {
  try {
    const plans = await SubscriptionPlan.find({ isActive: true }).select("-createdBy -updatedBy").sort({ order: 1 });
    return res.status(200).json({ success: true, data: plans });
  } catch (error) { return res.status(500).json({ success: false }); }
};

export const createSubscriptionPlan = async (req, res) => {
  try {
    const plan = await SubscriptionPlan.create({ ...req.body, createdBy: req.user._id });
    await createAuditLog(req.user, "settings_changed", { operation: "listing_plan_created", before: null, after: plan.toObject() }, null, req);
    return res.status(201).json({ success: true, data: plan });
  } catch (error) { return res.status(error.name === "ValidationError" || error.code === 11000 ? 400 : 500).json({ success: false, message: "Enter a unique package key, a non-negative price and a valid duration." }); }
};

export const updateSubscriptionPlan = async (req, res) => {
  try {
    const plan = await SubscriptionPlan.findById(req.params.planId);
    if (!plan) return res.status(404).json({ success: false, message: "Package unavailable." });
    if (req.body.name != null && req.body.name !== plan.name) return res.status(409).json({ success: false, message: "Keep the existing package key. You can edit its display name." });
    const before = plan.toObject();
    for (const key of ["displayName", "price", "duration", "features", "maxListings", "boostCredits", "isActive", "isDefault", "order", "description", "visible", "allowedRoles", "minUserLevel", "requiresApproval"]) {
      if (Object.hasOwn(req.body, key)) plan.set(key, req.body[key]);
    }
    plan.updatedBy = req.user._id;
    await plan.save();
    await createAuditLog(req.user, "settings_changed", { operation: "listing_plan_updated", before, after: plan.toObject() }, null, req);
    return res.status(200).json({ success: true, data: plan });
  } catch (error) { return res.status(error.name === "ValidationError" ? 400 : 500).json({ success: false, message: "Enter a non-negative price and a valid package duration." }); }
};

export const toggleSubscriptionPlanStatus = async (req, res) => {
  try {
    const plan = await SubscriptionPlan.findById(req.params.planId);
    plan.isActive = !plan.isActive;
    await plan.save();
    return res.status(200).json({ success: true, data: plan });
  } catch (error) { return res.status(500).json({ success: false }); }
};

export const getSubscriptionPlanById = async (req, res) => {
    try {
      const plan = await SubscriptionPlan.findById(req.params.planId);
      return res.status(200).json({ success: true, data: plan });
    } catch (error) { return res.status(500).json({ success: false }); }
};

export const deleteSubscriptionPlan = async (req, res) => {
    try {
      await SubscriptionPlan.findByIdAndDelete(req.params.planId);
      return res.status(200).json({ success: true, message: "Deleted" });
    } catch (error) { return res.status(500).json({ success: false }); }
};
// Admin Methods
export const getAllPayments = async (req, res) => {
    try {
        const users = await User.find({ 'paymentHistory.0': { $exists: true } }).select('name email role paymentHistory totalSpent subscription');
        const allPayments = [];
        users.forEach(u => u.paymentHistory.forEach(p => allPayments.push({ ...p.toObject(), userId: u._id, userName: u.name, userEmail: u.email })));
        allPayments.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        return res.status(200).json({ success: true, data: { payments: allPayments } });
    } catch (error) { return res.status(500).json({ success: false }); }
};

export const getAllSubscriptions = async (req, res) => {
    try {
        const filter = { 'subscription.plan': { $exists: true, $nin: ['free', null] } };
        if (req.query.owner) {
          if (!mongoose.isObjectIdOrHexString(req.query.owner)) return res.status(400).json({ success: false, message: "Choose a valid owner." });
          filter._id = req.query.owner;
        }
        if (req.query.status === "active") Object.assign(filter, { 'subscription.isActive': true, 'subscription.endDate': { $gt: new Date() } });
        if (req.query.status === "inactive") filter.$or = [{ 'subscription.isActive': false }, { 'subscription.endDate': { $lte: new Date() } }];
        const paginated = req.query.page != null || req.query.limit != null;
        const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1), limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 25));
        const query = User.find(filter).select('name email role subscription totalSpent').sort({ 'subscription.endDate': -1, _id: -1 });
        if (paginated) query.skip((page - 1) * limit).limit(limit);
        const [users, total] = await Promise.all([query, User.countDocuments(filter)]);
        return res.status(200).json({ success: true, data: users, pagination: { page, limit: paginated ? limit : total, total, pages: paginated ? Math.max(1, Math.ceil(total / limit)) : 1 } });
    } catch (error) { return res.status(500).json({ success: false }); }
};

export const adminUpdateSubscription = async (req, res) => {
    try {
        const { userId } = req.params;
        const { plan, duration = 30, isActive = true } = req.body;
        if (typeof isActive !== "boolean" || !Number.isInteger(Number(duration)) || duration < 1 || duration > 730) return res.status(400).json({ success: false, message: "Choose a valid membership state and duration (1–730 days)." });
        if (!plan && isActive === false) {
          const user = await User.findById(userId).select("+subscription.stripeSubscriptionId");
          if (!user) return res.status(404).json({ success: false, message: "Account unavailable" });
          try {
            const result = await cancelAdminSubscriptionRenewal({
              user,
              stripe,
              persist: (record) => record.save({ validateBeforeSave: false }),
              audit: (details) => createAuditLog(req.user, "settings_changed", details, user, req),
            });
            return res.status(200).json({ success: true, data: result.user });
          } catch (error) {
            const status = error.code === "STRIPE_SUBSCRIPTION_ID_MISSING" ? 409 : 503;
            return res.status(status).json({ success: false, code: error.code || "STRIPE_CANCELLATION_FAILED", message: error.message });
          }
        }
        const dbPlan = await SubscriptionPlan.findOne({ name: plan });
        const p = dbPlan || SUBSCRIPTION_PLANS[plan];
        if (!p) return res.status(400).json({ success: false, message: "Choose an existing listing package." });
        const existingUser = await User.findById(userId).select("+subscription.stripeSubscriptionId");
        if (!existingUser) return res.status(404).json({ success: false, message: "Account unavailable" });
        if (existingUser.subscription?.autoRenew) {
          try {
            await cancelAdminSubscriptionRenewal({
              user: existingUser,
              stripe,
              deactivate: false,
              persist: (record) => record.save({ validateBeforeSave: false }),
              audit: (details) => createAuditLog(req.user, "settings_changed", details, existingUser, req),
            });
          } catch (error) {
            const status = error.code === "STRIPE_SUBSCRIPTION_ID_MISSING" ? 409 : 503;
            return res.status(status).json({ success: false, code: error.code || "STRIPE_CANCELLATION_FAILED", message: error.message });
          }
        }
        const endDate = new Date();
        endDate.setDate(endDate.getDate() + Number(duration));
        const user = await User.findByIdAndUpdate(userId, { subscription: { plan, startDate: new Date(), endDate, isActive, autoRenew: false } }, { new: true }).select("-password");
        return res.status(200).json({ success: true, data: user });
    } catch (error) { return res.status(500).json({ success: false }); }
};
