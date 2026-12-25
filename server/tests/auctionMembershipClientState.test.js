import test from "node:test";
import assert from "node:assert/strict";
import { getAuctionMembershipState } from "../../client/src/utils/auctionMembershipState.js";

test("future approved auction term is upcoming, not active", () => {
  const now = Date.parse("2026-12-24T00:00:00Z");
  const result = getAuctionMembershipState({ eligible: true, member: {
    status: "approved",
    startsAt: new Date(now + 86_400_000).toISOString(),
    expiresAt: new Date(now + 10 * 86_400_000).toISOString(),
  } }, now);
  assert.equal(result.state, "upcoming");
  assert.equal(result.startsAt, now + 86_400_000);
});

test("client membership state matches server start, expiry, eligibility and approval bounds", () => {
  const now = Date.parse("2026-12-24T00:00:00Z");
  const current = { status: "approved", startsAt: new Date(now).toISOString(), expiresAt: new Date(now + 1000).toISOString() };
  assert.equal(getAuctionMembershipState({ eligible: true, member: current }, now).state, "active");
  assert.equal(getAuctionMembershipState({ eligible: false, member: current }, now).state, "inactive");
  assert.equal(getAuctionMembershipState({ eligible: true, member: { ...current, status: "suspended" } }, now).state, "inactive");
  assert.equal(getAuctionMembershipState({ eligible: true, member: { ...current, expiresAt: now } }, now).state, "inactive");
});
