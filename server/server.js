import http from "http";
import { app } from "./app.js";
import connectDB from "./config/db.js";
import { initializeSocket } from "./socket/socketServer.js";
import { deliverScheduledNotices, watchWebsite } from "./services/notificationDelivery.js";
import { initializeRoles } from "./controllers/roleController.js";
import Logger from "./utils/logger.js";
import mongoose from "mongoose";
import validateEnvVars from "./utils/envValidator.js";
import { SERVER_CONFIG, LOG_CONFIG } from "./config/index.js";
import { expireInspectionPaymentHolds } from "./services/inspectionHoldExpiry.js";
import { reconcileInspectionPayments } from "./services/inspectionPayment.js";
import { sendInspectionEmails } from "./services/inspectionNotifications.js";
import { expireBusinessMemberships, reconcilePaidBusinessMemberships } from "./services/businessMembership.js";
import { reconcileAwaitingBusinessPayments } from "./services/businessPaymentReconciliation.js";

// Validate environment variables before starting server
validateEnvVars({ strict: process.env.NODE_ENV === "production" });

let server;
let inspectionHoldExpiryTimer;
let businessMembershipExpiryTimer;

const startBusinessMembershipExpiry = () => {
  if (businessMembershipExpiryTimer || mongoose.connection.readyState !== 1) return;
  const run = () => {
    void expireBusinessMemberships().catch((error) => Logger.error("Business membership expiry failed", error));
    void reconcileAwaitingBusinessPayments().then(({ failed }) => {
      if (failed) Logger.warn("Membership payment status checks will retry", { failed });
    }).catch(error => Logger.error("Membership payment status checks failed", { name: error.name }));
    void reconcilePaidBusinessMemberships().then(({ failed }) => {
      if (failed) Logger.warn("Paid business memberships need fulfillment retry", { failed });
    }).catch((error) => Logger.error("Business membership reconciliation failed", { name: error.name }));
  };
  void run();
  businessMembershipExpiryTimer = setInterval(run, 60_000);
  businessMembershipExpiryTimer.unref?.();
};

let noticeTimer;
/** Planned notifications. This runs with the server and does not need ENABLE_CRON_JOBS. */
const startNoticeDelivery = () => {
  if (noticeTimer) return;
  const run = () => deliverScheduledNotices(app.get("io")).catch((error) => Logger.error("Planned notifications failed", { error: error.message }))
    .then(() => watchWebsite(app.get("io"))).catch((error) => Logger.error("The website check failed", { error: error.message }));
  void run();
  noticeTimer = setInterval(run, 60_000);
  noticeTimer.unref?.();
};

const startInspectionHoldExpiry = () => {
  if (inspectionHoldExpiryTimer || mongoose.connection.readyState !== 1) return;
  // Check Safepay first, so a payment that was made in time is not expired.
  const run = async () => {
    for (const job of [reconcileInspectionPayments, expireInspectionPaymentHolds, sendInspectionEmails]) {
      try { await job(); }
      catch (error) { Logger.error("Inspection background job failed", { job: job.name, error: error.message }); }
    }
  };
  void run();
  inspectionHoldExpiryTimer = setInterval(run, 60_000);
  inspectionHoldExpiryTimer.unref?.();
};

// Global error handlers to prevent server crashes
process.on("uncaughtException", (error) => {
  Logger.error("Uncaught Exception", error);
  console.error("❌ Uncaught Exception:", error.message);
});

process.on("unhandledRejection", (reason, promise) => {
  Logger.error("Unhandled Rejection", {
    reason,
    promise,
  });
  console.error("❌ Unhandled Rejection:", reason);
});

