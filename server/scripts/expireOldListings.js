/**
 * Daily script to mark old active listings as expired.
 *
 * Behaviour:
 * - Find all cars where:
 *     status = 'active'
 *     expiryDate < now (and expiryDate is not null)
 * - Mark them as status = 'expired'
 *
 * Usage (example cron - run daily at 2 AM):
 *   node server/scripts/expireOldListings.js
 */

import mongoose from "mongoose";
import dotenv from "dotenv";
import Car from "../models/carModel.js";
import Logger from "../utils/logger.js";
import { findOpenAuctionLots } from "../services/dealerDashboardSummary.js";
import { invalidateCache } from "../middlewares/cacheMiddleware.js";

dotenv.config();

/** Mark old listings as expired. Uses the open connection and never stops the process, so the server can call it. */
export const runExpireListings = async () => {
  const now = new Date();
  const old = { status: "active", expiryDate: { $lt: now, $ne: null } };
  // A vehicle in an open auction keeps its listing until the auction is settled.
  const inAuction = (await findOpenAuctionLots(await Car.find(old).distinct("_id"))).map(({ car }) => car);
  const result = await Car.updateMany({ ...old, _id: { $nin: inAuction } }, { $set: { status: "expired" } });
  if (result.modifiedCount) await invalidateCache("cache:cars:*").catch(() => {});
  Logger.info("Listings expired", { count: result.modifiedCount || 0, timestamp: now });
  return result.modifiedCount || 0;
};

// Run once from the command line: connect, run, close.
if (process.argv[1]?.endsWith("expireOldListings.js")) {
  try {
    if (!process.env.MONGO_URI) throw new Error("MONGO_URI is not set in environment variables.");
    await mongoose.connect(process.env.MONGO_URI);
    await runExpireListings();
  } catch (error) {
    Logger.error("Error running expiry script", error);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect().catch(() => {});
  }
}
