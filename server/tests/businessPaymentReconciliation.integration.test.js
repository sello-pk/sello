import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { randomBytes, createHmac } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { once } from "node:events";
import { pathToFileURL } from "node:url";
import { LOCAL_SANDBOX_URI } from "../services/localSandboxEnvironment.js";

test("completed Safepay membership payments recover without a webhook on guarded sello_test", { timeout: 240000 }, async t => {
  assert.equal(process.env.SELLO_TEST_URI, LOCAL_SANDBOX_URI);
  const client = new mongoose.mongo.MongoClient(LOCAL_SANDBOX_URI);
  await client.connect(); const db = client.db(); assert.equal(db.databaseName, "sello_test");
  const hello = await db.command({ hello: 1 }); assert.equal(hello.setName, "partner-qa"); assert.equal(hello.isWritablePrimary, true);
  mongoose.connection.setClient(client);
  Object.assign(process.env, { MONGO_URI: LOCAL_SANDBOX_URI, NODE_ENV: "development", SELLO_FEATURED_SANDBOX: "true", JWT_SECRET: randomBytes(32).toString("hex"),
    SAFEPAY_SANDBOX_ENABLED: "true", SAFEPAY_SANDBOX_PUBLIC_KEY: "fixture-only", SAFEPAY_SANDBOX_SECRET_KEY: "fixture-only",
    SAFEPAY_SANDBOX_WEBHOOK_SECRET: "fixture-only", SAFEPAY_SANDBOX_INTENT: "CYBERSOURCE", SAFEPAY_SANDBOX_RETURN_URL: "http://localhost:5173/profile" });
  const marker = `sello_payment_sync_${randomBytes(6).toString("hex")}`, collections = new Set(), trackers = new Map();
  let http, io, sequence = 0;
  t.after(async () => {
    io?.close(); if (http) { http.closeAllConnections(); await new Promise(resolve => http.close(resolve)); }
    for (const name of collections) await db.collection(name).deleteMany({ _testRunPrefix: marker });
    await mongoose.disconnect();
  });
  const { app } = await import("../app.js");
  const { BusinessMembership } = await import("../models/businessMembershipModel.js");
  const { default: PaymentOrder } = await import("../models/paymentOrderModel.js");
  const { reconcileBusinessPayment, reconcileAwaitingBusinessPayments } = await import("../services/businessPaymentReconciliation.js");
  for (const model of Object.values(mongoose.models)) {
    const collection = model.collection; if (collections.has(collection.name)) continue; collections.add(collection.name);
    const insert = collection.insertOne.bind(collection), many = collection.insertMany.bind(collection);
    t.mock.method(collection, "insertOne", (row, ...args) => insert({ ...row, _testRunPrefix: marker }, ...args));
    t.mock.method(collection, "insertMany", (rows, ...args) => many(rows.map(row => ({ ...row, _testRunPrefix: marker })), ...args));
    for (const method of ["updateOne", "findOneAndUpdate"]) {
      const original = collection[method].bind(collection);
      t.mock.method(collection, method, (filter, update, options, ...args) => original(filter,
        options?.upsert ? { ...update, $setOnInsert: { ...update.$setOnInsert, _testRunPrefix: marker } } : update, options, ...args));
    }
  }
  const require = createRequire(import.meta.url);
  const { AxiosHttpClient, AxiosHttpClientResponse } = await import(pathToFileURL(join(dirname(require.resolve("@sfpy/node-core")), "..", "esm", "net", "AxiosHttpClient.js")).href);
  let reporterCalls = 0;
  t.mock.method(AxiosHttpClient.prototype, "makeRequest", async (host, path, method) => {
    reporterCalls++;
    assert.equal(host, "https://sandbox.api.getsafepay.com"); assert.equal(method.toUpperCase(), "GET");
    assert.ok(path.startsWith("/reporter/api/v1/payments/"), `Unexpected reporter path: ${path}`);
    const tracker = trackers.get(decodeURIComponent(path.split("/").at(-1)));
    if (tracker instanceof Error) throw tracker;
    return new AxiosHttpClientResponse({ status: 200, headers: {}, data: { data: { tracker } } });
  });
  http = app.listen(0, "127.0.0.1"); await once(http, "listening");
  const { initializeSocket } = await import("../socket/socketServer.js"); io = initializeSocket(http);
  const api = `http://127.0.0.1:${http.address().port}/api`;
  const token = user => jwt.sign({ id: String(user._id), type: "access" }, process.env.JWT_SECRET);
  const request = (path, user, method = "GET", body) => fetch(api + path, { method,
    headers: { ...(user && { Authorization: `Bearer ${token(user)}` }), ...(body && { "Content-Type": "application/json" }) }, body: body && JSON.stringify(body) });
  const insert = async (name, row) => { collections.add(name); const document = { ...row, _id: row._id || new mongoose.Types.ObjectId(), _testRunPrefix: marker }; await db.collection(name).insertOne(document); return document; };
  const admin = await insert("users", { name: marker + " admin", email: marker + ".admin@example.test", role: "admin", status: "active" });
  const fixture = async (verification = "pending", renewal = false) => {
    const user = await insert("users", { name: marker + (++sequence), email: `${marker}.${sequence}@example.test`, role: "dealer", status: "active", isEmailVerified: true, dealerInfo: { verified: true, membershipEligibilityRequired: true } });
    const business = await insert("businessmemberships", { owner: user._id, name: user.name, kind: "dealer", membership: "enabled", verification, history: [], createdAt: new Date(), updatedAt: new Date(),
      inspectionApplication: { submittedAt: new Date(), path: "secp", representative: marker, documentKinds: ["proof"] },
      ...(renewal && { startsAt: new Date(Date.now() - 86400000), expiresAt: new Date(Date.now() + 5 * 86400000) }) });
    const order = await insert("paymentorders", { buyer: user._id, target: business._id, type: "business_membership", product: new mongoose.Types.ObjectId(),
      status: "awaiting_payment", amountPaisas: 500000, currency: "PKR", safepayEnvironment: "sandbox", safepayTracker: `track_${marker}_${sequence}`,
      idempotencyKey: marker + sequence, checkoutReserved: true, createdAt: new Date(), productSnapshot: { name: marker + " plan", durationDays: 30, graceDays: 0, pricePaisas: 500000, discountPaisas: 0, benefits: [] } });
    trackers.set(order.safepayTracker, { token: order.safepayTracker, environment: "sandbox", mode: "payment", state: "TRACKER_ENDED", purchase_totals: { quote_amount: { amount: order.amountPaisas, currency: "PKR" } } });
    return { user, business, order };
  };
  const { fulfillBusinessMembership, reconcilePaidBusinessMemberships } = await import("../services/businessMembership.js");
  const approve = f => request(`/admin/business-membership/${f.business._id}`, admin, "PATCH", { verification: "approved", reason: "Reviewed local business evidence" });
  const webhook = async f => {
    const body = JSON.stringify({ type: "payment.succeeded", token: `evt_${f.order.safepayTracker}`, data: { tracker: f.order.safepayTracker, state: "TRACKER_ENDED", amount: f.order.amountPaisas, currency: "PKR" } });
    return fetch(api + "/billing/webhook/safepay", { method: "POST", headers: { "Content-Type": "application/json", "X-SFPY-SIGNATURE": createHmac("sha512", process.env.SAFEPAY_SANDBOX_WEBHOOK_SECRET).update(body).digest("hex") }, body });
  };
  const activeOnce = async f => {
    const business = await BusinessMembership.findById(f.business._id);
    const order = await PaymentOrder.findById(f.order._id);
    assert.equal(order.status, "paid"); assert.equal(order.fulfillment.status, "active");
    assert.equal(+business.expiresAt, +order.fulfillment.activatedAt + 30 * 86400000);
    assert.equal(business.requiresActivationApproval, false);
    assert.equal(await db.collection("inspectionproviders").countDocuments({ owner: f.user._id }), 1);
    assert.equal(await db.collection("notifications").countDocuments({ "metadata.business": String(f.business._id), "metadata.event": "membership_activated" }), 1);
    const state = (await (await request("/business-membership/me", f.user)).json()).data;
    assert.equal(state.eligibility.auctions, true); assert.equal(state.eligibility.inspections, true);
    assert.equal(state.onboarding.paymentMessage, undefined);
    assert.equal((await db.collection("inspectionproviders").findOne({ owner: f.user._id })).setupComplete, false);
    return +business.expiresAt;
  };
  await t.test("new dealer applications default to automatic activation and preserve an existing legacy hold", async () => {
    const user = await insert("users", { name: marker + " new application", email: marker + ".new@example.test", role: "dealer", status: "active", isEmailVerified: true });
    const response = await request("/business-membership/application", user, "POST", { kind: "dealer", name: "Automatic local business" });
    assert.equal(response.status, 200); const business = await BusinessMembership.findOne({ owner: user._id });
    assert.equal(business.requiresActivationApproval, false); assert.equal(business.verification, "pending"); assert.ok(!business.expiresAt);
    await BusinessMembership.updateOne({ _id: business._id }, { $set: { requiresActivationApproval: true } });
    assert.equal((await request("/business-membership/application", user, "POST", { kind: "dealer", name: "Repeated local application" })).status, 200);
    assert.equal((await BusinessMembership.findById(business._id)).requiresActivationApproval, true);
  });
  await t.test("automatic activation: pay then approve verification fulfills and provisions once", async () => {
    const f = await fixture(); assert.equal((await webhook(f)).status, 204);
    assert.ok(!(await BusinessMembership.findById(f.business._id)).expiresAt);
    assert.equal((await approve(f)).status, 200); const end = await activeOnce(f);
    assert.equal((await webhook(f)).status, 204); assert.equal(+(await BusinessMembership.findById(f.business._id)).expiresAt, end);
  });
  await t.test("automatic activation: approve verification then pay fulfills without another Admin decision", async () => {
    const f = await fixture(); assert.equal((await approve(f)).status, 200);
    assert.ok(!(await BusinessMembership.findById(f.business._id)).expiresAt);
    assert.equal((await webhook(f)).status, 204); await activeOnce(f);
  });
  await t.test("automatic activation: concurrent approval, five signed webhooks and both recovery paths extend once", async () => {
    const f = await fixture();
    const [approval, ...deliveries] = await Promise.all([approve(f), ...Array.from({ length: 5 }, () => webhook(f)), fulfillBusinessMembership(f.order._id), reconcilePaidBusinessMemberships(new Date(), [f.order._id])]);
    assert.equal(approval.status, 200); assert.ok(deliveries.slice(0, 5).every(r => r.status === 204));
    await reconcilePaidBusinessMemberships(new Date(), [f.order._id]); await activeOnce(f);
  });
  for (const membership of ["suspended", "cancelled"]) await t.test(`automatic activation: paid ${membership} dealer remains locked`, async () => {
    const f = await fixture("approved"); await BusinessMembership.updateOne({ _id: f.business._id }, { $set: { membership } });
    assert.equal((await webhook(f)).status, 204); await reconcilePaidBusinessMemberships(new Date(), [f.order._id]);
    assert.equal((await PaymentOrder.findById(f.order._id)).status, "paid"); assert.ok(!(await BusinessMembership.findById(f.business._id)).expiresAt);
    assert.equal(await db.collection("inspectionproviders").countDocuments({ owner: f.user._id }), 0);
    const state = (await (await request("/business-membership/me", f.user)).json()).data;
    assert.equal(state.eligibility.auctions, false); assert.equal(state.eligibility.inspections, false);
    assert.equal(state.onboarding.paymentMessage, "Payment received. Contact support about your membership status.");
  });
  await t.test("automatic activation: approved unpaid dealer stays locked and authorized free email still needs Admin grant", async () => {
    const f = await fixture(); process.env.FREE_MEMBERSHIP_EMAIL = f.user.email;
    assert.equal((await approve(f)).status, 200); assert.ok(!(await BusinessMembership.findById(f.business._id)).expiresAt);
    await fulfillBusinessMembership(f.order._id); await reconcilePaidBusinessMemberships(new Date(), [f.order._id]);
    assert.ok(!(await BusinessMembership.findById(f.business._id)).expiresAt);
    const { BusinessMembershipPlan } = await import("../models/businessMembershipModel.js");
    const plan = await BusinessMembershipPlan.create({ name: marker + " free grant plan", period: "monthly", pricePaisas: 500000, durationDays: 30, active: true });
    const other = await fixture("approved");
    assert.equal((await request(`/admin/business-membership/${other.business._id}/complimentary-grant`, admin, "POST", { planId: plan.id, reason: "Unauthorized email rejected" })).status, 403);
    assert.equal((await request(`/admin/business-membership/${f.business._id}/complimentary-grant`, admin, "POST", { planId: plan.id, reason: "Pending checkout must be resolved" })).status, 409);
    await PaymentOrder.updateOne({ _id: f.order._id }, { $set: { status: "cancelled" }, $unset: { checkoutReserved: 1 } });
    assert.equal((await request(`/admin/business-membership/${f.business._id}/complimentary-grant`, admin, "POST", { planId: plan.id, reason: "Explicit authorized local grant" })).status, 201);
    assert.ok((await BusinessMembership.findById(f.business._id)).expiresAt > new Date());
    assert.equal((await PaymentOrder.findById(f.order._id)).status, "cancelled");
  });
  await t.test("existing legacy hold stays locked and concurrent manual approval/webhooks/recovery fulfill once", async () => {
    const f = await fixture("approved"); await BusinessMembership.updateOne({ _id: f.business._id }, { $set: { requiresActivationApproval: true } });
    assert.equal((await webhook(f)).status, 204); assert.ok(!(await BusinessMembership.findById(f.business._id)).expiresAt);
    const state = (await (await request("/business-membership/me", f.user)).json()).data;
    assert.equal(state.onboarding.paymentMessage, "Payment received. Contact support to activate your existing membership application.");
    const [approval] = await Promise.all([request(`/admin/business-membership/${f.business._id}`, admin, "PATCH", { approveActivation: true, reason: "Existing legacy record only" }), ...Array.from({ length: 5 }, () => webhook(f)), fulfillBusinessMembership(f.order._id), reconcilePaidBusinessMemberships(new Date(), [f.order._id])]);
    assert.equal(approval.status, 200); await activeOnce(f);
  });
  await t.test("a completed payment becomes paid on dashboard read but pending verification never activates access", async () => {
    const f = await fixture(); const response = await request("/business-membership/me", f.user); assert.equal(response.status, 200);
    const { data } = await response.json(); assert.equal(data.orders[0].status, "paid"); assert.equal(data.business.verification, "pending"); assert.equal(data.business.badge, false);
    assert.equal(data.onboarding.membership, "pending_approval"); assert.equal(data.onboarding.paymentMessage, "Payment received. Admin approval is pending.");
    assert.equal(data.eligibility.auctions, false); assert.equal(data.eligibility.inspections, false);
    const order = await db.collection("paymentorders").findOne({ _id: f.order._id }); assert.equal(order.payment.verificationSource, "safepay_tracker"); assert.ok(order.payment.verifiedAt); assert.ok(!order.fulfillment?.status);
    const overview = (await (await request("/admin/business-membership", admin)).json()).data;
    assert.ok(overview.pendingFulfillmentOrders.some(order => order._id === String(f.order._id)));
    const notices = await db.collection("notifications").find({ "metadata.business": String(f.business._id), "metadata.event": { $in: ["payment_received", "payment_received_admin"] } }).toArray(); assert.equal(notices.length, 2);
  });
  await t.test("five concurrent refreshes and a later signed webhook extend a renewal exactly once", async () => {
    const f = await fixture("approved", true); const end = +f.business.expiresAt + 30 * 86400000;
    const results = await Promise.all(Array.from({ length: 5 }, () => request(`/business-membership/orders/${f.order._id}/refresh`, f.user, "POST")));
    assert.ok(results.every(result => result.status === 200)); assert.equal(+(await BusinessMembership.findById(f.business._id)).expiresAt, end);
    assert.equal(await db.collection("inspectionproviders").countDocuments({ owner: f.user._id }), 1);
    const body = JSON.stringify({ type: "payment.succeeded", token: `evt_${marker}`, data: { tracker: f.order.safepayTracker, state: "TRACKER_ENDED", amount: 500000, currency: "PKR" } });
    const signature = createHmac("sha512", process.env.SAFEPAY_SANDBOX_WEBHOOK_SECRET).update(body).digest("hex");
    const delivered = await fetch(api + "/billing/webhook/safepay", { method: "POST", headers: { "Content-Type": "application/json", "X-SFPY-SIGNATURE": signature }, body });
    assert.equal(delivered.status, 204); assert.equal(+(await BusinessMembership.findById(f.business._id)).expiresAt, end);
    assert.equal(await db.collection("notifications").countDocuments({ "metadata.business": String(f.business._id), "metadata.event": "membership_renewed" }), 1);
  });
  await t.test("mismatched amount/currency/reference/environment/mode or reporter failure never marks an order paid", async () => {
    for (const change of [{ token: "track_other" }, { environment: "production" }, { mode: "subscription" }, { purchase_totals: { quote_amount: { amount: 1, currency: "PKR" } } }, { purchase_totals: { quote_amount: { amount: 500000, currency: "USD" } } }, new Error("fixture reporter unavailable")]) {
      const f = await fixture("approved"); trackers.set(f.order.safepayTracker, change instanceof Error ? change : { ...trackers.get(f.order.safepayTracker), ...change });
      const r = await request(`/business-membership/orders/${f.order._id}/refresh`, f.user, "POST"); assert.equal(r.status, change instanceof Error ? 502 : 200);
      assert.equal((await PaymentOrder.findById(f.order._id)).status, "awaiting_payment"); assert.ok(!(await BusinessMembership.findById(f.business._id)).expiresAt);
    }
  });
  await t.test("an existing legacy activation hold remains mandatory after verified payment", async () => {
    const f = await fixture("approved"); await BusinessMembership.updateOne({ _id: f.business._id }, { $set: { requiresActivationApproval: true } });
    assert.equal((await request(`/business-membership/orders/${f.order._id}/refresh`, f.user, "POST")).status, 200);
    assert.equal((await PaymentOrder.findById(f.order._id)).status, "paid"); assert.ok(!(await BusinessMembership.findById(f.business._id)).expiresAt);
    const approve = await request(`/admin/business-membership/${f.business._id}`, admin, "PATCH", { approveActivation: true, reason: "QA explicit approval" });
    assert.equal(approve.status, 200); const end = +(await BusinessMembership.findById(f.business._id)).expiresAt; assert.ok(end > Date.now());
    await request(`/business-membership/orders/${f.order._id}/refresh`, f.user, "POST"); assert.equal(+(await BusinessMembership.findById(f.business._id)).expiresAt, end);
  });
  await t.test("two scheduler instances claim a pending check once; cancelled checkout stays unpaid", async () => {
    const f = await fixture("approved"); const before = reporterCalls;
    await Promise.all([reconcileAwaitingBusinessPayments(new Date(), [f.order._id]), reconcileAwaitingBusinessPayments(new Date(), [f.order._id])]);
    assert.equal(reporterCalls - before, 1); assert.equal((await PaymentOrder.findById(f.order._id)).status, "paid");
    const cancelled = await fixture(); trackers.get(cancelled.order.safepayTracker).state = "TRACKER_CANCELLED";
    await reconcileBusinessPayment(await PaymentOrder.findById(cancelled.order._id).select("+safepayTracker"));
    assert.equal((await PaymentOrder.findById(cancelled.order._id)).status, "cancelled"); assert.ok(!(await BusinessMembership.findById(cancelled.business._id)).expiresAt);
  });
  await t.test("anonymous and another dealer cannot refresh a customer's order", async () => {
    const f = await fixture(), other = await fixture();
    assert.equal((await request(`/business-membership/orders/${f.order._id}/refresh`, null, "POST")).status, 401);
    assert.equal((await request(`/business-membership/orders/${f.order._id}/refresh`, other.user, "POST")).status, 404);
  });
  await t.test("background batches reach newer orders instead of repeatedly checking the oldest ten", async () => {
    const orders = [];
    for (let n = 0; n < 12; n++) {
      const f = await fixture(); trackers.get(f.order.safepayTracker).state = "TRACKER_PENDING"; orders.push(f.order._id);
    }
    const now = new Date();
    await reconcileAwaitingBusinessPayments(now, orders);
    assert.equal(await PaymentOrder.countDocuments({ _id: { $in: orders }, "payment.nextStatusCheckAt": { $exists: true } }), 10);
    await reconcileAwaitingBusinessPayments(new Date(+now + 61000), orders);
    assert.equal(await PaymentOrder.countDocuments({ _id: { $in: orders }, "payment.nextStatusCheckAt": { $exists: true } }), 12);
    assert.equal(await PaymentOrder.countDocuments({ _id: { $in: orders }, status: "paid" }), 0);
  });
  if (process.env.SELLO_PAYMENT_BROWSER === "true") await t.test("payment confirmation and Admin approval synchronize in real browser UI", { timeout: 120000 }, async browserTest => {
    const { preview } = await import("../../client/node_modules/vite/dist/node/index.js"), { chromium } = await import("playwright");
    const { fileURLToPath } = await import("node:url"), { mkdir, writeFile } = await import("node:fs/promises"), { tmpdir } = await import("node:os");
    const root = fileURLToPath(new URL("../../client/", import.meta.url)), previous = process.cwd(); process.chdir(root);
    const vite = await preview({ root, mode: "sandbox", preview: { host: "127.0.0.1", port: 5281, strictPort: false, proxy: { "/api": { target: new URL(api).origin }, "/socket.io": { target: new URL(api).origin, ws: true } } } });
    const origin = `http://127.0.0.1:${vite.httpServer.address().port}`, browser = await chromium.launch({ channel: "chrome" });
    const evidence = join(tmpdir(), marker); await mkdir(evidence, { recursive: true }); const rows = [];
    browserTest.after(async () => { await browser.close(); vite.httpServer.closeAllConnections(); await new Promise(resolve => vite.httpServer.close(resolve)); process.chdir(previous); await writeFile(join(evidence, "results.json"), JSON.stringify(rows, null, 2)); });
    const contextFor = async (user, width) => {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      await context.addInitScript(({ access, user }) => { localStorage.setItem("token", access); localStorage.setItem("user", JSON.stringify(user)); }, { access: token(user), user: { _id: String(user._id), role: user.role, status: "active", name: marker } }); return context;
    };
    for (const width of [1366, 390]) await browserTest.test(`${width}: paid message replaces Resume; Admin approval activates once`, async () => {
      const f = await fixture(); trackers.get(f.order.safepayTracker).state = "TRACKER_PENDING";
      await BusinessMembership.updateOne({ _id: f.business._id }, { $set: { requiresActivationApproval: true } });
      const context = await contextFor(f.user, width), page = await context.newPage(); page.setDefaultTimeout(20000);
      try {
        await page.goto(origin + "/dealer/dashboard?tab=membership"); await page.getByRole("button", { name: "Resume payment", exact: true }).waitFor();
        await page.screenshot({ path: join(evidence, `before-${width}.png`), fullPage: true });
        trackers.get(f.order.safepayTracker).state = "TRACKER_ENDED";
        await page.getByRole("button", { name: "Check payment status", exact: true }).click();
        await page.getByText("Payment received. Admin approval is pending.", { exact: true }).first().waitFor();
        assert.equal(await page.getByRole("button", { name: "Resume payment", exact: true }).count(), 0);
        await page.screenshot({ path: join(evidence, `paid-pending-approval-${width}.png`), fullPage: true });
        const adminContext = await contextFor(admin, width);
        try {
          const adminPage = await adminContext.newPage(); adminPage.setDefaultTimeout(20000); await adminPage.goto(origin + "/admin/business-membership");
          await adminPage.getByRole("heading", { name: "Paid orders awaiting activation", exact: true }).waitFor();
          const card = adminPage.locator("article").filter({ has: adminPage.getByRole("heading", { name: `${f.business.name} · dealer`, exact: true }) });
          await card.getByRole("button", { name: "Verification → approved", exact: true }).click(); await card.getByLabel("Decision reason").fill("Local payment reconciliation verification");
          const verified = adminPage.waitForResponse(response => response.url().endsWith(`/business-membership/${f.business._id}`) && response.request().method() === "PATCH" && response.status() === 200);
          await card.getByRole("button", { name: "Confirm approved", exact: true }).click(); await verified;
          await adminPage.getByRole("combobox", { name: "Verification status", exact: true }).selectOption("all");
          await card.getByRole("button", { name: "Approve paid membership activation", exact: true }).click();
          await card.getByLabel("Decision reason").fill("Local explicit paid activation approval");
          const activated = adminPage.waitForResponse(response => response.url().endsWith(`/business-membership/${f.business._id}`) && response.request().method() === "PATCH" && response.status() === 200);
          await card.getByRole("button", { name: "Confirm activation", exact: true }).click(); await activated;
          await adminPage.screenshot({ path: join(evidence, `admin-${width}.png`), fullPage: true });
        } finally { await adminContext.close(); }
        await page.reload(); await page.getByText("Verified Business", { exact: true }).waitFor();
        const state = (await (await request("/business-membership/me", f.user)).json()).data;
        assert.equal(state.eligibility.auctions, true); assert.equal(state.eligibility.inspections, true);
        assert.equal((await PaymentOrder.findById(f.order._id)).fulfillment.status, "active");
        assert.equal(await db.collection("notifications").countDocuments({ "metadata.business": String(f.business._id), "metadata.event": "membership_activated" }), 1);
        await page.screenshot({ path: join(evidence, `active-${width}.png`), fullPage: true }); rows.push({ width, paidMessage: true, noResume: true, adminApproval: true, bothFeatures: true });
      } finally { await context.close(); }
    });
    console.log(`Payment reconciliation browser evidence: ${evidence}`);
  });
});
