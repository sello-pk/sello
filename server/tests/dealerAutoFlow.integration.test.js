import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";

test("dealer automatic-flow client reproduction on guarded sello_test", { timeout: 180000 }, async t => {
  const uri = process.env.SELLO_TEST_URI;
  assert.ok(uri, "Explicit SELLO_TEST_URI is required.");
  const target = new URL(uri);
  assert.equal(target.protocol, "mongodb:"); assert.equal(target.hostname, "127.0.0.1");
  assert.equal(target.port, "27151"); assert.equal(target.pathname, "/sello_test");
  const client = new mongoose.mongo.MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  await client.connect(); const db = client.db(); assert.equal(db.databaseName, "sello_test");
  const hello = await db.command({ hello: 1 }); assert.equal(hello.setName, "partner-qa"); assert.equal(hello.isWritablePrimary, true);
  mongoose.connection.setClient(client);
  Object.assign(process.env, { MONGO_URI: uri, NODE_ENV: "development", SELLO_FEATURED_SANDBOX: "true",
    ENABLE_EMAIL_NOTIFICATIONS: "false", SAFEPAY_LIVE_ENABLED: "false", SAFEPAY_SANDBOX_ENABLED: "false",
    JWT_SECRET: randomBytes(32).toString("hex"), DEBUG_AUTH: "false" });
  const prefix = randomBytes(6).toString("hex"), marker = `sello_auto_${prefix}`, owned = new Map();
  let sequence = 0, http;
  const rows = [];
  const evidence = join(tmpdir(), `sello-auto-flow-${prefix}`); await mkdir(evidence, { recursive: true });
  const id = () => new mongoose.Types.ObjectId(prefix + (++sequence).toString(16).padStart(12, "0"));
  const insert = async (name, record) => {
    const _id = record._id || id(); if (!owned.has(name)) owned.set(name, []); owned.get(name).push(_id);
    await db.collection(name).insertOne({ ...record, _id, _qaRunPrefix: marker }); return { ...record, _id, id: String(_id) };
  };
  t.after(async () => {
    if (http) { http.closeAllConnections(); await new Promise(resolve => http.close(resolve)); }
    for (const name of ["notifications", "auditlogs", "businessmemberships", "inspectionproviders"]) {
      if (owned.get("users")?.length) {
        const query = name === "notifications" ? { $or: [{ recipient: { $in: owned.get("users") } },
          { "metadata.businessOwner": { $in: owned.get("users").map(String) } }] } :
          name === "auditlogs" ? { actor: { $in: owned.get("users") } } : { owner: { $in: owned.get("users") } };
        const records = await db.collection(name).find(query, { projection: { _id: 1 } }).toArray();
        if (records.length) await db.collection(name).deleteMany({ _id: { $in: records.map(x => x._id) } });
      }
      await db.collection(name).deleteMany({ _qaRunPrefix: marker });
    }
    for (const [name, ids] of [...owned].reverse()) await db.collection(name).deleteMany({ _id: { $in: ids }, _qaRunPrefix: marker });
    await writeFile(join(evidence, "state-sync.json"), JSON.stringify({ marker, rows }, null, 2));
    await mongoose.disconnect();
  });
  const users = {};
  for (const key of ["admin", "newDealer", "legacy", "googleDealer", "applicant", "eligible"]) {
    users[key] = await insert("users", { name: `Flow ${key}`, email: `${marker}.${key}@example.test`,
      role: key === "admin" ? "admin" : "dealer", status: "active", isEmailVerified: true,
      ...(key === "legacy" && { auctionCapabilities: { auctionBidder: { status: "approved" } }, dealerInfo: { verified: true } }) });
  }
  const now = Date.now();
  await insert("businessmemberships", { owner: users.eligible._id, kind: "dealer", name: "Eligible inspection business",
    verification: "approved", membership: "enabled", requiresActivationApproval: false,
    startsAt: new Date(now - 86400000), expiresAt: new Date(now + 86400000),
    profile: { city: "Kasur", address: "Local QA workshop", contact: ["+92", "300", "0000000"].join("") } });
  const { app } = await import("../app.js"); http = app.listen(0, "127.0.0.1"); await once(http, "listening");
  const api = `http://127.0.0.1:${http.address().port}/api`;
  const request = (path, user, method = "GET", data) => fetch(api + path, { method,
    headers: { ...(user && { Authorization: `Bearer ${jwt.sign({ id: user.id, type: "access" }, process.env.JWT_SECRET)}` }),
      ...(data && { "Content-Type": "application/json" }), "User-Agent": marker }, body: data ? JSON.stringify(data) : undefined });
  const read = async (path, user) => { const response = await request(path, user); assert.equal(response.status, 200); return (await response.json()).data; };
  for (const key of ["newDealer", "legacy", "googleDealer", "applicant", "eligible"]) {
    const account = users[key]; const access = await read("/users/auction-access/status", account);
    const membership = await read("/business-membership/me", account);
    rows.push({ shape: key, registration: "active dealer", verificationRequest: membership.business?.verification || "not_started",
      term: membership.business?.expiresAt || null, eligibility: access.dealerFeatureEligibility,
      providerExists: Boolean(await db.collection("inspectionproviders").findOne({ owner: account._id })) });
  }
  await t.test("active Dealer with no request remains a dealer and receives separate onboarding states", async () => {
    const state = await read("/business-membership/me", users.newDealer);
    assert.equal(state.onboarding?.verification, "not_started");
    assert.equal(state.onboarding?.membership, "none");
  });
  await t.test("legacy explicit auction access is preserved without granting a free business term", async () => {
    const state = await read("/users/auction-access/status", users.legacy);
    assert.equal(state.dealerFeatureEligibility.auctions, true);
    assert.equal((await read("/business-membership/me", users.legacy)).business, null);
  });
  for (const key of ["applicant", "googleDealer"]) await t.test(`${key} application appears in default Admin queue, with count and notification`, async applicationTest => {
    const response = await request("/business-membership/application", users[key], "POST", { kind: "dealer", name: `Flow ${key} business` });
    assert.equal(response.status, 200);
    const queue = await read("/admin/business-membership", users.admin);
    assert.ok(queue.records.some(x => String(x.owner?._id) === users[key].id));
    rows.push({ shape: key, submittedApplicationInDefaultQueue: true, pendingCount: queue.pendingCount ?? null,
      adminNotification: Boolean(await db.collection("notifications").findOne({ targetRole: "admin", "metadata.businessOwner": users[key].id })) });
    await applicationTest.test(`${key}: pending badge count`, () => assert.ok(queue.pendingCount >= 1));
    await applicationTest.test(`${key}: Admin application notification`, async () => {
      assert.ok(await db.collection("notifications").findOne({ targetRole: "admin", "metadata.businessOwner": users[key].id }));
    });
  });
  await t.test("eligible approved dealer is provisioned once and appears in Admin inspections without a pasted ID", async () => {
    await Promise.all(Array.from({ length: 5 }, () => read("/business-membership/me", users.eligible)));
    const providers = await db.collection("inspectionproviders").find({ owner: users.eligible._id }).toArray();
    assert.equal(providers.length, 1);
    assert.equal(providers[0].setupComplete, false);
    const inbox = await read("/admin/inspection-marketplace", users.admin);
    assert.ok(inbox.providers.some(x => String(x.owner) === users.eligible.id));
  });
  if (process.env.SELLO_AUTO_BROWSER === "true") await t.test("real dealer dashboard states at desktop and mobile", { timeout: 240000 }, async browserTest => {
    const { preview } = await import("../../client/node_modules/vite/dist/node/index.js");
    const { chromium } = await import("playwright");
    const { fileURLToPath } = await import("node:url");
    const root = fileURLToPath(new URL("../../client/", import.meta.url));
    const previous = process.cwd(); process.chdir(root);
    const vite = await preview({ root, mode: "sandbox", preview: { host: "127.0.0.1", port: 5251,
      strictPort: false, proxy: { "/api": { target: new URL(api).origin } } } });
    const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
    const browser = await chromium.launch({ channel: "chrome" });
    browserTest.after(async () => {
      await browser.close(); vite.httpServer.closeAllConnections();
      await new Promise(resolve => vite.httpServer.close(resolve)); process.chdir(previous);
    });
    for (const width of [1366, 390]) for (const key of ["newDealer", "legacy", "googleDealer", "applicant", "eligible"]) {
      await browserTest.test(`${width}: ${key} has an explicit dealer onboarding checklist`, async () => {
        const account = users[key];
        const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
        try {
          await context.addInitScript(({ token, user }) => {
            localStorage.setItem("token", token); localStorage.setItem("user", JSON.stringify(user));
          }, { token: jwt.sign({ id: account.id, type: "access" }, process.env.JWT_SECRET), user: account });
          const page = await context.newPage(); const errors = [];
          page.on("pageerror", error => errors.push(error.message));
          await page.goto(`${origin}/dealer/dashboard`);
          await page.getByRole("heading", { name: /^(?:Dealer )?Dashboard$/ }).waitFor({ timeout: 20000 });
          const consent = page.getByRole("button", { name: "Got it", exact: true });
          if (await consent.isVisible()) await consent.click();
          const shot = join(evidence, `${process.env.SELLO_AUTO_PHASE || "current"}-${width}-${key}.png`);
          await page.screenshot({ path: shot, fullPage: true, animations: "disabled" });
          rows.push({ shape: key, width, dashboardLoaded: true, screenshot: shot, pageErrors: errors });
          await page.getByRole("region", { name: "Dealer onboarding", exact: true }).waitFor({ timeout: 1000 });
          assert.deepEqual(errors, []);
        } finally { await context.close(); }
      });
    }
  });
  console.log(`Automatic flow state evidence: ${evidence}`);
});
