import { publicRecordFilter } from "./publicRecordVisibility.js";

// Read-side classification only. Never update Auction.status or bidding/end-processing rules.
export function publicAuctionMatch(view, now = new Date()) {
  const base = { ...publicRecordFilter(["title"]), isActive: true };
  if (view === "cancelled") return { ...base, status: "cancelled" };
  if (view && !["all", "live", "scheduled", "completed"].includes(view)) return { ...base, _id: { $exists: false } };
  if (view === "live") return { ...base, status: "live", endTime: { $gt: now },
    $or: [{ startTime: { $lte: now } }, { startTime: null }] };
  if (view === "scheduled") return { ...base, status: { $in: ["scheduled", "live"] }, startTime: { $gt: now }, endTime: { $gt: now } };
  if (view === "completed") return { ...base, status: { $in: ["scheduled", "live", "completed", "cancelled"] },
    $or: [{ status: { $in: ["completed", "cancelled"] } }, { endTime: { $lte: now } }] };
  return { ...base, status: { $in: ["scheduled", "live", "completed", "cancelled"] } };
}
