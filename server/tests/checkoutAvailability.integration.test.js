import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { LOCAL_SANDBOX_URI } from "../services/localSandboxEnvironment.js";

test("membership checkout reports gateway readiness separately from Admin payment permission", async t => {
  assert.equal(process.env.SELLO_TEST_URI, LOCAL_SANDBOX_URI);
  Object.assign(process.env, { MONGO_URI: LOCAL_SANDBOX_URI, NODE_ENV: "development", SELLO_FEATURED_SANDBOX: "true",
    JWT_SECRET: randomBytes(32).toString("hex"), SAFEPAY_SANDBOX_ENABLED: "false", ENABLE_EMAIL_NOTIFICATIONS: "false" });
  const client = new mongoose.mongo.MongoClient(LOCAL_SANDBOX_URI);
  await client.connect(); const db = client.db(); assert.equal(db.databaseName, "sello_test");
  const hello = await db.command({ hello: 1 }); assert.equal(hello.setName, "partner-qa"); assert.equal(hello.isWritablePrimary, true);
  mongoose.connection.setClient(client);
  const marker = `sello_checkout_${randomBytes(6).toString("hex")}`, dealer = new mongoose.Types.ObjectId(), admin = new mongoose.Types.ObjectId();
  let server;
  t.after(async () => {
    if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
    for (const collection of ["users", "businessmemberships"]) await db.collection(collection).deleteMany({ _testRunPrefix: marker });
    await mongoose.disconnect();
  });
  await db.collection("users").insertMany([{ _id: dealer, role: "dealer", status: "active", email: `${marker}@example.test`, name: marker, _testRunPrefix: marker },
    { _id: admin, role: "admin", adminRole: "Owner", status: "active", email: `${marker}.admin@example.test`, name: marker, _testRunPrefix: marker }]);
  await db.collection("businessmemberships").insertOne({ owner: dealer, kind: "dealer", name: marker, verification: "pending", membership: "enabled", _testRunPrefix: marker });
  const { app } = await import("../app.js"); server = app.listen(0, "127.0.0.1"); await once(server, "listening");
  const request = (path, user = dealer, method = "GET") => fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
    method, headers: { Authorization: `Bearer ${jwt.sign({ id: String(user), type: "access" }, process.env.JWT_SECRET)}` },
  });
  await t.test("unconfigured gateway is visible before payment, not hidden behind a working Admin toggle", async () => {
    const response = await request("/business-membership/me"); assert.equal(response.status, 200);
    const { data } = await response.json(); assert.equal(typeof data.checkoutEnabled, "boolean"); assert.equal(data.checkoutAvailable, false);
    const overview = await request("/admin/business-membership", admin); assert.equal(overview.status, 200); assert.equal((await overview.json()).data.checkoutAvailable, false);
    assert.equal((await request("/business-membership/checkout", dealer, "POST")).status, 503);
    assert.equal(await db.collection("paymentorders").countDocuments({ buyer: dealer }), 0);
  });
  await t.test("configured sandbox becomes available without changing the Admin toggle or granting a term", async () => {
    Object.assign(process.env, { SAFEPAY_SANDBOX_ENABLED: "true", SAFEPAY_SANDBOX_SECRET_KEY: "fixture-only",
      SAFEPAY_SANDBOX_PUBLIC_KEY: "fixture-only", SAFEPAY_SANDBOX_WEBHOOK_SECRET: "fixture-only", SAFEPAY_SANDBOX_INTENT: "CYBERSOURCE",
      SAFEPAY_SANDBOX_RETURN_URL: "http://localhost:5173/profile" });
    const { data } = await (await request("/business-membership/me")).json(); assert.equal(data.checkoutAvailable, true);
    assert.equal(data.business.badge, false); assert.equal(data.eligibility.auctions, false); assert.equal(data.eligibility.inspections, false);
    delete process.env.SAFEPAY_SANDBOX_WEBHOOK_SECRET;
    assert.equal((await (await request("/business-membership/me")).json()).data.checkoutAvailable, false);
  });
});
