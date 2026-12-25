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

test("auction eligibility requires an active, verified dealer with approved bidder access", () => {
  const eligible = { role: "dealer", status: "active", dealerInfo: { verified: true }, auctionCapabilities: { auctionBidder: { status: "approved" } } };
  assert.equal(isEligibleAuctionMember(eligible), true);
  assert.equal(isEligibleAuctionMember({ ...eligible, role: "individual" }), false);
  assert.equal(isEligibleAuctionMember({ ...eligible, dealerInfo: { verified: false } }), false);
  assert.equal(isEligibleAuctionMember({ ...eligible, auctionCapabilities: { auctionBidder: { status: "pending" } } }), false);
  assert.equal(isEligibleAuctionMember({ ...eligible, status: "suspended" }), false);
});

test("auction term state excludes future start dates as well as expired and suspended terms", () => {
  const now = new Date("2026-12-24T00:00:00Z");
  const base = { status: "approved", startsAt: new Date(+now - 1000), expiresAt: new Date(+now + 1000) };
  assert.equal(hasCurrentAuctionMembership(base, now), true);
  assert.equal(hasCurrentAuctionMembership({ ...base, startsAt: new Date(+now + 1000) }, now), false);
});
