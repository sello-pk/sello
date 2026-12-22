import assert from "node:assert/strict";
import test from "node:test";
import { businessVerificationTransitions, canReceiveComplimentaryDealerMembership, hasActiveBusinessMembership } from "../services/businessMembershipRules.js";

const now = new Date("2026-12-04T12:00:00Z");
const active = {
  verification: "approved", membership: "enabled",
  startsAt: new Date("2026-11-04T12:00:00Z"), expiresAt: new Date("2026-12-05T12:00:00Z"),
};

test("Verified Business requires approval and a current enabled term", () => {
  assert.equal(hasActiveBusinessMembership(active, now), true);
  for (const verification of ["pending", "rejected", "suspended", "revoked"]) {
    assert.equal(hasActiveBusinessMembership({ ...active, verification }, now), false);
  }
  for (const membership of ["suspended", "cancelled"]) {
    assert.equal(hasActiveBusinessMembership({ ...active, membership }, now), false);
  }
  assert.equal(hasActiveBusinessMembership({ ...active, expiresAt: now, graceUntil: active.expiresAt }, now), false);
  assert.equal(hasActiveBusinessMembership({ ...active, startsAt: undefined }, now), false);
  assert.equal(hasActiveBusinessMembership({ ...active, startsAt: active.expiresAt }, now), false);
});

test("a rejected or revoked business must return to review before approval", () => {
  assert.deepEqual(businessVerificationTransitions.rejected, ["pending"]);
  assert.deepEqual(businessVerificationTransitions.revoked, ["pending"]);
});

test("complimentary eligibility uses only the configured verified dealer email", (t) => {
  const original = { FREE_MEMBERSHIP_EMAIL: process.env.FREE_MEMBERSHIP_EMAIL,
    COMPLIMENTARY_DEALER_EMAIL: process.env.COMPLIMENTARY_DEALER_EMAIL };
  t.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  process.env.FREE_MEMBERSHIP_EMAIL = " Authorized@example.test ";
  process.env.COMPLIMENTARY_DEALER_EMAIL = "legacy@example.test";
  const account = { email: "authorized@example.test", role: "dealer", status: "active", isEmailVerified: true };
  assert.equal(canReceiveComplimentaryDealerMembership(account), true);
  assert.equal(canReceiveComplimentaryDealerMembership({ ...account, isEmailVerified: false }), false);
  assert.equal(canReceiveComplimentaryDealerMembership({ ...account, email: "legacy@example.test" }), false);
  process.env.FREE_MEMBERSHIP_EMAIL = "";
  assert.equal(canReceiveComplimentaryDealerMembership(account), false);
  delete process.env.FREE_MEMBERSHIP_EMAIL;
  assert.equal(canReceiveComplimentaryDealerMembership({ ...account, email: "legacy@example.test" }), true);
});
