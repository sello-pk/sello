import Car from "../models/carModel.js";
import User from "../models/userModel.js";
import Testimonial from "../models/testimonialModel.js";
import { publicRecordFilter } from "./publicRecordVisibility.js";

export function publicStatsMatches(now = new Date()) {
  // Published includes explicit approval and legacy records without the optional approval field.
  // Active listings: active, unsold, not deleted/auto-deleted, and not past a stored expiry date.
  const published = { $or: [{ isApproved: true }, { isApproved: { $exists: false } }] };
  const listing = { $and: [publicRecordFilter(["title"]), published,
    { isAutoDeleted: { $ne: true }, deletedAt: null }] };
  const activeListings = { $and: [listing, { status: "active", isSold: { $ne: true } },
    { $or: [{ expiryDate: null }, { expiryDate: { $gt: now } }] }] };
  // Real registered accounts: active individual/dealer accounts only; no staff/admin,
  // suspended/inactive/deleted/banned accounts, explicit seed markers (never names, labels or email patterns).
  const accounts = { $and: [publicRecordFilter(["name", "email"]), {
    role: { $in: ["individual", "dealer"] }, status: "active", deletedAt: null,
    isDeleted: { $ne: true }, isBanned: { $ne: true },
  }] };
  return {
    activeListings,
    registeredUsers: accounts,
    // Sold listings: explicitly sold by status or flag, excluding deleted/auto-deleted records.
    carsSold: { $and: [listing, { status: { $ne: "deleted" } }, { $or: [{ status: "sold" }, { isSold: true }] }] },
    // Verification is the existing Admin-controlled dealer flag, independent of payment status.
    verifiedDealers: { $and: [accounts, { role: "dealer", "dealerInfo.verified": true }] },
    // Public testimonials are active records, exactly as the public testimonial API publishes them.
    reviews: { $and: [publicRecordFilter(["name", "company", "text"]), { isActive: true }] },
  };
}

export async function readPublicSiteStats() {
  const match = publicStatsMatches();
  const [activeListings, registeredUsers, carsSold, verifiedDealers, reviewRows, cities] = await Promise.all([
    Car.countDocuments(match.activeListings), User.countDocuments(match.registeredUsers),
    Car.countDocuments(match.carsSold), User.countDocuments(match.verifiedDealers),
    Testimonial.aggregate([{ $match: match.reviews }, { $group: { _id: null, count: { $sum: 1 }, average: { $avg: "$rating" } } }]),
    // Coverage means distinct nonblank cities with active published listings, not an invented service footprint.
    Car.aggregate([{ $match: match.activeListings }, { $group: { _id: { $toLower: { $trim: { input: { $ifNull: ["$city", ""] } } } } } },
      { $match: { _id: { $ne: "" } } }, { $count: "count" }]),
  ]);
  return { activeListings, registeredUsers, carsSold, verifiedDealers,
    listingCities: cities[0]?.count ?? 0, publishedReviews: reviewRows[0]?.count ?? 0,
    averageRating: Number.isFinite(reviewRows[0]?.average) ? reviewRows[0].average : null };
}

export function createPublicStatsCache(load, { now = Date.now, ttlMs = 60000 } = {}) {
  let cached, expiresAt = 0, pending;
  return async () => {
    if (cached && now() < expiresAt) return cached;
    if (!pending) pending = Promise.resolve().then(load).then(result => {
      cached = result; expiresAt = now() + ttlMs; return result;
    }).finally(() => { pending = undefined; });
    return pending; // Failure rejects; an expired snapshot is never presented as a fresh result.
  };
}

export const getPublicSiteStats = createPublicStatsCache(readPublicSiteStats);
