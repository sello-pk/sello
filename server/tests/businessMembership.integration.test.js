import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import bcrypt from "bcrypt";
import { Writable } from "node:stream";
import { v2 as cloudinary } from "cloudinary";
import Category from "../models/categoryModel.js";
import SubscriptionPlan from "../models/subscriptionPlanModel.js";
import Settings from "../models/settingsModel.js";
import dotenv from "dotenv";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { chromium } from "playwright";
import User from "../models/userModel.js";
import AuditLog from "../models/auditLogModel.js";
import { BusinessMembership, BusinessMembershipPlan } from "../models/businessMembershipModel.js";
import { InspectionProvider, MarketplaceInspectionBooking } from "../models/inspectionMarketplaceModel.js";
import PaymentOrder from "../models/paymentOrderModel.js";
import Car from "../models/carModel.js";
import Banner from "../models/bannerModel.js";
import Comment from "../models/commentModel.js";
import Testimonial from "../models/testimonialModel.js";
import { Blog } from "../models/blogModel.js";
import { Auction, AuctionCar, Bid, ProxyBid, TokenPayment } from "../models/auctionModel.js";
import { Wallet } from "../models/paymentModel.js";
import { expireBusinessMemberships, reconcilePaidBusinessMemberships } from "../services/businessMembership.js";
import { hasActiveBusinessMembership } from "../services/businessMembershipRules.js";
import { listInspectionSlots } from "../services/inspectionAvailability.js";
import { initializeSocket } from "../socket/socketServer.js";

const day = 86_400_000;

const testEnv = dotenv.config({
  path: fileURLToPath(new URL("../.env.test", import.meta.url)), processEnv: {}, quiet: true,
}).parsed ?? {};
const uri = process.env.SELLO_TEST_URI ?? process.env.ATLAS_TEST_URI ??
  testEnv.SELLO_TEST_URI ?? testEnv.ATLAS_TEST_URI;

