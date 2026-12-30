import { SecurityEvent } from "../models/securityEventModel.js";
import { Escrow } from "../models/auctionModel.js";
import { BidAuditLog } from "../models/bidAuditLogModel.js";
import User from "../models/userModel.js";
import Logger from "../utils/logger.js";

const saving = new Map();

/**
 * Write one event for the Risk Monitor. The same thing again within a day adds to the open event instead of a new one.
 * This only records. It never blocks, punishes or charges anybody.
 */
export async function recordRisk({ type, severity = "medium", userId, auctionId, auctionCarId, details = {} }) {
  // Several refusals at the same moment are saved one after the other. Together they would each create their own event.
  const key = [type, userId, auctionCarId].join(":"), before = saving.get(key), turn = Promise.resolve(before).then(() => save());
  saving.set(key, turn);
  await turn;
  if (saving.get(key) === turn) saving.delete(key);
  async function save() { try {
    const now = new Date();
    await SecurityEvent.updateOne({ type, resolved: false, userId: userId || null, auctionCarId: auctionCarId || null, createdAt: { $gte: new Date(+now - 86400000) } },
      { $inc: { count: 1 }, $set: { lastAt: now, details, severity }, $setOnInsert: { auctionId: auctionId || null } }, { upsert: true, setDefaultsOnInsert: true });
  } catch (error) { Logger.warn("Risk event could not be saved", { type, message: error.message }); } }
}

/** Two accounts bidding on one vehicle from the same internet address. It can be one family or office, so staff decide. */
export async function checkSharedAddress({ ip, bidder, auctionId, auctionCarId }) {
  if (!ip || !bidder) return;
  try {
    const others = await BidAuditLog.distinct("bidder", { auctionCar: auctionCarId, ip, bidType: "online", bidder: { $nin: [bidder, null] } });
    if (!others.length) return;
    const names = await User.find({ _id: { $in: others.slice(0, 5) } }).select("name").lean();
    await recordRisk({ type: "multiple_accounts_bidding", severity: "high", userId: bidder, auctionId, auctionCarId, details: { otherAccounts: names.map(({ name }) => name).join(", "), accounts: others.length + 1 } });
  } catch (error) { Logger.warn("Shared address check failed", { message: error.message }); }
}

/** A person who won more than once and did not pay. */
export async function checkRepeatUnpaid(buyer, auctionCarId) {
  if (!buyer) return;
  const wins = await Escrow.countDocuments({ buyer, status: { $in: ["expired", "penalized"] } }).catch(() => 0);
  if (wins >= 2) await recordRisk({ type: "repeat_unpaid_win", severity: "high", userId: buyer, auctionCarId, details: { unpaidWins: wins } });
}

/** Sign-in was stopped after too many wrong passwords. */
export async function recordBlockedLogin(email) {
  const user = email && await User.findOne({ email }).select("_id role").lean().catch(() => null);
  if (user) await recordRisk({ type: "many_failed_logins", severity: user.role === "admin" ? "critical" : "medium", userId: user._id, details: { account: user.role === "admin" ? "Staff account" : "Customer account" } });
}
