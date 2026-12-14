import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { getDealerFeatureEligibility } from "../services/dealerFeatureEligibility.js";

test("production preserves main non-dealer auction default and disables auth debugging", () => {
  const env = { ...process.env, NODE_ENV: "production", AUCTION_ACCESS_ENFORCEMENT: "", DEBUG_AUTH: "" };
  const child = spawnSync(process.execPath, ["--input-type=module", "-e",
    'const {FEATURE_CONFIG,LOG_CONFIG}=await import("./config/index.js"); console.log(JSON.stringify([FEATURE_CONFIG.AUCTION_ACCESS_ENFORCEMENT,LOG_CONFIG.DEBUG_AUTH]));'],
  { env, encoding: "utf8" });
  assert.equal(child.status, 0);
  assert.ok(child.stdout.includes('["off",false]'));
});

test("legacy subscriptions cannot bypass a suspended Business Membership", () => {
  const dealer = { role: "dealer", status: "active", dealerInfo: { verified: true },
    subscription: { isActive: true, plan: "dealer", endDate: new Date(Date.now() + 86400000) } };
  const member = { kind: "dealer", verification: "approved", membership: "suspended" };
  assert.equal(getDealerFeatureEligibility(dealer, member, new Date(), true).inspections, false);
  assert.equal(getDealerFeatureEligibility(dealer, null, new Date(), true).inspections, true);
  assert.equal(getDealerFeatureEligibility(dealer, null, new Date(), false).inspections, false);
});
