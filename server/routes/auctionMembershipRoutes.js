import { requirePaymentsEnabled, platformPaymentsEnabled } from "../services/featuredPaymentSettings.js";
import express from "express";
import mongoose from "mongoose";
import rateLimit from "express-rate-limit";
import { auth, authorize } from "../middlewares/authMiddleware.js";
import { hasPermission } from "../middlewares/permissionMiddleware.js";
import { AUCTION_MEMBERSHIP_ADMIN_PERMISSION } from "../config/auctionMembershipAdminAccess.js";
import { AuctionMembership, AuctionMembershipPlan as Plan } from "../models/auctionMembershipModel.js";
import PaymentOrder from "../models/paymentOrderModel.js";
import User from "../models/userModel.js";
import { fulfillAuctionMembership, isEligibleAuctionMember } from "../services/auctionMembership.js";
import { getSafepayConfig } from "../services/safepayCheckout.js";
import { hostedMembershipCheckout } from "../services/membershipCheckout.js";
import { reconcilePendingFeaturedCheckout } from "../services/featuredSafepayStatus.js";
import { loadDealerFeatureEligibility } from "../services/dealerFeatureEligibility.js";

const router = express.Router();
const admin = [auth, authorize("admin"), hasPermission(AUCTION_MEMBERSHIP_ADMIN_PERMISSION)];
const limit = rateLimit({ windowMs: 60000, limit: 20 });
const validId = mongoose.isObjectIdOrHexString;
const handle = (action) => (req, res, next) => {
  res.set("Cache-Control", "no-store");
  action(req, res).catch((error) => {
    const status = error.status || (error.name === "ValidationError" ? 400 : error.code === 11000 || error.name === "VersionError" ? 409 : 0);
    if (!status) return next(error);
    res.status(status).json({ message: error.status || status === 400 ? error.message : "The record changed. Try again." });
  });
};
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const account = (id) => User.findById(id).select("role status dealerInfo.verified auctionCapabilities");
const payment = { type: "auction_membership" };

router.get("/auction-membership", auth, handle(async (req, res) => {
  const [user, member, plans] = await Promise.all([account(req.user._id), AuctionMembership.findOne({ owner: req.user._id }), Plan.find({ active: true }).sort("durationDays")]);
  const eligibility = user?.role === "dealer" ? await loadDealerFeatureEligibility(user) : null;
  const automaticAccess = Boolean(eligibility?.automatic && eligibility.auctions);
  res.json({ data: { member, plans, eligible: isEligibleAuctionMember(user), automaticAccess,
    checkoutAvailable: Boolean(getSafepayConfig()?.webhookSecret) && await platformPaymentsEnabled() } });
}));

router.post("/auction-membership/checkout", auth, requirePaymentsEnabled, limit, handle(async (req, res) => {
  const config = getSafepayConfig();
  if (!config?.webhookSecret) fail(503, "Auction Membership checkout is unavailable.");
  const { planId } = req.body ?? {};
  const key = req.get("Idempotency-Key");
  if (!validId(planId) || !key || key.length > 128) fail(400, "Choose a plan and supply a checkout key.");
  const member = await AuctionMembership.findOne({ owner: req.user._id, status: "approved" });
  if (!member || !isEligibleAuctionMember(await account(req.user._id))) fail(403, "Approved auction and membership eligibility is required.");
  await PaymentOrder.init();
  const match = { ...payment, buyer: req.user._id, target: member._id };
  let order = await PaymentOrder.findOne({ ...match, idempotencyKey: key }).select("+safepayTracker");
  if (!order) {
    order = await PaymentOrder.findOne({ ...match, checkoutReserved: true }).select("+safepayTracker");
    if (order?.status === "awaiting_payment") order = await reconcilePendingFeaturedCheckout(order);
    if (["expired", "cancelled"].includes(order?.status)) order = null;
  }
  if (!order || order.status === "draft") {
    const plan = await Plan.findOne({ _id: planId, active: true });
    if (!plan) {
      if (order?.product.equals(planId)) await PaymentOrder.updateOne({ _id: order._id, status: "draft", checkoutClaimedAt: { $exists: false } },
        { $set: { status: "cancelled" }, $unset: { checkoutReserved: 1 } });
      fail(409, "The selected plan is unavailable.");
    }
    if (!order) order = await PaymentOrder.create({
      ...match, idempotencyKey: key, checkoutReserved: true, product: plan._id,
      amountPaisas: plan.pricePaisas - plan.discountPaisas,
      productSnapshot: { name: plan.name, durationDays: plan.durationDays, pricePaisas: plan.pricePaisas, discountPaisas: plan.discountPaisas },
    });
  }
  if (!order.product.equals(planId) || !["draft", "awaiting_payment"].includes(order.status)) fail(409, "Checkout is unavailable for this plan or order.");
  const url = await hostedMembershipCheckout(order, config, "/auction-membership");
  res.json({ data: { url, amountPaisas: order.amountPaisas } });
}));

router.get("/admin/auction-membership", ...admin, handle(async (_req, res) => {
  const [plans, members] = await Promise.all([Plan.find().sort("durationDays"),
    AuctionMembership.find().sort({ updatedAt: -1 }).limit(100).populate("owner", "name email")]);
  res.json({ data: { plans, members } });
}));

router.post("/admin/auction-membership/plans", ...admin, handle(async (req, res) => {
  const { id, name, pricePaisas, discountPaisas, durationDays, active } = req.body ?? {};
  if ((id && !validId(id)) || typeof name !== "string" || typeof active !== "boolean" ||
    ![pricePaisas, discountPaisas, durationDays].every(Number.isSafeInteger)) fail(400, "Enter valid plan details.");
  const plan = id ? await Plan.findById(id) : new Plan();
  if (!plan) fail(404, "Plan not found.");
  plan.set({ name, pricePaisas, discountPaisas, durationDays, active });
  await plan.save();
  res.json({ data: plan });
}));

router.put("/admin/auction-membership/members/:owner", ...admin, handle(async (req, res) => {
  const { owner } = req.params;
  const { status } = req.body ?? {};
  if (!validId(owner) || !["approved", "suspended"].includes(status)) fail(400, "Enter a valid owner and status.");
  if (status === "approved" && !isEligibleAuctionMember(await account(owner))) fail(409, "This account is not an eligible approved dealer.");
  const member = await AuctionMembership.findOneAndUpdate({ owner }, { $set: { status } },
    { upsert: status === "approved", new: true, runValidators: true });
  if (!member) fail(404, "Membership not found.");
  if (status === "approved") {
    const pending = await PaymentOrder.findOne({ ...payment, target: member._id, status: "paid", "fulfillment.status": { $exists: false } });
    if (pending) await fulfillAuctionMembership(pending._id);
  }
  res.json({ data: await AuctionMembership.findById(member._id) });
}));

export default router;
