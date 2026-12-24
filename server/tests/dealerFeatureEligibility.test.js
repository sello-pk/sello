import assert from "node:assert/strict";
import test from "node:test";
import { getDealerFeatureEligibility } from "../services/dealerFeatureEligibility.js";

const now = new Date("2026-12-11T10:00:00Z");
const dealer = { role: "dealer", status: "active", email: "dealer@example.test" };
const term = {
  kind: "dealer", verification: "approved", membership: "enabled",
  startsAt: new Date("2026-12-01"), expiresAt: new Date("2027-01-01"),
};

test("new dealer registrations cannot use a listing package instead of Business Membership", () => {
  const account = { ...dealer, dealerInfo: { verified: true, membershipEligibilityRequired: true },
    subscription: { isActive: true, plan: "premium", endDate: term.expiresAt } };
  assert.equal(getDealerFeatureEligibility(account, null, now, true).inspections, false);
  assert.equal(getDealerFeatureEligibility({ ...account, dealerInfo: { verified: true } }, null, now, true).inspections, true);
  assert.equal(getDealerFeatureEligibility(account, term, now, true).inspections, true);
});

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

const applicationStates = {
  none: null,
  pending: { kind: "dealer", verification: "pending", membership: "enabled" },
  "more-info": { kind: "dealer", verification: "pending", membership: "enabled", inspectionApplication: { requestedDocuments: "Business proof" } },
  "rejected-never-approved": { kind: "dealer", verification: "rejected", membership: "enabled" },
  "approved-active": term,
  "approved-expired": { ...term, expiresAt: now },
  suspended: { ...term, membership: "suspended" },
  cancelled: { ...term, membership: "cancelled" },
};
for (const subscription of [false, true]) for (const manual of [false, true]) {
  for (const [state, membership] of Object.entries(applicationStates)) {
    test(`eligibility truth table: subscription=${subscription} manual=${manual} state=${state}`, () => {
      const account = { ...dealer, dealerInfo: { verified: true },
        ...(subscription && { subscription: { isActive: true, plan: "dealer", endDate: term.expiresAt } }),
        ...(manual && { auctionCapabilities: { auctionBidder: { status: "approved" }, auctionDealer: { status: "approved" } } }) };
      const blocked = ["approved-expired", "suspended", "cancelled"].includes(state);
      const active = state === "approved-active";
      const result = getDealerFeatureEligibility(account, membership, now, true);
      assert.equal(result.auctions, !blocked && (active || manual));
      assert.equal(result.inspections, !blocked && (active || subscription));
      assert.equal(result.auctionSubmissions, !blocked);
      const revoked = getDealerFeatureEligibility({ ...account, dealerFeatureBlocks: { auctions: true, inspections: true } }, membership, now, true);
      assert.equal(revoked.auctions, false);
      assert.equal(revoked.auctionSubmissions, false);
      assert.equal(revoked.inspections, false);
    });
  }
}

test("dealer eligibility is independent of the non-dealer auction enforcement flag", () => {
  const before = process.env.AUCTION_ACCESS_ENFORCEMENT;
  try {
    for (const mode of ["", "off", "soft", "hard"]) {
      process.env.AUCTION_ACCESS_ENFORCEMENT = mode;
      assert.equal(getDealerFeatureEligibility(dealer, null, now).auctions, false);
      assert.equal(getDealerFeatureEligibility(dealer, term, now).auctions, true);
    }
  } finally {
    if (before === undefined) delete process.env.AUCTION_ACCESS_ENFORCEMENT;
    else process.env.AUCTION_ACCESS_ENFORCEMENT = before;
  }
});


test("new registration approval cannot become a legacy auction bypass", () => {
  const registered = { ...dealer, dealerInfo: { verified: true, membershipEligibilityRequired: true } };
  const pending = { kind: "dealer", verification: "pending", membership: "enabled" };
  for (const membership of [null, pending, { ...pending, verification: "approved" }]) {
    const result = getDealerFeatureEligibility(registered, membership, now);
    assert.equal(result.auctions, false);
    assert.equal(result.auctionSubmissions, false);
    assert.equal(result.inspections, false);
  }
  const active = getDealerFeatureEligibility(registered, term, now);
  assert.equal(active.auctions, true); assert.equal(active.auctionSubmissions, true); assert.equal(active.inspections, true);
});

test("registration review preserves explicit legacy auction approvals", () => {
  const legacy = { ...dealer, dealerInfo: { verified: true, membershipEligibilityRequired: true }, auctionCapabilities: { auctionDealer: { status: "approved" } } };
  const result = getDealerFeatureEligibility(legacy, null, now);
  assert.equal(result.auctions, true); assert.equal(result.auctionSubmissions, true);
});
