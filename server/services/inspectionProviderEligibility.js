import User from "../models/userModel.js";
import { BusinessMembership } from "../models/businessMembershipModel.js";
import { getDealerFeatureEligibility, loadDealerFeatureEligibility } from "./dealerFeatureEligibility.js";

export const eligibleInspectionOwnerIds = async (now, kind, owner, session = null) => {
  const ownerFilter = owner ? { owner } : {};
  if (kind === "dealer") {
    // Load every state so a suspended/expired term cannot masquerade as no membership.
    const memberships = await BusinessMembership.find({ ...ownerFilter, kind }).session(session).lean();
    const dealers = await User.find({ ...(owner ? { _id: owner } : {}), role: "dealer", status: "active",
      $or: [{ _id: { $in: memberships.map((membership) => membership.owner) } },
        { "subscription.isActive": true, "subscription.endDate": { $gt: now } }],
    }).select("role status dealerInfo.verified dealerInfo.membershipEligibilityRequired subscription dealerFeatureBlocks").session(session).lean();
    const byOwner = new Map(memberships.map((membership) => [String(membership.owner), membership]));
    return dealers.filter((dealer) => getDealerFeatureEligibility(dealer, byOwner.get(String(dealer._id)), now).inspections)
      .map(({ _id }) => _id);
  }
  const membershipQuery = BusinessMembership.find({
    ...ownerFilter, ...(kind ? { kind } : {}), verification: "approved", membership: "enabled",
    requiresActivationApproval: { $ne: true },
    startsAt: { $lte: now }, expiresAt: { $gt: now },
  }).distinct("owner").session(session);
  const useLegacyDealers = process.env.INSPECTION_BUSINESS_MEMBERSHIP_REQUIRED === "false" && kind !== "garage";
  if (!useLegacyDealers) {
    const owners = await membershipQuery;
    return User.find({ _id: { $in: owners }, status: "active", "dealerFeatureBlocks.inspections": { $ne: true } }).distinct("_id").session(session);
  }
  const legacyQuery = User.find({
    ...(owner ? { _id: owner } : {}), role: "dealer", status: "active", "dealerInfo.verified": true,
    "subscription.isActive": true, "subscription.endDate": { $gt: now },
    "subscription.plan": { $in: ["basic", "premium", "dealer"] },
  }).distinct("_id").session(session);
  return Promise.all([membershipQuery, legacyQuery]).then(([memberships, dealers]) =>
    [...new Map([...memberships, ...dealers].map((id) => [String(id), id])).values()]);
};

export const isEligibleInspectionProvider = async (provider, now, session = null) => {
  if (provider.kind === "okara_office") return true;
  if (!provider.owner) return false;
  if (provider.kind === "dealer") {
    const dealer = await User.findById(provider.owner).select("role status dealerInfo.verified dealerInfo.membershipEligibilityRequired subscription dealerFeatureBlocks").session(session);
    return (await loadDealerFeatureEligibility(dealer, now, session)).inspections;
  }
  return (await eligibleInspectionOwnerIds(now, provider.kind, provider.owner, session)).length > 0 &&
    Boolean(await User.exists({ _id: provider.owner, status: "active" }).session(session));
};
