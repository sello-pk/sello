import { BusinessMembership } from "../models/businessMembershipModel.js";
import { AuctionMembership } from "../models/auctionMembershipModel.js";
import { hasActiveBusinessMembership, hasCurrentTerm } from "./businessMembershipRules.js";
import { hasCurrentAuctionMembership, isEligibleAuctionMember } from "./auctionMembership.js";
import { hasLegacyAuctionApproval } from "../utils/auctionAccess.js";

export function getBusinessFeatureEligibility(account, membership, now = new Date()) {
  if (membership?.kind !== "garage") return getDealerFeatureEligibility(account, membership, now);
  const active = account?.status === "active" && hasActiveBusinessMembership(membership, now);
  const dealer = getDealerFeatureEligibility(account, membership, now);
  const blocked = { auctions: Boolean(account?.dealerFeatureBlocks?.auctions), inspections: Boolean(account?.dealerFeatureBlocks?.inspections) };
  const reasons = [];
  if (account?.status !== "active") reasons.push("An active business account is required.");
  if (membership.verification !== "approved") reasons.push("Admin-approved business verification is required.");
  if (!hasActiveBusinessMembership(membership, now)) reasons.push("A current, enabled membership term is required.");
  if (blocked.inspections) reasons.push("Admin has revoked inspection access.");
  if (blocked.auctions) reasons.push("Admin has revoked auction access.");
  // Garages and inspection providers need their own Admin approval for auctions.
  const auctionPartner = Boolean(membership.auctionPartner?.approved);
  const earlierApproval = account?.status === "active" && hasLegacyAuctionApproval(account);
  if (!auctionPartner) reasons.push("Auctions also need Admin approval as an auction partner.");
  const auctions = !blocked.auctions && Boolean((active && auctionPartner) || earlierApproval || dealer.auctions);
  return { automatic: Boolean(active), auctions, auctionPartner,
    auctionSubmissions: !blocked.auctions && Boolean((active && auctionPartner) || dealer.auctionSubmissions ||
      (account?.status === "active" && hasLegacyAuctionApproval(account, ["auctionDealer"]))),
    inspections: Boolean(active && !blocked.inspections), blocked, reasons,
    legacy: dealer.legacy };
}

export function getDealerFeatureEligibility(dealer, membership, now = new Date(), legacySubscriptions = process.env.INSPECTION_BUSINESS_MEMBERSHIP_REQUIRED === "false") {
  const activeDealer = dealer?.role === "dealer" && dealer.status === "active";
  const automatic = Boolean(activeDealer && membership?.kind === "dealer" && hasActiveBusinessMembership(membership, now));
  // A migrated dealer keeps auctions while the documents for inspections are still open.
  const migrated = Boolean(activeDealer && dealer.dealerInfo?.verified && membership?.kind === "dealer" && membership.migratedAt &&
    hasCurrentTerm(membership, now) && ["pending", "approved"].includes(membership.verification));
  const freeBeforeDocuments = membership?.verification === "pending" && membership.complimentaryGrant?.grantedAt && dealer?.dealerInfo?.verified;
  // Applications with no previous term must not revoke pre-existing access.
  // Explicit administrative stops and elapsed terms block every legacy allow.
  const legacyStopped = Boolean(membership && (
    ["suspended", "cancelled"].includes(membership.membership) ||
    ["suspended", "revoked"].includes(membership.verification) ||
    (membership.startsAt && membership.expiresAt && new Date(membership.startsAt) <= now &&
      (new Date(membership.expiresAt) <= now || (membership.verification !== "approved" && !freeBeforeDocuments)))
  ));
  const legacyAllowed = activeDealer && !legacyStopped;
  const legacy = {
    auctions: Boolean(legacyAllowed && hasLegacyAuctionApproval(dealer)),
    submissions: Boolean(legacyAllowed && dealer.dealerInfo?.verified && !dealer.dealerInfo.membershipEligibilityRequired),
    inspections: Boolean(legacyAllowed && legacySubscriptions && dealer.dealerInfo?.verified && !dealer.dealerInfo.membershipEligibilityRequired &&
      dealer.subscription?.isActive && new Date(dealer.subscription.endDate) > now &&
      ["basic", "premium", "dealer"].includes(dealer.subscription.plan)),
  };
  const reasons = [];
  if (!activeDealer) reasons.push("An active dealer account is required.");
  else if (!membership || membership.kind !== "dealer") reasons.push("Business Membership is required.");
  else {
    if (membership.verification !== "approved") reasons.push("Admin-approved business verification is required.");
    if (membership.requiresActivationApproval && hasCurrentTerm(membership, now)) reasons.push("Membership activation approval is pending.");
    if (membership.membership !== "enabled") reasons.push(`Membership is ${membership.membership}.`);
    else if (!membership.startsAt || !membership.expiresAt || new Date(membership.startsAt) > now || new Date(membership.expiresAt) <= now) {
      reasons.push("A current membership term is required.");
    }
  }
  if (legacyStopped) reasons.push("Business Membership access has been suspended, cancelled, revoked or expired.");
  const blocked = dealer?.dealerFeatureBlocks ?? {};
  if (blocked.auctions) reasons.push("Admin has revoked auction access.");
  if (blocked.inspections) reasons.push("Admin has revoked inspection access.");
  return {
    automatic, migrated, legacy, reasons, blocked: { auctions: Boolean(blocked.auctions), inspections: Boolean(blocked.inspections) },
    auctions: !blocked.auctions && (automatic || migrated || legacy.auctions),
    auctionSubmissions: !blocked.auctions && (automatic || migrated || legacy.submissions ||
      (legacyAllowed && hasLegacyAuctionApproval(dealer, ["auctionDealer"]))),
    inspections: !blocked.inspections && (automatic || legacy.inspections),
  };
}

export async function loadDealerFeatureEligibility(dealer, now = new Date(), session = null) {
  const membership = dealer?.role === "dealer" && dealer._id
    ? await BusinessMembership.findOne({ owner: dealer._id }).session(session).lean()
    : null;
  const eligibility = getDealerFeatureEligibility(dealer, membership, now);
  if (!eligibility.automatic && !eligibility.migrated && eligibility.auctions && process.env.AUCTION_PAID_MEMBERSHIP_REQUIRED === "true") {
    const term = isEligibleAuctionMember(dealer) && await AuctionMembership.findOne({ owner: dealer._id })
      .select("status startsAt expiresAt").session(session).lean();
    if (!hasCurrentAuctionMembership(term, now)) {
      eligibility.auctions = false;
      eligibility.reasons.push("An active legacy Auction Membership is required.");
    }
  }
  return eligibility;
}

/** Dealers and garages follow their Business Membership. Other accounts return null and keep the bidder rules. */
export async function loadAccountFeatureEligibility(account) {
  if (!account?._id || account.role === "admin") return null;
  const garage = await BusinessMembership.findOne({ owner: account._id, kind: "garage" }).lean();
  if (garage) return getBusinessFeatureEligibility(account, garage);
  return account.role === "dealer" ? loadDealerFeatureEligibility(account) : null;
}
