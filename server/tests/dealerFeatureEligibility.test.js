import assert from "node:assert/strict";
import test from "node:test";
import { getDealerFeatureEligibility } from "../services/dealerFeatureEligibility.js";

const now = new Date("2026-12-11T10:00:00Z");
const dealer = { role: "dealer", status: "active", email: "dealer@example.test" };
const term = {
  kind: "dealer", verification: "approved", membership: "enabled",
  startsAt: new Date("2026-12-01"), expiresAt: new Date("2027-01-01"),
};

for (const [label, account, membership, allowed] of [
  ["no membership", dealer, null, false],
  ["paid active and approved", dealer, term, true],
  ["expired", dealer, { ...term, expiresAt: now }, false],
  ["renewed", dealer, { ...term, expiresAt: new Date(+now + 60_000) }, true],
  ["suspended", dealer, { ...term, membership: "suspended" }, false],
  ["cancelled", dealer, { ...term, membership: "cancelled" }, false],
  ["pending verification", dealer, { ...term, verification: "pending" }, false],
  ["rejected verification", dealer, { ...term, verification: "rejected" }, false],
  ["revoked verification", dealer, { ...term, verification: "revoked" }, false],
  ["activation approval pending", dealer, { ...term, requiresActivationApproval: true }, false],
  ["authorized email without grant", { ...dealer, email: "free@example.test" }, null, false],
  ["authorized dealer with Admin-granted term", { ...dealer, email: "free@example.test" },
    { ...term, complimentaryGrant: { grantedBy: "admin", expiresAt: term.expiresAt } }, true],
  ["inactive account", { ...dealer, status: "inactive" }, term, false],
]) {
  test(`dealer eligibility: ${label}`, () => {
    const result = getDealerFeatureEligibility(account, membership, now);
    assert.equal(result.auctions, allowed);
    assert.equal(result.inspections, allowed);
    assert.equal(result.automatic, allowed);
    assert.equal(result.reasons.length > 0, !allowed);
  });
}

test("legacy manual auction approvals and legacy inspection subscriptions are independent allows", () => {
  const account = {
    ...dealer,
    dealerInfo: { verified: true },
    auctionCapabilities: { auctionDealer: { status: "approved" } },
    subscription: { isActive: true, plan: "dealer", endDate: term.expiresAt },
  };
  const legacy = getDealerFeatureEligibility(account, null, now, true);
  assert.equal(legacy.automatic, false);
  assert.equal(legacy.auctions, true);
  assert.equal(legacy.inspections, true);
  assert.equal(getDealerFeatureEligibility(account, null, now, false).inspections, false);
  const revoked = getDealerFeatureEligibility({ ...account, dealerFeatureBlocks: { auctions: true, inspections: true } }, term, now, true);
  assert.equal(revoked.auctions, false);
  assert.equal(revoked.auctionSubmissions, false);
  assert.equal(revoked.inspections, false);
});
