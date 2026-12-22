import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { createPublicStatsCache, publicStatsMatches } from "../services/publicSiteStats.js";

test("public stats cache retains zero, expires at 60 seconds and coalesces concurrent reads", async () => {
  let clock = 0, reads = 0;
  const read = createPublicStatsCache(async () => ({ registeredUsers: reads++ }), { now: () => clock });
  assert.deepEqual(await Promise.all(Array.from({ length: 5 }, () => read())), Array(5).fill({ registeredUsers: 0 }));
  assert.equal(reads, 1);
  clock = 59999; assert.equal((await read()).registeredUsers, 0); assert.equal(reads, 1);
  clock = 60000; assert.equal((await read()).registeredUsers, 1); assert.equal(reads, 2);
});

test("public stats rejects expired failures rather than presenting fake or stale counts", async () => {
  let clock = 0, fail = false;
  const read = createPublicStatsCache(async () => {
    if (fail) throw new Error("Lookup unavailable");
    return { activeListings: 3 };
  }, { now: () => clock });
  await read(); clock = 60000; fail = true; await assert.rejects(read(), /Lookup unavailable/);
  fail = false; assert.equal((await read()).activeListings, 3);
});

test("public count definitions match MongoDB status, approval, expiry and seed exclusions", async t => {
  const uri = process.env.SELLO_TEST_URI || "mongodb://127.0.0.1:27151/sello_test?directConnection=true&replicaSet=partner-qa";
  const parsed = new URL(uri);
  assert.equal(parsed.protocol, "mongodb:"); assert.ok(["localhost", "127.0.0.1"].includes(parsed.hostname));
  assert.equal(parsed.port, "27151"); assert.equal(parsed.pathname, "/sello_test");
  const client = new mongoose.mongo.MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  const ids = [], prefix = randomBytes(6).toString("hex");
  await client.connect();
  const db = client.db(); assert.equal(db.databaseName, "sello_test");
  assert.equal((await db.command({ hello: 1 })).setName, "partner-qa");
  const records = db.collection("public_stats_definition_fixtures");
  t.after(async () => { await records.deleteMany({ _mergeQaPrefix: prefix, _id: { $in: ids } }); await client.close(); });
  const now = new Date(), matches = publicStatsMatches(now);
  const account = { name: "Marketplace buyer", email: "member@live.sello.pk", role: "individual", status: "active" };
  const listing = { title: "Toyota Corolla", status: "active", isApproved: true };
  const cases = [
    ["active account", "registeredUsers", account, true],
    ["admin", "registeredUsers", { ...account, role: "admin" }, false],
    ["inactive", "registeredUsers", { ...account, status: "inactive" }, false],
    ["banned", "registeredUsers", { ...account, status: "suspended" }, false],
    ["deleted", "registeredUsers", { ...account, deletedAt: now }, false],
    ["seed account", "registeredUsers", { ...account, _localSeedSource: "fixture" }, false],
    ["integration account", "registeredUsers", { ...account, _qaRunPrefix: prefix }, false],
    ["test address", "registeredUsers", { ...account, email: "pending-dealer@example.test" }, true],
    ["unverified dealer", "verifiedDealers", { ...account, role: "dealer" }, false],
    ["approved dealer", "verifiedDealers", { ...account, role: "dealer", dealerInfo: { verified: true } }, true],
    ["published", "activeListings", listing, true],
    ["legacy published", "activeListings", { title: "Honda Civic", status: "active" }, true],
    ["unapproved", "activeListings", { ...listing, isApproved: false }, false],
    ["sold flag", "activeListings", { ...listing, isSold: true }, false],
    ["past expiry", "activeListings", { ...listing, expiryDate: new Date(+now - 1) }, false],
    ["future expiry", "activeListings", { ...listing, expiryDate: new Date(+now + 60000) }, true],
    ["expired", "activeListings", { ...listing, status: "expired" }, false],
    ["deleted listing", "activeListings", { ...listing, status: "deleted" }, false],
    ["local label", "activeListings", { ...listing, title: "[Local] test demo Toyota Corolla" }, true],
    ["integration label", "activeListings", { ...listing, title: "Integration Corolla" }, true],
    ["seed field", "activeListings", { ...listing, _localSeedSource: "seed" }, false],
    ["sold status", "carsSold", { ...listing, status: "sold" }, true],
    ["legacy sold flag", "carsSold", { ...listing, isSold: true }, true],
    ["auto-deleted sold", "carsSold", { ...listing, isSold: true, isAutoDeleted: true }, false],
    ["deleted sold", "carsSold", { ...listing, isSold: true, status: "deleted" }, false],
    ["active review", "reviews", { name: "Buyer", text: "Helpful service", isActive: true }, true],
    ["inactive review", "reviews", { name: "Buyer", isActive: false }, false],
  ];
  for (const [label, metric, document, expected] of cases) {
    const _id = new mongoose.Types.ObjectId(prefix + ids.length.toString(16).padStart(12, "0")); ids.push(_id);
    await records.insertOne({ ...document, _id, _mergeQaPrefix: prefix });
    assert.equal(await records.countDocuments({ $and: [{ _id }, matches[metric]] }), expected ? 1 : 0, label);
  }
});
