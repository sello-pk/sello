import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import bcrypt from "bcrypt";
import dotenv from "dotenv";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { chromium } from "playwright";
import User from "../models/userModel.js";
import AuditLog from "../models/auditLogModel.js";
import { BusinessMembership, BusinessMembershipPlan } from "../models/businessMembershipModel.js";
import { InspectionProvider, MarketplaceInspectionBooking } from "../models/inspectionMarketplaceModel.js";
import PaymentOrder from "../models/paymentOrderModel.js";
import { expireBusinessMemberships, reconcilePaidBusinessMemberships } from "../services/businessMembership.js";
import { hasActiveBusinessMembership } from "../services/businessMembershipRules.js";
import { listInspectionSlots } from "../services/inspectionAvailability.js";

const day = 86_400_000;

const testEnv = dotenv.config({
  path: fileURLToPath(new URL("../.env.test", import.meta.url)), processEnv: {}, quiet: true,
}).parsed ?? {};
const uri = process.env.SELLO_TEST_URI ?? process.env.ATLAS_TEST_URI ??
  testEnv.SELLO_TEST_URI ?? testEnv.ATLAS_TEST_URI;

test("sello_test MongoDB membership and API integration", { timeout: 300_000 }, async (t) => {
  assert.ok(uri, "Set SELLO_TEST_URI or ATLAS_TEST_URI for the dedicated sello_test replica set.");
  const database = /^mongodb(?:\+srv)?:\/\/[^/?#]+\/([^/?#]+)(?:\?[^#]*)?$/.exec(uri)?.[1];
  assert.equal(database, "sello_test", "Refusing to connect: the test URI must explicitly name sello_test.");
  const client = new mongoose.mongo.MongoClient(uri, { serverSelectionTimeoutMS: 5_000 });
  t.after(() => client.close());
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
  Object.assign(process.env, {
    NODE_ENV: "development",
    JWT_SECRET: randomBytes(32).toString("hex"),
    SAFEPAY_SANDBOX_ENABLED: "true",
    SAFEPAY_SANDBOX_PUBLIC_KEY: "integration-test",
    SAFEPAY_SANDBOX_SECRET_KEY: "integration-test",
    SAFEPAY_SANDBOX_INTENT: "CYBERSOURCE",
    SAFEPAY_SANDBOX_RETURN_URL: "http://localhost:5173/profile",
    SAFEPAY_SANDBOX_WEBHOOK_SECRET: secret,
    FREE_MEMBERSHIP_EMAIL: `free-${runId}@example.test`,
  });
  assert.equal(mongoose.connection.name, "sello_test");
  const { app } = await import("../app.js");
  const http = app.listen(0, "127.0.0.1");
  t.after(() => new Promise((resolve) => http.close(resolve)));
  await once(http, "listening");
  const api = `http://127.0.0.1:${http.address().port}/api`;

  const password = randomBytes(16).toString("hex");
  const passwordHash = await bcrypt.hash(password, 12);
  const users = {};
  for (const [name, role] of Object.entries({
    admin: "admin", dealerA: "dealer", dealerB: "dealer", free: "dealer", customer: "individual", inspector: "individual",
  })) {
    users[name] = await User.create({ name, role, email: `${name.toLowerCase()}-${runId}@example.test`, password: passwordHash,
      status: "active", isEmailVerified: true });
  }
  const provider = await InspectionProvider.create({ owner: users.inspector.id, kind: "garage", status: "approved",
    name: "Integration inspection provider", city: "Okara", address: "Integration fixture, Okara" });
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

  await t.test("K: an Admin can only grant a free term to the authorized email", async () => {
    const plan = await BusinessMembershipPlan.create({
      name: `Integration plan ${runId}`, period: "monthly", pricePaisas: 100_000, durationDays: 30, active: true,
    });
    const free = await BusinessMembership.create({
      owner: users.free.id, kind: "dealer", name: "Authorized dealer", verification: "approved",
    });
    const regular = await BusinessMembership.findOne({ owner: users.dealerB.id });
    await BusinessMembership.updateOne({ _id: regular.id }, { $set: { verification: "approved" } });
    const grant = (record, user) => request(`/admin/business-membership/${record.id}/complimentary-grant`, user,
      "POST", { planId: plan.id, reason: "Integration test" });
    assert.equal((await grant(free, users.free)).status, 403);
    assert.equal((await grant(regular, users.admin)).status, 403);
    assert.equal((await grant(free, users.admin)).status, 201);
    assert.ok(await AuditLog.exists({ "details.operation": "complimentary_membership_granted", "details.business": free.id }));
    assert.equal(hasActiveBusinessMembership(await BusinessMembership.findById(free.id)), true);
    assert.equal(hasActiveBusinessMembership(await BusinessMembership.findById(regular.id)), false);
  });

  await t.test("H: Admin plan edits change the public price and duration without changing an active term", async () => {
    const plan = await BusinessMembershipPlan.findOne({ name: `Integration plan ${runId}` });
    const before = await BusinessMembership.findOne({ owner: users.free.id });
    assert.equal((await request("/admin/business-membership/plans", users.admin, "POST",
      { id: plan.id, pricePaisas: 120_000, durationDays: 45 })).status, 200);
    const response = await request("/business-membership/plans");
    assert.equal(response.status, 200);
    const { data } = await response.json();
    assert.equal(data.find((item) => item._id === plan.id).pricePaisas, 120_000);
    assert.equal(data.find((item) => item._id === plan.id).durationDays, 45);
    const after = await BusinessMembership.findById(before.id);
    assert.equal(+after.expiresAt, +before.expiresAt);
    assert.equal(after.planSnapshot.durationDays, before.planSnapshot.durationDays);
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

  await t.test("Q: paid membership plus approved verification makes BOTH auctions and inspections eligible automatically", async () => {
    const eligibilityOf = async (user) => {
      const response = await request("/users/auction-access/status", user);
      assert.equal(response.status, 200);
      return (await response.json()).data.dealerFeatureEligibility;
    };
    const record = await BusinessMembership.findOne({ owner: users.dealerB.id });
    assert.ok(record);
    assert.equal(record.requiresActivationApproval, true);
    const dealerProvider = await InspectionProvider.create({
      owner: users.dealerB.id, kind: "dealer", status: "approved", name: `Dealer B inspections ${runId}`,
      city: "Okara", address: "Integration fixture, Okara",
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
    assert.match(before.reasons.join(" "), /verification|activation/i);
    assert.equal(await listed(), false);
    assert.equal((await bidGate()).status, 403);

    const plan = await BusinessMembershipPlan.findOne({ name: `Integration plan ${runId}` });
    const purchase = await PaymentOrder.create({
      buyer: users.dealerB.id, type: "business_membership", target: record.id, product: plan.id,
      amountPaisas: plan.pricePaisas, currency: "PKR", productSnapshot: { durationDays: plan.durationDays, graceDays: 0 },
      idempotencyKey: `q-purchase-${runId}`, status: "paid", safepayEnvironment: "sandbox",
      safepayTracker: `track_${runId}_q_purchase`,
    });
    assert.equal((await request(`/admin/business-membership/${record.id}`, users.admin, "PATCH",
      { approveActivation: true, reason: "Activation after verified payment" })).status, 200);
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

  await t.test("N: free Okara office inspection and paid provider inspection complete through the real status flow", async () => {
    const inspectionCustomer = await User.create({
      name: "Inspection customer", role: "individual", email: `inspection-customer-${runId}@example.test`,
      password: passwordHash, status: "active", isEmailVerified: true,
    });
    const hours = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: 540, closes: 1020 }));
    const office = await InspectionProvider.create({
      kind: "okara_office", status: "approved", name: `SELLO Okara office ${runId}`, city: "Okara",
      address: "SELLO integration office, Okara", capacity: 2, slotMinutes: 30, bufferMinutes: 0,
      hours, services: [{ name: "Okara office inspection", pricePaisas: 0, durationMinutes: 45, modes: ["onsite"], active: true }],
    });
    const book = (provider, service, key) => {
      const slot = listInspectionSlots(provider, service, [], new Date())[0];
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

    const free = await book(office, office.services[0], `free_${runId}`);
    assert.equal(free.status, 201);
    const freeBooking = (await free.json()).data;
    assert.equal(freeBooking.totalPaisas, 0);
    assert.equal(freeBooking.paymentStatus, undefined);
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
    assert.equal(paid.status, 201);
    const paidBooking = (await paid.json()).data;
    assert.equal(paidBooking.totalPaisas, 500_000);
    const order = await PaymentOrder.findById(paidBooking.order);
    assert.equal(order.status, "draft");
    const tracker = `track_${runId}_paid`;
    await PaymentOrder.updateOne({ _id: order.id }, { $set: { status: "paid", safepayEnvironment: "sandbox", safepayTracker: tracker } });
    const payload = JSON.stringify({ type: "payment.succeeded", token: `evt_paid_${runId}`,
      data: { tracker, state: "TRACKER_ENDED", amount: order.amountPaisas, currency: order.currency } });
    const delivered = await fetch(`${api}/billing/webhook/safepay`, { method: "POST", body: payload,
      headers: { "Content-Type": "application/json", "X-SFPY-SIGNATURE": createHmac("sha512", secret).update(payload).digest("hex") } });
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
    assert.equal((await request(`/inspection-marketplace/bookings/${booking.id}/share`, users.dealerB, "DELETE")).status, 404);
    assert.equal((await request(`/inspection-marketplace/bookings/${booking.id}/share`, owner, "DELETE")).status, 200);
    assert.equal((await fetchShared(token)).status, 404);
    const rotated = await create(owner);
    assert.equal(rotated.status, 201);
    const next = (await rotated.json()).data;
    assert.notEqual(next.token, token);
    await MarketplaceInspectionBooking.updateOne({ _id: booking.id }, { $set: { "reportShare.expiresAt": new Date(Date.now() - 1000) } });
    assert.equal((await fetchShared(next.token)).status, 404);
  });

  await t.test("Playwright desktop and mobile: public policies and authenticated membership pages", async (browserTest) => {
    const { createServer } = await import("../../client/node_modules/vite/dist/node/index.js");
    const root = fileURLToPath(new URL("../../client/", import.meta.url));
    const vite = await createServer({
      root,
      define: { "import.meta.env.VITE_API_URL": JSON.stringify("/api") },
      server: {
        host: "127.0.0.1", port: 5199, strictPort: false,
        proxy: { "^/(?:api(?:/|$)|socket\\.io(?:/|$))": { target: new URL(api).origin } },
      },
    });
    browserTest.after(() => vite.close());
    await vite.listen();
    const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
    // Warm the first page outside the browser so a cold Vite transform cannot
    // consume the Playwright navigation timeout on slower machines.
    assert.equal((await fetch(`${origin}/refund-policy`)).status, 200);
    const browser = await chromium.launch({ channel: "chrome" });
    browserTest.after(() => browser.close());
    const artifacts = await mkdtemp(join(tmpdir(), "sello-playwright-"));
    for (const [label, viewport] of Object.entries({ desktop: { width: 1366, height: 900 }, mobile: { width: 390, height: 844 } })) {
      const page = await browser.newPage({ viewport });
      page.setDefaultTimeout(60_000);
      page.setDefaultNavigationTimeout(60_000);
      try {
        for (const path of ["refund-policy", "service-policy", "privacy-policy", "terms-conditions"]) {
          assert.equal((await page.goto(`${origin}/${path}`)).status(), 200);
          await page.locator('footer a[href="/refund-policy"]').waitFor({ state: "visible" });
          assert.match(await page.locator("footer").innerText(), /Okara, Pakistan/);
          assert.equal(await page.locator('footer a[href="tel:+923122221474"]').count(), 1);
        }
        const login = async (user, next) => {
          await page.goto(`${origin}/login`);
          await page.getByPlaceholder("Enter your email").fill(user.email);
          await page.getByPlaceholder("Enter your password").fill(password);
          const response = page.waitForResponse((result) => result.request().method() === "POST" && /\/login$/.test(result.url()));
          await page.getByRole("button", { name: "Sign In", exact: true }).click();
          assert.equal((await response).status(), 200);
          await page.waitForURL((url) => url.pathname !== "/login");
          await page.goto(`${origin}${next}`);
        };
        await login(users.dealerB, "/business-membership");
        await page.getByText(/Business Membership/i).first().waitFor({ state: "visible" });
        assert.equal(new URL(page.url()).pathname, "/business-membership");
        await page.screenshot({ path: join(artifacts, `${label}-dealer-membership.png`) });
        await page.goto(`${origin}/dealer/dashboard?tab=inspections`);
        await page.getByRole("heading", { name: "Inspection bookings", exact: true }).waitFor({ state: "visible" });
        assert.ok(await page.getByText("Vehicle Inspections", { exact: true }).count() >= 1);
        assert.ok(await page.getByText("Auctions", { exact: true }).count() >= 1);
        await page.screenshot({ path: join(artifacts, `${label}-dealer-inspections.png`) });
        await page.context().clearCookies();
        await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
        await login(users.admin, "/admin/business-membership");
        await page.getByText(/Dealer B/i).first().waitFor({ state: "visible" });
        await page.getByText(/Auctions (available|unavailable)/).first().waitFor({ state: "attached" });
        await page.screenshot({ path: join(artifacts, `${label}-admin-membership.png`) });
        await page.context().clearCookies();
        await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
        await login(users.customer, "/car-inspection");
        await page.getByText("Report ready", { exact: true }).waitFor({ state: "visible" });
        await page.getByRole("button", { name: "View inspection report", exact: true }).click();
        await page.getByText("Satisfactory", { exact: true }).waitFor({ state: "visible" });
        const [download] = await Promise.all([
          page.waitForEvent("download"),
          page.getByRole("button", { name: "Download PDF", exact: true }).click(),
        ]);
        assert.match(download.suggestedFilename(), /^SELLO-inspection-.*\.pdf$/);
        await download.saveAs(join(artifacts, `${label}-inspection.pdf`));
        await page.getByRole("button", { name: "Create share link", exact: true }).click();
        const shareInput = page.getByLabel("Inspection report share link");
        await shareInput.waitFor({ state: "visible" });
        const shareUrl = await shareInput.inputValue();
        assert.match(shareUrl, /\/inspection-report\/[A-Za-z0-9_-]{32,64}$/);
        await page.context().clearCookies();
        await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
        assert.equal((await page.goto(shareUrl)).status(), 200);
        await page.getByText("Satisfactory", { exact: true }).waitFor({ state: "visible" });
        await page.screenshot({ path: join(artifacts, `${label}-shared-report.png`), fullPage: true });
      } finally {
        await page.close();
      }
    }
    browserTest.diagnostic(`Playwright screenshots: ${artifacts}`);
  });
});
