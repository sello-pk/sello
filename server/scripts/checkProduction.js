#!/usr/bin/env node

/**
 * Production Environment Checker
 * Diagnoses common production issues
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import mongoose from "mongoose";
import nodemailer from "nodemailer";
import dotenv from "dotenv";
import { pathToFileURL } from "url";
import { getSafepayConfig } from "../services/safepayCheckout.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, "../.env"), quiet: true });

console.log("🔍 SELLO Production Environment Checker");
console.log("=====================================\n");

// Check environment variables
function checkEnvironmentVariables() {
  console.log("📋 Checking Environment Variables...");

  const criticalVars = ["NODE_ENV", "JWT_SECRET", "MONGO_URI", "CLIENT_URL"];

  const emailVars = ["SMTP_HOST", "SMTP_PORT", "SMTP_MAIL", "SMTP_PASSWORD"];

  let criticalIssues = [];
  let emailIssues = [];

  // Check critical variables
  criticalVars.forEach((varName) => {
    const value = process.env[varName];
    if (!value) {
      criticalIssues.push(`❌ ${varName} is missing`);
    } else {
      if (varName === "NODE_ENV" && value !== "production") {
        criticalIssues.push(
          `⚠️  NODE_ENV is "${value}" (should be "production")`
        );
      } else if (varName === "JWT_SECRET" && value.length < 32) {
        criticalIssues.push(
          `⚠️  JWT_SECRET is too short (${value.length} chars, min 32 recommended)`
        );
      } else {
        console.log(`✅ ${varName} is set`);
      }
    }
  });

  // Check email variables
  emailVars.forEach((varName) => {
    const value = process.env[varName];
    if (!value) {
      emailIssues.push(`❌ ${varName} is missing`);
    } else {
      console.log(`✅ ${varName} is set`);
    }
  });

  if (criticalIssues.length > 0) {
    console.log("\n🚨 Critical Issues:");
    criticalIssues.forEach((issue) => console.log(`   ${issue}`));
  }

  // The emailed sign-in code is mandatory for staff, so without email nobody can open the Admin Panel.
  if (process.env.STAFF_LOGIN_CODE === "off") emailIssues.push("❌ STAFF_LOGIN_CODE=off: staff sign in without the mandatory emailed code. Remove it when email works");
  if (process.env.ENABLE_EMAIL_NOTIFICATIONS === "false") emailIssues.push("❌ ENABLE_EMAIL_NOTIFICATIONS=false: staff cannot receive their sign-in code");

  if (emailIssues.length > 0) {
    console.log("\n📧 Email Issues:");
    emailIssues.forEach((issue) => console.log(`   ${issue}`));
  }

  return { criticalIssues, emailIssues };
}

// Check database connection
async function checkDatabaseConnection() {
  console.log("\n🗄️  Checking Database Connection...");

  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    console.log("❌ MONGO_URI not set");
    return false;
  }

  try {
    await mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: 10000,
      socketTimeoutMS: 10000,
    });

    // Test database operations
    await mongoose.connection.db.admin().ping();

    console.log("✅ Database connected successfully");
    console.log(`✅ Database: ${mongoose.connection.name}`);
    console.log(`✅ Host: ${mongoose.connection.host}`);
    const { version } = await mongoose.connection.db.admin().serverInfo();
    console.log(`✅ Versions: Node.js ${process.version}, MongoDB ${version}`);

    // Read only. An Admin account without a role cannot use the Admin Panel, and at least one active Owner is needed.
    const users = mongoose.connection.db.collection("users");
    const owners = await users.countDocuments({ role: "admin", status: "active", adminRole: { $in: ["Owner", "Super Admin"] } });
    if (!owners) console.log('❌ No active Owner. Before a release run: npm run assign:owner -- --email <admin email>');
    const withoutRole = await users.find({
      role: "admin", adminRole: { $in: [null, ""] }, roleId: null, // Rights saved on such an account do not count.
    }, { projection: { status: 1 } }).toArray();
    if (withoutRole.length) {
      console.log(`⚠️  ${withoutRole.length} Admin account(s) without a role. They have no access until the Owner gives each one a role:`);
      withoutRole.forEach(({ _id, status }) => console.log(`   ${_id} (${status || "active"})`));
    } else console.log("✅ Every Admin account has a role");
    if (owners) console.log(`✅ Active Owners: ${owners}`);
    const charges = await chargesThatAreOn(mongoose.connection.db);
    console.log(charges.length ? `⚠️  Switched on: ${charges.join(", ")}. At the first release these must be off` : "✅ Fees, deposits, penalties and saved search emails are off");
    if (!owners) { await mongoose.disconnect(); return false; }

    await mongoose.disconnect();
    return true;
  } catch (error) {
    console.log("❌ Database connection failed");
    console.log(`   Error: ${error.message}`);
    return false;
  }
}

// Read only. Shows settings of outside services by name, never their values.
function checkServices() {
  console.log("\n🔌 Checking Outside Services...");
  const issues = [], set = (names) => names.filter((name) => !process.env[name]?.trim());
  const say = (label, names) => { const missing = set(names); if (missing.length) issues.push(`❌ ${label}: ${missing.join(", ")} missing`); else console.log(`✅ ${label} settings are present`); };
  say("Cloudinary", ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"]);
  say("Google Sign-in", ["GOOGLE_CLIENT_ID"]);
  if (process.env.SAFEPAY_LIVE_ENABLED !== "true") console.log("ℹ️  Safepay live is off. Customers cannot pay online");
  else if (getSafepayConfig({ ...process.env, NODE_ENV: "production" })) console.log("✅ Safepay live settings are complete");
  else issues.push("❌ Safepay live is on, but its settings are not complete. Payments will not work");
  if (process.env.SAFEPAY_SANDBOX_ENABLED === "true") console.log("⚠️  SAFEPAY_SANDBOX_ENABLED=true is not used on a live server. Remove it");
  console.log(`ℹ️  Background jobs: ${process.env.ENABLE_CRON_JOBS === "true" ? "on" : "off"}. Timezone: ${process.env.CRON_TIMEZONE || "clock of the server"}`);
  for (const name of ["ACCOUNT_FILE_CLEANUP_ENABLED", "DELETED_ACCOUNT_RETENTION_DAYS", "LEGACY_USD_SUBSCRIPTION_SALES_ENABLED"]) if (process.env[name] && process.env[name] !== "false") issues.push(`❌ ${name} is set. It must stay off until the CEO approves it`);
  issues.forEach((issue) => console.log(`   ${issue}`));
  return issues;
}

/** Read only. New charges and saved search emails must be off at the first release. It is a warning, so an approved charge never stops a later start. */
export async function chargesThatAreOn(db) {
  const rules = await db.collection("auctionfinancesettings").findOne({ key: "auction" });
  const on = [["deposit", "Auction deposit"], ["penalty", "Penalty"], ["buyerFee", "Buyer fee"]].filter(([key]) => rules?.[key]?.enabled).map(([, label]) => label);
  for (const { accountType, rules: fees = [] } of await db.collection("salefeesettings").find({}).toArray()) if (fees.some((fee) => fee.enabled)) on.push(`Seller fee (${accountType})`);
  if ((await db.collection("settings").findOne({ key: "savedSearchEmails" }))?.value === true) on.push("Saved search emails");
  return on;
}

