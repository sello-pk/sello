import test from "node:test";
import assert from "node:assert/strict";
import { legacyPurchaseRequiresVerifiedPayment, hasCurrentLegacySubscription } from "../services/legacySubscriptionPolicy.js";

test("paid legacy purchase requires verified checkout while a free plan does not", () => {
  assert.equal(legacyPurchaseRequiresVerifiedPayment({ price: 0 }), false);
  assert.equal(legacyPurchaseRequiresVerifiedPayment({ price: 29.99 }), true);
  assert.equal(legacyPurchaseRequiresVerifiedPayment({ price: Number.NaN }), false);
});

test("legacy listing subscription state requires the active flag and a future end date", () => {
  const now = new Date("2026-12-24T00:00:00Z");
  assert.equal(hasCurrentLegacySubscription({ isActive: true, endDate: new Date(+now + 1000) }, now), true);
  assert.equal(hasCurrentLegacySubscription({ isActive: false, endDate: new Date(+now + 1000) }, now), false);
  assert.equal(hasCurrentLegacySubscription({ isActive: true, endDate: now }, now), false);
});
