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
    for (const [name, ids] of [...owned].reverse()) await db.collection(name).deleteMany({ _id: { $in: ids } });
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
  await t.test("Admin gap report is read-only, five concurrent backfills create once, picker searches dealers", async () => {
    const owner = await insert("users", { name: "Gap workshop owner", email: `${marker}.gap@example.test`, role: "dealer", status: "active" });
    await insert("businessmemberships", { owner: owner._id, kind: "dealer", name: "Gap workshop", verification: "approved", membership: "enabled",
      startsAt: new Date(now - 1000), expiresAt: new Date(now + 86400000) });
    const gaps = await read(`/admin/inspection-marketplace/provider-gaps?owners=${owner.id}`, users.admin);
    assert.deepEqual(gaps.missing.map(x => x.owner), [owner.id]); assert.equal(gaps.backfillAllowed, true);
    assert.equal(await db.collection("inspectionproviders").countDocuments({ owner: owner._id }), 0);
    const results = await Promise.all(Array.from({ length: 5 }, async () => {
      const response = await request("/admin/inspection-marketplace/provider-backfill", users.admin, "POST", { owners: [owner.id] });
      assert.equal(response.status, 200); return (await response.json()).data;
    }));
    assert.equal(results.reduce((sum, x) => sum + x.created, 0), 1);
    assert.equal(await db.collection("inspectionproviders").countDocuments({ owner: owner._id }), 1);
    assert.equal((await read(`/admin/inspection-marketplace/provider-gaps?owners=${owner.id}`, users.admin)).missing.length, 0);
    const picker = await read("/admin/inspection-marketplace/owners?q=Gap%20workshop", users.admin);
    assert.ok(picker.some(x => String(x._id) === owner.id));
    assert.equal((await request("/admin/inspection-marketplace/provider-backfill", owner, "POST", { owners: [owner.id] })).status, 403);
  });
  await t.test("provider visibility and slots follow lifecycle immediately and preserve the same profile", async () => {
    const provider = await db.collection("inspectionproviders").findOne({ owner: users.eligible._id });
    const serviceId = id();
    // Exact prefix-owned positive public probe: production shape, never emailed.
    await db.collection("users").updateOne({ _id: users.eligible._id }, { $set: { name: "Kasur workshop owner", email: `${prefix}@sello.pk` }, $unset: { _qaRunPrefix: 1 } });
    const setup = { id: String(provider._id), name: "Kasur inspection centre", city: "Kasur", address: "Workshop road, Kasur", latitude: 31.1, longitude: 74.4,
      hours: [0,1,2,3,4,5,6].map(weekday => ({ weekday, opens: 540, closes: 1020 })),
      services: [{ _id: String(serviceId), name: "Mechanical inspection", description: "Mechanical checks", pricePaisas: 150000, durationMinutes: 30, modes: ["onsite"], active: true }] };
    const save = await request("/inspection-marketplace/provider/settings", users.eligible, "PUT", setup);
    assert.equal(save.status, 200, await save.text());
    const check = async expected => {
      const list = await read("/inspection-marketplace/providers", null);
      assert.equal(list.some(x => x.id === String(provider._id)), expected);
      const slots = await request(`/inspection-marketplace/providers/${provider._id}/slots?service=${serviceId}`, null);
      assert.equal(slots.status, expected ? 200 : 404);
      assert.equal(await db.collection("inspectionproviders").countDocuments({ owner: users.eligible._id }), 1);
    };
    await check(true);
    const member = await db.collection("businessmemberships").findOne({ owner: users.eligible._id });
    for (const state of ["suspended", "enabled", "cancelled"]) {
      const response = await request(`/admin/business-membership/${member._id}`, users.admin, "PATCH", { membership: state, reason: "Local lifecycle verification" });
      assert.equal(response.status, 200, await response.text()); await check(state === "enabled");
    }
    await db.collection("businessmemberships").updateOne({ _id: member._id }, { $set: { membership: "enabled", startsAt: new Date(now-1000), expiresAt: new Date(now+86400000) } });
    await check(true);
    const { expireBusinessMemberships, fulfillBusinessMembership } = await import("../services/businessMembership.js");
    await db.collection("businessmemberships").updateOne({ _id: member._id }, { $set: { expiresAt: new Date(now-1000) } });
    await Promise.all([expireBusinessMemberships(new Date(), [member._id]), expireBusinessMemberships(new Date(), [member._id])]); await check(false);
    const paid = await insert("paymentorders", { buyer: users.eligible._id, type: "business_membership", target: member._id, product: id(),
      amountPaisas: 150000, currency: "PKR", status: "paid", idempotencyKey: `${marker}-renewal`, productSnapshot: { name: "Local paid fixture", period: "monthly", durationDays: 30, graceDays: 0 } });
    await Promise.all(Array.from({ length: 5 }, () => fulfillBusinessMembership(paid._id))); await check(true);
    const renewed = await db.collection("businessmemberships").findOne({ _id: member._id });
    assert.ok(+renewed.expiresAt > now+29*86400000 && +renewed.expiresAt < Date.now()+31*86400000);
    const revoke = await request(`/admin/business-membership/${member._id}`, users.admin, "PATCH", { verification: "revoked", reason: "Local revoked verification" });
    assert.equal(revoke.status, 200, await revoke.text()); await check(false);
    await db.collection("businessmemberships").updateOne({ _id: member._id }, { $set: { verification: "approved" } }); await check(true);
    rows.push({ shape: "eligible", lifecycle: "setup, suspension, reinstatement, cancellation, expiry, paid renewal, revocation", providerIdentityPreserved: true, listAndSlotsAgree: true });
  });
  await t.test("approval, paid activation and authorized free grant provision without dashboard reads", async () => {
    const { fulfillBusinessMembership } = await import("../services/businessMembership.js");
    const owner = await insert("users", { name: "Lifecycle dealer", email: `${marker}.lifecycle@example.test`, role: "dealer", status: "active", dealerInfo: { verified: true } });
    const member = await insert("businessmemberships", { owner: owner._id, kind: "dealer", name: "Lifecycle workshop", verification: "pending", membership: "enabled",
      startsAt: new Date(now-1000), expiresAt: new Date(now+86400000), inspectionApplication: { submittedAt: new Date() } });
    const approval = await request(`/admin/business-membership/${member._id}`, users.admin, "PATCH", { verification: "approved", reason: "Documents reviewed locally" });
    assert.equal(approval.status, 200, await approval.text());
    assert.equal(await db.collection("inspectionproviders").countDocuments({ owner: owner._id }), 1);
    const paidOwner = await insert("users", { name: "Paid lifecycle dealer", email: `${marker}.paid@example.test`, role: "dealer", status: "active" });
    const paidMember = await insert("businessmemberships", { owner: paidOwner._id, kind: "dealer", name: "Paid workshop", verification: "approved", membership: "enabled" });
    const paid = await insert("paymentorders", { buyer: paidOwner._id, target: paidMember._id, product: id(), type: "business_membership", status: "paid", currency: "PKR", amountPaisas: 150000,
      idempotencyKey: `${marker}-activation`, productSnapshot: { name: "Local verified payment fixture", period: "monthly", durationDays: 30, graceDays: 0 } });
    await Promise.all(Array.from({ length: 5 }, () => fulfillBusinessMembership(paid._id)));
    assert.equal(await db.collection("inspectionproviders").countDocuments({ owner: paidOwner._id }), 1);
    const free = await insert("users", { name: "Authorized free dealer", email: `${marker}.free@example.test`, role: "dealer", status: "active", isEmailVerified: true });
    const freeMember = await insert("businessmemberships", { owner: free._id, kind: "dealer", name: "Authorized workshop", verification: "approved", membership: "enabled" });
    const plan = await insert("businessmembershipplans", { name: "Local paid plan", period: "monthly", durationDays: 30, graceDays: 0, pricePaisas: 150000, discountPaisas: 0, active: true });
    process.env.FREE_MEMBERSHIP_EMAIL = free.email;
    const grant = await request(`/admin/business-membership/${freeMember._id}/complimentary-grant`, users.admin, "POST", { planId: plan.id, reason: "Authorized local test" });
    assert.equal(grant.status, 201, await grant.text());
    assert.equal(await db.collection("inspectionproviders").countDocuments({ owner: free._id }), 1);
    assert.equal((await db.collection("users").findOne({ _id: free._id })).dealerInfo?.verified, undefined);
  });
  if (process.env.SELLO_AUTO_BROWSER === "true") await t.test("real dealer dashboard states at desktop and mobile", { timeout: 240000 }, async browserTest => {
    const { preview } = await import("../../client/node_modules/vite/dist/node/index.js");
    const { chromium } = await import("playwright");
    const { fileURLToPath } = await import("node:url");
    const root = fileURLToPath(new URL("../../client/", import.meta.url));
    const previous = process.cwd(); process.chdir(root);
    const vite = await preview({ root, mode: "sandbox", preview: { host: "127.0.0.1", port: 5251,
      strictPort: false, proxy: { "/api": { target: new URL(api).origin }, "/socket.io": { target: new URL(api).origin, ws: true } } } });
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
          }, { token: jwt.sign({ id: account.id, type: "access" }, process.env.JWT_SECRET), user: { ...account, _id: account.id } });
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
    for (const width of [1366, 390]) await browserTest.test(`${width}: Admin sees automatic profile and selects a dealer by search`, async () => {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      try {
        const account = users.admin;
        await context.addInitScript(({ token, user }) => { localStorage.setItem("token", token); localStorage.setItem("user", JSON.stringify(user)); },
          { token: jwt.sign({ id: account.id, type: "access" }, process.env.JWT_SECRET), user: { ...account, _id: account.id } });
        const page = await context.newPage();
        await page.goto(`${origin}/admin/inspection-marketplace`);
        await page.getByRole("button", { name: "Providers", exact: true }).click();
        await page.getByPlaceholder("Search name or city").fill("Kasur inspection centre");
        await page.getByRole("heading", { name: "Kasur inspection centre", exact: true }).waitFor();
        await page.screenshot({ path: join(evidence, `after-${width}-admin-auto-provider.png`), fullPage: true });
        await page.getByRole("button", { name: "Add provider", exact: true }).click();
        await page.getByRole("combobox", { name: /^Provider type/ }).selectOption("dealer");
        await page.getByLabel("Find business owner by name or email", { exact: true }).fill(users.newDealer.email);
        await page.getByRole("option", { name: new RegExp(users.newDealer.email.replaceAll(".", "\\.")) }).waitFor({ state: "attached" });
        await page.getByRole("combobox", { name: /^Business owner/ }).selectOption(users.newDealer.id);
        assert.equal(await page.getByRole("combobox", { name: /^Business owner/ }).inputValue(), users.newDealer.id);
        await page.screenshot({ path: join(evidence, `after-${width}-admin-dealer-picker.png`), fullPage: true });
      } finally { await context.close(); }
    });
  });
  console.log(`Automatic flow state evidence: ${evidence}`);
});