// Check email configuration
async function checkEmailConfiguration() {
  console.log("\n📧 Checking Email Configuration...");

  const requiredVars = ["SMTP_HOST", "SMTP_PORT", "SMTP_MAIL", "SMTP_PASSWORD"];
  const missing = requiredVars.filter((varName) => !process.env[varName]);

  if (missing.length > 0) {
    console.log("❌ Email configuration incomplete");
    missing.forEach((varName) => console.log(`   Missing: ${varName}`));
    return false;
  }

  try {
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: parseInt(process.env.SMTP_PORT),
      secure: process.env.SMTP_PORT === "465",
      auth: {
        user: process.env.SMTP_MAIL,
        pass: process.env.SMTP_PASSWORD,
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 10000,
    });

    await transporter.verify();
    console.log("✅ SMTP connection verified");
    console.log(`✅ Host: ${process.env.SMTP_HOST}:${process.env.SMTP_PORT}`);
    console.log(`✅ Email: ${process.env.SMTP_MAIL}`);

    return true;
  } catch (error) {
    console.log("❌ SMTP connection failed");
    console.log(`   Error: ${error.message}`);

    if (error.code === "EAUTH") {
      console.log("   💡 Check SMTP credentials (username/password)");
    } else if (error.code === "ECONNECTION") {
      console.log("   💡 Check SMTP host and port");
    } else if (error.code === "ETIMEDOUT") {
      console.log("   💡 Check network connectivity and firewall");
    }

    return false;
  }
}

