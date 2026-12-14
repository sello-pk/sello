import { BusinessMembership } from "../models/businessMembershipModel.js";
import { AuctionMembership } from "../models/auctionMembershipModel.js";
import { hasActiveBusinessMembership } from "./businessMembershipRules.js";
import { hasCurrentAuctionMembership, isEligibleAuctionMember } from "./auctionMembership.js";
import { hasApprovedAuctionBidAccess } from "../utils/auctionAccess.js";

export function getDealerFeatureEligibility(dealer, membership, now = new Date(), legacySubscriptions = process.env.INSPECTION_BUSINESS_MEMBERSHIP_REQUIRED !== "true") {
  const activeDealer = dealer?.role === "dealer" && dealer.status === "active";
  const automatic = Boolean(activeDealer && membership?.kind === "dealer" && hasActiveBusinessMembership(membership, now));
  const legacy = {
    auctions: Boolean(activeDealer && hasApprovedAuctionBidAccess(dealer)),
    submissions: Boolean(activeDealer && !membership && dealer.dealerInfo?.verified),
    inspections: Boolean(activeDealer && !membership && legacySubscriptions && dealer.dealerInfo?.verified &&
      dealer.subscription?.isActive && new Date(dealer.subscription.endDate) > now &&
      ["basic", "premium", "dealer"].includes(dealer.subscription.plan)),
  };
  const reasons = [];
  if (!activeDealer) reasons.push("An active dealer account is required.");
  else if (!membership || membership.kind !== "dealer") reasons.push("Business Membership is required.");
  else {
    if (membership.verification !== "approved") reasons.push("Admin-approved business verification is required.");
    if (membership.requiresActivationApproval) reasons.push("Membership activation approval is pending.");
    if (membership.membership !== "enabled") reasons.push(`Membership is ${membership.membership}.`);
    else if (!membership.startsAt || !membership.expiresAt || new Date(membership.startsAt) > now || new Date(membership.expiresAt) <= now) {
      reasons.push("A current membership term is required.");
    }
  }
  const blocked = dealer?.dealerFeatureBlocks ?? {};
  if (blocked.auctions) reasons.push("Admin has revoked auction access.");
  if (blocked.inspections) reasons.push("Admin has revoked inspection access.");
  return {
    automatic, legacy, reasons, blocked: { auctions: Boolean(blocked.auctions), inspections: Boolean(blocked.inspections) },
    auctions: !blocked.auctions && (automatic || legacy.auctions),
    auctionSubmissions: !blocked.auctions && (automatic || legacy.submissions ||
      (activeDealer && dealer.auctionCapabilities?.auctionDealer?.status === "approved")),
    inspections: !blocked.inspections && (automatic || legacy.inspections),
  };
}

export async function loadDealerFeatureEligibility(dealer, now = new Date(), session = null) {
  const membership = dealer?.role === "dealer" && dealer._id
    ? await BusinessMembership.findOne({ owner: dealer._id }).session(session).lean()
    : null;
  const eligibility = getDealerFeatureEligibility(dealer, membership, now);
  if (!eligibility.automatic && eligibility.auctions && process.env.AUCTION_PAID_MEMBERSHIP_REQUIRED === "true") {
    const term = isEligibleAuctionMember(dealer) && await AuctionMembership.findOne({ owner: dealer._id })
      .select("status startsAt expiresAt").session(session).lean();
    if (!hasCurrentAuctionMembership(term, now)) {
      eligibility.auctions = false;
      eligibility.reasons.push("An active legacy Auction Membership is required.");
    }
  }
  return eligibility;
}
