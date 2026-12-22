import test from "node:test";
import assert from "node:assert/strict";
import { getDealerOnboarding } from "../services/dealerOnboarding.js";
import { getDealerFeatureEligibility } from "../services/dealerFeatureEligibility.js";
import { legacyDealerGraceConfiguration } from "../config/legacyDealerGrace.js";

const dealer = { role: "dealer", status: "active" };
const now = new Date("2026-12-16T12:00:00Z");
const active = { kind: "dealer", verification: "approved", membership: "enabled", startsAt: new Date(+now - 86400000), expiresAt: new Date(+now + 86400000) };
const project = (business, extra = {}) => getDealerOnboarding({ business, now,
  eligibility: getDealerFeatureEligibility(dealer, business, now), ...extra });

test("dealer identity without membership has separate not-started verification and locked paid features", () => {
  const state = project(null);
  assert.equal(state.verification, "not_started"); assert.equal(state.membership, "none");
  assert.equal(state.features.auctions.state, "locked"); assert.equal(state.features.inspections.state, "locked");
  assert.equal(state.next.label, "Buy membership");
});
test("verification, payment and setup have independent onboarding states", () => {
  const pending = { kind: "dealer", verification: "pending", membership: "enabled", inspectionApplication: { requestedDocuments: "Please attach proof" } };
  const state = project(pending, { orders: [{ status: "paid" }] });
  assert.equal(state.verification, "more_information_needed"); assert.equal(state.membership, "pending_approval");
  assert.equal(state.paymentMessage, "Payment received. Admin approval is pending.");
  assert.equal(project(active, { provider: { setupComplete: false } }).inspectionSetup, "setup_needed");
  assert.equal(project(active, { provider: { services: [{ active: true }], hours: [{}] } }).inspectionSetup, "complete");
  const rejected = project({ ...active, verification: "rejected" });
  assert.equal(rejected.membership, "active");
  assert.equal(rejected.features.inspections.state, "locked");
});
test("expiry and suspension reflect shared permissions and never gain access from display state", () => {
  assert.equal(project(active).features.inspections.state, "active");
  for (const business of [{ ...active, expiresAt: new Date(+now - 1) }, { ...active, membership: "suspended" }]) {
    assert.equal(project(business).features.auctions.state, "locked");
    assert.equal(project(business).features.inspections.state, "locked");
  }
  assert.equal(project({ ...active, membership: "suspended" }).next.label, "Contact support");
});
test("explicit legacy permissions remain active without inventing a Business Membership", () => {
  const eligibility = getDealerFeatureEligibility({ ...dealer, auctionCapabilities: { auctionBidder: { status: "approved" } } }, null, now);
  const state = project(null, { eligibility });
  assert.equal(state.membership, "none"); assert.equal(state.features.auctions.state, "active");
});
test("reserved legacy grace setting is off by default and cannot turn on free access", () => {
  assert.equal(legacyDealerGraceConfiguration({}).enabled, false);
  assert.equal(legacyDealerGraceConfiguration({}).requestedUntil, null);
  assert.equal(legacyDealerGraceConfiguration({ LEGACY_DEALER_GRACE_UNTIL: "2030-01-01" }).enabled, false);
  assert.equal(legacyDealerGraceConfiguration({ LEGACY_DEALER_GRACE_UNTIL: "invalid" }).requestedUntil, null);
  assert.equal(getDealerFeatureEligibility(dealer, null, now).inspections, false);
});


test("paid messaging distinguishes verification, legacy holds, recovery, and Admin stops", () => {
  const orders = [{ status: "paid" }];
  assert.equal(project({ ...active, startsAt: undefined, expiresAt: undefined }, { orders }).membershipLabel, "Activation in progress");
  assert.equal(project({ ...active, requiresActivationApproval: true }, { orders }).membershipLabel, "Existing activation hold");
  assert.equal(project({ ...active, verification: "pending", startsAt: undefined, expiresAt: undefined }, { orders }).membershipLabel, "Pending business verification");
  assert.equal(project({ ...active, startsAt: undefined, expiresAt: undefined }, { orders }).paymentMessage, "Payment received. Membership activation is in progress.");
  assert.equal(project({ ...active, requiresActivationApproval: true }, { orders }).paymentMessage, "Payment received. Contact support to activate your existing membership application.");
  assert.equal(project({ ...active, verification: "pending" }, { orders }).paymentMessage, "Payment received. Admin approval is pending.");
  for (const membership of ["suspended", "cancelled"]) assert.equal(project({ ...active, membership }, { orders }).paymentMessage, "Payment received. Contact support about your membership status.");
});
