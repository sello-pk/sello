import test from "node:test";
import assert from "node:assert/strict";
import { getDealerManagementSummary, DEALER_MANAGEMENT_SUMMARY_STATES } from "../services/dealerManagementSummary.js";
import { addPlanMemberCounts } from "../services/businessMembershipPlanSummary.js";

test("summary exposes the documented verification, membership, and payment states", () => {
  for (const state of DEALER_MANAGEMENT_SUMMARY_STATES.verification) {
    assert.equal(getDealerManagementSummary({ verification: state }).verification.state, state);
  }
  for (const state of DEALER_MANAGEMENT_SUMMARY_STATES.membership) {
    assert.equal(getDealerManagementSummary({ membership: state }).membership.state, state);
  }
  for (const state of DEALER_MANAGEMENT_SUMMARY_STATES.payment) {
    assert.equal(getDealerManagementSummary({ payment: state }).payment.state, state);
  }
});

test("next-step priority reflects account hold, verification, payment, activation, membership, and access", () => {
  assert.match(getDealerManagementSummary({ accountStatus: "suspended" }).nextStep, /Reactivate/);
  assert.match(getDealerManagementSummary({ verification: "pending" }).nextStep, /Review the submitted/);
  assert.match(getDealerManagementSummary({ verification: "pending", access: { requestedDocuments: true } }).nextStep, /requested documents/);
  assert.match(getDealerManagementSummary({ verification: "not_started" }).nextStep, /submit its verification/);
  assert.match(getDealerManagementSummary({ verification: "rejected" }).nextStep, /correct its application/);
  assert.match(getDealerManagementSummary({ verification: "revoked" }).nextStep, /verification hold/);
  assert.match(getDealerManagementSummary({ verification: "approved", payment: "awaiting_payment" }).nextStep, /Payments/);
  assert.match(getDealerManagementSummary({ verification: "approved", payment: "failed" }).nextStep, /Resolve the payment issue/);
  assert.match(getDealerManagementSummary({ verification: "approved", payment: "paid", requiresActivationApproval: true }).nextStep, /documents are approved/);
  assert.match(getDealerManagementSummary({ verification: "approved", membership: "none" }).nextStep, /buy the membership/);
  assert.match(getDealerManagementSummary({ verification: "approved", membership: "expired" }).nextStep, /renew/);
  assert.match(getDealerManagementSummary({ verification: "approved", membership: "cancelled" }).nextStep, /Review the membership state/);
  assert.match(getDealerManagementSummary({ verification: "approved", membership: "active", access: { auctionsBlocked: true } }).nextStep, /feature access override/);
  assert.match(getDealerManagementSummary({ verification: "approved", membership: "active", access: { inspections: true } }).nextStep, /service eligibility and access/);
  assert.match(getDealerManagementSummary({ verification: "approved", membership: "active", access: { auctions: true, inspections: true } }).nextStep, /No action needed/);
});

test("garage summaries never imply auction access", () => {
  const summary = getDealerManagementSummary({ kind: "garage", verification: "approved", membership: "active", access: { inspections: true } });
  assert.equal(summary.access.label, "Inspection access");
  const noGarageInspection = getDealerManagementSummary({ kind: "garage", access: { auctions: true } });
  assert.equal(noGarageInspection.access.state, "unavailable");
});

test("access chip covers each account and service access state", () => {
  assert.equal(getDealerManagementSummary({ accountStatus: "inactive" }).access.state, "account_inactive");
  assert.equal(getDealerManagementSummary({ accountStatus: "suspended" }).access.state, "account_suspended");
  assert.equal(getDealerManagementSummary({ access: { inspectionsBlocked: true } }).access.state, "restricted");
  assert.equal(getDealerManagementSummary({ kind: "garage", access: { inspections: true } }).access.state, "inspection_only");
  assert.equal(getDealerManagementSummary({ access: { auctions: true } }).access.state, "partial");
  assert.equal(getDealerManagementSummary({ access: {} }).access.state, "unavailable");
  assert.equal(getDealerManagementSummary({ access: { auctions: true, inspections: true } }).access.state, "available");
});

test("plan summaries include configured grants and the read-only membership count", () => {
  const plans = addPlanMemberCounts([
    { _id: "starter-id", name: "Starter", benefits: ["Inspection access"] },
    { name: "Plus", benefits: ["Auction access"] },
  ], [{ _id: "starter-id", memberCount: 7 }]);
  assert.equal(plans[0].memberCount, 7);
  assert.deepEqual(plans[0].benefits, ["Inspection access"]);
  assert.equal(plans[1].memberCount, 0);
});
