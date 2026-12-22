import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { auctionDisplay, formatAuctionDate, auctionEventWindow } from "../../client/src/utils/auctionDisplay.js";
import { publicAuctionMatch } from "../services/publicAuctionView.js";

test("auction display never presents expired live flags or past start dates as upcoming", () => {
  const now = Date.parse("2026-12-15T12:00:00Z");
  const live = { status: "live", startTime: "2026-12-15T11:00:00Z", endTime: "2026-12-15T13:00:00Z" };
  assert.equal(auctionDisplay(live, now).state, "live");
  assert.equal(auctionDisplay(live, Date.parse(live.endTime)).state, "ended");
  assert.equal(auctionDisplay({ ...live, status: "scheduled", startTime: "2026-12-16T11:00:00Z", endTime: "2026-12-16T12:00:00Z" }, now).state, "upcoming");
  assert.equal(auctionDisplay({ ...live, status: "scheduled" }, now).state, "unknown");
  assert.equal(auctionDisplay({ ...live, status: "completed" }, now).state, "ended");
  assert.equal(auctionDisplay({ ...live, status: "cancelled" }, now).state, "cancelled");
  assert.equal(auctionDisplay({ ...live, status: "draft" }, now).state, "hidden");
  assert.equal(auctionDisplay({ status: "live" }, now).date, null);
  assert.equal(auctionDisplay(null, now).date, null);
  assert.deepEqual(auctionEventWindow(live, now), { startDate: "2026-12-15T11:00:00.000Z", endDate: "2026-12-15T13:00:00.000Z" });
  assert.equal(auctionEventWindow(live, Date.parse(live.endTime)), null);
  assert.equal(auctionEventWindow({ status: "live", endTime: live.endTime }, now), null);
  assert.equal(auctionEventWindow(null, now), null);
});

test("auction timestamps always use Asia/Karachi even across UTC year boundaries", () => {
  const formatted = formatAuctionDate("2026-12-31T19:30:00Z");
  assert.match(formatted, /2027/); assert.match(formatted, /Jan/); assert.match(formatted, /PKT$/);
  assert.equal(formatAuctionDate(undefined), ""); assert.equal(formatAuctionDate("bad date"), "");
});

test("public auction read filters classify real future/live/past events without modifying documents", async t => {
  const uri = "mongodb://127.0.0.1:27151/sello_test?directConnection=true&replicaSet=partner-qa";
  const client = new mongoose.mongo.MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  await client.connect(); const db = client.db(); assert.equal(db.databaseName, "sello_test");
  const collection = db.collection("public_auction_display_fixtures"), ids = [], prefix = randomBytes(6).toString("hex");
  t.after(async () => { await collection.deleteMany({ _mergeQaPrefix: prefix, _id: { $in: ids } }); await client.close(); });
  const now = new Date();
  const base = { title: "Vehicle auction", status: "live", isActive: true,
    startTime: new Date(+now - 60000), endTime: new Date(+now + 60000) };
  const cases = [
    [base, true, false, false],
    [{ ...base, endTime: new Date(+now - 1) }, false, false, true],
    [{ ...base, startTime: new Date(+now + 30000) }, false, true, false],
    [{ ...base, status: "scheduled", startTime: new Date(+now + 30000) }, false, true, false],
    [{ ...base, status: "completed" }, false, false, true],
    [{ ...base, status: "cancelled" }, false, false, true],
    [{ ...base, status: "draft" }, false, false, false],
    [{ ...base, isActive: false }, false, false, false],
    [{ ...base, _localSeedSource: "fixture" }, false, false, false],
    [{ ...base, _qaRunPrefix: prefix }, false, false, false],
    [{ ...base, title: "[Local] test demo Vehicle auction" }, true, false, false],
  ];
  for (const [record, live, upcoming, past] of cases) {
    const _id = new mongoose.Types.ObjectId(prefix + ids.length.toString(16).padStart(12, "0")); ids.push(_id);
    await collection.insertOne({ ...record, _id, _mergeQaPrefix: prefix });
    for (const [view, expected] of [["live", live], ["scheduled", upcoming], ["completed", past]]) {
      assert.equal(await collection.countDocuments({ $and: [{ _id }, publicAuctionMatch(view, now)] }), expected ? 1 : 0);
    }
    assert.equal((await collection.findOne({ _id })).status, record.status);
  }
});