const shutdown = async (signal) => {
  Logger.info(`${signal} received, shutting down gracefully`);
  if (server) {
    server.close(() => {
      Logger.info("HTTP server closed");
    });
  }
  try {
    if (inspectionHoldExpiryTimer) clearInterval(inspectionHoldExpiryTimer);
    if (businessMembershipExpiryTimer) clearInterval(businessMembershipExpiryTimer);
    await mongoose.disconnect();
    Logger.info("MongoDB disconnected");
  } catch (err) {
    Logger.error("Error disconnecting MongoDB", err);
  }
  process.exit(0);
};

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

// Optional: Setup cron jobs for background tasks
let cronJobs = null;
if (process.env.ENABLE_CRON_JOBS === "true") {
  try {
    const cron = await import("node-cron");
    // CRON_TIMEZONE=Asia/Karachi makes "2 am" mean 2 am in Pakistan. Without it the jobs follow the clock of the server.
    const timezone = process.env.CRON_TIMEZONE?.trim() || undefined;
    if (timezone) new Intl.DateTimeFormat("en", { timeZone: timezone }); // A wrong name stops here with a clear message.
    const schedule = (time, job) => cron.default.schedule(time, job, timezone ? { timezone } : {});

    // One failed step must not stop the next ones, and a slow run must not overlap itself.
    const running = new Set();
    const runJob = async (name, job) => {
      if (running.has(name)) return Logger.warn("Background job is still running", { name });
      if (mongoose.connection.readyState !== 1) return Logger.warn("Background job skipped: no database", { name });
      running.add(name);
      try {
        await job();
      } catch (error) {
        Logger.error("Background job failed", error, { name });
      } finally {
        running.delete(name);
      }
    };

    // Run subscription expiration daily at midnight
    schedule("0 0 * * *", async () => {
      Logger.info("Running subscription expiration job...");
      await runJob("subscription expiration", async () =>
        (await import("./scripts/subscriptionExpirationJob.js")).default());
      await runJob("personal data erasure", async () =>
        (await import("./services/accountDeletion.js")).eraseExpiredPersonalData());
      await runJob("membership notices", async () =>
        (await import("./services/businessMembershipNotifications.js")).sendBusinessMembershipNotices());
      await runJob("document expiry reminders", async () =>
        (await import("./services/businessMembershipNotifications.js")).sendDocumentExpiryReminders());
    });

    // Run saved search alerts every hour
    schedule("0 * * * *", async () => {
      await runJob("saved search emails", async () =>
        (await import("./services/savedSearchAlerts.js")).sendSavedSearchAlerts());
    });

    // Run listing expiry job daily at 2 AM
    schedule("0 2 * * *", async () => {
      Logger.info("Running listing expiry job...");
      await runJob("listing expiry", async () =>
        (await import("./scripts/expireOldListings.js")).runExpireListings());
    });

    // Run auction lifecycle every 2 minutes (auto-start / auto-end)
    schedule("*/2 * * * *", () => runJob("auction lifecycle", async () =>
      (await import("./controllers/auctionController.js")).runAuctionLifecycle({ io: app.get("io") })));

    // Run refresh token cleanup daily at 3 AM
    schedule("0 3 * * *", async () => {
      Logger.info("Running refresh token cleanup job...");
      try {
        const RefreshToken = (await import("./models/refreshTokenModel.js"))
          .default;
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

        // Delete expired tokens
        const expiredResult = await RefreshToken.deleteMany({
          expiresAt: { $lt: new Date() },
        });

        // Delete revoked tokens older than 30 days
        const revokedResult = await RefreshToken.deleteMany({
          isRevoked: true,
          revokedAt: { $lt: thirtyDaysAgo },
        });

        Logger.info("Refresh token cleanup completed", {
          expiredTokensDeleted: expiredResult.deletedCount,
          revokedTokensDeleted: revokedResult.deletedCount,
          totalDeleted: expiredResult.deletedCount + revokedResult.deletedCount,
        });
      } catch (error) {
        Logger.error("Refresh token cleanup cron job failed", error);
      }
    });

    Logger.info("Cron jobs initialized", { timezone: timezone || "server clock" });
  } catch (error) {
    Logger.warn(
      "Background jobs are disabled. Check CRON_TIMEZONE and that node-cron is installed.",
      { error: error.message }
    );
  }
}