// Check file permissions
function checkFilePermissions() {
  console.log("\n📁 Checking File Permissions...");

  // Hosting panels can supply settings without an .env file.
  const criticalFiles = ["server.js", "package.json"];

  const issues = [];

  criticalFiles.forEach((file) => {
    const filePath = path.join(__dirname, "..", file);
    if (fs.existsSync(filePath)) {
      try {
        fs.accessSync(filePath, fs.constants.R_OK);
        console.log(`✅ ${file} is readable`);
      } catch (error) {
        issues.push(`❌ ${file} is not readable`);
      }
    } else {
      issues.push(`❌ ${file} not found`);
    }
  });

  // Check log directory
  const logDir = path.join(__dirname, "..", "..", "logs");
  if (!fs.existsSync(logDir)) {
    try {
      fs.mkdirSync(logDir, { recursive: true });
      console.log("✅ Created logs directory");
    } catch (error) {
      issues.push(`❌ Cannot create logs directory: ${error.message}`);
    }
  } else {
    console.log("✅ Logs directory exists");
  }

  return issues;
}

// Check system resources
function checkSystemResources() {
  console.log("\n💻 Checking System Resources...");

  try {
    // Memory usage
    const memUsage = process.memoryUsage();
    console.log(
      `✅ Memory Usage: ${Math.round(
        memUsage.heapUsed / 1024 / 1024
      )}MB / ${Math.round(memUsage.heapTotal / 1024 / 1024)}MB`
    );

    // Uptime
    const uptime = process.uptime();
    console.log(`✅ Process Uptime: ${Math.floor(uptime / 60)} minutes`);

    // Node version
    console.log(`✅ Node.js Version: ${process.version}`);

    // Platform
    console.log(`✅ Platform: ${process.platform}`);

    return true;
  } catch (error) {
    console.log("❌ Error checking system resources");
    console.log(`   Error: ${error.message}`);
    return false;
  }
}

// Main check function
async function runProductionCheck() {
  const startTime = Date.now();

  try {
    // Run all checks
    const envCheck = checkEnvironmentVariables();
    const dbCheck = await checkDatabaseConnection();
    const serviceIssues = checkServices();
    const emailCheck = await checkEmailConfiguration();
    const fileCheck = checkFilePermissions();
    const resourceCheck = checkSystemResources();

    // Summary
    console.log("\n📊 SUMMARY");
    console.log("===========");

    const hasCriticalIssues = envCheck.criticalIssues.length > 0;
    const hasEmailIssues = envCheck.emailIssues.length > 0;
    const hasDbIssues = !dbCheck;
    const hasFileIssues = fileCheck.length > 0;
    const hasServiceIssues = serviceIssues.length > 0;

    if (hasCriticalIssues || hasDbIssues || hasFileIssues) {
      console.log(
        "🚨 CRITICAL ISSUES FOUND - Fix before deploying to production"
      );
    } else if (hasEmailIssues || !emailCheck || hasServiceIssues) {
      console.log("⚠️  WARNINGS FOUND - Email or an outside service may not work");
    } else {
      console.log("✅ All checks passed - Ready for production!");
    }

    // Recommendations
    console.log("\n💡 RECOMMENDATIONS");
    console.log("==================");

    if (hasCriticalIssues) {
      console.log("1. Fix all critical environment variables");
      console.log("2. Ensure database is accessible");
      console.log("3. Check file permissions");
    }

    if (hasEmailIssues) {
      console.log("4. Configure SMTP settings for email functionality");
    }

    if (!emailCheck) {
      console.log("5. Test SMTP connection with correct credentials");
    }

    console.log("6. Set up monitoring and logging");
    console.log("7. Configure HTTPS and security headers");
    console.log("8. Set up process manager (PM2)");

    const duration = Date.now() - startTime;
    console.log(`\n⏱️  Check completed in ${duration}ms`);

    return !(hasCriticalIssues || hasDbIssues || hasFileIssues);
  } catch (error) {
    console.log("\n❌ Unexpected error during check");
    console.log(`   Error: ${error.message}`);
    console.log(`   Stack: ${error.stack}`);
    return false;
  }
}

// Run the check
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit((await runProductionCheck()) ? 0 : 1);
}

export { runProductionCheck };
