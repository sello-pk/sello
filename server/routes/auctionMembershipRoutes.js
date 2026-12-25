import express from "express";
import mongoose from "mongoose";
import { auth, authorize } from "../middlewares/authMiddleware.js";
import { hasPermission } from "../middlewares/permissionMiddleware.js";
import { AUCTION_MEMBERSHIP_ADMIN_PERMISSION } from "../config/auctionMembershipAdminAccess.js";
import { AuctionMembership, AuctionMembershipPlan as Plan } from "../models/auctionMembershipModel.js";
import PaymentOrder from "../models/paymentOrderModel.js";
import User from "../models/userModel.js";
import { fulfillAuctionMembership, isEligibleAuctionMember } from "../services/auctionMembership.js";
import { loadDealerFeatureEligibility } from "../services/dealerFeatureEligibility.js";

const router = express.Router();
const admin = [auth, authorize("admin"), hasPermission(AUCTION_MEMBERSHIP_ADMIN_PERMISSION)];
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
  const [user, member] = await Promise.all([account(req.user._id), AuctionMembership.findOne({ owner: req.user._id })]);
  const eligibility = user?.role === "dealer" ? await loadDealerFeatureEligibility(user) : null;
  const automaticAccess = Boolean(eligibility?.automatic && eligibility.auctions);
  res.json({ data: { member, plans: [], eligible: isEligibleAuctionMember(user), automaticAccess, checkoutAvailable: false } });
}));

// Auctions are part of Business Membership. Earlier Auction Memberships keep running until they end.
router.post("/auction-membership/checkout", auth, handle(async () => {
  fail(410, "Auction Membership is no longer sold separately. Auctions are included in Business Membership.");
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
  if (!id || active) fail(410, "Auction Membership plans are closed to new sales. Use the Business Membership plan.");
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