// Start server regardless of DB connection status
const startServer = () => {
  try {
    const PORT = SERVER_CONFIG.PORT;
    server = http.createServer(app);

    // Increase server timeout for long-running uploads and Cloudinary-backed requests.
    server.timeout = 300000; // 5 minutes
    server.keepAliveTimeout = 305000; // slightly above request timeout
    server.headersTimeout = 310000; // must stay above keepAliveTimeout

    // Handle connection errors without force-closing long-lived socket.io transports.
    server.on("connection", (socket) => {
      socket.on("error", (error) => {
        if (
          error?.code === "ECONNRESET" ||
          error?.code === "EPIPE" ||
          error?.code === "ECONNABORTED"
        ) {
          Logger.warn("Socket connection reset by client", {
            code: error.code,
            remoteAddress: socket.remoteAddress,
            remotePort: socket.remotePort,
          });
          return;
        }
        Logger.error("Socket error", error, {
          remoteAddress: socket.remoteAddress,
          remotePort: socket.remotePort,
        });
      });
    });

    // Initialize Socket.io with error handling
    let io;
    try {
      io = initializeSocket(server);
      app.set("io", io);
    } catch (socketError) {
      Logger.error("Socket.io initialization error", socketError);
    }

    // Notification routes are already registered in app.js

    server.listen(PORT, process.env.SELLO_FEATURED_SANDBOX === "true" ? "127.0.0.1" : undefined, () => {
      Logger.info(`🚀 Server running on PORT:${PORT}`);
      Logger.info(`📡 API available at http://localhost:${PORT}/api`);
      Logger.info(`🌍 Environment: ${SERVER_CONFIG.NODE_ENV}`);
      Logger.info(
        `📊 Database: ${
          mongoose.connection.readyState === 1 ? "Connected" : "Disconnected"
        }`
      );

      if (io) {
        Logger.info("🔌 Socket.io initialized");
      }
    });

    // Handle server errors
    server.on("error", (error) => {
      if (error.code === "EADDRINUSE") {
        Logger.error(`Port ${PORT} is already in use`, error);
        console.error(`❌ Port ${PORT} is already in use.`);
        console.error(`\n💡 To fix this:`);
        console.error(`   1. Kill process: taskkill /F /PID <PID>`);
        console.error(`   2. Find PID: netstat -ano | findstr :${PORT}`);
        console.error(`   3. Use different port: PORT=3001 npm run dev\n`);
        process.exit(1);
      } else if (error.code === "ECONNRESET" || error.code === "EPIPE") {
        Logger.warn("Connection reset by client", {
          code: error.code,
          message: error.message,
        });
      } else {
        Logger.error("Server error", error);
        console.error("❌ Server error:", error);
      }
    });
  } catch (error) {
    Logger.error("Failed to start server", error);
    console.error("❌ Failed to start server:", error);
    process.exit(1);
  }
};

// Timers and roles start as soon as the database is available, even if that is after startup.
let databaseReady = false;
const onDatabaseReady = () => {
  if (databaseReady || mongoose.connection.readyState !== 1) return;
  databaseReady = true;
  startInspectionHoldExpiry();
  startNoticeDelivery();
  startBusinessMembershipExpiry();
  initializeRoles()
    .then(() => Logger.info("🔐 Database roles initialized"))
    .catch((roleError) => Logger.error("Role initialization error", roleError));
};

const connectUntilReady = async () => {
  try {
    await connectDB();
  } catch (error) {
    Logger.error("DB connection error", error);
  }
  onDatabaseReady();
  if (databaseReady) return;
  Logger.warn("Database is not available. Trying again in 30 seconds.");
  setTimeout(connectUntilReady, 30_000).unref?.();
};

// Start the server even without a database, so health checks can report the problem.
connectUntilReady().finally(startServer);
