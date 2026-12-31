// Guardrail (no DB required): the two trust signals must stay separate.
// Verified Business (dealerInfo.verified) may be granted ONLY by the admin
// verifyDealer flow. Paying for a membership, a Safepay webhook, membership
// activation/renewal, or reconciliation must never set it. This test reads the
// relevant source files so it runs anywhere, including CI without Mongo.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => { try { return readFileSync(join(root, p), "utf8"); } catch { return null; } };

// Payment / membership / webhook paths that must never grant verification.
const PAYMENT_PATHS = [
  "controllers/safepayWebhookController.js",
  "controllers/paymentController.js",
  "services/businessMembership.js",
  "services/businessMembershipEvents.js",
  "services/membershipCheckout.js",
  "services/businessPaymentReconciliation.js",
  "services/safepayCheckout.js",
];
// Writes that would set business verification true.
const GRANT_PATTERNS = [
  /dealerInfo\.verified\s*=\s*true/,
  /["']dealerInfo\.verified["']\s*:\s*true/,
];

test("payment & membership code never grants Verified Business", () => {
  for (const p of PAYMENT_PATHS) {
    const src = read(p);
    if (src === null) continue; // tolerate future path drift
    for (const re of GRANT_PATTERNS) {
      assert.ok(!re.test(src), `${p} must not set dealerInfo.verified (matched ${re})`);
    }
  }
});

test("Verified Business is granted only by the admin verifyDealer flow", () => {
  const admin = read("controllers/adminController.js");
  assert.ok(admin, "adminController.js must exist");
  assert.match(admin, /verifyDealer/, "admin must expose verifyDealer");
  assert.match(admin, /["']dealerInfo\.verified["']\s*:\s*true/, "admin flow must be the writer that sets dealerInfo.verified");
});

test("Safepay webhook confirms payment only, not business verification", () => {
  const hook = read("controllers/safepayWebhookController.js");
  assert.ok(hook, "safepayWebhookController.js must exist");
  assert.match(hook, /payment\.verifiedAt/, "webhook records payment confirmation (payment.verifiedAt)");
  assert.ok(!/dealerInfo\.verified/.test(hook), "webhook must not reference dealerInfo.verified at all");
});