test("sello_test MongoDB membership and API integration", { timeout: 600_000 }, async (t) => {
  assert.ok(uri, "Set SELLO_TEST_URI or ATLAS_TEST_URI for the dedicated sello_test replica set.");
  const database = /^mongodb(?:\+srv)?:\/\/[^/?#]+\/([^/?#]+)(?:\?[^#]*)?$/.exec(uri)?.[1];
  assert.equal(database, "sello_test", "Refusing to connect: the test URI must explicitly name sello_test.");
  const client = new mongoose.mongo.MongoClient(uri, { serverSelectionTimeoutMS: 5_000 });
  const trackedCollections = new Set();
  const publicFixtures = new Map();
  let fixturePrefix;
  t.after(async () => {
    if (fixturePrefix && client.db().databaseName === "sello_test") {
      for (const collection of trackedCollections) {
        await client.db().collection(collection).deleteMany({ _qaRunPrefix: fixturePrefix });
      }
    }
    if (client.db().databaseName === "sello_test") for (const [name, ids] of publicFixtures) {
      await client.db().collection(name).deleteMany({ _id: { $in: ids } });
    }
    await client.close();
  });
  try {
    await client.connect();
  } catch (error) {
    assert.fail(`Cannot connect to sello_test (${error.name}). Check the test server and test URI.`);
  }
  assert.equal(client.db().databaseName, "sello_test", "Refusing to seed a database other than sello_test.");
  const topology = await client.db().command({ hello: 1 });
  assert.ok(topology.setName, "Refusing to seed: SELLO transaction tests require a MongoDB replica set.");
  mongoose.connection.setClient(client);
  t.after(() => mongoose.disconnect());
  const secret = randomBytes(32).toString("hex");
  const runId = randomBytes(6).toString("hex");
  fixturePrefix = `sello_qa_${runId}`;
  Object.assign(process.env, {
    NODE_ENV: "development",
    ENABLE_EMAIL_NOTIFICATIONS: "false",
    JWT_SECRET: randomBytes(32).toString("hex"),
    SAFEPAY_SANDBOX_ENABLED: "true",
    SAFEPAY_SANDBOX_PUBLIC_KEY: "integration-test",
    SAFEPAY_SANDBOX_SECRET_KEY: "integration-test",
    SAFEPAY_SANDBOX_INTENT: "CYBERSOURCE",
    SAFEPAY_SANDBOX_RETURN_URL: "http://localhost:5173/profile",
    SAFEPAY_SANDBOX_WEBHOOK_SECRET: secret,
    // Older dealers who paid for a listing package keep inspections only with this switch.
    INSPECTION_BUSINESS_MEMBERSHIP_REQUIRED: "false",
  });
  assert.equal(mongoose.connection.name, "sello_test");
  const { app } = await import("../app.js");
  // Stamp every inserted fixture at the collection boundary, including records
  // created indirectly by registration, notifications and audit logging.
  for (const model of Object.values(mongoose.models)) {
    const collection = model.collection;
    if (trackedCollections.has(collection.name)) continue;
    trackedCollections.add(collection.name);
    const insertOne = collection.insertOne.bind(collection);
    const insertMany = collection.insertMany.bind(collection);
    t.mock.method(collection, "insertOne", (document, ...args) =>
      insertOne({ ...document, _qaRunPrefix: fixturePrefix }, ...args));
    t.mock.method(collection, "insertMany", (documents, ...args) =>
      insertMany(documents.map((document) => ({ ...document, _qaRunPrefix: fixturePrefix })), ...args));
    for (const name of ["findOneAndUpdate", "updateOne", "updateMany"]) {
      const original = collection[name].bind(collection);
      t.mock.method(collection, name, (filter, update, options, ...args) =>
        original(filter, options?.upsert && !Array.isArray(update)
          ? { ...update, $setOnInsert: { ...update.$setOnInsert, _qaRunPrefix: fixturePrefix } }
          : update, options, ...args));
    }
  }
  const http = app.listen(0, "127.0.0.1");
  const io = initializeSocket(http);
  t.after(() => io?.close?.());
  t.after(() => new Promise((resolve) => http.close(resolve)));
  await once(http, "listening");
  const api = `http://127.0.0.1:${http.address().port}/api`;

  const password = randomBytes(16).toString("hex");
  const passwordHash = await bcrypt.hash(password, 12);
  // Public-directory probes deliberately have the production shape: no seed labels,
  // test email domains or QA marker fields. They are isolated by a cryptographically
  // unique ObjectId prefix and cleaned only by the exact IDs recorded here.
  // Runtime visibility filters have no bypass or test-only environment branch.
  let publicCounter = 0;
  const publicFixture = async (Model, values) => {
    const _id = new mongoose.Types.ObjectId(runId + (++publicCounter).toString(16).padStart(12, "0"));
    const record = new Model({ ...values, _id }); await record.validate();
    const name = Model.collection.name;
    if (!publicFixtures.has(name)) publicFixtures.set(name, []);
    publicFixtures.get(name).push(_id);
    await client.db().collection(name).insertOne(record.toObject({ transform: false }));
    return Model.hydrate(record.toObject({ transform: false }));
  };
  const users = {};
  for (const [name, role] of Object.entries({
    admin: "admin", dealerA: "dealer", dealerB: "dealer", free: "dealer", customer: "individual", inspector: "individual",
  })) {
    const values = { name, role, email: ["inspector", "dealerB"].includes(name) ? `${name}.${runId}@sello.pk` : `${name.toLowerCase()}-${runId}@example.test`, password: passwordHash,
      status: "active", isEmailVerified: true, ...(name === "admin" && { adminRole: "Owner" }) };
    users[name] = ["inspector", "dealerB"].includes(name) ? await publicFixture(User, values) : await User.create(values);
  }
  const provider = await publicFixture(InspectionProvider, { owner: users.inspector.id, kind: "garage", status: "approved",
    name: "Vehicle inspection centre", city: "Okara", address: "Main road, Okara" });
  await PaymentOrder.init();
  const request = (path, user, method = "GET", body) => fetch(`${api}${path}`, {
    method, body: body && JSON.stringify(body),
    headers: {
      ...(user && { Authorization: `Bearer ${jwt.sign({ id: user.id, type: "access" }, process.env.JWT_SECRET)}` }),
      ...(body && { "Content-Type": "application/json" }),
    },
  });
  const currentEnd = new Date(Date.now() + 5 * day);
  const membership = await BusinessMembership.create({
    owner: users.dealerA.id, kind: "dealer", name: "Dealer A", verification: "approved",
    startsAt: new Date(Date.now() - day), expiresAt: currentEnd,
  });

  const webhookFixture = async (key) => {
    const tracker = `track_${runId}_${key}`;
    const order = await PaymentOrder.create({
      buyer: users.dealerA.id, type: "business_membership", target: membership.id,
      product: new mongoose.Types.ObjectId(), amountPaisas: 100_000, currency: "PKR",
      productSnapshot: { durationDays: 30, graceDays: 0 }, idempotencyKey: key,
      status: "paid", safepayEnvironment: "sandbox", safepayTracker: tracker,
    });
    const body = JSON.stringify({ type: "payment.succeeded", token: `evt_${key}`,
      data: { tracker, state: "TRACKER_ENDED", amount: order.amountPaisas, currency: "PKR" } });
    return { order, send: (valid = true) => fetch(`${api}/billing/webhook/safepay`, {
      method: "POST", body, headers: { "Content-Type": "application/json",
        "X-SFPY-SIGNATURE": valid ? createHmac("sha512", secret).update(body).digest("hex") : "0".repeat(128) },
    }) };
  };

  await t.test("central membership: legacy purchase aliases cannot activate paid plans from client payment references", async () => {
    const plan = await SubscriptionPlan.create({ name: `paid_${runId}`, displayName: "Paid legacy package", price: 99, duration: 30, isActive: true });
    const before = await User.findById(users.customer.id).lean();
    for (const path of ["/billing/purchase", "/subscriptions/purchase"]) {
      const result = await request(path, users.customer, "POST", { plan: plan.name, transactionId: "unverified-local-fixture" });
      assert.equal(result.status, 409);
      assert.equal((await result.json()).code, "PAYMENT_VERIFICATION_REQUIRED");
    }
    const after = await User.findById(users.customer.id).lean();
    assert.deepEqual(after.subscription, before.subscription);
    assert.deepEqual(after.paymentHistory, before.paymentHistory);
    assert.equal(after.boostCredits, before.boostCredits);
  });

  await t.test("central Dealer Management: one document approval activates a paid dealer and provisions a private provider", async () => {
    const dealer = await User.create({ name: `Unified dealer ${runId}`, email: `unified-${runId}@example.test`, password: passwordHash, role: "dealer", status: "active", isEmailVerified: true });
    const business = await BusinessMembership.create({ owner: dealer.id, kind: "dealer", name: `Unified ${runId}`,
      inspectionApplication: { path: "secp", submittedAt: new Date(), representative: "Local fixture", documentKinds: ["proof"] } });
    // Controlled verified-payment fixture; no gateway request is made.
    await PaymentOrder.create({ buyer: dealer.id, type: "business_membership", target: business.id,
      product: new mongoose.Types.ObjectId(), productSnapshot: { name: "Unified plan", durationDays: 30, graceDays: 0 },
      amountPaisas: 500000, status: "paid", payment: { verifiedAt: new Date(), verificationSource: "webhook" }, idempotencyKey: `unified_${runId}` });
    assert.equal(dealer.dealerInfo.verified, false);
    const approved = await request(`/admin/business-membership/${business.id}`, users.admin, "PATCH", { verification: "approved", reason: "Business documents reviewed in Dealer Management" });
    assert.equal(approved.status, 200);
    const account = await User.findById(dealer.id).lean();
    assert.equal(account.dealerInfo.verified, true);
    const term = await BusinessMembership.findById(business.id).lean();
    assert.equal(term.verification, "approved"); assert.ok(term.expiresAt > new Date());
    const directory = (await (await request(`/admin/dealers?search=unified-${runId}`, users.admin)).json()).data.dealers;
    assert.equal(directory[0].businessMembership.verification, "approved");
    assert.equal(directory[0].membershipState, "active");
    assert.equal(directory[0].featureEligibility.auctions, true); assert.equal(directory[0].featureEligibility.inspections, true);
    assert.equal(await InspectionProvider.countDocuments({ owner: dealer.id, setupComplete: false }), 1);
    assert.equal((await request(`/admin/business-membership/${business.id}`, users.admin, "PATCH", { verification: "revoked", reason: "Business verification revoked" })).status, 200);
    assert.equal((await User.findById(dealer.id)).dealerInfo.verified, false);
    assert.equal((await request(`/business-membership/tools/overview`, dealer)).status, 403);
  });

  await t.test("central business directory includes garages and suspended accounts; garage inspection revocation wins", async () => {
    const garage = await User.create({ name: `Unified garage ${runId}`, email: `garage-unified-${runId}@example.test`, password: passwordHash, role: "individual", status: "active" });
    await BusinessMembership.create({ owner: garage.id, kind: "garage", name: `Garage ${runId}`, verification: "approved", startsAt: new Date(Date.now() - day), expiresAt: new Date(Date.now() + day) });
    const { ensureDealerInspectionProvider } = await import("../services/dealerInspectionProvisioning.js");
    await Promise.all(Array.from({ length: 5 }, () => ensureDealerInspectionProvider(garage.id)));
    assert.equal(await InspectionProvider.countDocuments({ owner: garage.id, kind: "garage", setupComplete: false }), 1);
    const view = (await (await request(`/admin/dealers?kind=garage&search=garage-unified-${runId}`, users.admin)).json()).data.dealers;
    assert.equal(view.length, 1); assert.equal(view[0].featureEligibility.inspections, true); assert.equal(view[0].featureEligibility.auctions, false);
    assert.equal((await request("/inspection-marketplace/provider/settings", garage)).status, 200);
    assert.equal((await request("/inspection-marketplace/provider/bookings", garage)).status, 200);
    assert.equal((await request(`/admin/business-membership/dealer-access/${garage.id}`, users.admin, "PATCH", { feature: "inspections", blocked: true, reason: "Admin restriction" })).status, 200);
    const { isEligibleInspectionProvider } = await import("../services/inspectionProviderEligibility.js");
    assert.equal(await isEligibleInspectionProvider(await InspectionProvider.findOne({ owner: garage.id }), new Date()), false);
    assert.equal((await request("/inspection-marketplace/provider/settings", garage)).status, 403);
    assert.equal((await request("/inspection-marketplace/provider/bookings", garage)).status, 403);
    await User.updateOne({ _id: garage.id }, { $set: { status: "suspended" } });
    const suspended = (await (await request(`/admin/dealers?kind=garage&status=suspended&search=garage-unified-${runId}`, users.admin)).json()).data.dealers;
    assert.equal(suspended.length, 1); assert.equal(suspended[0].featureEligibility.inspections, false);
  });

  await t.test("central document approval never verifies identity or invents a payment for an unpaid dealer", async () => {
    const owner = await User.create({ name: "Unpaid approval fixture", email: `unpaid-review-${runId}@example.test`, password: passwordHash, role: "dealer", status: "active" });
    const business = await BusinessMembership.create({ owner: owner.id, kind: "dealer", name: "Unpaid business",
      inspectionApplication: { path: "secp", submittedAt: new Date(), representative: "Fixture representative", documentKinds: ["proof"] } });
    const order = await PaymentOrder.create({ buyer: owner.id, type: "business_membership", target: business.id, product: new mongoose.Types.ObjectId(),
      productSnapshot: { name: "Unpaid plan", durationDays: 30 }, amountPaisas: 500000, status: "awaiting_payment", idempotencyKey: `unpaid-review-${runId}` });
    assert.equal((await request(`/admin/business-membership/${business.id}`, users.admin, "PATCH", { verification: "approved", reason: "Documents reviewed; no payment proof exists" })).status, 200);
    const saved = await User.findById(owner.id).lean(), invoice = await PaymentOrder.findById(order.id).lean();
    assert.equal(saved.dealerInfo.verified, true);
    for (const key of ["verified", "isVerified", "profileIdentityVerified"]) assert.equal(saved[key], false);
    assert.equal(invoice.status, "awaiting_payment"); assert.equal(invoice.payment?.verifiedAt, undefined); assert.equal(invoice.fulfillment?.status, undefined);
    const view = (await (await request("/business-membership/me", owner)).json()).data;
    assert.equal(view.business.badge, false); assert.equal(view.eligibility.auctions, false); assert.equal(view.eligibility.inspections, false);
  });

  await t.test("inspection eligibility projections retain the new-dealer gate while honoring older listing subscriptions", async () => {
    const { isEligibleInspectionProvider, eligibleInspectionOwnerIds } = await import("../services/inspectionProviderEligibility.js");
    for (const modern of [true, false]) {
      const owner = await User.create({ name: "Listing-only inspection owner", email: `listing-only-${modern}-${runId}@example.test`, password: passwordHash,
        role: "dealer", status: "active", dealerInfo: { verified: true, ...(modern && { membershipEligibilityRequired: true }) },
        subscription: { plan: "premium", isActive: true, endDate: new Date(Date.now() + day) } });
      const profile = await InspectionProvider.create({ owner: owner.id, kind: "dealer", status: "approved", name: "Legacy-shaped provider", city: "Kasur", address: "Local test road" });
      assert.equal(await isEligibleInspectionProvider(profile, new Date()), !modern);
      assert.equal((await eligibleInspectionOwnerIds(new Date(), "dealer", owner.id)).length, modern ? 0 : 1);
    }
  });

  await t.test("central Payments projects all ledgers with exact totals, stable pagination, original currencies and no private fields", async () => {
    const owner = await User.create({ name: `Ledger ${runId}`, email: `ledger-${runId}@example.test`, role: "individual", password: passwordHash, status: "active",
      paymentHistory: [{ amount: 12.34, currency: "USD", purpose: "subscription", status: "completed", transactionId: `legacy_${runId}` }] });
    await PaymentOrder.insertMany(Array.from({ length: 53 }, (_, i) => ({ buyer: owner.id, type: "inspection_booking", target: new mongoose.Types.ObjectId(), product: new mongoose.Types.ObjectId(),
      amountPaisas: 10000 + i, currency: "PKR", status: "awaiting_payment", productSnapshot: { name: `Ledger fixture ${i}` }, idempotencyKey: `ledger_${runId}_${i}`,
      manualPayment: { receipt: Buffer.from("private-fixture-receipt"), reference: `reference_${runId}_${i}` } })));
    const ids = new Set();
    for (const page of [1, 2, 3]) {
      const response = await request(`/billing/admin/transactions?owner=${owner.id}&page=${page}&limit=25`, users.admin);
      assert.equal(response.status, 200);
      const { data } = await response.json();
      assert.equal(data.pagination.total, 54); assert.equal(data.pagination.pages, 3);
      assert.equal(data.rows.length, page < 3 ? 25 : 4);
      for (const row of data.rows) { assert.ok(!ids.has(row.recordId)); ids.add(row.recordId); }
      assert.ok(!JSON.stringify(data).includes("private-fixture-receipt"));
      assert.ok(!JSON.stringify(data).includes("password"));
    }
    assert.equal(ids.size, 54);
    const usd = (await (await request(`/billing/admin/transactions?owner=${owner.id}&type=legacy_subscription`, users.admin)).json()).data.rows;
    assert.equal(usd.length, 1); assert.equal(usd[0].currency, "USD"); assert.equal(usd[0].amountMinor, 1234);
    assert.equal((await request("/billing/admin/transactions", users.customer)).status, 403);
    assert.equal((await request("/billing/admin/transactions")).status, 401);
  });

  await t.test("central payment master blocks every new paid checkout without blocking verified fulfillment", async caseTest => {
    if (await Settings.exists({ key: "paymentSystemEnabled" })) { caseTest.skip("Existing setting preserved; refusing to modify seed data."); return; }
    const setting = await Settings.create({ key: "paymentSystemEnabled", value: false, type: "boolean", category: "payment" });
    try {
      for (const path of ["/business-membership/checkout", `/inspection-marketplace/bookings/${new mongoose.Types.ObjectId()}/checkout`, `/featured/orders/${new mongoose.Types.ObjectId()}/checkout`, "/billing/checkout", "/subscriptions/checkout"]) {
        const response = await request(path, users.dealerA, "POST", {});
        assert.equal(response.status, 503); assert.equal((await response.json()).code, "PAYMENTS_DISABLED");
      }
      assert.equal((await request("/business-membership/checkout", null, "POST", {})).status, 401);
      assert.equal((await request("/auction-membership/checkout", users.dealerA, "POST", {})).status, 410, "Auction Membership is closed to new sales");
      const owner = await User.create({ name: "Master switch fixture", email: `master-${runId}@example.test`, role: "dealer", password: passwordHash, status: "active" });
      const term = await BusinessMembership.create({ owner: owner.id, kind: "dealer", name: "Verified fixture", verification: "approved" });
      const order = await PaymentOrder.create({ buyer: owner.id, type: "business_membership", target: term.id, product: new mongoose.Types.ObjectId(), amountPaisas: 10000,
        productSnapshot: { durationDays: 30, graceDays: 0 }, status: "paid", payment: { verifiedAt: new Date() }, idempotencyKey: `master_${runId}` });
      const { fulfillBusinessMembership } = await import("../services/businessMembership.js");
      await fulfillBusinessMembership(order.id);
      assert.ok((await BusinessMembership.findById(term.id)).expiresAt > new Date());
    } finally { await Settings.deleteOne({ _id: setting._id, _qaRunPrefix: fixturePrefix }); }
  });

  await t.test("central listing packages validate edits, paginate subscriptions and preserve terms on cancellation", async () => {
    const key = `catalogue_${runId}`;
    const created = await request("/billing/subscription-plans", users.admin, "POST", { name: key, displayName: "Catalogue fixture", price: 10, duration: 30 });
    assert.equal(created.status, 201);
    const plan = (await created.json()).data;
    assert.equal((await request(`/billing/subscription-plans/${plan._id}`, users.admin, "PUT", { price: -1 })).status, 400);
    assert.equal((await request(`/billing/subscription-plans/${plan._id}`, users.admin, "PUT", { duration: 0 })).status, 400);
    assert.equal((await request(`/billing/subscription-plans/${plan._id}`, users.admin, "PUT", { name: `renamed_${runId}` })).status, 409);
    const owner = await User.create({ name: "Listing member", email: `listing-${runId}@example.test`, role: "individual", password: passwordHash, status: "active" });
    assert.equal((await request(`/billing/admin/subscriptions/${owner.id}`, users.admin, "PUT", { plan: key, duration: 30 })).status, 200);
    const before = (await User.findById(owner.id)).subscription.toObject();
    assert.equal((await request(`/billing/subscription-plans/${plan._id}`, users.admin, "PUT", { price: 22, duration: 45 })).status, 200);
    assert.deepEqual((await User.findById(owner.id)).subscription.toObject(), before);
    const listing = await request(`/billing/admin/subscriptions?owner=${owner.id}&page=1&limit=25`, users.admin);
    const body = await listing.json(); assert.ok(Array.isArray(body.data)); assert.equal(body.pagination.total, 1);
    assert.equal((await request(`/billing/admin/subscriptions/${owner.id}`, users.admin, "PUT", { isActive: false })).status, 200);
    const after = (await User.findById(owner.id)).subscription.toObject();
    assert.equal(after.plan, before.plan); assert.equal(+after.endDate, +before.endDate); assert.equal(after.isActive, false);
    assert.equal((await User.findById(owner.id)).paymentHistory.length, 0);
  });

  await t.test("G: invalid signature rejected and five concurrent signed replays extend an existing term once", async () => {
    const { order, send } = await webhookFixture("renew_active");
    assert.equal((await send(false)).status, 400);
    assert.equal(+(await BusinessMembership.findById(membership.id)).expiresAt, +currentEnd);
    const replies = await Promise.all(Array.from({ length: 5 }, () => send()));
    assert.deepEqual(replies.map(({ status }) => status), [204, 204, 204, 204, 204]);
    const expected = +currentEnd + 30 * day;
    assert.equal(+(await BusinessMembership.findById(membership.id)).expiresAt, expected);
    assert.equal(+(await PaymentOrder.findById(order.id)).fulfillment.expiresAt, expected);
  });

  await t.test("G: a verified payment remains visible and reconciles once after a failed fulfillment write", async (caseTest) => {
    const { order, send } = await webhookFixture("recover_fulfillment");
    const before = await BusinessMembership.findById(membership.id);
    const write = caseTest.mock.method(BusinessMembership.prototype, "save", async () => {
      throw new Error("Integration test unavailable membership write");
    });
    try {
      assert.equal((await send()).status, 500);
    } finally {
      write.mock.restore();
    }
    assert.equal(+(await BusinessMembership.findById(membership.id)).expiresAt, +before.expiresAt);
    assert.equal((await PaymentOrder.findById(order.id)).fulfillment?.status, undefined);
    const pending = await request("/admin/business-membership", users.admin);
    assert.equal(pending.status, 200);
    assert.ok((await pending.json()).data.pendingFulfillmentOrders.some(({ _id }) => _id === order.id));
    const retries = await Promise.all(Array.from({ length: 5 }, () => reconcilePaidBusinessMemberships(new Date(), [order._id])));
    assert.ok(retries.every(({ failed }) => failed === 0));
    const after = await BusinessMembership.findById(membership.id);
    assert.equal(+after.expiresAt, +before.expiresAt + 30 * day);
    assert.equal((await PaymentOrder.findById(order.id)).fulfillment.status, "active");
  });

  await t.test("J: concurrent expiry records the term once and renewal starts from activation time", async () => {
    const past = new Date(Date.now() - day);
    await BusinessMembership.updateOne({ _id: membership.id }, { $set: { expiresAt: past } });
    const runs = await Promise.all(Array.from({ length: 5 }, () => expireBusinessMemberships(new Date(), [membership._id])));
    assert.equal(runs.reduce((sum, run) => sum + run.modifiedCount, 0), 1);
    const expired = await BusinessMembership.findById(membership.id);
    assert.equal(hasActiveBusinessMembership(expired), false);
    assert.equal(expired.history.filter(({ action }) => action === "membership_expired").length, 1);
    const { order, send } = await webhookFixture("renew_expired");
    assert.equal((await send()).status, 204);
    const renewed = await BusinessMembership.findById(membership.id);
    const receipt = await PaymentOrder.findById(order.id);
    assert.equal(+renewed.expiresAt, +receipt.fulfillment.activatedAt + 30 * day);
    assert.equal(hasActiveBusinessMembership(renewed), true);
  });

  await t.test("L: unauthenticated callers cannot access the Admin membership API", async () => {
    assert.equal((await request("/admin/business-membership")).status, 401);
    assert.equal((await request("/admin/business-membership", users.dealerA)).status, 403);
    assert.equal((await request(`/admin/business-membership/${membership.id}/inspection-evidence/proof`, users.dealerB)).status, 403);
  });

  await t.test("A–D: dealer submits evidence, responds to Admin, sees rejection and approval without paid access", async () => {
    const response = await request("/business-membership/application", users.dealerB, "POST", { kind: "dealer", name: "Dealer B" });
    assert.equal(response.status, 200);
    const record = await BusinessMembership.findOne({ owner: users.dealerB.id });
    assert.equal(record.verification, "pending");
    const upload = (revision) => {
      const evidence = new FormData();
      for (const [key, value] of Object.entries({
        path: "fbr", representative: "Dealer B", city: "Okara", address: "Test address", contact: "+923001234567",
      })) evidence.set(key, value);
      evidence.set("proof", new Blob([`%PDF-1.4\nIsolated test fixture ${revision}\n%%EOF`], { type: "application/pdf" }), "proof.pdf");
      return fetch(`${api}/business-membership/inspection-evidence`, { method: "PUT", body: evidence,
        headers: { Authorization: `Bearer ${jwt.sign({ id: users.dealerB.id, type: "access" }, process.env.JWT_SECRET)}` } });
    };
    const review = `/admin/business-membership/${record.id}`;
    assert.equal((await upload(1)).status, 200);
    assert.equal((await request(`${review}/inspection-evidence/proof`, users.admin)).status, 200);
    assert.equal((await request(`${review}/request-inspection-evidence`, users.admin, "POST", { reason: "Send current proof." })).status, 200);
    assert.match(JSON.stringify(await (await request("/business-membership/me", users.dealerB)).json()), /Send current proof/);
    assert.equal((await upload(2)).status, 200);
    const decision = await request(review, users.admin, "PATCH",
      { verification: "rejected", reason: "Proof needs to be replaced." });
    assert.equal(decision.status, 200);
    const dealerView = await request("/business-membership/me", users.dealerB);
    assert.equal(dealerView.status, 200);
    const view = JSON.stringify(await dealerView.json());
    assert.match(view, /rejected/);
    assert.match(view, /Proof needs to be replaced/);
    assert.equal((await upload(3)).status, 200);
    await User.updateOne({ _id: users.dealerB.id }, { $set: { "dealerInfo.verified": true } });
    assert.equal((await request(review, users.admin, "PATCH", { verification: "approved", reason: "Verified proof." })).status, 200);
    const approved = await BusinessMembership.findById(record.id);
    assert.equal(approved.verification, "approved");
    assert.equal(approved.history.filter(({ action }) => action === "inspection_evidence_submitted").length, 3);
    assert.equal(hasActiveBusinessMembership(approved), false);
    assert.equal((await request("/business-membership/tools/overview", users.dealerB)).status, 403);
    assert.ok(await AuditLog.exists({ actor: users.admin._id, "details.operation": "verification_approved", "details.business": record.id }),
      "Admin verification decisions must be written to the platform audit log.");
  });

  await t.test("I: suspension and reactivation change dealer API access", async () => {
    const endpoint = `/admin/business-membership/${membership.id}`;
    const tools = "/business-membership/tools/overview";
    assert.equal((await request(tools, users.dealerA)).status, 200);
    assert.equal((await request(endpoint, users.admin, "PATCH", { membership: "suspended", reason: "QA suspension" })).status, 200);
    assert.equal((await request(tools, users.dealerA)).status, 403);
    assert.equal((await request(endpoint, users.admin, "PATCH", { membership: "enabled", reason: "QA reactivation" })).status, 200);
    assert.equal((await request(tools, users.dealerA)).status, 200);
    assert.ok(await AuditLog.exists({ "details.operation": "membership_suspended", "details.business": membership.id }));
  });

  await t.test("K: only an Admin with payment permission can grant a free term", async () => {
    const plan = await BusinessMembershipPlan.create({
      name: `Integration plan ${runId}`, period: "monthly", pricePaisas: 100_000, durationDays: 30, active: true,
    });
    const free = await BusinessMembership.create({
      owner: users.free.id, kind: "dealer", name: "Authorized dealer", verification: "approved",
    });
    // Q below needs this dealer approved and still without a term.
    await BusinessMembership.updateOne({ owner: users.dealerB.id }, { $set: { verification: "approved" } });
    const secondOwner = await User.create({ name: "Any approved dealer", email: `any-${runId}@example.test`, role: "dealer", password: passwordHash, status: "active" });
    const regular = await BusinessMembership.create({ owner: secondOwner.id, kind: "dealer", name: "Any approved dealer", verification: "approved" });
    const grant = (record, user) => request(`/admin/business-membership/${record.id}/free-membership`, user,
      "POST", { durationDays: 30, reason: "Integration test" });
    assert.equal((await grant(free, users.free)).status, 403);
    assert.equal((await grant(regular, users.admin)).status, 201);
    assert.equal((await grant(free, users.admin)).status, 201);
    assert.ok(await AuditLog.exists({ "details.operation": "complimentary_membership_granted", "details.business": free.id }));
    assert.equal(hasActiveBusinessMembership(await BusinessMembership.findById(free.id)), true);
    assert.equal(hasActiveBusinessMembership(await BusinessMembership.findById(regular.id)), true);
  });

  await t.test("H: Admin plan edits change the public price and duration without changing an active term", async () => {
    const plan = await BusinessMembershipPlan.findOne({ name: `Integration plan ${runId}` });
    const before = await BusinessMembership.findOne({ owner: users.free.id });
    assert.equal((await request("/admin/business-membership/plans", users.admin, "POST",
      { id: plan.id, pricePaisas: 120_000, durationDays: 45 })).status, 200);
    const audit = await AuditLog.findOne({ "details.operation": "business_membership_plan_saved", "details.plan": plan.id }).sort({ timestamp: -1 }).lean();
    assert.equal(audit.details.before.pricePaisas, plan.pricePaisas);
    assert.equal(audit.details.after.pricePaisas, 120_000);
    assert.equal(audit.details.after.durationDays, 45);
    assert.equal(audit.actorEmail, users.admin.email);
    assert.ok(audit.timestamp);
    const response = await request("/business-membership/plans");
    assert.equal(response.status, 200);
    const { data } = await response.json();
    assert.equal(data.find((item) => item._id === plan.id).pricePaisas, 120_000);
    assert.equal(data.find((item) => item._id === plan.id).durationDays, 45);
    const after = await BusinessMembership.findById(before.id);
    assert.equal(+after.expiresAt, +before.expiresAt);
    assert.deepEqual(after.planSnapshot, before.planSnapshot);
  });

  await t.test("M: report submission rejects incomplete findings and invalid stored vehicle data", async () => {
    const booking = await MarketplaceInspectionBooking.create({
      provider: provider.id, customer: users.customer.id, service: new mongoose.Types.ObjectId(),
      mode: "onsite", status: "in_progress", idempotencyKey: "report_validation", startsAt: new Date(), endsAt: new Date(Date.now() + 1_800_000),
      occupiedUntil: new Date(Date.now() + 1_800_000),
      vehicle: { make: "Toyota", model: "Corolla", year: 2020, mileage: -1 },
    });
    const endpoint = `/inspection-marketplace/provider/bookings/${booking.id}/report`;
    const findings = {
      inspector: "Inspector", mechanical: "Engine inspected", body: "Body inspected", tyres: "Tyres inspected",
      electrical: "Lights inspected", interior: "Interior inspected", remarks: "No additional findings", overall: "Satisfactory",
      documentation: { biometricVerification: true, smartCardAvailable: true, tokenTaxPaid: false },
    };
    assert.equal((await request(endpoint, users.inspector, "PUT", { ...findings, overall: "" })).status, 400);
    assert.equal((await request(endpoint, users.inspector, "PUT", { ...findings, documentation: { ...findings.documentation, tokenTaxPaid: "no" } })).status, 400);
    const badMileage = await request(endpoint, users.inspector, "PUT", findings);
    assert.equal(badMileage.status, 400);
    assert.match(JSON.stringify(await badMileage.json()), /mileage/i);
    await MarketplaceInspectionBooking.updateOne({ _id: booking.id }, { $set: { "vehicle.mileage": 50_000, "vehicle.year": 1800 } });
    const badYear = await request(endpoint, users.inspector, "PUT", findings);
    assert.equal(badYear.status, 400);
    assert.match(JSON.stringify(await badYear.json()), /model year/i);
    assert.equal((await MarketplaceInspectionBooking.findById(booking.id)).status, "in_progress");
    await MarketplaceInspectionBooking.updateOne({ _id: booking.id }, { $set: { "vehicle.year": 2020 } });
    assert.equal((await request(endpoint, users.inspector, "PUT", findings)).status, 200);
    const reportPath = `/inspection-marketplace/bookings/${booking.id}/report`;
    assert.equal((await request(reportPath, users.dealerB)).status, 404);
    const report = await request(reportPath, users.customer);
    assert.equal(report.status, 200);
    const contents = JSON.stringify(await report.json());
    assert.match(contents, /Satisfactory/);
    assert.match(contents, /50000/);
  });

  await t.test("Admin feature audit: dealer verification and inspection changes retain actor, time and before/after without private evidence", async () => {
    const reviewed = await User.create({ name: `Audit dealer ${runId}`, email: `audit-${runId}@example.test`, password: "Local-fixture-only-123!", role: "dealer", status: "active", dealerInfo: { businessName: "Audit business", verified: false } });
    assert.equal((await request(`/admin/dealers/${reviewed.id}/verify`, users.admin, "PUT", { verified: true })).status, 200);
    const registrationAudit = await AuditLog.findOne({ target: reviewed._id, action: "dealer_approved" }).lean();
    assert.ok(registrationAudit);
    assert.equal(registrationAudit.details.before.verified, false);
    assert.equal(registrationAudit.details.after.verified, true);
    const registeredUser = await User.findById(reviewed.id);
    assert.equal(registeredUser.dealerInfo.membershipEligibilityRequired, true);
    assert.notEqual(registeredUser.auctionCapabilities?.auctionDealer?.status, "approved");
    const registrationAccess = (await (await request("/users/auction-access/status", registeredUser)).json()).data.dealerFeatureEligibility;
    assert.equal(registrationAccess.auctions, false); assert.equal(registrationAccess.auctionSubmissions, false); assert.equal(registrationAccess.inspections, false);
    assert.equal((await request(`/admin/auction-access/review/${reviewed.id}`, users.admin, "PUT", { type: "dealer", action: "approve" })).status, 200);
    assert.notEqual((await User.findById(reviewed.id)).auctionCapabilities?.auctionDealer?.status, "approved");
    const requestAudit = await AuditLog.findOne({ target: reviewed._id, "details.operation": "auction_access_review" }).lean();
    assert.ok(requestAudit?.details.before); assert.ok(requestAudit?.details.after);
    const auditPage = await request(`/admin/audit-logs?actor=${encodeURIComponent(users.admin.email)}&action=settings_changed&limit=1`, users.admin);
    assert.equal(auditPage.status, 200);
    const auditRows = await auditPage.json();
    assert.ok(Array.isArray(auditRows.data)); assert.equal(auditRows.data.length, 1);
    assert.equal(auditRows.pagination.limit, 1); assert.ok(auditRows.pagination.total > 1);
    assert.equal(auditRows.data[0].actorEmail, users.admin.email);
    const secondPage = await (await request(`/admin/audit-logs?actor=${encodeURIComponent(users.admin.email)}&action=settings_changed&limit=1&page=2`, users.admin)).json();
    assert.notEqual(secondPage.data[0]._id, auditRows.data[0]._id);

    const office = await InspectionProvider.create({ kind: "okara_office", status: "approved", name: `Audit office ${runId}`, city: "Okara", address: "Audit-only office", hours: Array.from({ length: 7 }, (_, weekday) => ({ weekday, opens: 540, closes: 1020 })), slotMinutes: 30, bufferMinutes: 0, services: [{ name: "Office inspection", pricePaisas: 0, durationMinutes: 30, modes: ["onsite"], active: true }] });
    const booking = await MarketplaceInspectionBooking.create({ provider: office.id, customer: reviewed.id, service: office.services[0]._id, serviceName: "Audit inspection", mode: "onsite", status: "confirmed", providerDecision: { status: "accepted" }, vehicle: { make: "Toyota", model: "Corolla", year: 2020, mileage: 10000 }, startsAt: new Date(), endsAt: new Date(Date.now() + 1800000), occupiedUntil: new Date(Date.now() + 1800000), totalPaisas: 0, idempotencyKey: `audit-${runId}` });
    const path = `/inspection-marketplace/provider/bookings/${booking.id}`;
    const nextSlot = listInspectionSlots(office, office.services[0], [], new Date())[0];
    assert.ok(nextSlot);
    assert.equal((await request(`${path}/propose-reschedule`, users.dealerA, "PATCH", { start: nextSlot.startsAt.toISOString(), reason: "Not the owner" })).status, 404);
    assert.equal((await request(`${path}/propose-reschedule`, users.admin, "PATCH", { start: nextSlot.startsAt.toISOString(), reason: "Admin office proposal" })).status, 200);
    assert.equal((await request(`${path}/progress`, users.admin, "PATCH", { status: "in_progress" })).status, 200);
    assert.equal((await request(`${path}/report-draft`, users.admin, "PUT", { inspector: "Audit inspector", mechanical: "Checked" })).status, 200);
    const findings = { inspector: "Audit inspector", mechanical: "Engine checked", body: "Paint checked", tyres: "Tyres checked", electrical: "Lights checked", interior: "Belts checked", remarks: "Inspection recorded", overall: "Satisfactory", documentation: { biometricVerification: false, smartCardAvailable: true, tokenTaxPaid: false } };
    assert.equal((await request(`${path}/report`, users.admin, "PUT", findings)).status, 200);
    const audits = await AuditLog.find({ "details.bookingId": booking.id }).sort({ timestamp: 1 }).lean();
    assert.deepEqual(audits.map(row => row.details.operation), ["inspection_reschedule_proposed", "inspection_started", "inspection_report_draft_saved", "inspection_report_completed"]);
    assert.equal(audits[1].details.before.status, "confirmed");
    assert.equal(audits[1].details.after.status, "in_progress");
    assert.equal(audits[3].details.after.status, "completed");
    for (const row of audits) { assert.equal(row.actorEmail, users.admin.email); assert.ok(row.timestamp); assert.ok(Object.hasOwn(row.details, "before")); assert.ok(Object.hasOwn(row.details, "after")); assert.doesNotMatch(JSON.stringify(row.details), /password|evidence|bytes|customer.*email/i); }
  });

  await t.test("Admin inspection finance: independent refund review and idempotent settlement are audited", async () => {
    const owner = await User.create({ name: `Finance customer ${runId}`, email: `finance-${runId}@example.test`, password: "Fixture-only-123!", role: "individual", status: "active" });
    const reviewer = await User.create({ name: `Independent Admin ${runId}`, email: `reviewer-${runId}@example.test`, password: "Fixture-only-123!", role: "admin", adminRole: "Owner", status: "active" });
    const office = await InspectionProvider.findOne({ name: `Audit office ${runId}` });
    const bookingWithOrder = async (key, status) => {
      const booking = await MarketplaceInspectionBooking.create({ provider: office.id, customer: owner.id, service: office.services[0]._id, serviceName: `Finance ${key}`, mode: "onsite", status, providerDecision: { status: "accepted" }, vehicle: { make: "Toyota", model: "Corolla", year: 2020 }, startsAt: new Date(), endsAt: new Date(Date.now() + 1800000), occupiedUntil: new Date(Date.now() + 1800000), totalPaisas: 10000, providerPayablePaisas: 8000, idempotencyKey: `finance-${runId}-${key}`, ...(status === "cancelled" ? { cancellation: { refundRequired: true, at: new Date() } } : {}) });
      const order = await PaymentOrder.create({ buyer: owner.id, type: "inspection_booking", target: booking.id, product: office.id, amountPaisas: 10000, productSnapshot: { name: `Finance ${key}` }, idempotencyKey: `finance-${runId}-${key}`, status: "paid", fulfillment: { status: "active", activatedAt: new Date() } });
      booking.order = order.id; await booking.save(); return { booking, order };
    };
    const refund = await bookingWithOrder("refund", "cancelled");
    const path = `/admin/inspection-marketplace/bookings/${refund.booking.id}/manual-refund`;
    assert.equal((await request(path, users.admin, "PUT", { action: "record", reference: `local-refund-${runId}` })).status, 200);
    assert.equal((await request(path, users.admin, "PUT", { action: "verify" })).status, 403);
    assert.equal((await request(path, reviewer, "PUT", { action: "verify" })).status, 200);
    assert.equal((await PaymentOrder.findById(refund.order.id)).fulfillment.status, "revoked");
    const refundAudits = await AuditLog.find({ "details.bookingId": refund.booking.id, "details.operation": "inspection_manual_refund" }).sort({ timestamp: 1 }).lean();
    assert.equal(refundAudits.length, 2); assert.equal(refundAudits[0].details.before.status, null); assert.equal(refundAudits[0].details.after.status, "needs_review"); assert.equal(refundAudits[1].actorEmail, reviewer.email); assert.equal(refundAudits[1].details.after.status, "completed");
    const settlement = await bookingWithOrder("settlement", "completed");
    const endpoint = `/admin/inspection-marketplace/bookings/${settlement.booking.id}/settlement`;
    for (const response of await Promise.all(Array.from({ length: 5 }, () => request(endpoint, users.admin, "POST", { reference: `local-payout-${runId}` })))) assert.equal(response.status, 200);
    const audit = await AuditLog.find({ "details.bookingId": settlement.booking.id, "details.operation": "inspection_settlement_recorded" }).lean();
    assert.equal(audit.length, 1); assert.equal(audit[0].details.before.settlement.reference, null); assert.equal(audit[0].details.after.settlement.amountPaisas, 8000);
  });

  await t.test("Q: paid membership plus approved verification makes BOTH auctions and inspections eligible automatically", async () => {
    const eligibilityOf = async (user) => {
      const response = await request("/users/auction-access/status", user);
      assert.equal(response.status, 200);
      return (await response.json()).data.dealerFeatureEligibility;
    };
    const record = await BusinessMembership.findOne({ owner: users.dealerB.id });
    assert.ok(record);
    assert.equal(record.requiresActivationApproval, false);
    const dealerProvider = await publicFixture(InspectionProvider, {
      owner: users.dealerB.id, kind: "dealer", status: "approved", name: `Dealer inspection centre ${runId}`,
      hours: Array.from({ length: 7 }, (_, weekday) => ({ weekday, opens: 540, closes: 1020 })),
      city: "Okara", address: "Main road, Okara",
      services: [{ name: "Dealer inspection", pricePaisas: 50_000, durationMinutes: 30, modes: ["onsite"], active: true }],
    });
    const listed = async () => {
      const response = await request("/inspection-marketplace/providers");
      assert.equal(response.status, 200);
      return (await response.json()).data.some(({ id }) => id === dealerProvider.id);
    };
    const bidGate = async () => request("/auctions/bid", users.dealerB, "POST",
      { auctionCarId: new mongoose.Types.ObjectId(), amount: 1_000_000 });

    const before = await eligibilityOf(users.dealerB);
    assert.equal(before.auctions, false);
    assert.equal(before.inspections, false);
    assert.match(before.reasons.join(" "), /verification|activation|current membership term/i);
    assert.equal(await listed(), false);
    assert.equal((await bidGate()).status, 403);

    const plan = await BusinessMembershipPlan.findOne({ name: `Integration plan ${runId}` });
    const purchase = await PaymentOrder.create({
      buyer: users.dealerB.id, type: "business_membership", target: record.id, product: plan.id,
      amountPaisas: plan.pricePaisas, currency: "PKR", productSnapshot: { durationDays: plan.durationDays, graceDays: 0 },
      idempotencyKey: `q-purchase-${runId}`, status: "paid", safepayEnvironment: "sandbox",
      safepayTracker: `track_${runId}_q_purchase`,
    });
    await reconcilePaidBusinessMemberships(new Date(), [purchase._id]);
    const active = await BusinessMembership.findById(record.id);
    assert.equal(hasActiveBusinessMembership(active), true);
    assert.equal(active.requiresActivationApproval, false);
    assert.equal((await PaymentOrder.findById(purchase.id)).fulfillment.status, "active");

    const eligible = await eligibilityOf(users.dealerB);
    assert.equal(eligible.auctions, true);
    assert.equal(eligible.inspections, true);
    assert.equal((await request("/business-membership/tools/overview", users.dealerB)).status, 200);
    assert.equal(await listed(), true);
    assert.notEqual((await bidGate()).status, 403);

    assert.equal((await request(`/admin/business-membership/${record.id}`, users.admin, "PATCH",
      { membership: "suspended", reason: "QA automatic eligibility suspension" })).status, 200);
    const suspended = await eligibilityOf(users.dealerB);
    assert.equal(suspended.auctions, false);
    assert.equal(suspended.inspections, false);
    assert.equal(await listed(), false);

    assert.equal((await request(`/admin/business-membership/${record.id}`, users.admin, "PATCH",
      { membership: "enabled", reason: "QA automatic eligibility reactivation" })).status, 200);
    const restored = await eligibilityOf(users.dealerB);
    assert.equal(restored.auctions, true);
    assert.equal(restored.inspections, true);
    assert.equal(await listed(), true);

    await BusinessMembership.updateOne({ _id: record.id }, { $set: { expiresAt: new Date(Date.now() - day) } });
    const expired = await eligibilityOf(users.dealerB);
    assert.equal(expired.auctions, false);
    assert.equal(expired.inspections, false);
    assert.equal(await listed(), false);
    await BusinessMembership.updateOne({ _id: record.id }, { $set: { expiresAt: new Date(Date.now() + 30 * day) } });

    const revoked = await request(`/admin/business-membership/dealer-access/${users.dealerB.id}`, users.admin,
      "PATCH", { feature: "auctions", blocked: true, reason: "QA admin override" });
    assert.equal(revoked.status, 200);
    assert.equal((await revoked.json()).data.auctions, false);
    const afterOverride = await eligibilityOf(users.dealerB);
    assert.equal(afterOverride.auctions, false);
    assert.equal(afterOverride.inspections, true);
    assert.match(afterOverride.reasons.join(" "), /revoked auction access/i);
    assert.equal((await request(`/admin/business-membership/dealer-access/${users.dealerB.id}`, users.admin,
      "PATCH", { feature: "auctions", blocked: false, reason: "QA admin restore" })).status, 200);
    assert.equal((await eligibilityOf(users.dealerB)).auctions, true);
  });

  await t.test("bidding hotfix: automatic normal and proxy bids, legacy approval, and safe denials", async () => {
    const automatic = await User.create({ name: "Automatic bidder", role: "dealer", status: "active",
      email: `auto-bid-${runId}@example.test`, password: passwordHash, isEmailVerified: true });
    const legacy = await User.create({ name: "Legacy bidder", role: "dealer", status: "active",
      email: `legacy-bid-${runId}@example.test`, password: passwordHash, isEmailVerified: true,
      auctionCapabilities: { auctionBidder: { status: "approved" } } });
    const denied = await User.create({ name: "Ineligible bidder", role: "dealer", status: "active",
      email: `denied-bid-${runId}@example.test`, password: passwordHash, isEmailVerified: true });
    await BusinessMembership.create({ owner: automatic.id, kind: "dealer", name: "Automatic bidder",
      verification: "approved", membership: "enabled", startsAt: new Date(Date.now() - day), expiresAt: new Date(Date.now() + day) });
    for (const bidder of [automatic, legacy, denied]) {
      await Wallet.create({ user: bidder.id, balance: 2_000_000, totalDeposited: 2_000_000 });
      await TokenPayment.create({ user: bidder.id, amount: 2_000_000, paymentMethod: "bank_transfer",
        transactionId: `${runId}-${bidder.id}`, status: "verified", verifiedBy: users.admin.id,
        verifiedAt: new Date(), walletCreditedAt: new Date() });
    }
    const auction = await Auction.create({ title: "Bidding regression", createdBy: users.admin.id,
      status: "live", startTime: new Date(Date.now() - day), endTime: new Date(Date.now() + day) });
    const makeLot = async () => {
      const car = await Car.create({ postedBy: users.admin.id, title: "Bidding regression Toyota Corolla", make: "Toyota",
        model: "Corolla", year: 2020, condition: "Used", price: 3_500_000, city: "Okara",
        contactNumber: "+923001112223", isApproved: true, status: "active", vehicleType: "Car",
        listingType: "auction", geoLocation: { type: "Point", coordinates: [73.45, 30.81] } });
      return AuctionCar.create({ auction: auction.id, car: car.id, submittedBy: users.admin.id,
        startingBid: 100_000, currentBid: 100_000, bidIncrement: 50_000, status: "live" });
    };
    const normal = await makeLot(), manual = await makeLot(), proxy = await makeLot();
    for (const [bidder, lot] of [[automatic, normal], [legacy, manual]]) {
      const response = await request("/auctions/bid", bidder, "POST", { auctionCarId: lot.id, amount: 150_000 });
      assert.equal(response.status, 200, await response.text());
      assert.equal(await Bid.countDocuments({ auctionCar: lot.id, bidder: bidder.id, amount: 150_000 }), 1);
      assert.equal((await Wallet.findOne({ user: bidder.id })).balance, 1_850_000);
    }
    const configured = await request("/auctions/proxy-bid", automatic, "POST", { auctionCarId: proxy.id, maxAmount: 250_000 });
    assert.equal(configured.status, 200, await configured.text());
    assert.equal(await ProxyBid.countDocuments({ auctionCar: proxy.id, bidder: automatic.id, isActive: true }), 1);
    // The automatic bid answers the current price at once, with the lowest amount that leads.
    assert.equal((await AuctionCar.findById(proxy.id)).currentBid, 150_000);
    // A competing normal bid is answered up to the maximum, never above it.
    assert.equal((await request("/auctions/bid", legacy, "POST", { auctionCarId: proxy.id, amount: 200_000 })).status, 200);
    const proxyResult = await AuctionCar.findById(proxy.id);
    assert.equal(String(proxyResult.currentBidder), automatic.id);
    assert.equal(proxyResult.currentBid, 250_000);
    for (const path of ["/auctions/bid", "/auctions/proxy-bid"]) {
      assert.equal((await request(path, denied, "POST", { auctionCarId: normal.id, amount: 200_000, maxAmount: 250_000 })).status, 403);
    }
    await Auction.updateOne({ _id: auction.id }, { $set: { endTime: new Date(Date.now() - day), status: "completed" } });
    assert.equal((await request("/auctions/bid", automatic, "POST", { auctionCarId: normal.id, amount: 250_000 })).status, 400);
    assert.equal((await request("/auctions/proxy-bid", automatic, "POST", { auctionCarId: normal.id, maxAmount: 250_000 })).status, 400);
    assert.equal((await request("/auctions/bid", automatic, "POST", { auctionCarId: new mongoose.Types.ObjectId(), amount: 250_000 })).status, 404);
    assert.equal((await request("/auctions/proxy-bid", automatic, "POST", { auctionCarId: new mongoose.Types.ObjectId(), maxAmount: 250_000 })).status, 400);
  });

  await t.test("registration approval bidding contract: pre-change legacy flags survive; new approved dealers require active membership", async () => {
    const oldId = new mongoose.Types.ObjectId();
    // Deliberately use the old stored shape, before membershipEligibilityRequired existed.
    await User.collection.insertOne({ _id: oldId, name: "Pre-change legacy bidder", email: `old-registration-${runId}@example.test`,
      password: passwordHash, role: "dealer", status: "active", isEmailVerified: true, dealerInfo: { verified: true },
      auctionCapabilities: { auctionBidder: { status: "approved" } }, createdAt: new Date("2020-01-01"), updatedAt: new Date("2020-01-01") });
    const old = await User.findById(oldId);
    assert.equal(Object.hasOwn(await User.collection.findOne({ _id: oldId }), "membershipEligibilityRequired"), false);
    assert.equal(Object.hasOwn((await User.collection.findOne({ _id: oldId })).dealerInfo, "membershipEligibilityRequired"), false);
    const fresh = await User.create({ name: "New registration bidder", email: `new-registration-${runId}@example.test`, password: passwordHash,
      role: "dealer", status: "active", isEmailVerified: true });
    const reviewed = await User.create({ name: "New dealer request bidder", email: `new-request-${runId}@example.test`, password: passwordHash,
      role: "dealer", status: "active", isEmailVerified: true, auctionCapabilities: { auctionDealer: { status: "pending" } } });
    assert.equal((await request(`/admin/dealers/${fresh.id}/verify`, users.admin, "PUT", { verified: true })).status, 200);
    assert.equal((await request(`/admin/auction-access/review/${reviewed.id}`, users.admin, "PUT", { type: "dealer", action: "approve" })).status, 200);
    for (const dealer of [fresh, reviewed]) {
      const stored = await User.findById(dealer.id);
      assert.equal(stored.dealerInfo.verified, true); assert.equal(stored.dealerInfo.membershipEligibilityRequired, true);
      assert.notEqual(stored.auctionCapabilities?.auctionDealer?.status, "approved");
      assert.notEqual(stored.auctionCapabilities?.auctionBidder?.status, "approved");
    }
    for (const dealer of [old, fresh, reviewed]) {
      await Wallet.create({ user: dealer.id, balance: 2_000_000, totalDeposited: 2_000_000 });
      await TokenPayment.create({ user: dealer.id, amount: 2_000_000, paymentMethod: "bank_transfer", transactionId: `registration-${runId}-${dealer.id}`,
        status: "verified", verifiedBy: users.admin.id, verifiedAt: new Date(), walletCreditedAt: new Date() });
    }
    const auction = await Auction.create({ title: "Registration gate regression", createdBy: users.admin.id, status: "live",
      startTime: new Date(Date.now() - day), endTime: new Date(Date.now() + day) });
    const lot = async () => {
      const car = await Car.create({ postedBy: users.admin.id, title: "Registration gate Corolla", make: "Toyota", model: "Corolla", year: 2020,
        condition: "Used", price: 3_500_000, city: "Okara", contactNumber: "+923001112223", isApproved: true, status: "active", vehicleType: "Car",
        listingType: "auction", geoLocation: { type: "Point", coordinates: [73.45, 30.81] } });
      return AuctionCar.create({ auction: auction.id, car: car.id, submittedBy: users.admin.id, startingBid: 100_000, currentBid: 100_000, bidIncrement: 50_000, status: "live" });
    };
    const legacyLot = await lot(), newLot = await lot(), reviewedLot = await lot();
    const bid = (user, listing) => request("/auctions/bid", user, "POST", { auctionCarId: listing.id, amount: 150_000 });
    assert.equal((await bid(old, legacyLot)).status, 200);
    assert.equal((await bid(fresh, newLot)).status, 403);
    assert.equal((await bid(reviewed, reviewedLot)).status, 403);
    assert.equal(await Bid.countDocuments({ bidder: fresh.id }), 0);
    // Re-verifying an old dealer must preserve the explicit manual approval too.
    assert.equal((await request(`/admin/dealers/${old.id}/verify`, users.admin, "PUT", { verified: true })).status, 200);
    assert.equal((await User.findById(old.id)).auctionCapabilities.auctionBidder.status, "approved");
    const repeatLegacyLot = await lot(); assert.equal((await bid(old, repeatLegacyLot)).status, 200);
    // Active approved paid-term state is a local fixture, not evidence of gateway payment.
    const plan = await BusinessMembershipPlan.create({ name: `Registration paid plan ${runId}`, period: "monthly", pricePaisas: 100_000, durationDays: 30, active: true });
    const term = await BusinessMembership.create({ owner: fresh.id, kind: "dealer", name: "Approved paid registration business", verification: "approved", membership: "enabled",
      startsAt: new Date(Date.now() - day), expiresAt: new Date(Date.now() + 29 * day) });
    await PaymentOrder.create({ buyer: fresh.id, type: "business_membership", target: term.id, product: plan.id, amountPaisas: plan.pricePaisas,
      productSnapshot: { name: plan.name, durationDays: 30 }, idempotencyKey: `registration-term-${runId}`, status: "paid", fulfillment: { status: "active", activatedAt: new Date(), expiresAt: term.expiresAt } });
    assert.equal((await bid(fresh, newLot)).status, 200);
    assert.equal(await Bid.countDocuments({ auctionCar: newLot.id, bidder: fresh.id, amount: 150_000 }), 1);
    assert.equal((await Wallet.findOne({ user: fresh.id })).balance, 1_850_000);
    assert.equal(await BusinessMembership.countDocuments({ owner: old.id }), 0, "Legacy success must not be explained by an active term");
  });

  await t.test("Q: legacy manually assigned dealers keep access and appear in the report", async () => {
    const legacy = await User.create({
      name: "Legacy dealer", role: "dealer", email: `legacy-${runId}@example.test`, password: passwordHash,
      status: "active", isEmailVerified: true, "dealerInfo.verified": true,
      auctionCapabilities: { auctionBidder: { status: "approved" } },
    });
    const status = await request("/users/auction-access/status", legacy);
    assert.equal(status.status, 200);
    const eligibility = (await status.json()).data.dealerFeatureEligibility;
    assert.equal(eligibility.automatic, false);
    assert.equal(eligibility.auctions, true);
    const report = await request("/admin/business-membership/legacy-eligibility", users.admin);
    assert.equal(report.status, 200);
    const row = (await report.json()).data.find(({ id }) => id === legacy.id);
    assert.ok(row, "The report must list legacy dealers with access that predates automatic eligibility.");
    assert.equal(row.eligibility.legacy.auctions, true);
  });

  await t.test("provider eligibility: public listing and slots agree for every membership state", async () => {
    const states = {
      none: null,
      pending: { verification: "pending" },
      "more-info": { verification: "pending", inspectionApplication: { requestedDocuments: "Proof" } },
      "rejected-never-approved": { verification: "rejected" },
      "approved-active": { verification: "approved", startsAt: new Date(Date.now() - day), expiresAt: new Date(Date.now() + day) },
      "approved-expired": { verification: "approved", startsAt: new Date(Date.now() - 2 * day), expiresAt: new Date(Date.now() - day) },
      suspended: { verification: "approved", membership: "suspended" },
      cancelled: { verification: "approved", membership: "cancelled" },
    };
    for (const legacy of [false, true]) for (const [state, fields] of Object.entries(states)) {
      const dealer = await publicFixture(User, { name: `Provider ${state}`, role: "dealer", status: "active", isEmailVerified: true,
        email: `provider-${legacy}-${state}-${runId}@sello.pk`, password: passwordHash,
        dealerInfo: { verified: legacy },
        ...(legacy && { subscription: { plan: "dealer", isActive: true, endDate: new Date(Date.now() + day) },
          auctionCapabilities: { auctionBidder: { status: "approved" } } }) });
      if (fields) await BusinessMembership.create({ owner: dealer.id, name: `Provider ${state}`, kind: "dealer", ...fields });
      const provider = await publicFixture(InspectionProvider, { owner: dealer.id, name: `Provider ${legacy} ${state}`, kind: "dealer",
        status: "approved", city: "Okara", address: "Inspection centre, Okara",
        hours: Array.from({ length: 7 }, (_, weekday) => ({ weekday, opens: 540, closes: 1020 })),
        services: [{ name: "Inspection", pricePaisas: 100000, durationMinutes: 30, modes: ["onsite"], active: true }] });
      const expected = state === "approved-active" || (legacy && ["none", "pending", "more-info", "rejected-never-approved"].includes(state));
      const check = async (allowed) => {
        const list = await request("/inspection-marketplace/providers");
        assert.equal(list.status, 200);
        assert.equal((await list.json()).data.some((row) => row.id === provider.id), allowed, `${legacy}/${state}: public list`);
        const slots = await request(`/inspection-marketplace/providers/${provider.id}/slots?service=${provider.services[0].id}`);
        assert.equal(slots.status, allowed ? 200 : 404, `${legacy}/${state}: slots`);
      };
      await check(expected);
      if (expected) {
        await User.updateOne({ _id: dealer.id }, { $set: { "dealerFeatureBlocks.inspections": true } });
        await check(false);
      }
    }
  });

  await t.test("N: paid Okara office inspection and paid provider inspection complete through the real status flow", async () => {
    const inspectionCustomer = await User.create({
      name: "Inspection customer", role: "individual", email: `inspection-customer-${runId}@example.test`,
      password: passwordHash, status: "active", isEmailVerified: true,
    });
    const hours = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: 540, closes: 1020 }));
    const office = await publicFixture(InspectionProvider, {
      kind: "okara_office", status: "approved", name: `SELLO office ${runId}`, city: "Okara",
      address: "SELLO office, Okara", capacity: 2, slotMinutes: 30, bufferMinutes: 0,
      hours, services: [{ name: "Okara office inspection", pricePaisas: 300_000, durationMinutes: 45, modes: ["onsite"], active: true }],
    });
    const book = async (provider, service, key) => {
      const occupied = await MarketplaceInspectionBooking.find({ provider: provider._id, status: { $in: ["confirmed", "in_progress", "completed"] } }).select("startsAt occupiedUntil").lean();
      const slot = listInspectionSlots(provider, service, occupied, new Date())[0];
      assert.ok(slot, "The fixture schedule must offer a future appointment.");
      return fetch(`${api}/inspection-marketplace/bookings`, {
        method: "POST",
        headers: { Authorization: `Bearer ${jwt.sign({ id: inspectionCustomer.id, type: "access" }, process.env.JWT_SECRET)}`,
          "Content-Type": "application/json", "Idempotency-Key": key },
        body: JSON.stringify({ providerId: provider.id, serviceId: service.id.toString(), mode: "onsite",
          start: slot.startsAt.toISOString(), vehicle: { make: "Toyota", model: "Corolla", year: 2020, mileage: 60_000 },
          contact: { name: "Inspection customer", phone: "+923001234567" }, notes: "Integration appointment." }),
      });
    };
    const findings = {
      inspector: "Integration inspector", mechanical: "Engine inspected", body: "Body inspected", tyres: "Tyres inspected",
      electrical: "Lights inspected", interior: "Interior inspected", remarks: "No additional findings", overall: "Satisfactory",
      documentation: { biometricVerification: true, smartCardAvailable: true, tokenTaxPaid: true },
    };

    // The CEO requires a price for Okara too, so both bookings are paid.
    const pay = async (order, tracker) => {
      await PaymentOrder.updateOne({ _id: order.id }, { $set: { status: "paid", safepayEnvironment: "sandbox", safepayTracker: tracker } });
      const payload = JSON.stringify({ type: "payment.succeeded", token: `evt_${tracker}`,
        data: { tracker, state: "TRACKER_ENDED", amount: order.amountPaisas, currency: order.currency } });
      return fetch(`${api}/billing/webhook/safepay`, { method: "POST", body: payload,
        headers: { "Content-Type": "application/json", "X-SFPY-SIGNATURE": createHmac("sha512", secret).update(payload).digest("hex") } });
    };
    const free = await book(office, office.services[0], `office_${runId}`);
    assert.equal(free.status, 201);
    const freeBooking = (await free.json()).data;
    assert.equal(freeBooking.totalPaisas, 300_000);
    assert.equal((await pay(await PaymentOrder.findById(freeBooking.order), `track_${runId}_office`)).status, 204);
    assert.equal((await request(`/inspection-marketplace/provider/bookings/${freeBooking.id}/progress`, users.admin,
      "PATCH", { status: "in_progress" })).status, 200);
    assert.equal((await request(`/inspection-marketplace/provider/bookings/${freeBooking.id}/report`, users.admin,
      "PUT", findings)).status, 200);
    const freeReport = await request(`/inspection-marketplace/bookings/${freeBooking.id}/report`, inspectionCustomer);
    assert.equal(freeReport.status, 200);
    assert.match(JSON.stringify(await freeReport.json()), /Satisfactory/);

    const garage = await InspectionProvider.findById(provider.id);
    garage.hours = hours;
    garage.slotMinutes = 30;
    garage.bufferMinutes = 0;
    garage.services.push({ name: "Paid garage inspection", pricePaisas: 500_000, durationMinutes: 45, modes: ["onsite"], active: true });
    await garage.save();
    await BusinessMembership.create({
      owner: users.inspector.id, kind: "garage", name: `Integration garage ${runId}`, verification: "approved",
      membership: "enabled", startsAt: new Date(Date.now() - day), expiresAt: new Date(Date.now() + 30 * day),
    });
    const paidService = garage.services[garage.services.length - 1];
    const paid = await book(garage, paidService, `paid_${runId}`);
    const paidResponse = await paid.json();
    assert.equal(paid.status, 201, JSON.stringify(paidResponse));
    const paidBooking = paidResponse.data;
    assert.equal(paidBooking.totalPaisas, 500_000);
    const order = await PaymentOrder.findById(paidBooking.order);
    assert.equal(order.status, "draft");
    const delivered = await pay(order, `track_${runId}_paid`);
    assert.equal(delivered.status, 204);
    const confirmed = await MarketplaceInspectionBooking.findById(paidBooking.id);
    assert.equal(confirmed.status, "confirmed");
    assert.equal((await PaymentOrder.findById(order.id)).fulfillment.status, "active");
    assert.equal((await request(`/inspection-marketplace/provider/bookings/${paidBooking.id}/decision`, users.inspector,
      "PATCH", { action: "accepted" })).status, 200);
    assert.equal((await request(`/inspection-marketplace/provider/bookings/${paidBooking.id}/progress`, users.inspector,
      "PATCH", { status: "in_progress" })).status, 200);
    assert.equal((await request(`/inspection-marketplace/provider/bookings/${paidBooking.id}/report`, users.inspector,
      "PUT", findings)).status, 200);
    const paidReport = await request(`/inspection-marketplace/bookings/${paidBooking.id}/report`, inspectionCustomer);
    assert.equal(paidReport.status, 200);
    const mine = await request("/inspection-marketplace/my-bookings", inspectionCustomer);
    assert.equal(mine.status, 200);
    assert.equal((await mine.json()).data.filter(({ id }) => id === paidBooking.id)[0].paymentStatus, "paid");
    const notices = await client.db().collection("notifications").find({ "metadata.inspectionBooking": { $in: [freeBooking.id, paidBooking.id] } }).toArray();
    for (const booking of [freeBooking, paidBooking]) {
      assert.ok(notices.some(x => x.metadata.inspectionBooking === booking.id && String(x.recipient) === inspectionCustomer.id), "Customer booking/report notice");
      assert.ok(notices.some(x => x.metadata.inspectionBooking === booking.id && (booking === freeBooking ? x.targetRole === "admin" : String(x.recipient) === users.inspector.id)), "Provider/Admin booking/report notice");
    }
  });

  await t.test("Admin inspection inbox: customer search, literal input, newest-first order and pagination", async () => {
    const customer = await User.create({ name: `Inbox customer ${runId}`, email: `inbox-${runId}@example.test`, password: passwordHash,
      role: "individual", status: "active" });
    const office = await InspectionProvider.create({ kind: "okara_office", status: "approved", name: `Inbox office ${runId}`, city: "Okara", address: "Prefix-scoped QA office, Okara",
      services: [{ name: `Inbox service ${runId}`, pricePaisas: 0, durationMinutes: 30, modes: ["onsite"], active: true }] });
    await InspectionProvider.create(Array.from({ length: 8 }, (_, index) => ({ kind: "okara_office", status: "approved",
      name: `Inbox provider page ${index} ${runId}`, city: "Okara", address: "Prefix-scoped pagination fixture, Okara",
      services: [{ name: "Pagination service", pricePaisas: 0, durationMinutes: 30, modes: ["onsite"], active: true }] })));
    const now = Date.now();
    const records = await MarketplaceInspectionBooking.create(Array.from({ length: 27 }, (_, index) => ({
      provider: office.id, customer: customer.id, service: office.services[0]._id, serviceName: `Inbox service ${runId}`,
      mode: "onsite", status: "confirmed", idempotencyKey: `inbox-${runId}-${index}`,
      vehicle: { make: "Toyota", model: "Corolla", year: 2020 }, contact: { name: `Inbox customer ${runId}` },
      startsAt: new Date(now + (index + 1) * day), endsAt: new Date(now + (index + 1) * day + 1800000),
      occupiedUntil: new Date(now + (index + 1) * day + 1800000), createdAt: new Date(now - index * 1000),
    })));
    const base = `/admin/inspection-marketplace?q=${encodeURIComponent(customer.email)}`;
    const firstResponse = await request(`${base}&limit=10`, users.admin);
    assert.equal(firstResponse.status, 200); const first = await firstResponse.json(); assert.equal(first.data.totalBookings, 27); assert.equal(first.data.bookings.length, 10);
    assert.equal(first.data.bookings[0]._id, records[0].id, "Inbox sorts creation time, not appointment date");
    assert.equal(first.data.bookings[0].customer.email, customer.email);
    assert.equal(first.data.bookings[0].customer.name, customer.name);
    assert.equal(Object.hasOwn(first.data.bookings[0].customer, "password"), false);
    const third = await (await request(`${base}&limit=10&page=3`, users.admin)).json();
    assert.equal(third.data.bookings.length, 7); assert.equal(third.data.bookings[0]._id, records[20].id);
    assert.equal((await (await request(base, users.admin)).json()).data.bookings.length, 25, "Existing callers retain the 25-row default");
    assert.equal((await (await request(`${base}&status=expired`, users.admin)).json()).data.totalBookings, 0);
    const exact = await (await request(`/admin/inspection-marketplace?q=${records[0].id}`, users.admin)).json();
    assert.equal(exact.data.totalBookings, 1);
    const literal = await request(`/admin/inspection-marketplace?q=${encodeURIComponent(`[${runId}].*`)}`, users.admin);
    assert.equal(literal.status, 200); assert.equal((await literal.json()).data.totalBookings, 0, "Search input is literal, not executable regex");
    assert.equal((await request(base, users.dealerA)).status, 403);
  });

  await t.test("O: public offers expose eight priced services with descriptions and still render legacy services", async () => {
    const garage = await InspectionProvider.findById(provider.id);
    for (let index = 1; index <= 8; index += 1) {
      garage.services.push({
        name: `SELLO inspection offer ${index}`, description: `Published inspection package ${index} with a written report.`,
        pricePaisas: index * 100_000, durationMinutes: 30 + index * 5, modes: ["onsite"], active: true,
      });
    }
    garage.services.push({
      name: "Legacy inspection service", pricePaisas: 250_000, durationMinutes: 30, modes: ["onsite"], active: true,
    });
    await garage.save();
    const response = await request("/inspection-marketplace/providers");
    assert.equal(response.status, 200);
    const listed = (await response.json()).data.find(({ id }) => id === garage.id);
    assert.ok(listed, "The eligible garage must be listed publicly.");
    const offers = listed.services.filter(({ name }) => /^SELLO inspection offer \d$/.test(name));
    assert.equal(offers.length, 8);
    for (const offer of offers) {
      assert.ok(offer.description, "Every published offer needs a description.");
      assert.ok(offer.options[0].totalPaisas > 0, "Every published offer needs a price.");
    }
    const legacy = listed.services.find(({ name }) => name === "Legacy inspection service");
    assert.ok(legacy, "Older services without a description must still be listed.");
    assert.equal(legacy.description, undefined);
  });

  await t.test("compatibility: older records without new fields keep working", async () => {
    const now = new Date();
    const oldDealer = await User.create({
      name: "Old shape dealer", role: "dealer", email: `old-shape-${runId}@example.test`, password: passwordHash,
      status: "active", isEmailVerified: true, "dealerInfo.verified": true,
      subscription: { isActive: true, endDate: new Date(Date.now() + 10 * day), plan: "dealer" },
      auctionCapabilities: { auctionBidder: { status: "approved" } },
    });
    await BusinessMembership.collection.insertOne({
      owner: oldDealer._id, kind: "dealer", name: "Old shape membership", verification: "approved",
      membership: "enabled", startsAt: new Date(Date.now() - day), expiresAt: new Date(Date.now() + 10 * day),
      history: [], createdAt: now, updatedAt: now,
    });
    const status = await request("/users/auction-access/status", oldDealer);
    assert.equal(status.status, 200);
    const eligibility = (await status.json()).data.dealerFeatureEligibility;
    assert.equal(eligibility.auctions, true, "A membership written before new flags existed must stay active.");
    assert.equal(eligibility.inspections, true);
    const legacyOnly = await User.create({
      name: "Legacy subscription dealer", role: "dealer", email: `legacy-sub-${runId}@example.test`, password: passwordHash,
      status: "active", isEmailVerified: true, "dealerInfo.verified": true,
      subscription: { isActive: true, endDate: new Date(Date.now() + 10 * day), plan: "premium" },
    });
    const legacyStatus = await request("/users/auction-access/status", legacyOnly);
    assert.equal(legacyStatus.status, 200);
    assert.equal((await legacyStatus.json()).data.dealerFeatureEligibility.inspections, true,
      "Legacy manually enabled inspection dealers must not lose access.");
  });

  await t.test("M: inspection report share links are access-controlled and revocable", async () => {
    const owner = await User.create({
      name: "Report owner", role: "individual", email: `report-owner-${runId}@example.test`,
      password: passwordHash, status: "active", isEmailVerified: true,
    });
    const booking = await MarketplaceInspectionBooking.create({
      provider: provider.id, customer: owner.id, service: new mongoose.Types.ObjectId(),
      mode: "onsite", status: "completed", idempotencyKey: `share_${runId}`,
      startsAt: new Date(Date.now() - 3_600_000), endsAt: new Date(), occupiedUntil: new Date(),
      vehicle: { make: "Toyota", model: "Corolla", year: 2020, mileage: 50_000 },
      report: {
        inspector: "Inspector", providerName: "Integration inspection provider", completedAt: new Date(),
        mechanical: "Engine inspected", body: "Body inspected", tyres: "Tyres inspected",
        electrical: "Lights inspected", interior: "Interior inspected", remarks: "No additional findings",
        overall: "Satisfactory", documentation: { biometricVerification: true, smartCardAvailable: true, tokenTaxPaid: false },
      },
    });
    const create = (user) => request(`/inspection-marketplace/bookings/${booking.id}/share`, user, "POST");
    const fetchShared = (token) => fetch(`${api}/inspection-marketplace/inspection-share/${token}`);
    assert.equal((await fetchShared("0".repeat(48))).status, 404);
    assert.equal((await create()).status, 401);
    assert.equal((await create(users.dealerB)).status, 404);
    const created = await create(owner);
    assert.equal(created.status, 201);
    const { token, path } = (await created.json()).data;
    assert.match(path, /^\/inspection-report\//);
    const shared = await fetchShared(token);
    assert.equal(shared.status, 200);
    const payload = JSON.stringify(await shared.json());
    assert.match(payload, /Satisfactory/);
    assert.match(payload, /50000/);
    assert.doesNotMatch(payload, new RegExp(owner.email, "i"));
    await MarketplaceInspectionBooking.updateOne({ _id: booking.id }, { $set: {
      contact: { name: owner.name, phone: "+923001234567" }, visitAddress: "Private customer address",
      "vehicle.registration": "LEA-1234", "vehicle.vin": "TESTVINABCDEFG1234",
      "report.remarks": `${owner.name} ${owner.email} +923001234567 Private customer address 12345-1234567-1 https://private.test/doc.pdf`,
    } });
    const redacted = (await (await fetchShared(token)).json()).data;
    assert.equal(redacted.vehicle.registration, undefined);
    assert.equal(redacted.vehicle.vin, undefined);
    for (const value of [owner.name, owner.email, "+923001234567", "Private customer address", "12345-1234567-1", "https://private.test/doc.pdf"]) {
      assert.equal(JSON.stringify(redacted).includes(value), false, "Shared payload must redact private values.");
    }
    assert.deepEqual(redacted.photos, []);
    assert.equal((await request(`/inspection-marketplace/bookings/${booking.id}/share`, users.dealerB, "DELETE")).status, 404);
    assert.equal((await request(`/inspection-marketplace/bookings/${booking.id}/share`, owner, "DELETE")).status, 200);
    assert.equal((await fetchShared(token)).status, 404);
    const rotated = await create(owner);
    assert.equal(rotated.status, 201);
    const next = (await rotated.json()).data;
    assert.notEqual(next.token, token);
    await MarketplaceInspectionBooking.updateOne({ _id: booking.id }, { $set: { "reportShare.expiresAt": new Date(Date.now() - 1000) } });
    assert.equal((await fetchShared(next.token)).status, 404);
    const optIn = await request(`/inspection-marketplace/bookings/${booking.id}/share`, owner, "POST", { includeIdentifiers: true });
    assert.equal(optIn.status, 201);
    const opted = (await optIn.json()).data;
    const visibleVehicle = (await (await fetchShared(opted.token)).json()).data.vehicle;
    assert.equal(visibleVehicle.registration, "LEA-1234");
    assert.equal(visibleVehicle.vin, "TESTVINABCDEFG1234");
    const hideAgain = await create(owner);
    const hiddenToken = (await hideAgain.json()).data.token;
    assert.equal((await fetchShared(opted.token)).status, 404);
    assert.equal((await (await fetchShared(hiddenToken)).json()).data.vehicle.registration, undefined);
  });

  await t.test("S: Admin official contact updates, empty setting and permissions use the real database", async () => {
    const settings = client.db().collection("settings");
    const before = await settings.findOne({ key: "officialContactPhone" });
    const ownedId = before?._id || new mongoose.Types.ObjectId(runId + "00000000ffff");
    try {
      if (!before) await settings.insertOne({ _id: ownedId, key: "officialContactPhone", value: "", type: "string", category: "general", _qaRunPrefix: fixturePrefix });
      const value = ["+92", "300", "0000000"].join(" ");
      const save = (user, number) => request("/settings", user, "POST", { key: "officialContactPhone", value: number, type: "string", category: "general" });
      assert.equal((await save(users.dealerA, value)).status, 403);
      assert.equal((await save(null, value)).status, 401);
      for (const number of ["bad", "+14155551234", null]) assert.equal((await save(users.admin, number)).status, 400);
      assert.equal((await save(users.admin, value)).status, 200);
      const response = await request("/public/site-settings");
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.deepEqual((await response.json()).data, { officialContactPhone: value.replaceAll(" ", ""), contactEmail: null, savedSearchEmails: false });
      assert.equal((await save(users.admin, "")).status, 200);
      assert.deepEqual((await (await request("/public/site-settings")).json()).data, { officialContactPhone: null, contactEmail: null, savedSearchEmails: false });
    } finally {
      if (before) await settings.replaceOne({ _id: ownedId }, before);
      else await settings.deleteOne({ _id: ownedId, _qaRunPrefix: fixturePrefix });
    }
  });

  await t.test("R: deleting an account hides it, keeps every record, frees the email, and can be reopened or anonymised", async () => {
    const email = `closing-${runId}@example.test`;
    const make = (name, address) => User.create({ name, email: address, role: "dealer", password: passwordHash, status: "active", phone: "+923001234567", dealerInfo: { verified: true, businessName: "Closing Motors" } });
    const owner = await make("Closing dealer", email);
    const term = await BusinessMembership.create({ owner: owner.id, kind: "dealer", name: "Closing Motors", verification: "approved", startsAt: new Date(), expiresAt: new Date(Date.now() + day), profile: { contact: "+923001234567" } });
    const car = await Car.create({ postedBy: owner.id, make: "Toyota", model: "Corolla", year: 2020, condition: "Used", price: 100, city: "Okara", contactNumber: "+923001234567", geoLocation: { type: "Point", coordinates: [73, 30] } });
    const auction = await Auction.create({ title: `Closing ${runId}`, status: "scheduled", startTime: new Date(Date.now() + day), endTime: new Date(Date.now() + 2 * day), createdBy: users.admin.id });
    const lot = await AuctionCar.create({ auction: auction.id, car: car.id, startingBid: 5, status: "approved", submittedBy: owner.id });
    const order = await PaymentOrder.create({ buyer: owner.id, type: "business_membership", target: term.id, product: new mongoose.Types.ObjectId(), amountPaisas: 10000, status: "paid",
      productSnapshot: { durationDays: 1, graceDays: 0 }, fulfillment: { status: "active" }, idempotencyKey: `closing_${runId}` });
    const url = `/admin/users/${owner.id}`;
    const login = async () => (await request("/auth/login", null, "POST", { email, password })).status;
    assert.equal(await login(), 200);
    const blocked = await request(url, users.admin, "DELETE");
    assert.equal(blocked.status, 409); assert.match((await blocked.json()).message, /open auction/);
    await AuctionCar.updateOne({ _id: lot.id }, { $set: { status: "unsold" } });
    await Wallet.create({ user: owner.id, balance: 10 });
    assert.equal((await request(url, users.admin, "DELETE")).status, 409, "Held money blocks deletion");
    await Wallet.updateOne({ user: owner.id }, { $set: { balance: 0 } });
    assert.equal((await request(url, users.dealerA, "DELETE")).status, 403);
    assert.equal((await request(url, users.admin, "DELETE")).status, 200);
    for (const [Model, id] of [[Car, car.id], [AuctionCar, lot.id], [PaymentOrder, order.id], [BusinessMembership, term.id], [User, owner.id]]) assert.ok(await Model.findById(id), `${Model.modelName} is kept`);
    assert.equal((await Car.findById(car.id)).status, "deleted");
    assert.equal((await request(`/cars/${car.id}`)).status, 404);
    assert.equal(await login(), 401);
    assert.equal((await request("/business-membership/me", owner)).status, 403, "An existing session stops");
    const successor = await make("New person", email);
    assert.equal((await request(url, users.admin, "PUT", { status: "active" })).status, 409, "The email now belongs to a newer account");
    await User.deleteOne({ _id: successor.id });
    assert.equal((await request(url, users.admin, "PUT", { status: "active" })).status, 200);
    assert.equal(await login(), 200); assert.equal((await Car.findById(car.id)).status, "deleted", "Old ads are not republished");
    assert.equal((await request(url, users.admin, "DELETE")).status, 200);
    assert.equal((await request(`${url}/erase-personal-data`, users.admin, "POST", { confirmation: "ERASE" })).status, 200);
    const erased = await User.findById(owner.id).select("+deletedEmail").lean();
    assert.equal(JSON.stringify([erased, await BusinessMembership.findById(term.id).lean(), await Car.findById(car.id).lean()]).match(/closing-|3001234567|Closing dealer/), null);
    assert.ok(await PaymentOrder.findById(order.id)); assert.equal((await request(url, users.admin, "PUT", { status: "active" })).status, 409);
  });

  await t.test("S: dealer totals come from all records and the dealer migration stays locked", async () => {
    const owner = await User.create({ name: "Totals dealer", email: `totals-${runId}@example.test`, role: "dealer", password: passwordHash, status: "active" });
    const base = { postedBy: owner.id, make: "Kia", model: "Rio", year: 2021, condition: "Used", price: 10, city: "Okara", contactNumber: "+923001234567", geoLocation: { type: "Point", coordinates: [73, 30] }, views: 2 };
    await Car.create([...Array.from({ length: 30 }, () => base), { ...base, status: "sold", isSold: true }, { ...base, status: "deleted" }]);
    const summary = (await (await request("/business-membership/dashboard", owner)).json()).data;
    assert.deepEqual([summary.listings.total, summary.listings.active, summary.listings.sold, summary.views], [31, 30, 1, 62]);
    assert.equal((await (await request("/business-membership/dashboard/listings", owner)).json()).data.length, 31);
    const migration = "/admin/business-membership/dealer-migration";
    const list = await request(migration, users.admin);
    assert.equal(list.status, 200); assert.equal((await list.json()).data.unlocked, false);
    assert.equal((await request(migration, users.admin, "POST", { owners: [owner.id], confirmation: "CEO APPROVED" })).status, 423);
    assert.equal(await BusinessMembership.countDocuments({ owner: owner.id }), 0);
  });

  const privacy = {};
  await t.test("Privacy: public responses never carry staff details, account emails or private listing data", async () => {
    const secret = `private${runId}`;
    const account = (name, role, extra) => publicFixture(User, { name, role, email: `${secret}.${role}@accounts.example`, phone: "+923119998877", password: passwordHash,
      status: "active", isEmailVerified: true, avatar: `https://files.example/${secret}-${role}.png`, ...extra });
    const staff = await account(`Staff ${secret}`, "admin", { adminRole: "Super Admin" });
    const dealer = await account(`Seller ${runId}`, "dealer", { avatar: null, dealerInfo: { verified: true, businessName: `Open Motors ${runId}`, businessAddress: "Main road", city: "Okara",
      businessPhone: "+923001112233", businessLicense: `https://files.example/${secret}-licence.pdf`, employeeCount: `${secret}-employees` } });
    const buyer = await account(`Buyer ${secret}`, "individual");
    const category = await publicFixture(Category, { name: `Topic ${runId}`, slug: `topic-${runId}`, type: "blog", createdBy: staff.id });
    const blog = await publicFixture(Blog, { title: `Privacy post ${runId}`, slug: `privacy-post-${runId}`, content: "<p>Public article text.</p>", status: "published", author: staff.id, category: category.id, publishedAt: new Date() });
    await publicFixture(Comment, { content: "Staff reply", blog: blog.id, user: staff.id, status: "approved" });
    await publicFixture(Comment, { content: "Visitor comment", blog: blog.id, user: dealer.id, status: "approved" });
    const banner = await publicFixture(Banner, { title: `Banner ${runId}`, image: "/banner.png", placement: "home", createdBy: staff.id });
    const testimonial = await publicFixture(Testimonial, { name: "Happy customer", text: "Good service", createdBy: staff.id });
    const listing = (postedBy, extra) => publicFixture(Car, { postedBy: postedBy.id, title: `Privacy car ${runId}`, make: `Privmake${runId}`, model: "One", year: 2022, condition: "Used", price: 1000000, vehicleType: "Car",
      city: "Okara", bodyType: "Sedan", contactNumber: "+923001112233", geoLocation: { type: "Point", coordinates: [73, 30] }, status: "active", isApproved: true, featured: true, approvedBy: staff.id,
      rejectionReason: `${secret}-reason`, actualSalePrice: 987654321, mileageFlagReason: `${secret}-flag`, ...extra });
    const car = await listing(dealer), staffCar = await listing(staff);
    const auction = await publicFixture(Auction, { title: `Privacy auction ${runId}`, status: "live", startTime: new Date(Date.now() - day), endTime: new Date(Date.now() + day), createdBy: staff.id });
    const lot = await publicFixture(AuctionCar, { auction: auction.id, car: car.id, startingBid: 5, currentBid: 10, status: "live", submittedBy: dealer.id, winner: buyer.id, documentUrls: [`https://files.example/${secret}-papers.pdf`] });
    await publicFixture(Bid, { auction: auction.id, auctionCar: lot.id, bidder: buyer.id, bidderName: buyer.name, amount: 10 });

    const areas = {
      categories: ["/categories", "/categories?type=blog"],
      blogs: ["/blogs?limit=100", `/blogs/${blog.id}`, `/blogs/slug/${blog.slug}`, `/blogs/${blog.id}/comments`],
      vehicles: [`/cars/${car.id}`, `/cars/${staffCar.id}`, `/cars?make=${car.make}`, `/cars/filter?make=${car.make}`, `/cars/compare?ids=${car.id}`],
      similar: [`/recommendations/similar/${car.id}`, `/recommendations/similar/${staffCar.id}`],
      related: ["/banners?limit=100", `/banners/${banner.id}`, "/testimonials?limit=100", `/testimonials/${testimonial.id}`, `/testimonials?createdBy=${staff.id}`, "/auctions", "/auctions/live", `/auctions/${auction.id}`,
        `/auctions/${auction.id}/cars`, `/auctions/car/${lot.id}`, `/auctions/car/${lot.id}/bids`, `/auctions/live-by-car/${car.id}`, "/billing/promotions/active", "/billing/subscription-plans/active", "/billing/plans"],
    };
    const privateKeys = new Set(["email", "phone", "password", "createdBy", "updatedBy", "approvedBy", "approvedAt", "deletedBy", "rejectionReason", "actualSalePrice", "mileageFlagReason",
      "submittedBy", "winner", "documentUrls", "businessLicense", "employeeCount", "subscriptionTier", "adminRole", "permissions", "deletedEmail"]);
    const inspect = (value, path) => {
      if (!value || typeof value !== "object") return;
      for (const [key, child] of Object.entries(value)) {
        assert.ok(!privateKeys.has(key), `${path} must not return ${key}`);
        assert.notEqual(child, "admin", `${path} must not name a staff role`);
        inspect(child, path);
      }
    };
    const read = async (path, user) => { const response = await request(path, user); return { status: response.status, body: await response.json() }; };
    // A logged-in customer must see no more than a visitor does.
    for (const viewer of [null, users.customer]) for (const paths of Object.values(areas)) for (const path of paths) {
      const { status, body } = await read(path, viewer), text = JSON.stringify(body);
      assert.equal(status, 200, path);
      assert.equal(text.includes(secret), false, `${path} exposes private account data`);
      assert.equal(text.includes("923119998877"), false, `${path} exposes an account phone`);
      inspect(body, path);
    }
    assert.equal((await request(`/recommendations/viewed/${car.id}`, users.customer, "POST")).status, 200);
    const recommended = await read("/recommendations/recommended?limit=50", users.customer);
    assert.equal(recommended.status, 200); assert.ok(recommended.body.data.length); inspect(recommended.body, "recommended");
    assert.equal(JSON.stringify(recommended.body).includes(secret), false);

    // The information each public page needs is still there.
    const publicCar = (await read(`/cars/${car.id}`)).body.data;
    assert.deepEqual([publicCar.postedBy._id, publicCar.postedBy.name, publicCar.postedBy.role, publicCar.contactNumber], [dealer.id, dealer.name, "dealer", "+923001112233"]);
    assert.deepEqual(publicCar.postedBy.dealerInfo, { businessName: `Open Motors ${runId}`, businessAddress: "Main road", businessPhone: "+923001112233", whatsappNumber: null, city: "Okara", verified: true });
    assert.equal((await read(`/cars/${staffCar.id}`)).body.data.postedBy.name, "SELLO");
    const similar = (await read(`/recommendations/similar/${car.id}`)).body.data;
    assert.deepEqual(similar.map((row) => row._id), [staffCar.id]);
    assert.deepEqual((await read(`/blogs/${blog.id}`)).body.data.author, { name: "SELLO Editorial Team" });
    assert.deepEqual((await read(`/blogs/${blog.id}/comments`)).body.data.comments.map((row) => row.user.name).sort(), ["SELLO", dealer.name].sort());
    assert.ok((await read("/categories?type=blog")).body.data.some((row) => row._id === category.id));

    // Admin keeps the details needed for the Admin screens.
    const own = (rows, record) => rows.find((row) => row._id === record.id);
    assert.equal(own((await read("/categories?type=blog", users.admin)).body.data, category).createdBy.email, staff.email);
    assert.equal((await read(`/blogs/${blog.id}`, users.admin)).body.data.author.email, staff.email);
    assert.equal(own((await read(`/blogs?limit=100&search=${runId}`, users.admin)).body.data.blogs, blog).author.name, staff.name);
    assert.equal((await read(`/banners/${banner.id}`, users.admin)).body.data.createdBy.email, staff.email);
    assert.equal((await read(`/testimonials/${testimonial.id}`, users.admin)).body.data.createdBy.email, staff.email);
    const adminListings = await read(`/admin/listings?search=${runId}&limit=50`, users.admin);
    assert.equal(adminListings.status, 200); assert.ok(JSON.stringify(adminListings.body).includes(dealer.email), "Admin listings still show the seller account");
    assert.equal((await request(`/admin/listings?search=${runId}`)).status, 401);
    assert.equal((await request(`/admin/listings?search=${runId}`, users.customer)).status, 403);
    Object.assign(privacy, { secret, blog, car, dealer });
  });

  await t.test("Playwright desktop and mobile: public policies and authenticated membership pages", async (browserTest) => {
    // The last make exercises dropdown scrolling past the form action row.
    // It is prefix-marked by this suite and removed by its normal cleanup.
    const lastMakeName = `ZZQA make ${runId}`;
    const lastMake = await Category.create({ name: lastMakeName, slug: `qa-last-make-${runId}`, type: "car", subType: "make", vehicleType: "Car", isActive: true });
    const lastModelName = `ZZQA model ${runId}`;
    await Category.create({ name: lastModelName, slug: `qa-last-model-${runId}`, type: "car", subType: "model", vehicleType: "Car", parentCategory: lastMake.id, isActive: true });
    if (!await Category.exists({ type: "car", subType: "year", name: "2020", isActive: true })) {
      await Category.create({ name: "2020", slug: `qa-year-${runId}`, type: "car", subType: "year", vehicleType: "Car", isActive: true });
    }
    const { createServer, preview } = await import("../../client/node_modules/vite/dist/node/index.js");
    const root = fileURLToPath(new URL("../../client/", import.meta.url));
    const previousDirectory = process.cwd();
    process.chdir(root);
    browserTest.after(() => process.chdir(previousDirectory));
    // A prebuilt sandbox client avoids thousands of dev-module requests on low-memory Windows hosts.
    // Run client/scripts/build-sandbox-qa.mjs first; API/database assertions stay real.
    const useBuiltClient = process.env.SELLO_TEST_BUILT_CLIENT === "true";
    const proxy = { "^/(?:api(?:/|$)|socket\\.io(?:/|$))": { target: new URL(api).origin } };
    const vite = useBuiltClient ? await preview({ root, mode: "sandbox",
      preview: { host: "127.0.0.1", port: 5199, strictPort: false, proxy } }) : await createServer({
      root,
      mode: "sandbox",
      // This suite exercises password authentication, not third-party OAuth.
      // No Google client is registered for this ephemeral loopback origin.
      define: { "import.meta.env.VITE_API_URL": JSON.stringify("/api"), "import.meta.env.VITE_GOOGLE_CLIENT_ID": JSON.stringify("") },
      server: {
        host: "127.0.0.1", port: 5199, strictPort: false,
        proxy: { "^/(?:api(?:/|$)|socket\\.io(?:/|$))": { target: new URL(api).origin } },
      },
    });
    browserTest.after(async () => {
      if (!useBuiltClient) return vite.close();
      vite.httpServer.closeAllConnections();
      await new Promise(resolve => vite.httpServer.close(resolve));
    });
    if (!useBuiltClient) await vite.listen();
    const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
    // Warm the first page outside the browser so a cold Vite transform cannot
    // consume the Playwright navigation timeout on slower machines.
    assert.equal((await fetch(`${origin}/refund-policy`)).status, 200);
    if (!useBuiltClient) await Promise.all(["/src/pages/dashboards/DealerDashboard.jsx", "/src/components/features/CarInspection/InspectionProviderBookings.jsx"]
      .map(path => vite.warmupRequest(path)));
    const browser = await chromium.launch({ channel: "chrome" });
    browserTest.after(() => browser.close());
    const artifacts = await mkdtemp(join(tmpdir(), "sello-playwright-"));
    const sharp = createRequire(new URL("../../client/package.json", import.meta.url))("sharp");
    const consoleErrors = [];
    // Safepay's status API is the only server call replaced here.
    const trackers = new Map();
    const safepaySdk = createRequire(import.meta.url).resolve("@sfpy/node-core");
    const { AxiosHttpClient, AxiosHttpClientResponse } = await import(pathToFileURL(join(dirname(safepaySdk), "..", "esm", "net", "AxiosHttpClient.js")).href);
    browserTest.mock.method(AxiosHttpClient.prototype, "makeRequest", async (_host, path, method) => {
      assert.equal(method.toUpperCase(), "GET");
      assert.ok(path.startsWith("/reporter/api/v1/payments/"), `Unexpected Safepay call: ${path}`);
      return new AxiosHttpClientResponse({ status: 200, headers: {}, data: { data: { tracker: trackers.get(decodeURIComponent(path.split("/").at(-1))) } } });
    });
    const proofPdf = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n");
    for (const [label, viewport] of Object.entries({ desktop: { width: 1366, height: 900 }, mobile: { width: 390, height: 844 } })) {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      // Replace only the external map iframe boundary; app/API failures remain failures.
      await context.route(/https:\/\/(?:www\.)?google\.com\/maps/, route => route.fulfill({
        status: 200, contentType: "text/html", body: "<html><body>Map omitted in offline QA.</body></html>",
      }));
      // Cosmetic external Google CSP telemetry can be blocked by Chrome ORB.
      // Isolate that endpoint only; app API/page exceptions remain failures.
      await context.route(/^https:\/\/csp\.withgoogle\.com\//, route => route.fulfill({ status: 204, body: "" }));
      // External advertising and map tiles only; every SELLO request stays real.
      await context.route(/^https:\/\/(?:pagead2\.googlesyndication\.com|[a-c]\.tile\.openstreetmap\.org)\//, route => route.fulfill({ status: 204, body: "" }));
      let expectedHttpError = false;
      page.on("console", (message) => {
        if (message.type() === "error") consoleErrors.push({
          viewport: label, type: "console", expected: expectedHttpError,
          message: message.text().replace(/https?:\/\/\S+/g, "[URL]"),
        });
      });
      page.on("pageerror", (error) => consoleErrors.push({ viewport: label, type: "pageerror", message: error.message }));
      page.on("requestfailed", (request) => {
        if (!request.failure()?.errorText.includes("ERR_ABORTED")) consoleErrors.push({
          viewport: label, type: "requestfailed", resource: request.resourceType(),
          message: request.failure()?.errorText, host: new URL(request.url()).hostname,
        });
      });
      page.setDefaultTimeout(60_000);
      page.setDefaultNavigationTimeout(60_000);
      try {
        const compare = async (name, referencePath, focus) => {
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
          assert.equal(overflow, false, `${label} ${name} must not scroll horizontally`);
          const reference = await page.context().newPage();
          try {
            await reference.goto(`${origin}${referencePath}`, { waitUntil: "domcontentloaded" });
            if (referencePath === "/dealer/dashboard") {
              await reference.getByRole("heading", { name: "Overview", exact: true }).first().waitFor({ state: "visible" });
            } else await reference.locator("main").first().waitFor({ state: "visible" });
            await reference.locator("h1:visible, h2:visible").first().waitFor({ state: "visible" });
            for (const surface of [page, reference]) {
              const consent = surface.getByRole("button", { name: "Got it", exact: true });
              if (await consent.isVisible()) await consent.click();
            }
            if (focus) await focus.evaluate((node) => {
              node.style.scrollMarginTop = "120px";
              node.scrollIntoView({ block: "start", behavior: "instant" });
            });
            else await page.evaluate(() => window.scrollTo(0, 0));
            const screen = await page.screenshot();
            const sample = await reference.screenshot();
            await sharp({ create: { width: viewport.width * 2, height: viewport.height, channels: 4, background: "#ffffff" } })
              .composite([{ input: screen, left: 0, top: 0 }, { input: sample, left: viewport.width, top: 0 }])
              .png().toFile(join(artifacts, `${label}-compare-${name}.png`));
          } finally { await reference.close(); }
        };
        for (const path of ["refund-policy", "service-policy", "privacy-policy", "terms-conditions"]) {
          assert.equal((await page.goto(`${origin}/${path}`, { waitUntil: "domcontentloaded" })).status(), 200);
          if (await page.getByRole("button", { name: "Got it", exact: true }).isVisible()) {
            await page.getByRole("button", { name: "Got it", exact: true }).click();
          }
          await page.locator('footer a[href="/refund-policy"]').waitFor({ state: "visible" });
          assert.match(await page.locator("footer").innerText(), /Paradise Business Complex, Okara, Punjab, Pakistan/);
          const contact = (await (await fetch(`${api}/public/site-settings`)).json()).data;
          if (contact.officialContactPhone) await page.locator(`footer a[href="tel:${contact.officialContactPhone}"]`).waitFor();
          else assert.equal(await page.locator('footer a[href^="tel:"]').count(), 0);
        }
        const login = async (user, next) => {
          await page.goto(`${origin}/login`, { waitUntil: "domcontentloaded" });
          await page.getByPlaceholder("Enter your email").fill(user.email);
          await page.getByPlaceholder("Enter your password").fill(password);
          const response = page.waitForResponse((result) => result.request().method() === "POST" && /\/login$/.test(result.url()));
          await page.getByRole("button", { name: "Sign In", exact: true }).click();
          assert.equal((await response).status(), 200);
          await page.waitForURL((url) => url.pathname !== "/login");
          await page.goto(`${origin}${next}`, { waitUntil: "domcontentloaded" });
        };
        // Approved booking design: Vehicle, City, Inspector, Time, Pay.
        const bookingPanel = page.getByRole("region", { name: "Book an inspection", exact: true });
        const progress = page.getByRole("navigation", { name: "Booking progress", exact: true });
        const step = (heading) => bookingPanel.getByRole("heading", { name: heading, exact: true }).waitFor();
        const problem = (text) => bookingPanel.getByRole("alert").filter({ hasText: text }).waitFor();
        const goOn = (name = "Continue") => bookingPanel.getByRole("button", { name, exact: true }).click();
        const pick = async (label, name) => {
          const control = page.getByRole("combobox", { name: new RegExp(`^${label}`) });
          await control.click();
          await page.getByRole("option", { name: new RegExp(`^${name}$`, "i") }).click();
          assert.match(await control.innerText(), new RegExp(name, "i"));
        };
        const enterVehicle = async () => {
          await pick("Make", lastMakeName); await pick("Model", lastModelName); await pick("Year", "2020");
        };
        const inspectorCard = (name) => bookingPanel.getByRole("listitem").filter({ hasText: name }).getByRole("button").first();
        await page.goto(`${origin}/car-inspection`, { waitUntil: "domcontentloaded" });
        await page.getByRole("heading", { name: "Get your vehicle checked by an expert", exact: true }).waitFor();
        await step("Tell us about your vehicle");
        assert.equal(await progress.getByRole("button").count(), 5);
        await compare("marketplace", "/search-results");
        await goOn();
        await problem("Choose your vehicle’s make, model and year.");
        await enterVehicle();
        await goOn();
        await step("Where is the vehicle?");
        await goOn();
        await problem("Enter your city or use your location.");
        await page.getByRole("group", { name: "Popular cities", exact: true }).getByRole("button", { name: "Okara", exact: true }).click();
        await goOn();
        await step("Choose an inspector near you");
        await goOn("Next");
        await problem("Choose an inspector on the map or in the list.");
        const centre = inspectorCard("Vehicle inspection centre");
        await centre.waitFor();
        for (let index = 1; index <= 8; index += 1) assert.match(await centre.innerText(), new RegExp(`SELLO inspection offer ${index}`));
        await centre.click();
        assert.equal(await centre.getAttribute("aria-pressed"), "true");
        await page.screenshot({ path: join(artifacts, `${label}-live-offers.png`), fullPage: true });
        await goOn("Next");
        await step("Choose a time");
        const offers = bookingPanel.getByRole("group", { name: "Which inspection do you want?", exact: true });
        for (let index = 1; index <= 8; index += 1) {
          const offer = offers.locator("label").filter({ hasText: `SELLO inspection offer ${index}` });
          await offer.getByText(`Published inspection package ${index} with a written report.`, { exact: true }).waitFor();
          assert.match(await offer.innerText(), new RegExp(`PKR ${(index * 1000).toLocaleString("en-PK")}`));
        }
        const legacyOffer = offers.locator("label").filter({ hasText: "Legacy inspection service" });
        assert.match(await legacyOffer.innerText(), /Takes about 30 minutes/);
        assert.match(await legacyOffer.innerText(), /PKR 2,500/);
        await compare("booking", "/sign-up", bookingPanel);
        await page.evaluate(() => sessionStorage.clear());
        // Dealer request form, driven entirely through the browser. The account itself is
        // seeded because registration uploads to Cloudinary, which is not available offline.
        const country = await Category.create({ name: `QA country ${label} ${runId}`, slug: `qa-country-${label}-${runId}`, type: "location", subType: "country" });
        const state = await Category.create({ name: `QA state ${label} ${runId}`, slug: `qa-state-${label}-${runId}`, type: "location", subType: "state", parentCategory: country.id });
        const city = await Category.create({ name: `QA city ${label} ${runId}`, slug: `qa-city-${label}-${runId}`, type: "location", subType: "city", parentCategory: state.id });
        const email = `dealer-apply-${label}-${runId}@example.test`;
        // Only the external storage boundary is stubbed. Browser, registration,
        // password hashing and application endpoints use the actual local API.
        const upload = browserTest.mock.method(cloudinary.uploader, "upload_stream", (_options, callback) =>
          new Writable({ write(_chunk, _encoding, done) { done(); }, final(done) {
            callback(null, { secure_url: `${origin}/favicon.png`, public_id: `${_options?.folder}/${_options?.public_id || "image"}`, version: 1 }); done();
          } }));
        try {
          await page.goto(`${origin}/sign-up`, { waitUntil: "domcontentloaded" });
          await page.getByRole("button", { name: "Sign Up as a Dealer", exact: true }).click();
          for (const [name, value] of Object.entries({
            businessName: `Browser dealer ${label} ${runId}`, ownerFullName: `Browser applicant ${label}`,
            businessPhone: "+923001112223", whatsappNumber: "+923001112223", email, area: "Okara",
            vehicleTypes: "Cars", password, confirmPassword: password,
          })) await page.locator(`[name="${name}"]`).fill(value);
          await page.locator('[name="country"]').selectOption(country.id);
          await page.locator('[name="state"]').selectOption(state.id);
          await page.locator('[name="city"]').selectOption(city.id);
          await page.locator('#dealer-signup-avatar-upload').setInputFiles({
            name: "avatar.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==", "base64"),
          });
          await page.locator("#dealer-license-upload-signup").setInputFiles({ name: "proof.pdf", mimeType: "application/pdf", buffer: proofPdf });
          await page.getByRole("button", { name: "Next", exact: true }).click();
          await page.getByRole("button", { name: "Next", exact: true }).click();
          await page.locator('input[type="checkbox"][required]').check();
          const registered = page.waitForResponse((response) => response.url().endsWith("/auth/register") && response.request().method() === "POST");
          await page.getByRole("button", { name: "Register Now", exact: true }).click();
          assert.equal((await registered).status(), 201);
          await page.waitForURL((url) => url.pathname === "/login");
        } finally { upload.mock.restore(); }
        const applicant = await User.findOne({ email });
        assert.ok(applicant);
        assert.equal(applicant.dealerInfo.verified, false);
        // Admin reviews registration separately from business verification.
        await User.updateOne({ _id: applicant.id }, { $set: { isEmailVerified: true, "dealerInfo.verified": true } });
        await login(applicant, "/business-membership");
        await page.waitForURL((url) => url.pathname === "/dealer/dashboard" && url.searchParams.get("tab") === "membership");
        await page.getByText("No Membership", { exact: true }).waitFor({ state: "visible" });
        await page.getByLabel("Business name").fill(`Browser dealer ${label} ${runId}`);
        await page.getByRole("button", { name: "Request Business Membership", exact: true }).click();
        await page.getByText("Documents needed", { exact: true }).first().waitFor({ state: "visible" });
        const businessRecord = await BusinessMembership.findOne({ owner: applicant._id });
        assert.ok(businessRecord, "Applying in the browser must create a dealer membership record.");
        const evidence = page.locator("details").filter({
          has: page.getByText("Business verification documents", { exact: true }),
        });
        const openEvidence = async () => {
          if (!await evidence.evaluate((node) => node.open)) {
            await evidence.getByText("Business verification documents", { exact: true }).click();
          }
          await evidence.locator('input[name="proof"]').waitFor({ state: "attached" });
        };
        const submitEvidence = async () => {
          await openEvidence();
          await evidence.getByLabel("Owner or authorized representative").fill(`Representative ${label}`);
          await evidence.getByLabel("City", { exact: true }).fill("Okara");
          await evidence.getByLabel("Business address").fill("SELLO browser test address, Okara");
          await evidence.getByLabel("Business contact").fill("+923001112223");
          await evidence.locator('input[name="proof"]').setInputFiles({
            name: "registration-proof.pdf", mimeType: "application/pdf", buffer: proofPdf,
          });
          await evidence.getByRole("button", { name: "Submit evidence" }).click();
          await page.getByText("Evidence submitted. Business verification is pending Admin review.", { exact: true }).waitFor({ state: "visible" });
        };
        await submitEvidence();
        await page.getByText("Documents under review", { exact: true }).first().waitFor({ state: "visible" });
        await page.screenshot({ path: join(artifacts, `${label}-dealer-apply-pending.png`), fullPage: true });

        // Admin asks for more information; the dealer sees it and resubmits in the browser.
        assert.equal((await request(`/admin/business-membership/${businessRecord.id}/request-inspection-evidence`,
          users.admin, "POST", { reason: "Provide the updated registration proof." })).status, 200);
        await page.reload();
        await openEvidence();
        await page.getByText(/Admin requested additional evidence\. Provide the updated registration proof\./)
          .waitFor({ state: "visible" });
        await page.screenshot({ path: join(artifacts, `${label}-dealer-more-info.png`), fullPage: true });
        await submitEvidence();

        // A rejection with its reason is visible to the dealer.
        assert.equal((await request(`/admin/business-membership/${businessRecord.id}`, users.admin, "PATCH",
          { verification: "rejected", reason: "The registration proof is unreadable." })).status, 200);
        await page.reload();
        await page.getByText("Documents rejected: The registration proof is unreadable.", { exact: true }).waitFor({ state: "visible" });
        await page.screenshot({ path: join(artifacts, `${label}-dealer-rejected.png`), fullPage: true });

        // Resubmission clears the rejection and approval becomes visible.
        await submitEvidence();
        assert.equal((await request(`/admin/business-membership/${businessRecord.id}`, users.admin, "PATCH",
          { verification: "approved", reason: "Documents verified." })).status, 200);
        await page.reload();
        // Approval alone never starts a membership, so both features stay locked.
        await page.getByText("No Membership", { exact: true }).waitFor({ state: "visible" });
        for (const feature of ["Auctions", "Vehicle inspections"]) {
          await page.getByRole("listitem").filter({ hasText: `${feature} · Locked` }).waitFor();
        }
        assert.equal((await BusinessMembership.findById(businessRecord.id)).expiresAt, undefined);
        await page.screenshot({ path: join(artifacts, `${label}-dealer-approved.png`), fullPage: true });
        await page.context().clearCookies();
        await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });

        await login(users.dealerB, "/business-membership");
        await page.getByRole("heading", { name: /^Business Membership/ }).first().waitFor({ state: "visible" });
        await page.waitForURL((url) => url.pathname === "/dealer/dashboard" && url.searchParams.get("tab") === "membership");
        assert.doesNotMatch(await page.locator("main").first().innerText(), /PKR NaN/);
        await page.screenshot({ path: join(artifacts, `${label}-dealer-membership.png`) });
        await page.goto(`${origin}/dealer/dashboard?tab=inspections`, { waitUntil: "domcontentloaded" });
        await page.getByRole("heading", { name: "Your inspection bookings", exact: true }).waitFor({ state: "visible" });
        // On mobile the menu is a closed drawer, so its items are read without opening it.
        const tabs = await page.locator('nav[aria-label="Dashboard"]').locator("button").allTextContents();
        for (const [index, tab] of ["Overview", "My Listings", "Auctions", "Vehicle Inspections", "Messages", "Analytics", "Business Membership", "Profile & Settings"].entries()) {
          assert.ok(tabs[index]?.startsWith(tab), `Dashboard item ${index + 1} must be ${tab}`);
        }
        await page.screenshot({ path: join(artifacts, `${label}-dealer-inspections.png`) });
        await compare("dealer-inspections", "/dealer/dashboard");
        // Deterministic presentation states only; successful workflows below use the real API.
        let releaseBookings;
        const bookingsGate = new Promise((resolve) => { releaseBookings = resolve; });
        await page.route("**/api/inspection-marketplace/provider/bookings", async (route) => {
          await bookingsGate;
          await route.fulfill({ json: { data: [] } });
        });
        await page.reload();
        await page.getByText("Loading bookings…", { exact: true }).waitFor();
        await compare("dealer-loading", "/dealer/dashboard");
        releaseBookings();
        await page.getByText("No bookings yet. New bookings appear here and we notify you.", { exact: true }).waitFor();
        await compare("dealer-empty", "/dealer/dashboard");
        await page.unroute("**/api/inspection-marketplace/provider/bookings");
        const uiProvider = await InspectionProvider.findOne({ owner: users.dealerB.id, kind: "dealer" });
        await MarketplaceInspectionBooking.create({
          provider: uiProvider.id, customer: users.dealerA.id, service: uiProvider.services[0]._id,
          serviceName: `UI inspection ${label}`, mode: "onsite", status: "in_progress",
          idempotencyKey: `ui-report-${label}-${runId}`,
          startsAt: new Date(), endsAt: new Date(Date.now() + 3_600_000), occupiedUntil: new Date(Date.now() + 3_600_000),
          vehicle: { make: "Toyota", model: "Corolla", year: 2020, mileage: 50_000 },
        });
        await page.reload();
        const uiReport = page.locator("article").filter({ hasText: `UI inspection ${label}` });
        // Active bookings open by themselves, so the next action is visible at once.
        await uiReport.getByText("Being inspected", { exact: true }).first().waitFor();
        const finishButton = uiReport.getByRole("button", { name: "Finish and make the report", exact: true });
        await finishButton.waitFor();
        await compare("dealer-report-form", "/business-membership", uiReport.getByRole("textbox", { name: "Inspector Name", exact: true }));
        assert.match(await uiReport.innerText(), /Free booking/);
        await finishButton.click();
        assert.equal(await uiReport.getByLabel("Inspector Name", { exact: true }).evaluate((node) => node.validity.valueMissing), true);
        await uiReport.getByLabel("Inspector Name", { exact: true }).fill("Browser inspector");
        await uiReport.getByLabel("Overall Vehicle Condition / Inspection Summary", { exact: true }).fill("Inspected in browser");
        // The shared SELLO form: conditions, body panels, documents and the overall result.
        for (const field of await uiReport.locator("form select[required]").all()) {
          const values = await field.locator("option").evaluateAll((options) => options.map((option) => option.value));
          await field.selectOption(["good", "original", "yes", "ok", "none"].find((value) => values.includes(value)));
        }
        await finishButton.click();
        await uiReport.getByText("Add the Inspector Signature.", { exact: true }).waitFor();
        const pad = uiReport.getByRole("img", { name: "Inspector Signature", exact: true });
        await pad.scrollIntoViewIfNeeded();
        const area = await pad.boundingBox();
        await page.mouse.move(area.x + 20, area.y + 60); await page.mouse.down(); await page.mouse.move(area.x + 90, area.y + 30, { steps: 6 }); await page.mouse.up();
        await uiReport.getByText("Signed", { exact: true }).waitFor();
        const submitted = page.waitForResponse((response) => response.request().method() === "PUT" && /\/report$/.test(response.url()));
        await finishButton.click();
        assert.equal((await submitted).status(), 200);
        // Successful submission redirects back to the inspection tab, remounting
        // its collapsed booking row. Open the completed row as a user would.
        const completedSummary = uiReport.locator(":scope > details > summary").filter({ hasText: "Finished" });
        await completedSummary.waitFor();
        if (!await uiReport.locator(":scope > details").evaluate(node => node.open)) await completedSummary.click();
        await uiReport.getByRole("button", { name: "View inspection report", exact: true }).waitFor();
        await page.getByRole("button", { name: "Change my prices and hours", exact: true }).click();
        await page.getByRole("button", { name: "Save", exact: true }).waitFor();
        await compare("dealer-setup", "/business-membership", page.getByRole("heading", { name: "Your prices and hours", exact: true }));
        await page.context().clearCookies();
        await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
        await login(users.admin, "/admin/business-membership");
        await page.getByRole("combobox", { name: "Verification status", exact: true }).selectOption("all");
        await page.getByText(/Dealer B/i).first().waitFor({ state: "visible" });
        await page.waitForURL((url) => url.pathname === "/admin/dealers" && url.searchParams.get("tab") === "verification");
        await page.getByRole("heading", { name: "Business accounts", exact: true }).waitFor();
        await page.screenshot({ path: join(artifacts, `${label}-admin-membership.png`) });
        await page.goto(`${origin}/admin/inspection-marketplace`, { waitUntil: "domcontentloaded" });
        await page.getByRole("heading", { name: "Vehicle Inspections", exact: true }).waitFor();
        await page.getByRole("heading", { name: "Incoming bookings", exact: true }).waitFor();
        await page.screenshot({ path: join(artifacts, `${label}-admin-inbox-overview.png`), animations: "disabled" });
        const sections = page.getByRole("navigation", { name: "Inspection sections" });
        assert.equal(await sections.getByRole("button", { name: "Bookings", exact: true }).getAttribute("aria-current"), "page");
        assert.equal(await page.getByRole("heading", { name: "Inspection providers", exact: false }).count(), 0);
        const searchResponse = page.waitForResponse(response => response.url().includes("/admin/inspection-marketplace?") && response.url().includes("q=inbox-"));
        await page.getByRole("searchbox", { name: "Find a booking", exact: true }).fill(`inbox-${runId}@example.test`);
        await page.getByRole("button", { name: "Search bookings", exact: true }).click();
        assert.equal((await searchResponse).status(), 200);
        await page.getByText(`Inbox customer ${runId}`, { exact: true }).first().waitFor();
        assert.equal(await page.locator('details[class~="group/booking"]').count(), 10);
        const inboxRow = page.locator("details").filter({ hasText: `Inbox customer ${runId}` }).first();
        await inboxRow.locator("summary").first().click();
        await inboxRow.getByText(`Inbox service ${runId}`, { exact: true }).waitFor();
        await page.screenshot({ path: join(artifacts, `${label}-admin-inbox.png`), fullPage: true });
        await inboxRow.locator("summary").first().click();
        await page.getByRole("button", { name: "Next bookings", exact: true }).click();
        await page.getByText("Page 2 of 3 · 27 bookings", { exact: true }).waitFor();
        await page.getByRole("button", { name: "Clear filters", exact: true }).click();
        await sections.getByRole("button", { name: "Providers", exact: true }).click();
        await page.getByRole("heading", { name: /Inspection providers/ }).waitFor();
        assert.ok(await page.getByRole("button", { name: /^View details for / }).count() <= 8);
        await page.getByRole("button", { name: "Next providers", exact: true }).click();
        await page.getByRole("button", { name: "Previous providers", exact: true }).click();
        await page.getByRole("button", { name: /^View details for / }).first().click();
        await page.getByRole("complementary", { name: "Provider details" }).waitFor();
        await page.screenshot({ path: join(artifacts, `${label}-admin-compact-providers.png`), fullPage: true });
        await page.getByRole("button", { name: "View bookings", exact: true }).click();
        await page.getByRole("heading", { name: "Incoming bookings", exact: true }).waitFor();
        await page.getByRole("button", { name: "Clear filters", exact: true }).click();
        await sections.getByRole("button", { name: "Office desk", exact: true }).click();
        await page.getByRole("heading", { name: "SELLO office inspections", exact: true }).waitFor();
        await page.getByRole("combobox", { name: "Office booking status", exact: true }).selectOption("confirmed");
        await page.locator("article details summary").first().click();
        await page.getByRole("button", { name: "Start inspection", exact: true }).first().waitFor();
        await sections.getByRole("button", { name: "Withdrawals", exact: true }).click();
        await page.waitForURL(url => url.pathname === "/admin/payments" && url.searchParams.get("tab") === "provider-withdrawals");
        await page.getByRole("heading", { name: "Provider withdrawals", exact: true }).waitFor();
        // Withdrawals now live in the canonical Payments screen. Return through
        // the real inspection route before exercising its operational controls.
        await page.goto(`${origin}/admin/inspection-marketplace`, { waitUntil: "domcontentloaded" });
        await page.getByRole("heading", { name: "Incoming bookings", exact: true }).waitFor();
        await compare("admin-marketplace", "/admin/business-membership");
        await page.getByRole("button", { name: "Add provider", exact: true }).click();
        await page.getByRole("button", { name: "Save provider", exact: true }).waitFor();
        await compare("admin-provider-form", "/admin/business-membership", page.getByRole("heading", { name: "Add inspection provider", exact: true }));
        await page.context().clearCookies();
        await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
        await login(users.customer, "/car-inspection");
        await page.getByText("Report ready", { exact: true }).waitFor({ state: "visible" });
        // Each step refuses to continue until it is complete.
        await goOn();
        await problem("Choose your vehicle’s make, model and year.");
        await enterVehicle();
        const vehicleSelect = page.getByRole("combobox", { name: "Use a vehicle you added before", exact: true });
        const savedVehicle = await vehicleSelect.locator('option[value^="saved:"]').first().getAttribute("value");
        await vehicleSelect.selectOption(savedVehicle);
        await goOn();
        await step("Where is the vehicle?");
        await page.getByRole("combobox", { name: "City", exact: true }).fill("Okara");
        await goOn();
        await step("Choose an inspector near you");
        const office = inspectorCard(`SELLO office ${runId}`), otherInspector = inspectorCard("Vehicle inspection centre");
        await office.click();
        await goOn("Next");
        await step("Choose a time");
        await bookingPanel.getByText("Free times (Pakistan time)", { exact: true }).waitFor();
        await goOn();
        await problem("Choose a time to continue.");
        const times = bookingPanel.locator('input[name="time"]'), notes = bookingPanel.getByRole("textbox", { name: "Anything the inspector should know? (optional)", exact: true });
        await times.first().check();
        const selectedTime = await bookingPanel.locator('input[name="time"]:checked').locator("..").innerText();
        await notes.fill("Keep this note when going back.");
        await goOn("Back");
        await step("Choose an inspector near you");
        assert.equal(await office.getAttribute("aria-pressed"), "true");
        await goOn("Next");
        assert.equal(await bookingPanel.locator('input[name="time"]:checked').locator("..").innerText(), selectedTime);
        assert.equal(await notes.inputValue(), "Keep this note when going back.");
        await bookingPanel.getByRole("button", { name: "Change vehicle", exact: true }).click();
        await step("Tell us about your vehicle");
        assert.equal(await vehicleSelect.inputValue(), savedVehicle);
        await goOn(); await goOn(); await goOn("Next");
        await goOn();
        await step("Check your booking and pay");
        await page.getByLabel("Your name", { exact: true }).fill("Browser customer");
        await page.getByLabel("Phone number", { exact: true }).fill("+923001112223");
        // Another inspector has other free times and prices, so the time must be chosen again.
        await goOn("Back");
        await bookingPanel.getByRole("button", { name: "Change inspector", exact: true }).click();
        await otherInspector.click();
        await goOn("Next");
        await bookingPanel.getByText("Free times (Pakistan time)", { exact: true }).waitFor();
        assert.equal(await bookingPanel.locator('input[name="time"]:checked').count(), 0, "Changing inspector clears the chosen time");
        assert.equal(await notes.inputValue(), "Keep this note when going back.");
        await bookingPanel.getByRole("button", { name: "Change inspector", exact: true }).click();
        await office.click();
        await goOn("Next");
        await times.first().check();
        await bookingPanel.locator('input[name="mode"]').first().check();
        await goOn();
        await step("Check your booking and pay");
        assert.equal(await page.getByLabel("Your name", { exact: true }).inputValue(), "Browser customer");
        await bookingPanel.getByText("You pay", { exact: true }).waitFor();
        await bookingPanel.getByText("No other charges. Next, choose card, JazzCash, Easypaisa or bank transfer.", { exact: true }).waitFor();
        await compare("customer-booking", "/sign-up", bookingPanel);
        // Only the hosted Safepay page is replaced. The booking, its order, the signed
        // callback and the confirmation all use the real API and database.
        let paidBookingId;
        await context.route("https://sandbox.api.getsafepay.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<h1>Safepay page replaced for this test</h1>" }));
        await page.route("**/api/inspection-marketplace/bookings/*/checkout", (route) => {
          paidBookingId = new URL(route.request().url()).pathname.split("/").at(-2);
          return route.fulfill({ json: { success: true, data: { url: `https://sandbox.api.getsafepay.com/checkout/${paidBookingId}` } } });
        });
        const reserved = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/inspection-marketplace/bookings"));
        await bookingPanel.getByRole("button", { name: "Continue to payment", exact: true }).click();
        assert.equal((await reserved).status(), 201);
        // All four methods are shown. Only card payment is open in this test, because no account was entered.
        const choice = page.getByRole("group", { name: "Choose how to pay" });
        await choice.waitFor();
        assert.equal(await choice.getByRole("radio").count(), 4);
        await choice.getByRole("radio", { name: /Safepay/ }).check();
        await page.getByRole("button", { name: "Pay PKR 3,000 by card", exact: true }).click();
        await page.waitForURL((url) => url.hostname === "sandbox.api.getsafepay.com");
        const heldBooking = await MarketplaceInspectionBooking.findById(paidBookingId);
        assert.equal(heldBooking.status, "held", "An unpaid booking only holds the time.");
        const bookingOrder = await PaymentOrder.findById(heldBooking.order);
        assert.equal(bookingOrder.amountPaisas, 300_000);
        const bookingTracker = `track_browser_${label}_${runId}`;
        await PaymentOrder.updateOne({ _id: bookingOrder.id }, { $set: { status: "awaiting_payment", safepayEnvironment: "sandbox", safepayTracker: bookingTracker } });
        const callback = JSON.stringify({ type: "payment.succeeded", token: `evt_${bookingTracker}`,
          data: { tracker: bookingTracker, state: "TRACKER_ENDED", amount: bookingOrder.amountPaisas, currency: "PKR" } });
        const deliver = async () => (await fetch(`${api}/billing/webhook/safepay`, { method: "POST", body: callback,
          headers: { "Content-Type": "application/json", "X-SFPY-SIGNATURE": createHmac("sha512", secret).update(callback).digest("hex") } })).status;
        // SELLO asks Safepay before it trusts a callback, so a signed callback alone is not enough.
        const tracker = { token: bookingTracker, environment: "sandbox", mode: "payment", state: "TRACKER_STARTED",
          purchase_totals: { quote_amount: { amount: bookingOrder.amountPaisas, currency: "PKR" } } };
        trackers.set(bookingTracker, tracker);
        assert.equal(await deliver(), 409);
        assert.equal((await MarketplaceInspectionBooking.findById(paidBookingId)).status, "held");
        tracker.state = "TRACKER_ENDED";
        // Safepay may send the same callback twice.
        assert.deepEqual([await deliver(), await deliver()], [204, 204]);
        assert.equal((await MarketplaceInspectionBooking.findById(paidBookingId)).status, "confirmed");
        assert.equal(await MarketplaceInspectionBooking.countDocuments({ order: bookingOrder.id }), 1);
        await page.goto(`${origin}/car-inspection?checkout=returned&orderId=${bookingOrder.id}`, { waitUntil: "domcontentloaded" });
        await page.getByRole("heading", { name: "Booking Confirmed!", exact: true }).waitFor();
        await compare("booking-confirmation", "/business-membership", page.getByRole("heading", { name: "Booking Confirmed!", exact: true }));
        await page.getByRole("button", { name: "View inspection report", exact: true }).click();
        await page.getByText("Satisfactory", { exact: true }).waitFor({ state: "visible" });
        await compare("customer-report", "/business-membership", page.locator("header").filter({ hasText: "Vehicle inspection report" }));
        const [download] = await Promise.all([
          page.waitForEvent("download"),
          page.getByRole("button", { name: "Download PDF", exact: true }).click(),
        ]);
        assert.match(download.suggestedFilename(), /^SELLO-inspection-.*\.pdf$/);
        await download.saveAs(join(artifacts, `${label}-inspection.pdf`));
        await page.getByText(/Anyone with this link can view the vehicle details/).waitFor({ state: "visible" });
        assert.equal(await page.getByRole("checkbox", { name: "Include registration number and VIN" }).isChecked(), false);
        await page.screenshot({ path: join(artifacts, `${label}-share-notice.png`), fullPage: true });
        await page.getByRole("button", { name: "Share by WhatsApp, email or link", exact: true }).click();
        const shareInput = page.getByLabel("Inspection report share link");
        await shareInput.waitFor({ state: "visible" });
        const shareUrl = await shareInput.inputValue();
        assert.match(shareUrl, /\/inspection-report\/[A-Za-z0-9_-]{32,64}$/);
        await page.context().clearCookies();
        await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
        assert.equal((await page.goto(shareUrl, { waitUntil: "domcontentloaded" })).status(), 200);
        await page.getByText("Satisfactory", { exact: true }).waitFor({ state: "visible" });
        await page.screenshot({ path: join(artifacts, `${label}-shared-report.png`), fullPage: true });
        await compare("shared-report", "/privacy-policy");
        let releaseLoading;
        const loadingGate = new Promise((resolve) => { releaseLoading = resolve; });
        await page.route("**/api/inspection-marketplace/inspection-share/**", async (route) => {
          await loadingGate;
          await route.continue();
        });
        expectedHttpError = true;
        await page.goto(`${origin}/inspection-report/${"0".repeat(48)}`, { waitUntil: "domcontentloaded" });
        await page.getByText("Loading inspection report…", { exact: true }).waitFor();
        await compare("shared-loading", "/privacy-policy");
        releaseLoading();
        await page.getByRole("heading", { name: "This inspection report link is unavailable" }).waitFor();
        await compare("shared-error", "/privacy-policy");
        await page.unroute("**/api/inspection-marketplace/inspection-share/**");
        expectedHttpError = false;
      } finally {
        await page.screenshot({ path: join(artifacts, `${label}-last-state.png`) }).catch(() => {});
        await writeFile(join(artifacts, `${label}-last-state.json`), JSON.stringify({
          path: new URL(page.url()).pathname,
          headings: await page.locator("h1, h2").allTextContents().catch(() => []),
          diagnostics: consoleErrors,
        }, null, 2));
        await context.close();
      }
    }
    // The public pages, their hidden search data and every API answer they load stay free of private account data.
    for (const [label, viewport] of Object.entries({ desktop: { width: 1366, height: 900 }, mobile: { width: 390, height: 844 } })) {
      const context = await browser.newContext({ viewport }), page = await context.newPage(), answers = [];
      page.on("response", (response) => { if (response.url().includes("/api/")) answers.push(response.text().then((text) => [response.url(), text], () => null)); });
      try {
        const { secret, blog, car, dealer } = privacy;
        for (const [name, path, shown] of [
          ["blog", `/blog/${blog.slug}`, "SELLO Editorial Team"], ["blog-list", "/blog/all", "SELLO Editorial Team"],
          ["vehicle", `/cars/${car.id}`, dealer.dealerInfo.businessName], ["home", "/", null],
        ]) {
          await page.goto(`${origin}${path}`, { waitUntil: "domcontentloaded" });
          if (shown) await page.getByText(shown).first().waitFor();
          await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
          assert.equal((await page.content()).includes(secret), false, `${label} ${name} page shows private data`);
          await page.screenshot({ path: join(artifacts, `privacy-${name}-${label}.png`), fullPage: true });
        }
        for (const answer of (await Promise.all(answers)).filter(Boolean)) assert.equal(answer[1].includes(secret), false, `${answer[0]} exposes private data`);
      } finally { await context.close(); }
    }
    browserTest.diagnostic(`Playwright screenshots: ${artifacts}`);
    await writeFile(join(artifacts, "browser-errors.json"), JSON.stringify(consoleErrors, null, 2));
    browserTest.diagnostic(`Browser page errors and failed requests: ${consoleErrors.length}`);
    assert.deepEqual(consoleErrors.filter((error) => !error.expected), [], "No unexpected browser errors or failed requests");
  });
});
