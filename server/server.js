import http from "http";
import { app } from "./app.js";
import connectDB from "./config/db.js";
import { initializeSocket } from "./socket/socketServer.js";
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

    // Run subscription expiration daily at midnight
    cron.default.schedule("0 0 * * *", async () => {
      Logger.info("Running subscription expiration job...");
      try {
        const { default: runSubscriptionExpiration } = await import(
          "./scripts/subscriptionExpirationJob.js"
        );
        await runSubscriptionExpiration(); // Actually execute the function
        const { eraseExpiredPersonalData } = await import("./services/accountDeletion.js");
        await eraseExpiredPersonalData();
        const { sendBusinessMembershipNotices } = await import("./services/businessMembershipNotifications.js");
        await sendBusinessMembershipNotices();
        Logger.info("Subscription expiration job completed");
      } catch (error) {
        Logger.error("Subscription expiration cron job failed", error);
      }
    });

    // Run saved search alerts every hour
    cron.default.schedule("0 * * * *", async () => {
      Logger.info("Running saved search alerts job...");
      try {
        const { sendSavedSearchAlerts } = await import(
          "./controllers/userDomainController.js"
        );
        await sendSavedSearchAlerts();
      } catch (error) {
        Logger.error("Saved search alerts cron job failed", error);
      }
    });

    // Run listing expiry job daily at 2 AM
    cron.default.schedule("0 2 * * *", async () => {
      Logger.info("Running listing expiry job...");
      try {
        const { runExpireListings } = await import(
          "./scripts/expireOldListings.js"
        );
        await runExpireListings();
      } catch (error) {
        Logger.error("Listing expiry cron job failed", error);
      }
    });

    // Run auction lifecycle every 2 minutes (auto-start / auto-end)
    cron.default.schedule("*/2 * * * *", async () => {
      try {
        const { runAuctionLifecycle } = await import(
          "./controllers/auctionController.js"
        );
        await runAuctionLifecycle();
      } catch (error) {
        Logger.error("Auction lifecycle cron job failed", error);
      }
    });

    // Run refresh token cleanup daily at 3 AM
    cron.default.schedule("0 3 * * *", async () => {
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

    Logger.info("Cron jobs initialized");
  } catch (error) {
    Logger.warn(
      "node-cron not installed. Background jobs disabled. Install with: npm install node-cron",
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

// Try to connect to DB, but start server anyway
connectDB()
  .then(() => {
    // Initialize default roles only if DB is connected
    if (mongoose.connection.readyState === 1) {
      startInspectionHoldExpiry();
      startBusinessMembershipExpiry();
      try {
        initializeRoles();
        Logger.info("🔐 Database roles initialized");
      } catch (roleError) {
        Logger.error("Role initialization error", roleError);
        console.error("Role initialization error:", roleError);
      }
    }
    startServer();
  })
  .catch((error) => {
    Logger.error("DB connection error (server will start anyway)", error);
    console.error(
      "⚠️ DB connection error (server will start anyway):",
      error.message
    );
    // Start server even if DB connection fails
    startServer();
  });
