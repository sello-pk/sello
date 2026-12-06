import assert from "node:assert/strict";
import test from "node:test";
import { hasCurrentAuctionMembership, isEligibleAuctionMember, passesAuctionMembershipGate } from "../services/auctionMembership.js";

test("auction membership requires an approved term that has started and has not expired", () => {
  const now = new Date("2026-12-04T00:00:00Z");
  const term = { status: "approved", startsAt: new Date(+now - 1), expiresAt: new Date(+now + 1) };
  assert.equal(hasCurrentAuctionMembership(term, now), true);
  assert.equal(hasCurrentAuctionMembership({ ...term, expiresAt: now }, now), false);
  assert.equal(hasCurrentAuctionMembership({ ...term, status: "suspended" }, now), false);
  assert.equal(hasCurrentAuctionMembership({ ...term, startsAt: undefined }, now), false);
});

test("the auction gate preserves access when disabled and rejects unapproved or private buyers when enabled", async () => {
  const dealer = { role: "dealer", status: "active", dealerInfo: { verified: true }, auctionCapabilities: { auctionDealer: { status: "approved" } } };
  assert.equal(isEligibleAuctionMember(dealer), true);
  assert.equal(isEligibleAuctionMember({ ...dealer, status: "inactive" }), false);
  assert.equal(await passesAuctionMembershipGate({ role: "individual" }, false), true);
  assert.equal(await passesAuctionMembershipGate({ role: "individual" }, true), false);
  assert.equal(await passesAuctionMembershipGate({ ...dealer, auctionCapabilities: {} }, true), false);
});
