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

test("completed Safepay membership payments recover without a webhook on guarded sello_test", { timeout: 540000 }, async t => {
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
  const admin = await insert("users", { name: marker + " admin", email: marker + ".admin@example.test", role: "admin", adminRole: "Owner", status: "active" });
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
  await t.test("automatic activation: approved unpaid dealer stays locked until Admin grants a free membership", async () => {
    const f = await fixture();
    assert.equal((await approve(f)).status, 200); assert.ok(!(await BusinessMembership.findById(f.business._id)).expiresAt);
    await fulfillBusinessMembership(f.order._id); await reconcilePaidBusinessMemberships(new Date(), [f.order._id]);
    assert.ok(!(await BusinessMembership.findById(f.business._id)).expiresAt);
    const other = await fixture("approved");
    const grant = (id, user, body) => request(`/admin/business-membership/${id}/free-membership`, user, "POST", body);
    assert.equal((await grant(other.business._id, other.user, { noExpiry: true, reason: "Not an Admin" })).status, 403);
    assert.equal((await grant(other.business._id, admin, { noExpiry: true })).status, 400, "A reason is mandatory");
    assert.equal((await webhook(other)).status, 204);
    assert.equal((await grant(other.business._id, admin, { noExpiry: true, reason: "Must not replace a paid term" })).status, 409);
    await PaymentOrder.updateOne({ _id: f.order._id }, { $set: { status: "cancelled" }, $unset: { checkoutReserved: 1 } });
    assert.equal((await request(`/admin/business-membership/${f.business._id}/free-membership`, admin, "POST", { durationDays: 30, reason: "Explicit authorized local grant" })).status, 201);
    assert.ok((await BusinessMembership.findById(f.business._id)).expiresAt > new Date());
    assert.equal((await PaymentOrder.findById(f.order._id)).status, "cancelled");
  });
  await t.test("an old hold needs a verified payment, and concurrent webhooks and recovery fulfill it once", async () => {
    const f = await fixture("approved"); await BusinessMembership.updateOne({ _id: f.business._id }, { $set: { requiresActivationApproval: true } });
    await fulfillBusinessMembership(f.order._id); await reconcilePaidBusinessMemberships(new Date(), [f.order._id]);
    const unpaid = await BusinessMembership.findById(f.business._id); assert.ok(!unpaid.expiresAt); assert.equal(unpaid.requiresActivationApproval, true);
    await Promise.all([...Array.from({ length: 5 }, () => webhook(f)), fulfillBusinessMembership(f.order._id), reconcilePaidBusinessMemberships(new Date(), [f.order._id])]);
    await activeOnce(f); assert.equal((await BusinessMembership.findById(f.business._id)).requiresActivationApproval, false);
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
  await t.test("approved documents and a verified payment end an old activation hold", async () => {
    const f = await fixture("approved"); await BusinessMembership.updateOne({ _id: f.business._id }, { $set: { requiresActivationApproval: true } });
    assert.equal((await request(`/business-membership/orders/${f.order._id}/refresh`, f.user, "POST")).status, 200);
    const active = await BusinessMembership.findById(f.business._id); const end = +active.expiresAt;
    assert.ok(end > Date.now()); assert.equal(active.requiresActivationApproval, false);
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
  await t.test("one payment configuration: four methods at every checkout, manual receipts wait for an Admin, inspections from payment to payout", { timeout: 200000 }, async part => {
    const people = {};
    for (const key of ["finance", "customer", "seller", "provider"]) people[key] = await insert("users", { name: `${marker} ${key}`, email: `${marker}.${key}@example.test`,
      role: key === "finance" ? "admin" : key === "provider" ? "dealer" : "individual", ...(key === "finance" && { adminRole: "Owner" }), status: "active", isEmailVerified: true, dealerInfo: { verified: true } });
    const { finance, customer, seller, provider: providerUser } = people;
    const json = async (path, user, method, body, status = 200, headers = {}) => {
      const response = await fetch(api + path, { method: method || "GET", headers: { Authorization: `Bearer ${token(user)}`, ...(body && { "Content-Type": "application/json" }), ...headers }, body: body && JSON.stringify(body) });
      const text = await response.text(); assert.equal(response.status, status, `${method || "GET"} ${path}: ${text.slice(0, 300)}`); return text ? JSON.parse(text) : null;
    };
    let shot = 0;
    const receipt = () => Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.from(`${marker}-${++shot}`)]);
    const send = async (path, user, fields, file = receipt(), headers = {}) => {
      const body = new FormData(); for (const [key, value] of Object.entries(fields)) body.append(key, value);
      if (file) body.append("receipt", new Blob([file], { type: "image/png" }), "receipt.png");
      const response = await fetch(api + path, { method: "POST", headers: { Authorization: `Bearer ${token(user)}`, ...headers }, body });
      return { status: response.status, body: await response.json() };
    };
    const { AuctionSettings, TokenPayment, WalletTransaction } = await import("../models/auctionModel.js");
    const { Deposit, Wallet } = await import("../models/paymentModel.js");
    const { InspectionProvider, MarketplaceInspectionBooking: Booking } = await import("../models/inspectionMarketplaceModel.js");
    const { invalidateAuctionSettingsCache } = await import("../services/auctionEngine.js");
    const earlier = (await AuctionSettings.findOne().sort({ updatedAt: -1 }).lean())?.paymentAccounts || [];
    const setAccounts = (accounts) => json("/payments/admin/auction-finance/paymentAccounts", admin, "PUT", { accounts, reason: "Local test accounts" });
    part.after(async () => { await AuctionSettings.updateOne({}, { $set: { paymentAccounts: earlier } }); invalidateAuctionSettingsCache(); });
    const ids = ["safepay", "jazzcash", "easypaisa", "bank_transfer"];
    const account = (method, enabled = true) => ({ method, accountName: "QA TITLE", accountValue: `QA-${method}`, instructions: "QA note", enabled });
    const review = (id, action, user = admin, status = 200) => json(`/billing/admin/manual-payments/${id}/review`, user, "PATCH", { action, reason: `Local ${action}` }, status);
    // Two people: Finance records the money, the Admin approves it.
    const approve = async (id) => { assert.equal((await review(id, "approve", finance)).data.waitsForSecondPerson, true); return review(id, "approve"); };

    await part.test("without saved accounts every method is still listed, closed, with no invented number", async () => {
      await setAccounts([]);
      for (const [path, read] of [["/payment-methods", (body) => body.data], ["/auctions/token-payment/meta", (body) => body.data.paymentMethods], ["/featured/packages", (body) => body.paymentMethods]]) {
        const methods = read(await json(path, customer)); assert.deepEqual(methods.map((row) => row.id), ids, path);
        for (const row of methods.slice(1)) { assert.equal(row.available, false); assert.equal(row.accountValue, undefined); }
      }
      assert.equal((await fetch(api + "/payment-methods")).status, 401);
      const finances = (await json("/payments/admin/auction-finance", admin)).data;
      assert.equal(finances.readyAccounts, undefined, "no account number comes from the code");
      await json("/payments/admin/auction-finance", customer, "GET", undefined, 403);
      assert.equal(finances.paymentAccounts.accounts.length, 0);
      assert.equal((await send("/business-membership/receipt", customer, { method: "jazzcash", reference: "QA-CLOSED-1" })).status, 409);
    });
    await part.test("SELLO's own accounts: saved switched off they stay hidden, switched on each shows its own title and details", async () => {
      const own = [["jazzcash", "QA OWNER", "QA-WALLET-1"], ["easypaisa", "QA OWNER", "QA-WALLET-2"], ["bank_transfer", "QA COMPANY", "QA BANK | A/C: QA-ACCOUNT | IBAN: QA-IBAN"]];
      const paths = [["/payment-methods", (body) => body.data], ["/auctions/token-payment/meta", (body) => body.data.paymentMethods], ["/featured/packages", (body) => body.paymentMethods]];
      const save = (enabled) => setAccounts(own.map(([method, accountName, accountValue]) => ({ method, accountName, accountValue, enabled })));
      await save(false);
      for (const [path, read] of paths) {
        const body = await json(path, customer); assert.deepEqual(read(body).map((row) => row.id), ids);
        for (const row of own) assert.equal(JSON.stringify(body).includes(row[2]), false, "a closed account is never sent to customers");
      }
      assert.equal((await send("/business-membership/receipt", customer, { method: "bank_transfer", reference: "QA-CLOSED-2" })).status, 409);
      await save(true);
      for (const [path, read] of paths) {
        const methods = read(await json(path, customer));
        assert.deepEqual(methods.slice(1).map((row) => [row.id, row.available, row.accountName, row.accountValue]), own.map(([method, name, value]) => [method, true, name, value]), path);
      }
    });
    await part.test("an account that is switched on appears at every checkout from one place", async () => {
      await setAccounts([account("jazzcash"), account("easypaisa"), account("bank_transfer", false)]);
      for (const [path, read] of [["/payment-methods", (body) => body.data], ["/auctions/token-payment/meta", (body) => body.data.paymentMethods], ["/featured/packages", (body) => body.paymentMethods]]) {
        const methods = read(await json(path, customer));
        assert.deepEqual(methods.map((row) => [row.id, row.id === "safepay" || row.available]), [["safepay", true], ["jazzcash", true], ["easypaisa", true], ["bank_transfer", false]]);
        assert.equal(methods[1].accountValue, "QA-jazzcash"); assert.equal(methods[1].instructions, "QA note"); assert.equal(methods[3].accountValue, undefined);
      }
    });

    await part.test("Business Membership by receipt: pending, rejected with a reason, sent again, approved once", async () => {
      const f = await fixture("approved"); await db.collection("paymentorders").deleteOne({ _id: f.order._id });
      const plan = await insert("businessmembershipplans", { name: marker + " plan", period: "monthly", durationDays: 30, graceDays: 0, pricePaisas: 500000, discountPaisas: 0, benefits: [], active: true, createdAt: new Date() });
      const plans = await db.collection("businessmembershipplans").find({ active: true, _id: { $ne: plan._id }, archivedAt: { $exists: false } }).project({ _id: 1 }).toArray();
      await db.collection("businessmembershipplans").updateMany({ _id: { $in: plans.map((row) => row._id) } }, { $set: { active: false } });
      try {
        const key = { "Idempotency-Key": marker + "manual1" }, base = { planId: String(plan._id), method: "jazzcash" };
        assert.equal((await send("/business-membership/receipt", f.user, { ...base, reference: "abc" }, receipt(), key)).status, 400);
        assert.equal((await send("/business-membership/receipt", f.user, { ...base, reference: marker + "M1" }, null, key)).status, 400);
        assert.equal((await send("/business-membership/receipt", f.user, { ...base, reference: marker + "M1" }, Buffer.from("not an image"), key)).status, 400);
        assert.equal(await PaymentOrder.countDocuments({ buyer: f.user._id }), 0, "a bad receipt must not leave an order");
        assert.equal((await send("/business-membership/receipt", f.user, { ...base, reference: marker + "M1" }, receipt(), key)).status, 201);
        const order = await PaymentOrder.findOne({ buyer: f.user._id });
        assert.equal(order.status, "manual_review"); assert.equal(order.amountPaisas, 500000); assert.equal(order.payment?.verifiedAt, undefined);
        assert.ok(!(await BusinessMembership.findById(f.business._id)).expiresAt, "a receipt alone never activates a membership");
        const mine = (await json("/business-membership/me", f.user)).data; assert.equal(mine.eligibility.auctions, false); assert.equal(mine.orders[0].manualPayment.method, "jazzcash");
        assert.equal(JSON.stringify(mine).includes("receiptHash"), false);
        assert.equal((await send("/business-membership/receipt", f.user, { ...base, reference: marker + "M2" }, receipt(), { "Idempotency-Key": marker + "manual2" })).status, 409, "one receipt at a time");
        assert.equal((await send("/business-membership/receipt", customer, { ...base, reference: (marker + "M1").toUpperCase() }, receipt(), key)).status, 409, "the same transfer cannot pay twice");
        await review(order.id, "approve", customer, 403); await review(order.id, "approve", f.user, 403);
        const list = (await json("/billing/admin/manual-payments?status=manual_review", finance)).data.orders; assert.ok(list.some((row) => row._id === order.id)); assert.equal(JSON.stringify(list).includes('"receipt":'), false);
        const file = await fetch(`${api}/billing/admin/manual-payments/${order.id}/receipt`, { headers: { Authorization: `Bearer ${token(finance)}` } });
        assert.equal(file.status, 200); assert.equal(file.headers.get("content-type"), "image/png");
        assert.equal((await fetch(`${api}/billing/admin/manual-payments/${order.id}/receipt`, { headers: { Authorization: `Bearer ${token(f.user)}` } })).status, 403);
        await review(order.id, "reject");
        assert.equal((await PaymentOrder.findById(order.id)).status, "rejected"); assert.ok(!(await BusinessMembership.findById(f.business._id)).expiresAt);
        assert.equal((await send("/business-membership/receipt", f.user, { ...base, reference: marker + "M1" }, receipt(), { "Idempotency-Key": marker + "manual3" })).status, 201);
        const again = await PaymentOrder.findOne({ buyer: f.user._id, status: "manual_review" });
        assert.equal((await review(again.id, "approve", finance)).data.waitsForSecondPerson, true);
        const recorded = await PaymentOrder.findById(again.id); assert.equal(recorded.status, "manual_review"); assert.equal(String(recorded.manualPayment.received.by), String(finance._id)); assert.equal(recorded.payment?.verifiedAt, undefined);
        assert.ok(!(await BusinessMembership.findById(f.business._id)).expiresAt, "one person alone starts nothing");
        await review(again.id, "approve", finance, 403); assert.equal((await PaymentOrder.findById(again.id)).status, "manual_review", "the same person cannot approve");
        assert.equal(JSON.stringify((await json("/business-membership/me", f.user)).data).includes("received"), false, "the customer does not see staff names");
        await review(again.id, "approve"); const end = +(await BusinessMembership.findById(f.business._id)).expiresAt; assert.ok(end > Date.now() + 29 * 86400000);
        await review(again.id, "approve"); assert.equal(+(await BusinessMembership.findById(f.business._id)).expiresAt, end, "a second approval adds nothing");
        await review(again.id, "reject", admin, 409);
        assert.equal(await db.collection("notifications").countDocuments({ recipient: f.user._id, title: { $in: ["Payment receipt received", "Payment not confirmed", "Payment confirmed"] } }), 4);
        const log = await db.collection("auditlogs").find({ "details.orderId": again.id }).toArray();
        assert.deepEqual(log.map((row) => [row.details.operation, String(row.actor?._id || row.actor || row.user)]).filter(([name]) => /^manual_payment/.test(name)), [["manual_payment_recorded", String(finance._id)], ["manual_payment_reviewed", String(admin._id)]]);
      } finally { await db.collection("businessmembershipplans").updateMany({ _id: { $in: plans.map((row) => row._id) } }, { $set: { active: true } }); }
    });
    await part.test("a manual membership payment that never started is returned with a transfer reference", async () => {
      const f = await fixture("pending"); await db.collection("paymentorders").updateOne({ _id: f.order._id }, { $set: { status: "paid", manualPayment: { method: "easypaisa", reference: marker + "R" } }, $unset: { safepayTracker: 1, safepayEnvironment: 1 } });
      const path = `/admin/business-membership/orders/${f.order._id}/refund`;
      await json(path, admin, "POST", { reason: "Local refund" }, 400);
      assert.equal((await json(path, admin, "POST", { reason: "Local refund", reference: marker + "BACK" })).data.status, "refunded");
      const saved = await PaymentOrder.findById(f.order._id); assert.equal(saved.status, "refunded"); assert.equal(saved.adjustment.reference, marker + "BACK");
    });

    await part.test("Featured Listing by receipt starts only after the Admin check", async () => {
      const pkg = await insert("featuredpackages", { name: marker, pricePaisas: 100000, discountPaisas: 0, durationDays: 7, placements: ["homepage"], benefits: [], active: true, __v: 0, createdAt: new Date() });
      const car = await insert("cars", { title: marker, make: "Toyota", model: "Corolla", year: 2020, price: 1000000, vehicleType: "Car", postedBy: seller._id, status: "active", isApproved: true, images: [], createdAt: new Date() });
      const order = (await json("/featured/orders", seller, "POST", { carId: String(car._id), packageId: String(pkg._id) }, 201, { "Idempotency-Key": marker + "featured" })).data;
      assert.equal((await send(`/featured/orders/${order._id}/receipt`, seller, { method: "bank_transfer", reference: marker + "F0" })).status, 409, "a closed method is refused");
      assert.equal((await send(`/featured/orders/${order._id}/receipt`, customer, { method: "easypaisa", reference: marker + "F1" })).status, 404);
      assert.equal((await send(`/featured/orders/${order._id}/receipt`, seller, { method: "easypaisa", reference: marker + "F1" })).status, 201);
      assert.equal((await db.collection("cars").findOne({ _id: car._id })).paidFeatured, undefined);
      await review(order._id, "approve", finance); assert.equal((await db.collection("cars").findOne({ _id: car._id })).paidFeatured, undefined, "one person alone starts nothing"); await review(order._id, "approve"); assert.ok((await db.collection("cars").findOne({ _id: car._id })).paidFeatured.expiresAt > new Date());
    });

    const allDay = Array.from({ length: 7 }, (_, weekday) => ({ weekday, opens: 0, closes: 1440 }));
    await insert("businessmemberships", { owner: providerUser._id, name: providerUser.name, kind: "dealer", membership: "enabled", verification: "approved", history: [], createdAt: new Date(), startsAt: new Date(Date.now() - 86400000), expiresAt: new Date(Date.now() + 30 * 86400000) });
    const inspector = await InspectionProvider.create({ owner: providerUser._id, kind: "dealer", status: "approved", setupComplete: true, name: marker + " garage", city: "Lahore", address: "QA road", hours: allDay, capacity: 20,
      slotMinutes: 30, bufferMinutes: 0, cancellationHours: 2, vehicleCategories: ["Car"], services: [{ name: "Full", pricePaisas: 500000, durationMinutes: 30, modes: ["onsite"], active: true }] });
    let hour = 0;
    const book = async () => {
      const start = new Date(Math.ceil(Date.now() / 3600000) * 3600000 + (24 + (hour += 1)) * 3600000);
      return (await json("/inspection-marketplace/bookings", customer, "POST", { providerId: inspector.id, serviceId: inspector.services[0].id, mode: "onsite", start: start.toISOString(),
        vehicle: { category: "Car", make: "Toyota", model: "Corolla", year: 2020, mileage: 60000 }, contact: { name: "QA customer", phone: "+923001234567" } }, 201, { "Idempotency-Key": `${marker}b${hour}` })).data;
    };
    const paidBooking = async (tag) => {
      const booking = await book(); assert.equal(booking.status, "held");
      const sent = await send(`/inspection-marketplace/bookings/${booking.id}/receipt`, customer, { method: "easypaisa", reference: marker + tag }); assert.equal(sent.status, 201, JSON.stringify(sent.body));
      const held = await Booking.findById(booking.id); assert.equal(held.status, "held"); assert.equal(+held.holdUntil, +held.startsAt, "the time stays reserved during the check");
      return { booking, order: await PaymentOrder.findById(held.order) };
    };
    const accept = (id) => json(`/inspection-marketplace/provider/bookings/${id}/decision`, providerUser, "PATCH", { action: "accepted" });

    await part.test("inspection receipt: pending is not confirmed, a rejection frees the time", async () => {
      const { booking, order } = await paidBooking("I0"); assert.equal(order.status, "manual_review");
      await json(`/inspection-marketplace/provider/bookings/${booking.id}/decision`, providerUser, "PATCH", { action: "accepted" }, 409);
      await json(`/inspection-marketplace/bookings/${booking.id}/cancel`, customer, "PATCH", {}, 409);
      await review(order.id, "reject"); assert.equal((await Booking.findById(booking.id)).status, "expired");
      const seen = (await json("/inspection-marketplace/my-bookings", customer)).data.find((row) => row.id === booking.id); assert.equal(seen.paymentStatus, "rejected"); assert.match(seen.paymentNote, /Local reject/);
    });
    await part.test("a receipt that is checked after the booked time gives a new time or a refund, never a lost payment", async () => {
      const { booking, order } = await paidBooking("I1"); await Booking.updateOne({ _id: booking.id }, { $set: { holdUntil: new Date(Date.now() - 1000) } });
      const { expireInspectionPaymentHolds } = await import("../services/inspectionHoldExpiry.js"); await expireInspectionPaymentHolds();
      assert.equal((await Booking.findById(booking.id)).status, "expired"); assert.equal((await PaymentOrder.findById(order.id)).status, "manual_review");
      await approve(order.id); assert.equal((await Booking.findById(booking.id)).status, "needs_reschedule");
    });
    await part.test("customer cancellation: refund choice, manual refund by one Admin, checked by another", async () => {
      const { booking, order } = await paidBooking("I2"); await approve(order.id); assert.equal((await Booking.findById(booking.id)).status, "confirmed"); await accept(booking.id);
      const cancelled = (await json(`/inspection-marketplace/bookings/${booking.id}/cancel`, customer, "PATCH", {})).data; assert.equal(cancelled.refundRequired, true);
      assert.equal((await json(`/inspection-marketplace/bookings/${booking.id}/resolution`, customer, "POST", { choice: "refund" })).data.refund, "queued");
      const path = `/admin/inspection-marketplace/bookings/${booking.id}`;
      await json(`${path}/refund`, admin, "POST", {}, 409);
      await json(`${path}/manual-refund`, admin, "PUT", { action: "record", reference: marker + "REF" });
      await json(`${path}/manual-refund`, admin, "PUT", { action: "verify" }, 403);
      await json(`${path}/manual-refund`, finance, "PUT", { action: "verify" });
      const after = await Booking.findById(booking.id); assert.equal(after.cancellation.refundRequired, false);
      const saved = await PaymentOrder.findById(order.id); assert.equal(saved.inspectionRefund.status, "completed"); assert.equal(saved.fulfillment.status, "revoked"); assert.equal(saved.inspectionRefund.amountPaisas, 500000);
      await json(`${path}/manual-refund`, finance, "PUT", { action: "verify" }, 409);
      assert.ok(!(await Wallet.findOne({ user: providerUser._id }))?.inspectionBalancePaisas, "a cancelled booking earns nothing");
    });
    await part.test("a customer cannot cancel inside the cancellation window", async () => {
      const { booking, order } = await paidBooking("I3"); await approve(order.id); await accept(booking.id);
      await Booking.updateOne({ _id: booking.id }, { $set: { startsAt: new Date(Date.now() + 3600000) } });
      await json(`/inspection-marketplace/bookings/${booking.id}/cancel`, customer, "PATCH", {}, 409);
    });
    await part.test("inspection not completed: the customer reports it, complains, and SELLO answers", async () => {
      const { booking, order } = await paidBooking("I4"); await approve(order.id); await accept(booking.id);
      await json(`/inspection-marketplace/bookings/${booking.id}/not-delivered`, customer, "PATCH", {}, 409);
      await json(`/inspection-marketplace/bookings/${booking.id}/not-delivered`, seller, "PATCH", {}, 404);
      await Booking.updateOne({ _id: booking.id }, { $set: { startsAt: new Date(Date.now() - 6 * 3600000), endsAt: new Date(Date.now() - 5 * 3600000) } });
      const missed = (await json(`/inspection-marketplace/bookings/${booking.id}/not-delivered`, customer, "PATCH", {})).data;
      assert.equal(missed.status, "cancelled"); assert.equal(missed.cancellation.by, "no_show"); assert.equal(missed.refundRequired, true);
      await json(`/inspection-marketplace/bookings/${booking.id}/complaint`, customer, "POST", { message: "Nobody came to the appointment" }, 201);
      await json(`/inspection-marketplace/bookings/${booking.id}/complaint`, customer, "POST", { message: "Again" }, 409);
      await json(`/admin/inspection-marketplace/bookings/${booking.id}`, admin, "PATCH", { action: "resolve_complaint", reason: "A full refund was arranged" });
      const seen = (await json("/inspection-marketplace/my-bookings", customer)).data.find((row) => row.id === booking.id); assert.equal(seen.complaints[0].response, "A full refund was arranged");
    });
    await part.test("report finished: earnings once, then withdrawal request, approval and paid", async () => {
      const { booking, order } = await paidBooking("I5"); await approve(order.id); await accept(booking.id);
      const owed = (await Booking.findById(booking.id)).providerPayablePaisas; assert.ok(owed > 0 && owed <= 500000);
      const before = (await json("/inspection-marketplace/provider/wallet", providerUser)).data; assert.equal(before.availablePaisas, 0); assert.ok(before.pendingPaisas >= owed);
      await json(`/inspection-marketplace/provider/bookings/${booking.id}/progress`, providerUser, "PATCH", { status: "in_progress" });
      const report = { inspector: "QA", mechanical: "ok", body: "ok", tyres: "ok", electrical: "ok", interior: "ok", remarks: "ok", overall: "ok", documentation: { biometricVerification: true, smartCardAvailable: true, tokenTaxPaid: true } };
      const row = await Booking.findById(booking.id).lean(); if (row.checklist?.length) report.checklist = row.checklist.map(() => "ok");
      await json(`/inspection-marketplace/provider/bookings/${booking.id}/report`, providerUser, "PUT", report);
      await json(`/inspection-marketplace/provider/bookings/${booking.id}/report`, providerUser, "PUT", report, 409);
      assert.equal((await json("/inspection-marketplace/provider/wallet", providerUser)).data.availablePaisas, owed);
      const key = { "Idempotency-Key": marker + "w1" }, ask = { amountPaisas: owed, destination: "QA account" };
      await json("/inspection-marketplace/provider/withdrawals", providerUser, "POST", { ...ask, amountPaisas: owed + 1 }, 409, { "Idempotency-Key": marker + "w0" });
      const request1 = (await json("/inspection-marketplace/provider/withdrawals", providerUser, "POST", ask, 201, key)).data;
      const same = (await json("/inspection-marketplace/provider/withdrawals", providerUser, "POST", ask, 201, key)).data; assert.equal(same._id, request1._id);
      assert.equal((await json("/inspection-marketplace/provider/wallet", providerUser)).data.availablePaisas, 0);
      const path = `/admin/inspection-marketplace/withdrawals/${request1._id}`;
      await json(path, admin, "PATCH", { action: "paid", reference: marker + "P" }, 409);
      await json(path, providerUser, "PATCH", { action: "approved" }, 403);
      await json(path, admin, "PATCH", { action: "approved" }); await json(path, admin, "PATCH", { action: "paid" }, 400);
      assert.equal((await json(path, finance, "PATCH", { action: "paid", reference: marker + "P" })).data.status, "completed");
      await json(path, finance, "PATCH", { action: "rejected", reason: "late" }, 409);
      const lines = await WalletTransaction.find({ user: providerUser._id }).lean(); assert.equal(lines.filter((line) => line.type === "inspection_credit").length, 1);
      assert.equal(Math.round(lines.reduce((sum, line) => sum + line.amount * 100, 0)), 0, "earnings and payout match to the paisa");
    });

    await part.test("wallet deposit by receipt: a receipt and a new transaction are needed, money moves after two checks", async () => {
      const dataUrl = `data:image/png;base64,${receipt().toString("base64")}`;
      await json("/payments/deposit", customer, "POST", { amount: 20000, method: "easypaisa", transactionId: marker + "D1" }, 400);
      await json("/payments/deposit", customer, "POST", { amount: 20000, method: "easypaisa", transactionId: marker + "I5", receipt: dataUrl }, 400);
      await json("/payments/deposit", customer, "POST", { amount: 20000, method: "bank_transfer", transactionId: marker + "D1", receipt: dataUrl }, 400);
      const pending = await Deposit.create({ user: customer._id, amount: 20000, method: "easypaisa", transactionId: marker + "D1", receiptUrl: "https://example.test/r.png" });
      const path = `/payments/admin/deposit/${pending.id}`;
      await json(path, admin, "PUT", { action: "approve" }, 202); assert.ok(!(await Wallet.findOne({ user: customer._id }))?.balance);
      await json(path, finance, "PUT", { action: "approve" }); assert.equal((await Wallet.findOne({ user: customer._id })).balance, 20000);
    });
    await part.test("auction token and wallet deposit by card: credited once, only after Safepay confirms", async () => {
      const { fulfillAuctionFunds } = await import("../services/paymentMethods.js");
      const make = async (type, amountPaisas) => {
        const safepayTracker = `track_${marker}_${type}`;
        trackers.set(safepayTracker, { token: safepayTracker, environment: "sandbox", mode: "payment", state: "TRACKER_PENDING", purchase_totals: { quote_amount: { amount: amountPaisas, currency: "PKR" } } });
        return insert("paymentorders", { buyer: seller._id, target: seller._id, product: seller._id, type, amountPaisas, currency: "PKR", status: "awaiting_payment", safepayEnvironment: "sandbox", safepayTracker, idempotencyKey: marker + type, productSnapshot: { name: type }, createdAt: new Date() });
      };
      const deposit = await make("wallet_deposit_card", 3000000), tokenOrder = await make("auction_token_card", 1000000);
      await json("/payments/deposits", seller); assert.ok(!(await Wallet.findOne({ user: seller._id }))?.balance, "an unpaid card session adds nothing");
      await fulfillAuctionFunds(deposit._id); assert.ok(!(await Wallet.findOne({ user: seller._id }))?.balance);
      for (const order of [deposit, tokenOrder]) { trackers.get(order.safepayTracker).state = "TRACKER_ENDED"; await Promise.all([1, 2, 3].map(() => webhook({ order }))); assert.equal((await webhook({ order })).status, 204); }
      await json("/auctions/my/token-payments", seller);
      assert.equal((await Wallet.findOne({ user: seller._id })).balance, 40000);
      assert.equal(await Deposit.countDocuments({ user: seller._id, method: "safepay", status: "approved" }), 1); assert.equal(await TokenPayment.countDocuments({ user: seller._id, paymentMethod: "safepay", status: "verified" }), 1);
      const rows = (await json(`/billing/admin/transactions?owner=${seller._id}&limit=100`, admin)).data.rows;
      assert.equal(rows.filter((row) => ["wallet_deposit", "auction_token"].includes(row.source)).length, 0, "the card payment is listed once"); assert.equal(rows.filter((row) => /_card$/.test(row.type)).length, 2);
    });
    await part.test("auction tokens and wallet deposits by card stay closed while cards are open elsewhere", async () => {
      assert.equal((await json("/payment-methods", customer)).data[0].available, true);
      const own = (await json("/auctions/token-payment/meta", customer)).data.paymentMethods[0]; assert.equal(own.id, "safepay"); assert.equal(own.available, false); assert.equal(own.message, "Card payment is not open yet.");
      await json("/payments/deposit", customer, "POST", { amount: 20000, method: "safepay" }, 503); await json("/auctions/token-payment/checkout", customer, "POST", {}, 503);
      assert.equal(await PaymentOrder.countDocuments({ buyer: customer._id, type: /_card$/ }), 0);
    });
    await part.test("card payment closed: every checkout says so and takes no money", async () => {
      process.env.SAFEPAY_SANDBOX_ENABLED = "false";
      try {
        assert.equal((await json("/payment-methods", customer)).data[0].available, false);
        await json("/payments/deposit", customer, "POST", { amount: 20000, method: "safepay" }, 503); await json("/auctions/token-payment/checkout", customer, "POST", {}, 503);
        const booking = await book(); await json(`/inspection-marketplace/bookings/${booking.id}/checkout`, customer, "POST", {}, 503);
        assert.equal((await send(`/inspection-marketplace/bookings/${booking.id}/receipt`, customer, { method: "jazzcash", reference: marker + "I9" })).status, 201, "a receipt still works");
      } finally { process.env.SAFEPAY_SANDBOX_ENABLED = "true"; }
    });
  });
  await t.test("inspection provider details, document expiry, renewals, private file log and vehicle categories", { timeout: 120000 }, async part => {
    const { BusinessDocumentRenewal } = await import("../models/businessMembershipModel.js");
    const { InspectionProvider } = await import("../models/inspectionMarketplaceModel.js");
    const { sendDocumentExpiryReminders } = await import("../services/businessMembershipNotifications.js");
    const { inspectionSettingsKey } = await import("../services/inspectionSettings.js");
    const owner = await insert("users", { name: marker + " garage", email: marker + ".garage@example.test", role: "dealer", status: "active", isEmailVerified: true, dealerInfo: { verified: true } });
    const buyer = await insert("users", { name: marker + " buyer", email: marker + ".buyer@example.test", role: "individual", status: "active", isEmailVerified: true });
    const pdf = (text) => Buffer.from(`%PDF-1.4 ${marker} ${text}`);
    const business = await insert("businessmemberships", { owner: owner._id, name: owner.name, kind: "dealer", membership: "enabled", verification: "approved", history: [], createdAt: new Date(), startsAt: new Date(Date.now() - 86400000), expiresAt: new Date(Date.now() + 90 * 86400000),
      profile: { city: "Karachi", address: "QA road", contact: "03001234567", description: "", services: ["Full"] }, inspectionApplication: { submittedAt: new Date(), path: "secp", representative: "QA", documentKinds: ["proof", "support"], evidence: [{ kind: "proof", contentType: "application/pdf", bytes: pdf("old") }, { kind: "support", contentType: "application/pdf", bytes: pdf("support") }] } });
    const json = async (path, user, method, body, status = 200) => { const response = await request(path, user, method, body), text = await response.text(); assert.equal(response.status, status, `${method || "GET"} ${path}: ${text.slice(0, 300)}`); return JSON.parse(text).data; };
    const profile = { city: "Karachi", address: "QA road", contact: "03001234567", description: "", services: ["Full"] };
    const pkDay = (days) => new Date(Date.now() + 5 * 3600000 + days * 86400000).toISOString().slice(0, 10);
    const stored = () => BusinessMembership.findById(business._id).select("+inspectionApplication.evidence").lean();
    const base = `/admin/business-membership/${business._id}`;

    await part.test("details are saved, checked, and never erased by an older page; qualifications say who stated them", async () => {
      await json("/business-membership/profile", owner, "PATCH", { ...profile, yearsExperience: "12", qualifications: ["DAE Automobile", " "], inspectionEquipment: ["OBD scanner"], inspectionStaff: 4, inspectionBays: 2 });
      let row = await stored(); assert.equal(row.profile.yearsExperience, 12); assert.deepEqual(row.profile.qualifications, ["DAE Automobile"]); assert.equal(row.profile.inspectionBays, 2);
      for (const wrong of [{ yearsExperience: 71 }, { yearsExperience: 1.5 }, { inspectionStaff: -1 }, { inspectionBays: "many" }, { qualifications: "text" }, { inspectionEquipment: Array(21).fill("x") }]) await json("/business-membership/profile", owner, "PATCH", { ...profile, ...wrong }, 400);
      await json("/business-membership/profile", owner, "PATCH", profile); row = await stored(); assert.equal(row.profile.yearsExperience, 12, "an older page keeps the new details");
      assert.equal((await json(`/businesses/${business._id}`, null)).qualificationsVerified, false);
      await json(`${base}/qualifications`, owner, "PATCH", { verified: true }, 403); await json(`${base}/qualifications`, admin, "PATCH", { verified: true });
      const open = await json(`/businesses/${business._id}`, null); assert.equal(open.qualificationsVerified, true); assert.equal(open.inspectionStaff, 4); assert.equal(JSON.stringify(open).includes("evidence"), false);
      await json("/business-membership/profile", owner, "PATCH", { ...profile, qualifications: ["DAE Automobile", "New course"] }); assert.equal((await json(`/businesses/${business._id}`, null)).qualificationsVerified, false, "a changed list is not checked");
    });
    await part.test("reminders at 30 days, 7 days and the last day go to Admin once; an expired document stops nothing", async () => {
      const notices = () => db.collection("notifications").find({ targetRole: "admin", "metadata.businessOwner": String(owner._id), "metadata.document": "proof" }).toArray();
      await json(`${base}/documents/proof`, owner, "PATCH", { expiresOn: pkDay(30) }, 403); await json(`${base}/documents/video`, admin, "PATCH", { expiresOn: pkDay(30) }, 404); await json(`${base}/documents/proof`, admin, "PATCH", { expiresOn: "tomorrow" }, 400);
      await json(`${base}/documents/proof`, admin, "PATCH", { expiresOn: pkDay(31) }); await sendDocumentExpiryReminders(); assert.equal((await notices()).length, 0, "31 days is too early");
      const at = (days) => new Date(Date.now() + days * 86400000);
      for (const [days, count] of [[1, 1], [2, 1], [23, 1], [24, 2], [25, 2], [30, 2], [31, 3], [32, 3], [60, 3]]) { await Promise.all([sendDocumentExpiryReminders(at(days)), sendDocumentExpiryReminders(at(days))]); assert.equal((await notices()).length, count, `day ${days}`); }
      assert.deepEqual((await notices()).map((row) => row.metadata.stage).sort((a, b) => a - b), [0, 7, 30]);
      await json(`${base}/documents/proof`, admin, "PATCH", { expiresOn: pkDay(-5) }); await sendDocumentExpiryReminders(); assert.equal((await notices()).length, 4);
      const row = await stored(); assert.equal(row.verification, "approved"); assert.equal(row.membership, "enabled"); assert.equal((await json("/business-membership/me", owner)).eligibility.inspections, true, "bookings stay open");
      const list = await json("/admin/business-membership/documents/expiring", admin); assert.ok(list.expiring.some((item) => item.id === String(business._id) && item.days === -5)); await json("/admin/business-membership/documents/expiring", owner, "GET", undefined, 403);
      await json(`${base}/documents/proof`, admin, "PATCH", { expiresOn: null }); assert.equal((await stored()).inspectionApplication.expiry.length, 0);
    });
    const upload = async (user, kind, bytes, expiresOn) => { const body = new FormData(); body.append("kind", kind); if (expiresOn) body.append("expiresOn", expiresOn); body.append("document", new Blob([bytes], { type: "application/pdf" }), "new.pdf"); return (await fetch(api + "/business-membership/documents", { method: "POST", headers: { Authorization: `Bearer ${token(user)}` }, body })).status; };
    await part.test("an approved provider sends a new copy; the old one is used until Admin accepts, and every opening is logged", async () => {
      assert.equal(await upload(buyer, "proof", pdf("x")), 409); assert.equal(await upload(owner, "proof", Buffer.from("text")), 400); assert.equal(await upload(owner, "proof", pdf("late"), pkDay(-1)), 400);
      assert.equal(await upload(owner, "proof", pdf("new"), pkDay(365)), 201); assert.equal(await upload(owner, "proof", pdf("again")), 409, "one at a time");
      let row = await stored(); assert.equal(row.verification, "approved"); assert.ok(Buffer.from(row.inspectionApplication.evidence.find((item) => item.kind === "proof").bytes.buffer ?? row.inspectionApplication.evidence[0].bytes).toString().includes("old"));
      const [renewal] = await json(`${base}/documents`, admin); assert.equal(renewal.status, "pending"); assert.equal(renewal.bytes, undefined);
      const views = () => db.collection("auditlogs").countDocuments({ action: "private_document_viewed", "details.business": String(business._id) });
      for (const path of [`/admin/business-membership/document-renewals/${renewal._id}/file`, `${base}/inspection-evidence/support`]) { assert.equal((await request(path, owner)).status, 403); assert.equal((await request(path, null)).status, 401); }
      assert.equal(await views(), 0); assert.equal((await request(`/admin/business-membership/document-renewals/${renewal._id}/file`, admin)).status, 200); assert.equal((await request(`${base}/inspection-evidence/support`, admin)).status, 200); assert.equal(await views(), 2);
      const log = await db.collection("auditlogs").findOne({ action: "private_document_viewed", "details.business": String(business._id) }); assert.equal(String(log.actor), String(admin._id)); assert.ok(log.details.document);
      await json(`/admin/business-membership/document-renewals/${renewal._id}`, admin, "PATCH", { action: "rejected" }, 400); await json(`/admin/business-membership/document-renewals/${renewal._id}`, admin, "PATCH", { action: "rejected", reason: "Not readable" });
      assert.equal((await stored()).verification, "approved"); assert.equal(await upload(owner, "proof", pdf("second"), pkDay(200)), 201);
      const [second] = await json(`${base}/documents`, admin); await json(`/admin/business-membership/document-renewals/${second._id}`, admin, "PATCH", { action: "approved" }); await json(`/admin/business-membership/document-renewals/${second._id}`, admin, "PATCH", { action: "approved" }, 409);
      const file = await request(`${base}/inspection-evidence/proof`, admin); assert.ok((await file.text()).includes("second")); row = await stored(); assert.equal(row.inspectionApplication.expiry[0].kind, "proof"); assert.equal(row.inspectionApplication.evidence.length, 2);
      const kept = await BusinessDocumentRenewal.findById(second._id).select("+replaced +bytes").lean(); assert.ok(kept.replaced?.bytes, "the replaced document is kept"); assert.equal(kept.bytes, undefined);
      assert.equal((await json("/business-membership/documents", owner)).length, 2);
    });
    await part.test("Admin allows vehicle categories for each provider; existing providers keep theirs", async () => {
      const settings = db.collection("settings"), before = await settings.findOne({ key: inspectionSettingsKey });
      await settings.updateOne({ key: inspectionSettingsKey }, { $set: { value: { ...(before?.value || {}), vehicleCategories: ["Car", "Truck", "Bus"], services: [], offers: before?.value?.offers || [] } } }, { upsert: true });
      try {
        const hours = Array.from({ length: 7 }, (_, weekday) => ({ weekday, opens: 0, closes: 1440 })), services = [{ name: "Full", pricePaisas: 500000, durationMinutes: 30, modes: ["onsite"], active: true }];
        const old = await InspectionProvider.create({ owner: owner._id, kind: "dealer", status: "approved", setupComplete: true, name: owner.name, city: "Karachi", address: "QA road", hours, capacity: 20, slotMinutes: 30, bufferMinutes: 0, vehicleCategories: ["Car", "Bus"], services });
        // Test records are hidden from the public list, so the mark is taken off for this check and put back.
        const show = async (visible) => { for (const [name, _id] of [["users", owner._id], ["inspectionproviders", old._id]]) await db.collection(name).updateOne({ _id }, visible ? { $unset: { _testRunPrefix: 1 } } : { $set: { _testRunPrefix: marker } }); };
        const open = async () => { await show(true); try { return (await json("/inspection-marketplace/providers", null)).find((row) => row.id === old.id); } finally { await show(false); } };
        const listed = async () => (await open())?.vehicleCategories; assert.deepEqual(await listed(), ["Car", "Bus"], "a provider outside Okara, saved before this rule, is unchanged"); assert.equal((await open()).yearsExperience, 12);
        const setup = { id: old.id, name: owner.name, city: "Karachi", address: "QA road", hours, blockedDates: [], services: old.toObject().services, vehicleCategories: ["Car", "Bus", "Truck"], approvedCategories: ["Car", "Bus", "Truck"] };
        await json("/inspection-marketplace/provider/settings", owner, "PUT", setup); assert.deepEqual(await listed(), ["Car", "Bus"], "the new category waits, and a provider cannot approve itself");
        assert.equal(await db.collection("notifications").countDocuments({ title: "Vehicle category to approve", "metadata.businessOwner": String(owner._id) }), 1);
        let hour = 40; const book = async (category, status) => { const start = new Date(Math.ceil(Date.now() / 3600000) * 3600000 + (hour += 1) * 3600000); const response = await fetch(api + "/inspection-marketplace/bookings", { method: "POST", headers: { Authorization: `Bearer ${token(buyer)}`, "Content-Type": "application/json", "Idempotency-Key": `${marker}c${hour}` },
          body: JSON.stringify({ providerId: old.id, serviceId: old.services[0].id, mode: "onsite", start: start.toISOString(), vehicle: { category, make: "Hino", model: "QA", year: 2020 } }) }); const text = await response.text(); assert.equal(response.status, status, text.slice(0, 200)); return JSON.parse(text).data; };
        await book("Truck", 409); const bus = await book("Bus", 201);
        const path = `/admin/inspection-marketplace/providers/${old.id}/categories`; await json(path, owner, "PATCH", { approved: ["Truck"] }, 403); await json(path, admin, "PATCH", { approved: ["Rocket"] }, 400);
        await json("/admin/inspection-marketplace/providers", admin, "POST", { ...setup, kind: "dealer", owner: String(owner._id), status: "approved" }); assert.deepEqual(await listed(), ["Car", "Bus"], "saving other details does not approve a waiting category");
        await json(path, admin, "PATCH", { approved: ["Car", "Truck"] }); assert.deepEqual(await listed(), ["Car", "Truck"]); await book("Truck", 201); await book("Bus", 409);
        assert.equal((await db.collection("marketplaceinspectionbookings").findOne({ _id: new mongoose.Types.ObjectId(bus.id) })).status, "held", "an existing booking is unchanged");
        assert.equal(await db.collection("auditlogs").countDocuments({ "details.operation": "inspection_provider_categories_changed", "details.providerId": old.id }), 1);
      } finally { if (before) await settings.replaceOne({ key: inspectionSettingsKey }, before); else await settings.deleteOne({ key: inspectionSettingsKey }); }
    });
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
          await card.getByRole("button", { name: "Approve", exact: true }).click(); await card.getByLabel("Decision reason").fill("Local payment reconciliation verification");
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
