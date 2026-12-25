import assert from "node:assert/strict";
import test from "node:test";
import { hasCurrentAuctionMembership, isEligibleAuctionMember, passesAuctionMembershipGate } from "../services/auctionMembership.js";
import { recomputeAuctionMembershipAfterAdjustment } from "../services/auctionMembershipPolicy.js";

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

const orderTerm = (id, startsAt, expiresAt, status = "paid", adjustment = undefined) => ({
  _id: id,
  status,
  adjustment,
  fulfillment: { status: "active", activatedAt: startsAt, expiresAt },
});

test("refunding a single fulfilled auction term suspends access and clears its dates", () => {
  const now = new Date("2026-12-24T00:00:00Z");
  const result = recomputeAuctionMembershipAfterAdjustment({}, [
    orderTerm("one", new Date(+now - 1000), new Date(+now + 1000), "refunded", { state: "refunded" }),
  ], now);
  assert.deepEqual(result, { status: "suspended", startsAt: null, expiresAt: null });
});

test("refunding one overlapping term preserves the other paid term and latest end", () => {
  const now = new Date("2026-12-24T00:00:00Z");
  const result = recomputeAuctionMembershipAfterAdjustment({}, [
    orderTerm("refunded", new Date(+now - 10_000), new Date(+now + 20_000), "refunded", { state: "refunded" }),
    orderTerm("remaining", new Date(+now - 5_000), new Date(+now + 50_000)),
  ], now);
  assert.equal(result.status, "approved");
  assert.equal(result.expiresAt.getTime(), +now + 50_000);
});

test("refund of an earlier sequential term keeps a later term when it currently covers access", () => {
  const now = new Date("2026-12-24T00:00:00Z");
  const result = recomputeAuctionMembershipAfterAdjustment({}, [
    orderTerm("earlier", new Date(+now - 30_000), new Date(+now - 10_000), "refunded", { state: "refunded" }),
    orderTerm("current", new Date(+now - 5_000), new Date(+now + 60_000)),
  ], now);
  assert.equal(result.status, "approved");
  assert.equal(result.startsAt.getTime(), +now - 5_000);
  assert.equal(result.expiresAt.getTime(), +now + 60_000);
});

test("disputed terms are excluded and repeated adjustment projections remain stable", () => {
  const now = new Date("2026-12-24T00:00:00Z");
  const orders = [
    orderTerm("disputed", new Date(+now - 10_000), new Date(+now + 20_000), "disputed", { state: "disputed" }),
    orderTerm("remaining", new Date(+now - 5_000), new Date(+now + 40_000)),
  ];
  const first = recomputeAuctionMembershipAfterAdjustment({}, orders, now);
  const second = recomputeAuctionMembershipAfterAdjustment(first, orders, now);
  assert.equal(first.status, "approved");
  assert.deepEqual(second, first);
});
