#!/usr/bin/env node
/**
 * Names the first Owner on the server. An Admin account without a role has no access, so run this before a release
 * when "npm run check:prod" reports that no active Owner exists. It changes nothing without --confirm.
 *   npm run assign:owner -- --email person@example.com [--confirm]
 */
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import mongoose from "mongoose";
import User from "../models/userModel.js";
import Role from "../models/roleModel.js";
import AuditLog from "../models/auditLogModel.js";
import { CANONICAL_ROLE_PRESETS } from "../config/rbacPolicy.js";

export async function assignFirstOwner({ email, confirm = false }) {
  const user = await User.findOne({ email: String(email || "").toLowerCase().trim(), deletedAt: null });
  if (!user || user.role !== "admin") throw new Error("No Admin account uses this email.");
  if (user.status !== "active") throw new Error("This Admin account is not active.");
  const owner = await User.exists({ role: "admin", status: "active", adminRole: { $in: ["Owner", "Super Admin"] } });
  if (owner) throw new Error("An active Owner already exists. Change roles in the Admin Panel under Settings & Staff, Staff and roles.");
  if (!confirm) return { changed: false, account: String(user._id) };
  const role = await Role.findOne({ name: "Owner" }) || await Role.create(CANONICAL_ROLE_PRESETS.Owner);
  const previous = user.adminRole || null;
  user.adminRole = "Owner"; user.roleId = role._id; user.permissions = {};
  await user.save({ validateBeforeSave: false });
  await AuditLog.create({ actor: user._id, actorEmail: user.email, action: "user_role_assigned", target: user._id,
    details: { operation: "first_owner_assigned_on_server", previousRole: previous, roleName: "Owner" } });
  return { changed: true, account: String(user._id) };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  dotenv.config({ path: path.join(path.dirname(fileURLToPath(import.meta.url)), "../.env"), quiet: true });
  const email = process.argv[process.argv.indexOf("--email") + 1];
  try {
    if (!process.argv.includes("--email")) throw new Error("Use: npm run assign:owner -- --email person@example.com [--confirm]");
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000, autoIndex: false, autoCreate: false });
    const result = await assignFirstOwner({ email, confirm: process.argv.includes("--confirm") });
    console.log(result.changed ? `Done. Account ${result.account} is now the Owner.` : `Account ${result.account} can become the Owner. Nothing changed. Add --confirm to do it.`);
  } catch (error) { console.error(error.message); process.exitCode = 1; } finally { await mongoose.disconnect(); }
}
