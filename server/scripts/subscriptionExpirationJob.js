/**
 * Background Job: Subscription Expiration
 * Runs daily to check and expire user subscriptions
 * 
 * Usage:
 *   - Add to cron: 0 0 * * * node server/scripts/subscriptionExpirationJob.js
 *   - Or use node-cron in server.js
 */

import mongoose from "mongoose";
import dotenv from "dotenv";
import User from "../models/userModel.js";
import Logger from "../utils/logger.js";

dotenv.config();

/** Expire old subscriptions. Uses the open connection and never stops the process, so the server can call it. */
const runSubscriptionExpiration = async () => {
    const now = new Date();
    const result = await User.updateMany(
        {
            "subscription.isActive": true,
            "subscription.endDate": { $ne: null, $lt: now }
        },
        {
            $set: {
                "subscription.isActive": false,
                "subscription.plan": "free"
            }
        }
    );
    Logger.info(`Expired ${result.modifiedCount || 0} subscriptions`);
    return result.modifiedCount || 0;
};

export default runSubscriptionExpiration;

// Run once from the command line: connect, run, close.
if (process.argv[1]?.endsWith("subscriptionExpirationJob.js")) {
    try {
        if (!process.env.MONGO_URI) throw new Error("MONGO_URI is not set in environment variables.");
        await mongoose.connect(process.env.MONGO_URI);
        await runSubscriptionExpiration();
    } catch (error) {
        Logger.error("Error running subscription expiration script", error);
        process.exitCode = 1;
    } finally {
        await mongoose.disconnect().catch(() => {});
    }
}
