import mongoose from "mongoose";
import User from "../models/userModel.js";
import PaymentOrder from "../models/paymentOrderModel.js";
import { BusinessMembership } from "../models/businessMembershipModel.js";
import { pendingBusinessFulfillment } from "./businessMembership.js";
import { hasCurrentTerm, isFreeTerm, NO_EXPIRY_DATE } from "./businessMembershipRules.js";

const BACKUP_COLLECTION = "businessmembershipmigrationbackups";
const REASON = "Migrated: auction access was approved before Business Membership. Free, no expiry.";
const accountFields = "name email role status dealerInfo.businessName dealerInfo.city dealerInfo.verified dealerInfo.membershipEligibilityRequired auctionCapabilities dealerFeatureBlocks";

/** Server lock. It is opened only after the CEO approves the dealer list. */
export const isDealerMigrationUnlocked = () => process.env.DEALER_MIGRATION_APPROVED === "true";

const approvedForAuctions = { $or: [
  { "auctionCapabilities.auctionBidder.status": "approved" },
  { "auctionCapabilities.auctionDealer.status": "approved" },
] };

/** ready = would be migrated. Every other state is left exactly as it is. */
export function dealerMigrationState(dealer, business, paidOrderWaiting = false, now = new Date()) {
  if (business?.migratedAt) return ["migrated", "Already migrated"];
  if (dealer.role !== "dealer" || dealer.status !== "active") return ["excluded", `Account is ${dealer.status}`];
  if (!dealer.dealerInfo?.verified) return ["excluded", "Dealer registration is not approved"];
  if (dealer.dealerFeatureBlocks?.auctions || dealer.dealerFeatureBlocks?.inspections) return ["excluded", "A feature is blocked by Admin"];
  if (business && business.kind !== "dealer") return ["excluded", "Registered as a garage"];
  if (business && ["rejected", "suspended", "revoked"].includes(business.verification)) return ["excluded", `Documents are ${business.verification}`];
  if (business && business.membership !== "enabled") return ["excluded", `Membership is ${business.membership}`];
  if (business && hasCurrentTerm(business, now)) return ["unchanged", isFreeTerm(business) ? "Has an active free membership" : "Has an active paid membership"];
  if (paidOrderWaiting) return ["excluded", "A verified payment is waiting"];
  return ["ready", "Free membership, no expiry"];
}

export async function getDealerMigrationList() {
  const dealers = await User.find({ role: "dealer", ...approvedForAuctions }).select(accountFields).sort("_id").lean();
  const ids = dealers.map(({ _id }) => _id);
  const [businesses, waiting] = await Promise.all([
    BusinessMembership.find({ owner: { $in: ids } }).lean(),
    PaymentOrder.find({ ...pendingBusinessFulfillment, buyer: { $in: ids } }).distinct("buyer"),
  ]);
  const byOwner = new Map(businesses.map((business) => [String(business.owner), business]));
  const paid = new Set(waiting.map(String));
  return dealers.map((dealer) => {
    const business = byOwner.get(String(dealer._id));
    const [state, note] = dealerMigrationState(dealer, business, paid.has(String(dealer._id)));
    return { id: dealer._id, name: business?.name || dealer.dealerInfo?.businessName || dealer.name, email: dealer.email, accountStatus: dealer.status,
      auctionBidder: dealer.auctionCapabilities?.auctionBidder?.status || "not_requested",
      auctionDealer: dealer.auctionCapabilities?.auctionDealer?.status || "not_requested",
      documents: business?.verification || "not_submitted", state, note };
  });
}

/**
 * Adds a free, no-expiry membership for each approved dealer. The account, its auction permissions, payments
 * and history are not edited (stored document files are never touched). Each dealer is backed up and changed in one transaction, so a repeat is harmless.
 */
export async function runDealerMigration(owners, actor) {
  const result = { migrated: [], skipped: [], failed: [] };
  // MongoDB cannot create a collection inside every transaction, so it is prepared first.
  await mongoose.connection.createCollection(BACKUP_COLLECTION).catch((error) => { if (error.codeName !== "NamespaceExists" && error.code !== 48) throw error; });
  for (const owner of owners) {
    try {
      const skipped = await mongoose.connection.transaction(async (session) => {
        const now = new Date();
        const dealer = await User.findOne({ _id: owner, ...approvedForAuctions }).select(accountFields).session(session).lean();
        if (!dealer) return "Not on the approved list";
        let business = await BusinessMembership.findOne({ owner }).session(session);
        const waiting = Boolean(await PaymentOrder.exists({ ...pendingBusinessFulfillment, buyer: dealer._id }).session(session));
        const [state, note] = dealerMigrationState(dealer, business, waiting, now);
        if (state !== "ready") return note;
        await mongoose.connection.collection(BACKUP_COLLECTION).insertOne(
          { owner: dealer._id, at: now, by: actor._id, account: dealer, membership: business?.toObject() || null }, { session });
        business ||= new BusinessMembership({ owner: dealer._id, kind: "dealer",
          name: (dealer.dealerInfo?.businessName || dealer.name || dealer.email).slice(0, 120) });
        business.set({ startsAt: now, expiresAt: NO_EXPIRY_DATE, noExpiry: true, migratedAt: now, graceUntil: undefined, requiresActivationApproval: false,
          planSnapshot: { name: "Free membership", benefits: [] },
          complimentaryGrant: { grantedAt: now, grantedBy: actor._id, expiresAt: NO_EXPIRY_DATE, reason: REASON } });
        business.history.push({ action: "membership_migrated", actor: actor._id, reason: REASON, at: now });
        await business.save({ session });
        return "";
      });
      if (skipped) result.skipped.push({ owner, note: skipped });
      else result.migrated.push(owner);
    } catch (error) {
      result.failed.push({ owner, note: error.message });
    }
  }
  return result;
}
