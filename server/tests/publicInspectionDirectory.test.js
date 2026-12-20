import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";

test("public inspection directory and slots agree for real, seed, inactive and ineligible providers", { timeout: 60000 }, async t => {
  const uri = "mongodb://127.0.0.1:27151/sello_test?directConnection=true&replicaSet=partner-qa";
  Object.assign(process.env, { NODE_ENV: "development", SELLO_FEATURED_SANDBOX: "true", MONGO_URI: uri,
    ENABLE_EMAIL_NOTIFICATIONS: "false", SAFEPAY_SANDBOX_ENABLED: "false", SAFEPAY_LIVE_ENABLED: "false",
    JWT_SECRET: randomBytes(32).toString("hex") });
  const client = new mongoose.mongo.MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  await client.connect(); const db = client.db(); assert.equal(db.databaseName, "sello_test");
  assert.equal((await db.command({ hello: 1 })).setName, "partner-qa"); mongoose.connection.setClient(client);
  const prefix = randomBytes(6).toString("hex"), owned = { users: [], businessmemberships: [], inspectionproviders: [] };
  let next = 0, server;
  const id = () => new mongoose.Types.ObjectId(prefix + (++next).toString(16).padStart(12, "0"));
  const insert = async (collection, doc) => { owned[collection].push(doc._id); await db.collection(collection).insertOne({ ...doc, _mergeQaPrefix: prefix }); };
  t.after(async () => {
    if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
    for (const [name, ids] of Object.entries(owned)) await db.collection(name).deleteMany({ _mergeQaPrefix: prefix, _id: { $in: ids } });
    await mongoose.disconnect();
  });
  const owner = id(), membership = id(), provider = id(), service = id(); const now = Date.now();
  await insert("users", { _id: owner, name: "Inspection partner", email: `partner.${prefix}@sello.pk`, role: "dealer", status: "active", dealerInfo: { verified: true } });
  await insert("businessmemberships", { _id: membership, owner, kind: "dealer", name: "Inspection business", verification: "approved", membership: "enabled", startsAt: new Date(now - 86400000), expiresAt: new Date(now + 86400000) });
  const base = { _id: provider, owner, kind: "dealer", status: "approved", name: "Vehicle inspection centre", city: "Okara", address: "Main road, Okara",
    hours: Array.from({ length: 7 }, (_, weekday) => ({ weekday, opens: 540, closes: 1080 })),
    services: [{ _id: service, name: "Vehicle inspection", pricePaisas: 100000, active: true, durationMinutes: 30, modes: ["onsite"] }] };
  await insert("inspectionproviders", base);
  const { app } = await import("../app.js"); server = app.listen(0, "127.0.0.1"); await once(server, "listening");
  const origin = `http://127.0.0.1:${server.address().port}/api/inspection-marketplace`;
  const check = async (allowed, providerId = provider) => {
    const response = await fetch(`${origin}/providers`); assert.equal(response.status, 200);
    const rows = (await response.json()).data;
    assert.equal(rows.some(row => row.id === String(providerId)), allowed);
    const slots = await fetch(`${origin}/providers/${providerId}/slots?service=${service}`);
    assert.equal(slots.status, allowed ? 200 : 404);
  };
  await check(true);
  const labelled = id(); await insert("inspectionproviders", { ...base, _id: labelled, name: "[Local] test demo inspection centre" }); await check(true, labelled);
  for (const fields of [{ _localSeedSource: "fixture" }, { _qaRunPrefix: prefix }, { status: "suspended" }, { isActive: false }]) {
    const _id = id(); await insert("inspectionproviders", { ...base, ...fields, _id }); await check(false, _id);
  }
  await db.collection("users").updateOne({ _id: owner }, { $set: { status: "suspended" } }); await check(false);
  await db.collection("users").updateOne({ _id: owner }, { $set: { status: "active" } });
  await db.collection("businessmemberships").updateOne({ _id: membership }, { $set: { membership: "suspended" } }); await check(false);
  await db.collection("businessmemberships").updateOne({ _id: membership }, { $set: { membership: "enabled", verification: "pending" } }); await check(false);
  await db.collection("businessmemberships").updateOne({ _id: membership }, { $set: { verification: "approved", expiresAt: new Date(now - 1) } }); await check(false);
  await db.collection("businessmemberships").updateOne({ _id: membership }, { $set: { expiresAt: new Date(now + 86400000) } }); await check(true);
  await db.collection("users").updateOne({ _id: owner }, { $set: { _localSeedSource: "fixture" } }); await check(false);
});
