import { createHash } from "node:crypto";
import mongoose from "mongoose";
import Category from "../models/categoryModel.js";
import User from "../models/userModel.js";
import { BusinessMembership } from "../models/businessMembershipModel.js";
import { InspectionProvider } from "../models/inspectionMarketplaceModel.js";
import { loadDealerFeatureEligibility } from "./dealerFeatureEligibility.js";

export const dealerInspectionProviderId = owner => createHash("sha256")
  .update(`sello.dealer.inspection:${String(owner)}`).digest("hex").slice(0, 24);

export function inspectionSetupComplete(provider) {
  if (!provider || provider.setupComplete === false || !provider.name?.trim() || !provider.city?.trim() ||
      !provider.address?.trim() || !provider.hours?.length) return false;
  return Boolean(provider.services?.some(service => service.active && Number.isSafeInteger(service.pricePaisas) &&
    service.pricePaisas >= (provider.kind === "okara_office" ? 0 : 1) && service.durationMinutes >= 15 && service.modes?.some(mode => mode === "onsite" ||
      (mode === "mobile" && Number.isFinite(provider.latitude) && Number.isFinite(provider.longitude) && provider.mobileRadiusKm > 0))));
}

// No role, badge, verification, membership or price is changed here. The empty
// profile is private until the dealer explicitly completes valid service setup.
export async function ensureDealerInspectionProvider(owner, { session = null, now = new Date() } = {}) {
  const dealer = owner?.role ? owner : await User.findById(owner).session(session).lean();
  if (!dealer || dealer.role !== "dealer" || !(await loadDealerFeatureEligibility(dealer, now, session)).inspections) return null;
  const existing = await InspectionProvider.findOne({ owner: dealer._id, kind: "dealer" })
    .sort({ createdAt: 1, _id: 1 }).session(session);
  if (existing) return existing; // Preserve legacy IDs, setup and Admin restrictions.
  const business = await BusinessMembership.findOne({ owner: dealer._id }).select("name profile").session(session).lean();
  const _id = dealerInspectionProviderId(dealer._id);
  const rawCity = business?.profile?.city || dealer.dealerInfo?.city;
  const category = mongoose.isObjectIdOrHexString(rawCity) ? await Category.findById(rawCity).select("name").session(session).lean() : null;
  const city = category?.name || (typeof rawCity === "string" && !mongoose.isObjectIdOrHexString(rawCity) ? rawCity : "");
  const values = { owner: dealer._id, kind: "dealer", name: business?.name || dealer.dealerInfo?.businessName || dealer.name,
    city, address: business?.profile?.address || dealer.dealerInfo?.address || "",
    status: "pending", setupComplete: false, autoProvisioned: true, autoProvisionedAt: now, hours: [], services: [] };
  try {
    const result = await InspectionProvider.findOneAndUpdate({ _id }, { $setOnInsert: values }, {
      upsert: true, new: true, session, setDefaultsOnInsert: true, runValidators: false, includeResultMetadata: true,
    });
    const provider = result.value;
    if (String(provider.owner) !== String(dealer._id) || provider.kind !== "dealer") throw new Error("Provider identity collision.");
    provider.$locals.autoProvisionCreated = result.lastErrorObject?.updatedExisting === false;
    return provider;
  } catch (error) {
    if (error.code !== 11000 || session) throw error;
    const provider = await InspectionProvider.findOne({ _id, owner: dealer._id, kind: "dealer" });
    if (!provider) throw error;
    return provider;
  }
}

export async function eligibleDealerInspectionGaps({ limit = 100, after, owners } = {}) {
  const dealers = await User.find({ role: "dealer", status: "active", ...((after || owners) && { _id: {
    ...(after && { $gt: after }), ...(owners && { $in: owners }),
  } }) })
    .select("name email role status dealerInfo subscription auctionCapabilities dealerFeatureBlocks")
    .sort("_id").limit(Math.min(500, Math.max(1, limit))).lean();
  const providers = await InspectionProvider.find({ kind: "dealer", owner: { $in: dealers.map(dealer => dealer._id) } })
    .select("owner").lean();
  const present = new Set(providers.map(provider => String(provider.owner)));
  const missing = [];
  for (const dealer of dealers) {
    if (!present.has(String(dealer._id)) && (await loadDealerFeatureEligibility(dealer)).inspections) {
      missing.push({ owner: String(dealer._id), name: dealer.name, email: dealer.email });
    }
  }
  return { scanned: dealers.length, missing, next: dealers.length === Math.min(500, Math.max(1, limit)) ? String(dealers.at(-1)._id) : null };
}
