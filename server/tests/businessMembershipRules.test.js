import assert from "node:assert/strict";
import test from "node:test";
import { businessVerificationTransitions, hasActiveBusinessMembership } from "../services/businessMembershipRules.js";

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
