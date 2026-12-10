import User from "../models/userModel.js";
import { BusinessMembership } from "../models/businessMembershipModel.js";

export const eligibleInspectionOwnerIds = (now, kind, owner, session = null) => {
  const ownerFilter = owner ? { owner } : {};
  const membershipQuery = BusinessMembership.find({
    ...ownerFilter, ...(kind ? { kind } : {}), verification: "approved", membership: "enabled",
    requiresActivationApproval: { $ne: true },
    startsAt: { $lte: now }, expiresAt: { $gt: now },
  }).distinct("owner").session(session);
  const useLegacyDealers = process.env.INSPECTION_BUSINESS_MEMBERSHIP_REQUIRED !== "true" && kind !== "garage";
  if (!useLegacyDealers) return membershipQuery;
  const legacyQuery = User.find({
    ...(owner ? { _id: owner } : {}), role: "dealer", status: "active", "dealerInfo.verified": true,
    "subscription.isActive": true, "subscription.endDate": { $gt: now },
    "subscription.plan": { $in: ["basic", "premium", "dealer"] },
  }).distinct("_id").session(session);
  return Promise.all([membershipQuery, legacyQuery]).then(([memberships, dealers]) =>
    [...new Map([...memberships, ...dealers].map((id) => [String(id), id])).values()]);
};

export const isEligibleInspectionProvider = async (provider, now, session = null) =>
  provider.kind === "okara_office" ||
  (Boolean(provider.owner) && (await eligibleInspectionOwnerIds(now, provider.kind, provider.owner, session)).length > 0 &&
    Boolean(await User.exists({ _id: provider.owner, status: "active" }).session(session)));
