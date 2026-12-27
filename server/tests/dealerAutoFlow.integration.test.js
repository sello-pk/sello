import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";

test("dealer automatic-flow client reproduction on guarded sello_test", { timeout: 900000 }, async t => {
  const uri = process.env.SELLO_TEST_URI;
  assert.ok(uri, "Explicit SELLO_TEST_URI is required.");
  const target = new URL(uri);
  assert.equal(target.protocol, "mongodb:"); assert.equal(target.hostname, "127.0.0.1");
  assert.equal(target.port, "27151"); assert.equal(target.pathname, "/sello_test");
  const client = new mongoose.mongo.MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  await client.connect(); const db = client.db(); assert.equal(db.databaseName, "sello_test");
  const hello = await db.command({ hello: 1 }); assert.equal(hello.setName, "partner-qa"); assert.equal(hello.isWritablePrimary, true);
  mongoose.connection.setClient(client);
  Object.assign(process.env, { MONGO_URI: uri, NODE_ENV: "development", SELLO_FEATURED_SANDBOX: "true", INSPECTION_BUSINESS_MEMBERSHIP_REQUIRED: "false",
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
    for (const name of ["notifications", "auditlogs", "businessmemberships", "inspectionproviders", "refreshtokens"]) {
      if (owned.get("users")?.length) {
        const query = name === "notifications" ? { $or: [{ recipient: { $in: owned.get("users") } },
          { "metadata.businessOwner": { $in: owned.get("users").map(String) } }] } :
          name === "auditlogs" ? { actor: { $in: owned.get("users") } } :
          name === "refreshtokens" ? { userId: { $in: owned.get("users") } } : { owner: { $in: owned.get("users") } };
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
      role: key === "admin" ? "admin" : "dealer", ...(key === "admin" && { adminRole: "Owner" }), status: "active", isEmailVerified: true,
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
      const response = await request("/admin/inspection-marketplace/provider-backfill", users.admin, "POST", { owners: [owner.id], confirmation: "CREATE_MISSING_INSPECTION_PROFILES" });
      assert.equal(response.status, 200); return (await response.json()).data;
    }));
    assert.equal(results.reduce((sum, x) => sum + x.created, 0), 1);
    assert.equal(await db.collection("inspectionproviders").countDocuments({ owner: owner._id }), 1);
    assert.equal((await read(`/admin/inspection-marketplace/provider-gaps?owners=${owner.id}`, users.admin)).missing.length, 0);
    const picker = await read("/admin/inspection-marketplace/owners?q=Gap%20workshop", users.admin);
    assert.ok(picker.some(x => String(x._id) === owner.id));
    assert.equal((await request("/admin/inspection-marketplace/provider-backfill", owner, "POST", { owners: [owner.id], confirmation: "CREATE_MISSING_INSPECTION_PROFILES" })).status, 403);
  });
  await t.test("removing an Admin inspection override provisions a newly eligible dealer immediately", async () => {
    const owner = await insert("users", { name: "Reinstated owner", email: `${marker}.reinstated@example.test`, role: "dealer", status: "active", dealerFeatureBlocks: { inspections: true } });
    await insert("businessmemberships", { owner: owner._id, kind: "dealer", name: "Reinstated business", verification: "approved", membership: "enabled", startsAt: new Date(now-1000), expiresAt: new Date(now+86400000) });
    assert.equal(await db.collection("inspectionproviders").countDocuments({ owner: owner._id }), 0);
    const response = await request(`/admin/business-membership/dealer-access/${owner.id}`, users.admin, "PATCH", { feature: "inspections", blocked: false, reason: "Restore approved paid dealer" });
    assert.equal(response.status, 200);
    assert.equal(await db.collection("inspectionproviders").countDocuments({ owner: owner._id }), 1);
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
    const grant = await request(`/admin/business-membership/${freeMember._id}/free-membership`, users.admin, "POST", { durationDays: 30, reason: "Authorized local test" });
    assert.equal(grant.status, 201, await grant.text());
    assert.equal(await db.collection("inspectionproviders").countDocuments({ owner: free._id }), 1);
    assert.equal((await db.collection("users").findOne({ _id: free._id })).dealerInfo?.verified, undefined);
  });
  await t.test("all dealer shapes synchronize with Admin queues without resetting an approved paid term", async () => {
    for (const key of ["newDealer", "legacy", "googleDealer", "applicant", "eligible"]) {
      const { _id: _old, id: _id, ...shape } = users[key];
      const account = await insert("users", { ...shape, email: `${marker}.queue-${key}@example.test` });
      let before;
      if (key === "eligible") before = await insert("businessmemberships", { owner: account._id, kind: "dealer", name: "Approved business", verification: "approved", membership: "enabled", startsAt: new Date(now-1000), expiresAt: new Date(now+86400000) });
      const response = await request("/business-membership/application", account, "POST", { kind: "dealer", name: `Flow ${key} business` });
      assert.equal(response.status, 200);
      const all = await read(`/admin/business-membership?verification=all&search=${encodeURIComponent(account.email)}`, users.admin);
      assert.ok(all.records.some(x => String(x.owner?._id) === account.id), key);
      const pending = await read("/admin/business-membership", users.admin);
      assert.equal(pending.records.some(x => String(x.owner?._id) === account.id), key !== "eligible");
      if (key === "eligible") assert.equal(+(await db.collection("businessmemberships").findOne({ owner: account._id })).expiresAt, +before.expiresAt);
    }
    assert.ok((await read("/admin/business-membership/pending-count", users.admin)).pendingCount >= 4);
    for (const user of [users.newDealer, null]) assert.equal((await request("/admin/business-membership/pending-count", user)).status, user ? 403 : 401);
  });
  await t.test("evidence resubmission, more-information, rejection and paid lifecycle create private in-app notices", async () => {
    const account = users.applicant;
    const upload = async () => {
      const form = new FormData();
      for (const [key, value] of Object.entries({ path: "secp", representative: "Local representative", city: "Kasur", address: "Local workshop", contact: "+923000000000" })) form.set(key,value);
      form.set("proof", new Blob(["%PDF-1.4 local QA document"], { type: "application/pdf" }), "business-proof.pdf");
      const response = await fetch(api+"/business-membership/inspection-evidence", { method: "PUT", body: form, headers: { Authorization: `Bearer ${jwt.sign({ id: account.id, type: "access" }, process.env.JWT_SECRET)}` } });
      assert.equal(response.status, 200, await response.text());
    };
    await upload();
    const business = await db.collection("businessmemberships").findOne({ owner: account._id });
    const more = await request(`/admin/business-membership/${business._id}/request-inspection-evidence`, users.admin, "POST", { reason: "Provide a readable registration proof" });
    assert.equal(more.status, 200);
    assert.match((await read("/business-membership/me", account)).business.inspectionApplication.requestedDocuments, /readable/);
    await upload();
    assert.equal((await read("/business-membership/me", account)).business.inspectionApplication.requestedDocuments, undefined);
    const rejected = await request(`/admin/business-membership/${business._id}`, users.admin, "PATCH", { verification: "rejected", reason: "Registration proof needs correction" });
    assert.equal(rejected.status, 200);
    const notices = await db.collection("notifications").find({ "metadata.businessOwner": account.id }).toArray();
    assert.equal(notices.filter(x => x.metadata.event === "inspection_evidence_submitted").length, 2);
    assert.ok(notices.some(x => x.metadata.event === "inspection_evidence_requested" && String(x.recipient) === account.id && /readable/.test(x.message)));
    assert.ok(notices.some(x => x.metadata.event === "verification_rejected" && String(x.recipient) === account.id && /correction/.test(x.message)));
    for (const event of ["membership_suspended", "membership_enabled", "membership_cancelled", "membership_renewed", "verification_revoked"]) {
      assert.equal(await db.collection("notifications").countDocuments({ recipient: users.eligible._id, "metadata.event": event }), 1, event);
    }
    assert.equal(await db.collection("notifications").countDocuments({ "metadata.event": "membership_activated", "metadata.businessOwner": { $in: owned.get("users").map(String) } }), 1);
  });
  await t.test("Admin application notices are invisible and unreadable to a dealer", async () => {
    const notice = await db.collection("notifications").findOne({ targetRole: "admin", "metadata.businessOwner": users.googleDealer.id });
    assert.ok(notice);
    const adminNotices = await read("/notifications/me?limit=100", users.admin);
    assert.ok(adminNotices.notifications.some(x => String(x._id) === String(notice._id)));
    const dealerNotices = await read("/notifications/me?limit=100", users.newDealer);
    assert.equal(dealerNotices.notifications.some(x => x.targetRole === "admin"), false);
    assert.equal((await request(`/notifications/${notice._id}/read`, users.newDealer, "PUT", {})).status, 404);
    assert.equal((await db.collection("notifications").findOne({ _id: notice._id })).isRead, false);
  });
  await t.test("public catalogues and the shared auction header exclude seeds while older real-shaped records render", async () => {
    const seed = await insert("auctions", { title: "[Local] seeded auction probe", status: "live", isActive: true, startTime: new Date("2035-01-01"), endTime: new Date("2035-01-02"), createdBy: users.admin._id });
    const auction = await insert("auctions", { title: "Vehicle auction catalogue probe", status: "live", isActive: true, startTime: new Date(now-1000), endTime: new Date(now+86400000), createdBy: users.admin._id });
    await db.collection("auctions").updateOne({ _id: auction._id }, { $unset: { _qaRunPrefix: 1 } });
    assert.equal((await read("/auctions/live", null))._id, auction.id);
    const auctions = await read("/auctions?status=live&limit=100", null);
    assert.ok(auctions.some(x => x._id === auction.id)); assert.equal(auctions.some(x => x._id === seed.id), false);
    const seededCar = await insert("cars", { title: "[Local] seeded catalogue probe", make: "Toyota", model: "Corolla", year: 2020, price: 1500000, city: "Kasur", postedBy: users.eligible._id, status: "active", isApproved: true });
    const car = await insert("cars", { title: "Vehicle catalogue probe", make: "Toyota", model: "Corolla", year: 2020, price: 1500000, city: "Kasur", postedBy: users.eligible._id, status: "active", isApproved: true });
    await db.collection("cars").updateOne({ _id: car._id }, { $unset: { _qaRunPrefix: 1 } });
    const catalogue = await read(`/cars?limit=100&qa=${marker}`, null);
    assert.ok(catalogue.cars.some(x => x._id === car.id)); assert.equal(catalogue.cars.some(x => x._id === seededCar.id), false);
  });
  if (process.env.SELLO_AUTO_BROWSER === "true") await t.test("real dealer dashboard states at desktop and mobile", { timeout: 780000 }, async browserTest => {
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
          await page.goto(`${origin}/dealer/dashboard`, { waitUntil: "domcontentloaded" });
          await page.getByRole("heading", { name: /^(?:Dealer )?Dashboard$/ }).waitFor({ timeout: 20000 });
          const consent = page.getByRole("button", { name: "Got it", exact: true });
          if (await consent.isVisible()) await consent.click();
          const onboarding = page.getByRole("region", { name: "Dealer onboarding", exact: true });
          await onboarding.locator("dd").nth(2).waitFor();
          const states = await onboarding.locator("dd").allTextContents();
          assert.deepEqual(states, key === "eligible" ? ["Approved", "Active", "Complete"] :
            [key === "googleDealer" ? "Pending" : key === "applicant" ? "Rejected" : "Not started", "None", "Not started"]);
          const shot = join(evidence, `${process.env.SELLO_AUTO_PHASE || "current"}-${width}-${key}.png`);
          await page.screenshot({ path: shot, fullPage: true, animations: "disabled" });
          rows.push({ shape: key, width, dashboardLoaded: true, screenshot: shot, pageErrors: errors });
          await page.getByRole("region", { name: "Dealer onboarding", exact: true }).waitFor({ timeout: 1000 });
          assert.deepEqual(errors, []);
        } finally { await context.close(); }
      });
    }
    for (const width of [1366, 390]) await browserTest.test(`${width}: application, evidence, queue badge, more-info and rejection synchronize through real UI`, async () => {
      const account = await insert("users", { name: `Browser dealer ${width}`, email: `${marker}.browser${width}@example.test`, role: "dealer", status: "active", isEmailVerified: true, dealerInfo: { verified: true } });
      const contexts = [];
      const open = async (user, path) => {
        const context = await browser.newContext({ viewport: { width, height: 900 } }); contexts.push(context);
        await context.addInitScript(({ token, user }) => { localStorage.setItem("token", token); localStorage.setItem("user", JSON.stringify(user)); },
          { token: jwt.sign({ id: user.id, type: "access" }, process.env.JWT_SECRET), user: { ...user, _id: user.id } });
        const page = await context.newPage(); page.setDefaultTimeout(12000);
        page.on("console", message => { if (message.type() === "error" && message.text().includes("ErrorBoundary caught")) console.log("Browser render error:", message.text().slice(0, 500)); });
        await page.goto(origin+path);
        const consent = page.getByRole("button", { name: "Got it", exact: true }); if (await consent.isVisible()) await consent.click();
        return page;
      };
      try {
        const page = await open(account, "/business-membership");
        await page.getByLabel("Business name", { exact: true }).fill(`Browser workshop ${width}`);
        await page.getByRole("button", { name: "Request Business Membership", exact: true }).click();
        await page.waitForURL(/dealer\/dashboard\?tab=membership/);
        await page.getByText("Application submitted. Business verification is pending Admin review.", { exact: true }).waitFor();
        await page.screenshot({ path: join(evidence, `after-${width}-application-success-redirect.png`), fullPage: true });
        const evidenceForm = async () => {
          await page.getByText("Business verification documents", { exact: true }).click();
          const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Submit evidence", exact: true }) });
          await form.getByLabel("Owner or authorized representative", { exact: true }).fill("Local representative");
          await form.getByLabel("City", { exact: true }).fill("Kasur");
          await form.getByLabel("Business address", { exact: true }).fill("Local workshop road");
          await form.getByLabel("Business contact", { exact: true }).fill("+923000000000");
          await form.getByLabel("Registration proof", { exact: true }).setInputFiles({ name: "business-proof.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 local QA document") });
          await form.getByRole("button", { name: "Submit evidence", exact: true }).click();
          await page.getByText("Evidence submitted. Business verification is pending Admin review.", { exact: true }).waitFor();
        };
        await evidenceForm();
        await page.screenshot({ path: join(evidence, `after-${width}-evidence-success-redirect.png`), fullPage: true });
        const adminPage = await open(users.admin, "/admin/business-membership");
        await adminPage.getByRole("textbox", { name: "Business name", exact: true }).fill(account.email);
        await adminPage.getByRole("button", { name: "Search", exact: true }).click();
        const card = adminPage.getByRole("article").filter({ hasText: account.email });
        await card.waitFor();
        if (width === 390) await adminPage.getByRole("button", { name: "Toggle menu", exact: true }).click();
        await adminPage.getByLabel(/pending business applications$/).scrollIntoViewIfNeeded();
        await adminPage.screenshot({ path: join(evidence, `after-${width}-applications-queue-badge.png`), fullPage: true });
        if (width === 390) await adminPage.getByRole("button", { name: "Close menu", exact: true }).click();
        await card.getByText("Business verification documents", { exact: true }).click();
        await card.getByLabel("Additional evidence needed", { exact: true }).fill("Upload a clearer business proof");
        await card.getByRole("button", { name: "Request documents", exact: true }).click();
        await adminPage.getByText("Document request recorded.", { exact: true }).waitFor();
        await page.reload(); await page.getByText(/Admin requested additional evidence/).waitFor({ state: "attached" });
        await evidenceForm();
        await adminPage.reload();
        await card.getByRole("button", { name: "Reject", exact: true }).click();
        await card.getByLabel("Decision reason", { exact: true }).fill("Proof requires correction before approval");
        await card.getByRole("button", { name: "Confirm rejected", exact: true }).click();
        await adminPage.getByText("Decision recorded.", { exact: true }).waitFor();
        await page.reload();
        await page.getByText("Proof requires correction before approval", { exact: true }).waitFor();
        await page.screenshot({ path: join(evidence, `after-${width}-dealer-rejection-reason.png`), fullPage: true });
        await adminPage.getByRole("combobox", { name: "Verification status", exact: true }).selectOption("all");
        await card.waitFor();
        await adminPage.screenshot({ path: join(evidence, `after-${width}-admin-eligibility.png`), fullPage: true });
        await page.goto(origin+"/car-inspection");
        await page.getByRole("heading", { name: "Kasur inspection centre", exact: true }).waitFor();
        await page.screenshot({ path: join(evidence, `after-${width}-public-inspections.png`), fullPage: true });
      } finally { for (const context of contexts) await context.close(); }
    });
    for (const width of [1366, 390]) await browserTest.test(`${width}: Admin sees automatic profile and selects a dealer by search`, async () => {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      try {
        const account = users.admin;
        await context.addInitScript(({ token, user }) => { localStorage.setItem("token", token); localStorage.setItem("user", JSON.stringify(user)); },
          { token: jwt.sign({ id: account.id, type: "access" }, process.env.JWT_SECRET), user: { ...account, _id: account.id } });
        const page = await context.newPage(); page.setDefaultTimeout(12000);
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
    for (const width of [1366, 390]) await browserTest.test(`${width}: real server identity and private caches stay isolated across two contexts and tabs`, async () => {
      const { default: bcrypt } = await import("bcrypt");
      const password = randomBytes(18).toString("hex"), hash = await bcrypt.hash(password, 10);
      const accounts = [];
      for (const label of ["A", "B"]) {
        const account = await insert("users", { name: `Session account ${label}`, email: `${marker}.session-${label.toLowerCase()}-${width}@example.test`, password: hash,
          role: "dealer", status: "active", isEmailVerified: true }); accounts.push(account);
        await insert("businessmemberships", { owner: account._id, kind: "dealer", name: `Session ${label} business`, verification: label === "A" ? "pending" : "rejected", membership: "enabled" });
      }
      const contexts = await Promise.all([1, 2].map(() => browser.newContext({ viewport: { width, height: 900 } })));
      for (const context of contexts) await context.addInitScript(() => {
        localStorage.setItem("sello-cookie-consent-v1", "1");
        window.__googleDisableCalls = 0;
        window.google = { accounts: { id: { disableAutoSelect() { window.__googleDisableCalls++; } } } };
      });
      const login = async (page, account) => {
        await page.goto(origin+"/login");
        const consent = page.getByRole("button", { name: "Got it", exact: true }); if (await consent.isVisible()) await consent.click();
        await page.getByPlaceholder("Enter your email", { exact: true }).fill(account.email);
        await page.getByPlaceholder("Enter your password", { exact: true }).fill(password);
        await page.getByRole("button", { name: "Sign In", exact: true }).click();
        await page.waitForURL(/dealer\/dashboard/);
        await page.getByRole("button", { name: `Account: ${account.email}`, exact: true }).waitFor();
      };
      const identity = page => page.evaluate(async () => {
        const token = localStorage.getItem("token");
        const response = await fetch("/api/users/me", { headers: token ? { Authorization: `Bearer ${token}` } : {}, cache: "no-store" });
        const body = await response.json(); return { status: response.status, id: body.data?._id, email: body.data?.email };
      });
      try {
        const a = await contexts[0].newPage(), b = await contexts[1].newPage();
        for (const page of [a, b]) page.setDefaultTimeout(15000);
        await login(a, accounts[0]); await login(b, accounts[1]);
        const peer = await contexts[0].newPage(); peer.setDefaultTimeout(15000); await peer.goto(origin+"/dealer/dashboard?tab=membership");
        await peer.getByText("Business verification · pending", { exact: true }).waitFor();
        assert.equal((await identity(a)).id, accounts[0].id); assert.equal((await identity(peer)).id, accounts[0].id); assert.equal((await identity(b)).id, accounts[1].id);
        await a.goto(origin+"/dealer/dashboard?tab=membership");
        for (const page of [a, peer]) await page.evaluate(() => { sessionStorage.setItem("inspection-booking-draft", "private previous contact"); localStorage.setItem("userId", "previous-account"); localStorage.setItem("carValuations", "previous history"); });
        if (width === 390) await a.getByRole("button", { name: "Open menu", exact: true }).click();
        await a.getByRole("button", { name: "Logout", exact: true }).click();
        await a.waitForURL(/\/login/); await peer.waitForURL(/\/login/);
        assert.equal((await identity(a)).status, 401); assert.equal((await identity(peer)).status, 401);
        assert.equal((await identity(b)).id, accounts[1].id, "Independent context retains its own identity");
        for (const page of [a, peer]) {
          assert.equal(await page.evaluate(() => sessionStorage.getItem("inspection-booking-draft")), null);
          assert.ok(await page.evaluate(() => window.__googleDisableCalls >= 1));
        }
        await login(a, accounts[1]);
        await peer.getByRole("button", { name: `Account: ${accounts[1].email}`, exact: true }).waitFor();
        assert.equal((await identity(a)).id, accounts[1].id); assert.equal((await identity(peer)).id, accounts[1].id); assert.equal((await identity(b)).id, accounts[1].id);
        await a.goto(origin+"/dealer/dashboard?tab=membership");
        await a.getByText("Business verification · rejected", { exact: true }).waitFor();
        assert.equal(await a.getByText("Business verification · pending", { exact: true }).count(), 0);
        await a.getByRole("button", { name: `Account: ${accounts[1].email}`, exact: true }).hover();
        const accountHint = a.getByText(`Signed in as ${accounts[1].email}`, { exact: true });
        await accountHint.waitFor();
        const hintBounds = await accountHint.boundingBox();
        assert.ok(hintBounds.width >= 200 && hintBounds.height < 180, "Account email must wrap within a readable panel, not an avatar-width column");
        assert.ok(hintBounds.x >= 0 && hintBounds.x + hintBounds.width <= width, "Account hint must stay inside the viewport");
        await a.screenshot({ path: join(evidence, `auth-${width}-account-switch.png`) });
        assert.equal(await a.evaluate(() => localStorage.getItem("carValuations")), null);
        assert.equal(await a.evaluate(() => localStorage.getItem("userId") === "previous-account"), false);
        rows.push({ sessionIsolation: true, width, contexts: 2, tabsInFirstContext: 2, identityVerifiedFromServer: true,
          googleSdkDisableAutoSelectSpy: true, realGoogleOAuth: false });
      } finally { for (const context of contexts) await context.close(); }
    });
    if (process.env.SELLO_AUTO_COMPARE_MAIN === "true") {
      const { default: sharp } = await import("../../client/node_modules/sharp/lib/index.js");
      const mainRoot = "C:/Users/Lenovo/.codex/worktrees/scope-main/sello/client";
      const mainPreview = await preview({ root: mainRoot, mode: "sandbox", preview: { host: "127.0.0.1", port: 5252,
        strictPort: false, proxy: { "/api": { target: new URL(api).origin }, "/socket.io": { target: new URL(api).origin, ws: true } } } });
      const mainOrigin = `http://127.0.0.1:${mainPreview.httpServer.address().port}`;
      // Same after-fix test API and owned state on both sides: this is a frontend comparison,
      // not a claim that main already has automatic provisioning or the notification fixes.
      await db.collection("businessmembershipplans").updateMany({ _id: { $in: owned.get("businessmembershipplans") || [] }, _qaRunPrefix: marker }, { $set: { benefits: [] } });
      try {
        const cases = [
          ...["newDealer", "legacy", "googleDealer", "applicant", "eligible"].map(key => ({ name: key, user: users[key], path: "/dealer/dashboard" })),
          { name: "admin-auto-provider", user: users.admin, path: "/admin/inspection-marketplace", providers: true },
          { name: "applications-queue", user: users.admin, path: "/admin/business-membership" },
          { name: "public-inspections", path: "/car-inspection" },
          { name: "admin-eligibility", user: users.admin, path: "/admin/business-membership", eligibility: true },
        ];
        for (const width of [1366, 390]) for (const item of cases) {
          const shots = [];
          console.log(`Paired comparison: ${width} ${item.name}`);
          for (const [side, base] of [["main", mainOrigin], ["branch", origin]]) {
            const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
            try {
              if (item.user) await context.addInitScript(({ token, user }) => { localStorage.setItem("token", token); localStorage.setItem("user", JSON.stringify(user)); },
                { token: jwt.sign({ id: item.user.id, type: "access" }, process.env.JWT_SECRET), user: { ...item.user, _id: item.user.id } });
              const page = await context.newPage(); page.setDefaultTimeout(12000);
              await page.goto(base+item.path);
              await page.locator("h1:visible, h2:visible").first().waitFor();
              const consent = page.getByRole("button", { name: "Got it", exact: true }); if (await consent.isVisible()) await consent.click();
              if (item.providers) {
                await page.getByRole("button", { name: "Providers", exact: true }).click();
                await page.getByPlaceholder("Search name or city").fill("Kasur inspection centre");
                await page.getByRole("heading", { name: "Kasur inspection centre", exact: true }).waitFor();
              }
              if (item.eligibility) {
                await page.getByRole("textbox", { name: "Business name", exact: true }).fill(`${prefix}@sello.pk`);
                await page.getByRole("button", { name: "Search", exact: true }).click();
                await page.getByRole("combobox", { name: "Verification status", exact: true }).selectOption(side === "main" ? "" : "all");
                await page.getByRole("article").filter({ hasText: `${prefix}@sello.pk` }).waitFor();
                await page.getByRole("article").filter({ hasText: `${prefix}@sello.pk` }).scrollIntoViewIfNeeded();
              }
              if (item.name === "public-inspections") {
                await page.getByRole("heading", { name: "Kasur inspection centre", exact: true }).waitFor();
                assert.equal(await page.getByText(/\[Local\]/).count(), 0, "No local seed label on the public inspection page");
              }
              const shot = join(evidence, `${side}-${width}-${item.name}.png`);
              await page.screenshot({ path: shot, animations: "disabled" }); shots.push(shot);
            } finally { await context.close(); }
          }
          const paired = join(evidence, `paired-${width}-${item.name}.png`);
          await sharp({ create: { width: width*2, height: 900, channels: 4, background: "#ffffff" } })
            .composite([{ input: shots[0], left: 0, top: 0 }, { input: shots[1], left: width, top: 0 }]).png().toFile(paired);
          rows.push({ comparison: item.name, width, mainScreenshot: shots[0], branchScreenshot: shots[1], paired, sameAfterFixTestApi: true });
        }
        for (const width of [1366, 390]) {
          const account = await insert("users", { name: `Main comparison dealer ${width}`, email: `${marker}.main${width}@example.test`, role: "dealer", status: "active", isEmailVerified: true, dealerInfo: { verified: true } });
          const context = await browser.newContext({ viewport: { width, height: 900 } });
          try {
            await context.addInitScript(({ token, user }) => { localStorage.setItem("token", token); localStorage.setItem("user", JSON.stringify(user)); },
              { token: jwt.sign({ id: account.id, type: "access" }, process.env.JWT_SECRET), user: { ...account, _id: account.id } });
            const page = await context.newPage(); page.setDefaultTimeout(12000); await page.goto(mainOrigin+"/business-membership");
            const consent = page.getByRole("button", { name: "Got it", exact: true }); if (await consent.isVisible()) await consent.click();
            await page.getByLabel("Business name", { exact: true }).fill(`Comparison workshop ${width}`);
            await page.getByRole("button", { name: "Apply as a dealer", exact: true }).click();
            await page.getByText("Business verification · pending", { exact: true }).waitFor();
            assert.equal(new URL(page.url()).pathname, "/business-membership", "Main stays on the form instead of redirecting");
            await page.screenshot({ path: join(evidence, `main-${width}-application-success-redirect.png`) });
            await page.getByText("Business verification documents", { exact: true }).click();
            const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Submit evidence", exact: true }) });
            for (const [label, value] of Object.entries({ "Owner or authorized representative": "Local representative", City: "Kasur", "Business address": "Local workshop road", "Business contact": "+923000000000" })) await form.getByLabel(label, { exact: true }).fill(value);
            await form.getByLabel("Registration proof", { exact: true }).setInputFiles({ name: "business-proof.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 local QA document") });
            await form.getByRole("button", { name: "Submit evidence", exact: true }).click();
            await page.getByText("Evidence submitted for admin review.", { exact: true }).waitFor();
            await page.screenshot({ path: join(evidence, `main-${width}-evidence-success-redirect.png`) });
            for (const stage of ["application", "evidence"]) {
              const before = join(evidence, `main-${width}-${stage}-success-redirect.png`), after = join(evidence, `after-${width}-${stage}-success-redirect.png`);
              const crop = await sharp(after).extract({ left: 0, top: 0, width, height: 900 }).png().toBuffer();
              const paired = join(evidence, `paired-${width}-${stage}-success-redirect.png`);
              await sharp({ create: { width: width*2, height: 900, channels: 4, background: "#ffffff" } })
                .composite([{ input: before, left: 0, top: 0 }, { input: crop, left: width, top: 0 }]).png().toFile(paired);
              rows.push({ comparison: stage+" submission", width, mainScreenshot: before, branchScreenshot: after, paired, sameAfterFixTestApi: true });
            }
          } finally { await context.close(); }
        }
      } finally { mainPreview.httpServer.closeAllConnections(); await new Promise(resolve => mainPreview.httpServer.close(resolve)); }
    }
  });
  console.log(`Automatic flow state evidence: ${evidence}`);
});
