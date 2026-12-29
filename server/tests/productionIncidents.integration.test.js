import test from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer as createHttpServer } from "node:http";
import { mkdir, readFile, writeFile, readdir, appendFile, rm } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";

test("Admin consolidation retains old-screen permissions and denies every ordinary role", async () => {
  const policyUrl = new URL("../../client/src/constants/rbacPolicy.js", import.meta.url);
  const code = (await readFile(new URL("../../client/src/utils/roleAccess.js", import.meta.url), "utf8"))
    .replace('"../constants/rbacPolicy.js"', JSON.stringify(policyUrl.href));
  const { canAccessMenu } = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
  // An Admin account without a role has no rights any more. Only the Owner role opens everything.
  for (const [user, open] of [[{ role: "admin" }, false], [{ role: "admin", adminRole: "Owner" }, true]]) {
    for (const path of ["/admin/business-membership", "/admin/auction-membership", "/admin/dealers", "/admin/settings", "/admin/payments"])
      assert.equal(canAccessMenu(user, path), open, `${user.adminRole || "Admin without a role"}: ${path}`);
  }
  // Payment staff keep the payment screens. Dealer Management needs its own permission, as the server also requires.
  const finance = { role: "admin", adminRole: "Finance Manager", permissions: { managePayments: true } };
  for (const path of ["/admin/business-membership", "/admin/settings", "/admin/payments"]) assert.equal(canAccessMenu(finance, path), true, path);
  assert.equal(canAccessMenu(finance, "/admin/dealers"), false);
  assert.equal(canAccessMenu({ ...finance, permissions: { managePayments: true, viewDealers: true } }, "/admin/dealers"), true);
  for (const role of ["dealer", "individual", "inspector", "garage", "customer"]) {
    for (const path of ["/admin/dealers", "/admin/settings", "/admin/payments"])
      assert.equal(canAccessMenu({ role, permissions: { managePayments: true } }, path), false);
  }
});

async function ceoHandoff({ t, db, browser, origin, output, prefix, insert, admin, password, hash, token, results, controlledPaidTrackers, plansOnSale }) {
  const snapshots = new Map(), completed = [];
  for (const name of (await db.listCollections().toArray()).map(row => row.name)) {
    const rows = await db.collection(name).find({ _localSeedSource: { $exists: true } }).sort({ _id: 1 }).toArray();
    if (rows.length) snapshots.set(name, createHash("sha256").update(JSON.stringify(rows)).digest("hex"));
  }
  // The walkthrough brings its own catalogue rows, so it does not depend on what the local database holds.
  const category = (name, type, subType, parent) => insert("categories", { name, slug: `${prefix}-${subType}`, type, subType, isActive: true, status: "active",
    ...(type === "car" && { vehicleType: "Car" }), ...(parent && { parentCategory: parent._id }), createdAt: new Date(), updatedAt: new Date() });
  const country = await category(`QA country ${prefix}`, "location", "country"), state = await category(`QA state ${prefix}`, "location", "state", country);
  const places = { country, state, city: await category(`QA city ${prefix}`, "location", "city", state) };
  const make = await category(`QA make ${prefix}`, "car", "make"), model = await category(`QA model ${prefix}`, "car", "model", make);
  if (!await db.collection("categories").findOne({ type: "car", subType: "year", name: "2020", isActive: true })) await category("2020", "car", "year");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==", "base64");
  const pdf = Buffer.from("%PDF-1.4 local controlled business document");
  const prepareContext = async width => {
    const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 768 }, ...(process.env.SELLO_INCIDENT_VIDEO === "true" && { recordVideo: { dir: output } }) });
    await context.tracing.start({ screenshots: true, snapshots: true });
    await context.route(/^https:\/\/res\.cloudinary\.com\/ceo-local\//, route => route.fulfill({ status: 200,
      contentType: route.request().url().endsWith(".png") ? "image/png" : "application/pdf", body: route.request().url().endsWith(".png") ? png : pdf }));
    await context.route(/^https:\/\/sandbox\.api\.getsafepay\.com\/ceo-controlled/, route => route.fulfill({ status: 200, contentType: "text/html", body: "<h1>Controlled sandbox payment boundary</h1><p>No real gateway request or money transfer.</p>" }));
    return context;
  };
  const consent = async page => { const button = page.getByRole("button", { name: "Got it", exact: true }); if (await button.isVisible()) await button.click(); };
  const login = async (page, account, path) => {
    await page.goto(`${origin}/login`); await page.getByPlaceholder("Enter your email", { exact: true }).fill(account.email);
    await page.getByPlaceholder("Enter your password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign In", exact: true }).click();
    await page.waitForURL(url => url.pathname !== "/login"); await page.goto(origin + path); await consent(page);
  };
  const decide = async (card, choice, reason) => {
    await card.getByRole("radio", { name: new RegExp(`^${choice}`) }).check();
    await card.getByLabel("Reason (required)", { exact: true }).fill(reason);
    await card.getByRole("button", { name: choice, exact: true }).click();
  };
  const crossFetch = async (path, user) => {
    const response = await fetch(`${origin}/api${path}`, { headers: user ? { Authorization: `Bearer ${token(user)}` } : {} });
    return { status: response.status, body: await response.json() };
  };
  for (const width of (process.env.SELLO_CEO_WIDTHS ? process.env.SELLO_CEO_WIDTHS.split(",").map(Number) : [1366, 390])) for (const kind of ["dealer", "garage"]) {
    const name = `CEO ${kind} ${width} ${prefix}`, email = `${prefix}.${kind}.${width}@example.test`;
    await t.test(`CEO ${kind} complete connected workflow at ${width}px`, async () => {
      const context = await prepareContext(width), adminContext = await prepareContext(width), customerContext = await prepareContext(width);
      const page = await context.newPage(), adminPage = await adminContext.newPage(), customerPage = await customerContext.newPage();
      for (const current of [page, adminPage, customerPage]) { current.setDefaultTimeout(20000); current.setDefaultNavigationTimeout(60000); }
      const row = { name: `CEO-${kind}`, width, status: "FAIL", crossChecks: [], screenshots: [] }; results.push(row);
      const caption = async (target, text) => target.evaluate(text => {
        let label = document.getElementById("ceo-qa-caption");
        if (!label) { label = document.createElement("div"); label.id = "ceo-qa-caption"; label.style.cssText = "position:fixed;bottom:6px;left:6px;right:6px;z-index:2147483647;background:#050B20;color:white;padding:8px;font:13px system-ui;pointer-events:none"; document.body.append(label); }
        label.textContent = `LOCAL QA — ${text}`;
      }, text);
      const shot = async (target, label) => { const path = `${output}/${kind}-${width}-${label}.png`; await target.screenshot({ path, fullPage: true }); row.screenshots.push(path); };
      const check = (label, actual, expected) => { row.crossChecks.push({ label, actual, expected, result: JSON.stringify(actual) === JSON.stringify(expected) ? "PASS" : "MISMATCH" }); assert.deepEqual(actual, expected, label); };
      try {
        // SELLO sells one plan. Local plans already on sale are closed for this walkthrough and put back afterwards.
        const plans = db.collection("businessmembershipplans"), onSale = (await plans.find({ active: true }).toArray()).map(plan => plan._id);
        plansOnSale.push(...onSale);
        await plans.updateMany({ active: true }, { $set: { active: false } });
        await login(adminPage, admin, "/admin/settings?tab=memberships");
        await caption(adminPage, "Create the membership plan through the existing Settings catalogue");
        await adminPage.getByRole("button", { name: "Set up the plan", exact: true }).click();
        await adminPage.getByLabel("Name", { exact: true }).fill(name);
        await adminPage.getByLabel("Price (PKR)", { exact: true }).fill("7000");
        await adminPage.getByLabel("Length (days)", { exact: true }).fill("30");
        await adminPage.getByLabel("On sale", { exact: true }).check();
        await adminPage.getByRole("button", { name: "Save plan", exact: true }).click();
        await adminPage.getByText("Plan saved.", { exact: true }).waitFor();
        const plan = await db.collection("businessmembershipplans").findOne({ name }); assert.ok(plan);
        await page.goto(`${origin}/sign-up`); await caption(page, `${kind} registration through the real form; upload storage is controlled`);
        if (kind === "dealer") {
          await page.getByRole("button", { name: "Sign Up as a Dealer", exact: true }).click();
          for (const [key, value] of Object.entries({ businessName: name, ownerFullName: name, businessPhone: "+923000000000", whatsappNumber: "+923000000000", email, area: "Kasur", vehicleTypes: "Cars", password, confirmPassword: password })) await page.locator(`[name="${key}"]`).fill(value);
          const { country, state, city } = places;
          for (const [key, id] of Object.entries({ country: country._id, state: state._id, city: city._id })) {
            await page.locator(`[name="${key}"] option[value="${id}"]`).waitFor({ state: "attached" }); await page.locator(`[name="${key}"]`).selectOption(String(id));
          }
          await page.locator("#dealer-signup-avatar-upload").setInputFiles({ name: "avatar.png", mimeType: "image/png", buffer: png });
          await page.locator("#dealer-license-upload-signup").setInputFiles({ name: "proof.pdf", mimeType: "application/pdf", buffer: pdf });
          await page.getByRole("button", { name: "Next", exact: true }).click(); await page.getByRole("button", { name: "Next", exact: true }).click();
          await page.locator('input[type="checkbox"][required]').check();
          await page.getByRole("button", { name: "Register Now", exact: true }).click();
        } else {
          await page.getByPlaceholder("Enter full name", { exact: true }).fill(name);
          await page.getByPlaceholder("Enter your email", { exact: true }).fill(email);
          await page.getByPlaceholder("Enter your password", { exact: true }).fill(password);
          await page.getByPlaceholder("Repeat your password", { exact: true }).fill(password);
          await page.getByRole("button", { name: "Sign Up", exact: true }).click();
        }
        await page.waitForURL(url => url.pathname === "/login");
        const owner = await db.collection("users").findOne({ email }); assert.ok(owner);
        check("registration role", owner.role, kind === "dealer" ? "dealer" : "individual");
        await login(page, owner, kind === "dealer" ? "/business-membership" : "/garage/dashboard");
        await caption(page, "Apply for Business Membership and submit business documents");
        await page.getByLabel("Business name", { exact: true }).fill(name);
        await page.getByRole("button", { name: kind === "dealer" ? "Request Business Membership" : "Request Garage Membership", exact: true }).click();
        const evidence = page.locator("details").filter({ has: page.getByText("Business verification documents", { exact: true }) });
        await evidence.waitFor(); if (!await evidence.evaluate(node => node.open)) await evidence.locator("summary").first().click();
        const proof = page.locator("form").filter({ has: page.getByRole("button", { name: "Submit evidence", exact: true }) });
        for (const [label, value] of Object.entries({ "Owner or authorized representative": name, City: "Kasur", "Business address": "Local QA workshop, Kasur", "Business contact": "+923000000000" })) await proof.getByLabel(label, { exact: true }).fill(value);
        await proof.getByLabel("Registration proof", { exact: true }).setInputFiles({ name: "proof.pdf", mimeType: "application/pdf", buffer: pdf });
        await proof.getByRole("button", { name: "Submit evidence", exact: true }).click();
        await page.getByText("Evidence submitted. Business verification is pending Admin review.", { exact: true }).waitFor();
        const business = await db.collection("businessmemberships").findOne({ owner: owner._id }); assert.ok(business);
        check("verification after application", business.verification, "pending");
        await adminPage.goto(`${origin}/admin/dealers?tab=verification&owner=${owner._id}`);
        await caption(adminPage, "One Dealer Management queue for dealer and garage evidence, membership and access");
        const card = adminPage.getByRole("article").filter({ hasText: email });
        await card.getByText("Business verification documents", { exact: true }).click();
        await shot(adminPage, "pending-documents");
        await decide(card, "Approve documents only", "CEO local walkthrough: business documents reviewed");
        await adminPage.getByText("Documents approved. Membership was not changed.", { exact: true }).first().waitFor();
        check("approval alone does not start a membership", (await db.collection("businessmemberships").findOne({ _id: business._id })).expiresAt, undefined);
        await page.goto(`${origin}/${kind}/dashboard?tab=membership`); await consent(page);
        await page.getByRole("article").filter({ hasText: name }).getByRole("button", { name: "Continue to payment", exact: true }).click();
        const memberChoice = page.getByRole("group", { name: "Choose how to pay" }).first(); await memberChoice.waitFor();
        check("four payment methods are shown", await memberChoice.getByRole("radio").count(), 4);
        await memberChoice.getByRole("radio", { name: /Safepay/ }).check();
        await page.getByRole("button", { name: /by card$/ }).click();
        await page.waitForURL(url => url.hostname === "sandbox.api.getsafepay.com");
        const paidId = new URL(page.url()).searchParams.get("order_id");
        const paid = await db.collection("paymentorders").findOne({ _id: new mongoose.Types.ObjectId(paidId) }); assert.ok(paid);
        controlledPaidTrackers.add(paid.safepayTracker);
        const membershipEvent = JSON.stringify({ type: "payment.succeeded", token: `evt_membership-${prefix}-${kind}-${width}`, data: { tracker: paid.safepayTracker, state: "TRACKER_ENDED", amount: paid.amountPaisas, currency: "PKR" } });
        const membershipDelivery = await fetch(`${origin}/api/billing/webhook/safepay`, { method: "POST", body: membershipEvent, headers: { "Content-Type": "application/json", "X-SFPY-SIGNATURE": createHmac("sha512", process.env.SAFEPAY_SANDBOX_WEBHOOK_SECRET).update(membershipEvent).digest("hex") } });
        check("controlled signed membership payment accepted", membershipDelivery.status, 204);
        await page.goto(`${origin}/${kind}/dashboard?tab=membership&checkout=returned&orderId=${paidId}`);
        await page.getByText("Verified Business", { exact: true }).first().waitFor();
        row.paymentBoundary = "App-created checkout/order and real signed-webhook fulfillment; gateway SDK and hosted response only are controlled, not real delivery";
        await adminPage.reload();
        const active = await db.collection("businessmemberships").findOne({ _id: business._id });
        check("approved verification", active.verification, "approved"); assert.ok(active.expiresAt > new Date());
        check("paid order amount snapshot", (await db.collection("paymentorders").findOne({ _id: paid._id })).amountPaisas, 700000);
        const account = await db.collection("users").findOne({ _id: owner._id });
        check("no personal identity badge granted", Boolean(account.isVerified || account.profileIdentityVerified || account.verified), false);
        const eligibility = (await crossFetch("/business-membership/me", owner)).body.data.eligibility;
        check("garages need separate approval for auctions", eligibility.auctions, kind === "dealer"); check("automatic inspections", eligibility.inspections, true);
        await card.getByText("active", { exact: true }).waitFor(); await shot(adminPage, "approved-membership-summary");
        const profile = await db.collection("inspectionproviders").findOne({ owner: owner._id }); assert.ok(profile);
        check("one automatically provisioned profile", await db.collection("inspectionproviders").countDocuments({ owner: owner._id }), 1);
        check("incomplete profile remains private", profile.setupComplete, false);
        const feature = kind === "dealer" ? "auctions" : "inspections";
        await card.getByText("Feature access", { exact: true }).click();
        await card.getByRole("button", { name: `Block ${feature}`, exact: true }).click();
        await card.getByLabel(`Reason to block ${feature}`, { exact: true }).fill("CEO local override check");
        await card.getByRole("button", { name: "Save access change", exact: true }).click();
        await adminPage.getByText("Dealer access updated.", { exact: true }).waitFor();
        check("Admin override wins", (await crossFetch("/business-membership/me", owner)).body.data.eligibility[feature], false);
        await card.getByRole("button", { name: `Unblock ${feature}`, exact: true }).click();
        await card.getByLabel(`Reason to unblock ${feature}`, { exact: true }).fill("CEO local override restored");
        await card.getByRole("button", { name: "Save access change", exact: true }).click();
        await adminPage.getByText("Dealer access updated.", { exact: true }).waitFor();
        await card.getByText("Membership tool access", { exact: true }).click();
        await card.getByLabel("Block Market pricing", { exact: true }).check();
        const tools = card.locator("form").filter({ has: adminPage.getByRole("button", { name: "Save tool access", exact: true }) });
        await tools.getByLabel("Reason", { exact: true }).fill("CEO local service permission check");
        await tools.getByRole("button", { name: "Save tool access", exact: true }).click();
        await adminPage.getByText("Membership tool access saved.", { exact: true }).waitFor();
        check("other membership tool denied", (await crossFetch("/business-membership/tools/pricing", owner)).status, 403);
        await card.getByLabel("Block Market pricing", { exact: true }).uncheck();
        await tools.getByLabel("Reason", { exact: true }).fill("Restore local pricing tool"); await tools.getByRole("button", { name: "Save tool access", exact: true }).click();
        await adminPage.getByText("Membership tool access saved.", { exact: true }).waitFor();
        await adminPage.goto(`${origin}/admin/payments?owner=${owner._id}`);
        await caption(adminPage, "The same membership payment appears in centralized Payments");
        await adminPage.getByRole("cell", { name: "PKR 7,000.00", exact: true }).waitFor(); await shot(adminPage, "payment-record");
        await adminPage.goto(`${origin}/admin/inspection-marketplace`);
        await adminPage.getByRole("button", { name: "Providers", exact: true }).click();
        await adminPage.getByRole("searchbox", { name: "Find providers", exact: true }).fill(name);
        await adminPage.getByText(name, { exact: true }).waitFor(); await shot(adminPage, "automatic-provider");
        await adminPage.goto(`${origin}/admin/settings?tab=memberships`);
        const planRow = adminPage.locator("p").filter({ hasText: name }).locator("../..");
        await planRow.getByRole("button", { name: "Edit", exact: true }).click();
        await adminPage.getByLabel("Price (PKR)", { exact: true }).fill("7100"); await adminPage.getByLabel("Length (days)", { exact: true }).fill("45");
        await adminPage.getByRole("button", { name: "Save plan", exact: true }).click(); await planRow.getByText(/PKR 7,100/).waitFor();
        await page.goto(`${origin}/${kind}/dashboard?tab=membership`); await consent(page);
        await caption(page, "Future plan price updates; the purchased term remains unchanged");
        await page.getByText("Verified Business", { exact: true }).first().waitFor();
        // Renewal opens only in the final 7 days, so a member with a running term is not asked to pay again.
        check("no renewal offer during a running term", await page.getByRole("button", { name: "Renew membership", exact: true }).count(), 0);
        check("public price updated", (await crossFetch("/business-membership/plans")).body.data.find(row => row.name === name)?.pricePaisas, 710000);
        check("plan change preserves purchased expiry", +(await db.collection("businessmemberships").findOne({ _id: business._id })).expiresAt, +active.expiresAt);
        await shot(page, "future-price-existing-term");
        await page.goto(`${origin}/${kind}/dashboard?tab=inspections`);
        await caption(page, "Complete the automatically created service profile through owner self-service");
        await page.getByRole("button", { name: "Change my prices and hours", exact: true }).click();
        const providerForm = page.locator("form").filter({ has: page.getByRole("heading", { name: "Your prices and hours", exact: true }) });
        for (const [label, value] of Object.entries({ "Business name": name, City: "Kasur", Address: "Local QA workshop, Kasur" })) await providerForm.getByLabel(label, { exact: true }).fill(value);
        // The owner places the pin on the map. No latitude or longitude has to be typed.
        await providerForm.locator(".leaflet-container").click({ position: { x: 80, y: 80 } });
        const service = providerForm.getByRole("group", { name: "2. Your inspections and prices", exact: true });
        if (!await service.getByLabel("Name customers see", { exact: true }).count()) await service.getByRole("button", { name: /^Add your first/ }).click();
        await service.getByLabel("Name customers see", { exact: true }).fill(`Inspection ${kind} ${width} ${prefix}`);
        const typeOfInspection = service.getByLabel("Inspection type", { exact: true });
        if (await typeOfInspection.count() && !await typeOfInspection.inputValue()) await typeOfInspection.selectOption({ index: 1 });
        await service.getByLabel("Short description (optional)", { exact: true }).fill("Local QA inspection service with a real validated booking flow.");
        await service.getByLabel(/^Price \(PKR/).fill("1000");
        await service.getByText(/SELLO commission PKR .* You receive PKR/).waitFor();
        const workingDays = providerForm.getByRole("group", { name: "3. Your working hours", exact: true });
        if (!await workingDays.getByRole("combobox", { name: "Day", exact: true }).count()) await workingDays.getByRole("button", { name: "Add working day", exact: true }).click();
        const tomorrow = new Date(Date.now() + 86400000), weekday = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Karachi", weekday: "long" }).format(tomorrow).replace(/.*/, day => ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].indexOf(day)));
        const day = workingDays.getByRole("combobox", { name: "Day", exact: true });
        const openDays = await day.evaluateAll(nodes => nodes.map(node => Number(node.value)));
        if (!openDays.includes(weekday)) await day.first().selectOption(String(weekday));
        await providerForm.getByRole("button", { name: "Save", exact: true }).click();
        await page.getByText("Inspection services saved.", { exact: true }).waitFor();
        check("profile setup complete", (await db.collection("inspectionproviders").findOne({ _id: profile._id })).setupComplete, true);
        check("completed eligible service visible publicly", (await crossFetch("/inspection-marketplace/providers")).body.data.some(provider => provider.id === String(profile._id)), true);
        await shot(page, "owner-service-setup");
        const customer = await insert("users", { name: "CEO local customer", email: `${prefix}.${kind}.${width}.customer@example.test`, role: "individual", status: "active", password: hash });
        await login(customerPage, customer, "/car-inspection");
        await caption(customerPage, "Public eligible service is booked through the real customer form");
        // Approved booking design: Vehicle, City, Inspector, Time, Pay.
        const booking5 = customerPage.getByRole("region", { name: "Book an inspection", exact: true });
        const goOn = (label = "Continue") => booking5.getByRole("button", { name: label, exact: true }).click();
        for (const [label, value] of [["Make", make.name], ["Model", model.name], ["Year", "2020"]]) {
          await customerPage.getByRole("combobox", { name: new RegExp(`^${label}`) }).click();
          await customerPage.getByRole("option", { name: new RegExp(`^${value}$`, "i") }).click();
        }
        await goOn();
        await customerPage.getByRole("combobox", { name: "City", exact: true }).fill("Kasur"); await goOn();
        await booking5.getByRole("listitem").filter({ hasText: name }).getByRole("button").first().click();
        await shot(customerPage, "customer-inspector-choice");
        await goOn("Next");
        await booking5.locator('input[name="time"]').first().check();
        await booking5.locator('input[name="mode"]').first().check(); await goOn();
        await customerPage.getByLabel("Your name", { exact: true }).fill("CEO local customer"); await customerPage.getByLabel("Phone number", { exact: true }).fill("+923000000000");
        await shot(customerPage, "customer-check-and-pay");
        await booking5.getByRole("button", { name: "Continue to payment", exact: true }).click();
        const bookingChoice = customerPage.getByRole("group", { name: "Choose how to pay" }).first(); await bookingChoice.waitFor();
        check("four payment methods are shown", await bookingChoice.getByRole("radio").count(), 4);
        await bookingChoice.getByRole("radio", { name: /Safepay/ }).check();
        await customerPage.getByRole("button", { name: "Pay PKR 1,000 by card", exact: true }).click();
        await customerPage.waitForURL(url => url.hostname === "sandbox.api.getsafepay.com");
        const bookingOrderId = new URL(customerPage.url()).searchParams.get("order_id");
        const bookingOrder = await db.collection("paymentorders").findOne({ _id: new mongoose.Types.ObjectId(bookingOrderId) }); assert.ok(bookingOrder);
        controlledPaidTrackers.add(bookingOrder.safepayTracker);
        const paymentBody = JSON.stringify({ type: "payment.succeeded", token: `evt_controlled-${prefix}-${kind}-${width}`, data: { tracker: bookingOrder.safepayTracker, state: "TRACKER_ENDED", amount: bookingOrder.amountPaisas, currency: "PKR" } });
        const delivered = await fetch(`${origin}/api/billing/webhook/safepay`, { method: "POST", body: paymentBody, headers: { "Content-Type": "application/json", "X-SFPY-SIGNATURE": createHmac("sha512", process.env.SAFEPAY_SANDBOX_WEBHOOK_SECRET).update(paymentBody).digest("hex") } });
        check("controlled signed booking fulfillment", delivered.status, 204);
        await customerPage.goto(`${origin}/car-inspection?checkout=returned&orderId=${bookingOrderId}`);
        const booking = await db.collection("marketplaceinspectionbookings").findOne({ order: bookingOrder._id });
        check("booking confirmed in database", booking.status, "confirmed"); check("paid service amount", booking.totalPaisas, 100000);
        await customerPage.getByRole("heading", { name: "Booking received", exact: true }).waitFor(); await shot(customerPage, "customer-booking-received");
        await page.goto(`${origin}/${kind}/dashboard?tab=inspections`);
        const bookedCard = page.locator("article").filter({ hasText: `Inspection ${kind} ${width} ${prefix}` });
        // New bookings open by themselves so the owner sees Accept at once.
        await bookedCard.getByRole("button", { name: "Accept booking", exact: true }).click();
        await bookedCard.getByRole("button", { name: "Start inspection", exact: true }).waitFor();
        check("provider accepted through its own UI", (await db.collection("marketplaceinspectionbookings").findOne({ _id: booking._id })).providerDecision.status, "accepted");
        await customerPage.reload(); await customerPage.getByRole("heading", { name: "Booking Confirmed!", exact: true }).waitFor(); await shot(customerPage, "customer-confirmed-booking");
        await adminPage.goto(`${origin}/admin/settings?tab=memberships&view=members&owner=${owner._id}`);
        const termCard = adminPage.getByRole("article").filter({ hasText: email });
        await termCard.getByRole("button", { name: "Suspend membership", exact: true }).click(); await termCard.getByLabel("Decision reason", { exact: true }).fill("CEO local suspension check");
        await termCard.getByRole("button", { name: "Confirm suspended", exact: true }).click(); await termCard.getByText("suspended", { exact: true }).first().waitFor();
        const locked = (await crossFetch("/business-membership/me", owner)).body.data.eligibility;
        check("suspension locks both features", [locked.auctions, locked.inspections], [false, false]);
        check("suspended service hidden publicly", (await crossFetch("/inspection-marketplace/providers")).body.data.some(provider => provider.id === String(profile._id)), false);
        await page.reload(); await shot(page, "suspended-owner-state");
        await termCard.getByRole("button", { name: "Reactivate membership", exact: true }).click(); await termCard.getByLabel("Decision reason", { exact: true }).fill("CEO local reactivation check");
        await termCard.getByRole("button", { name: "Confirm enabled", exact: true }).click(); await termCard.getByText("active", { exact: true }).waitFor();
        check("reactivation preserves purchased expiry", +(await db.collection("businessmemberships").findOne({ _id: business._id })).expiresAt, +active.expiresAt);
        const restored = (await crossFetch("/business-membership/me", owner)).body.data.eligibility;
        check("reactivated feature access", [restored.auctions, restored.inspections], [kind === "dealer", true]);
        check("reactivated service visible publicly", (await crossFetch("/inspection-marketplace/providers")).body.data.some(provider => provider.id === String(profile._id)), true);
        await page.reload(); await shot(page, "reactivated-owner-state");
        for (const path of ["/admin/dealers", "/admin/business-membership", "/billing/admin/transactions", "/admin/inspection-marketplace"]) {
          check(`ordinary ${kind} denied ${path}`, (await crossFetch(path, owner)).status, 403);
          check(`anonymous denied ${path}`, (await crossFetch(path)).status, 401);
        }
        await page.goto(`${origin}/admin/dealers?tab=verification`); await page.waitForURL(url => url.pathname === "/");
        check("ordinary account cannot render Admin UI", await page.getByRole("heading", { name: "Dealer Management", exact: true }).count(), 0);
        completed.push({ kind, width, owner: String(owner._id), business: String(business._id), provider: String(profile._id), email, name }); row.status = "PASS";
      } catch (error) { row.error = error.message; await shot(page, "failure-owner").catch(() => {}); await shot(adminPage, "failure-admin").catch(() => {}); throw error; }
      finally {
        row.videos = [];
        for (const [label, current, ctx] of [["owner", page, context], ["admin", adminPage, adminContext], ["customer", customerPage, customerContext]]) {
          await ctx.tracing.stop({ path: `${output}/${kind}-${width}-${label}.zip` }).catch(() => {}); await ctx.close(); row.videos.push({ label, path: await current.video()?.path() });
        }
      }
    });
  }
  if (process.env.SELLO_CEO_SKIP_PACK !== "true") await t.test("CEO raw paired Admin and public screenshot pack against detached main", async () => {
    await ceoScreenshotPack({ t, db, browser, origin, output, prefix, admin, token, completed, results });
  });
  const seedChecks = [];
  for (const [name, before] of snapshots) {
    const after = createHash("sha256").update(JSON.stringify(await db.collection(name).find({ _localSeedSource: { $exists: true } }).sort({ _id: 1 }).toArray())).digest("hex");
    seedChecks.push({ collection: name, unchanged: before === after }); assert.equal(after, before, `Seed records changed: ${name}`);
  }
  await writeFile(`${output}/seed-integrity.json`, JSON.stringify(seedChecks, null, 2));
}

async function ceoScreenshotPack({ t, db, browser, origin, output, prefix, admin, token, completed, results }) {
  const { preview } = await import("../../client/node_modules/vite/dist/node/index.js");
  const mainRoot = new URL("../../qa-evidence/ceo-pack/main-worktree/", import.meta.url);
  const mainServer = new URL("server/", mainRoot), mainClient = fileURLToPath(new URL("client/", mainRoot));
  const mongooseUrl = new URL("node_modules/mongoose/index.js", mainServer).href;
  const bootstrap = `import mongoose from ${JSON.stringify(mongooseUrl)};
    const uri=process.env.MONGO_URI;if(uri!=='mongodb://127.0.0.1:27151/sello_test?directConnection=true&replicaSet=partner-qa')throw Error('Unsafe comparison URI');
    await mongoose.connect(uri);if(mongoose.connection.name!=='sello_test')throw Error('Unsafe database');
    const hello=await mongoose.connection.db.command({hello:1});if(hello.setName!=='partner-qa'||!hello.isWritablePrimary)throw Error('Replica-set guard failed');
    const {app}=await import(${JSON.stringify(new URL("app.js", mainServer).href)});
    for(const model of Object.values(mongoose.models)){const c=model.collection;
      for(const method of ['insertOne','insertMany']){const original=c[method].bind(c);c[method]=(row,...args)=>original(Array.isArray(row)?row.map(value=>({...value,_ceoRunPrefix:process.env.CEO_RUN_PREFIX})):{...row,_ceoRunPrefix:process.env.CEO_RUN_PREFIX},...args)}
      for(const method of ['updateOne','findOneAndUpdate']){const original=c[method].bind(c);c[method]=(filter,update,options,...args)=>original(filter,options?.upsert?{...update,$setOnInsert:{...update.$setOnInsert,_ceoRunPrefix:process.env.CEO_RUN_PREFIX}}:update,options,...args)}}
    const server=app.listen(0,'127.0.0.1',()=>process.send({port:server.address().port,database:mongoose.connection.name,replicaSet:hello.setName}));
    process.on('message',async message=>{if(message==='stop'){server.closeAllConnections();await new Promise(r=>server.close(r));await mongoose.disconnect();process.exit(0)}});`;
  const child = spawn(process.execPath, ["--input-type=module", "-e", bootstrap], { cwd: fileURLToPath(mainServer),
    env: { ...process.env, CEO_RUN_PREFIX: prefix, NODE_ENV: "development", SELLO_FEATURED_SANDBOX: "true", MONGO_URI: "mongodb://127.0.0.1:27151/sello_test?directConnection=true&replicaSet=partner-qa", ENABLE_EMAIL_NOTIFICATIONS: "false", SAFEPAY_LIVE_ENABLED: "false", DEBUG_AUTH: "false" },
    stdio: ["ignore", "pipe", "pipe", "ipc"] });
  let childLog = "", mainPreview;
  child.stdout.on("data", chunk => { childLog += chunk; }); child.stderr.on("data", chunk => { childLog += chunk; });
  const cleanup = async () => {
    if (mainPreview) {
      const server = mainPreview.httpServer; server.closeAllConnections?.();
      await Promise.race([new Promise(resolve => server.close(resolve)), new Promise(resolve => setTimeout(resolve, 3000))]);
      mainPreview = null;
    }
    if (child.exitCode == null) { try { child.send("stop"); } catch {} await Promise.race([once(child, "exit"), new Promise(resolve => setTimeout(() => { child.kill(); resolve(); }, 5000))]); }
    await writeFile(`${output}/main-api.log`, childLog);
  };
  t.after(cleanup);
  const ready = await new Promise((resolve, reject) => { child.once("message", resolve); child.once("error", reject); child.once("exit", code => reject(Error(`Comparison API exited ${code}`))); });
  assert.equal(ready.database, "sello_test"); assert.equal(ready.replicaSet, "partner-qa");
  mainPreview = await preview({ root: mainClient, mode: "sandbox", preview: { host: "127.0.0.1", port: 0,
    proxy: { "^/(?:api(?:/|$)|socket\\.io(?:/|$))": { target: `http://127.0.0.1:${ready.port}` } } } });
  const beforeOrigin = `http://127.0.0.1:${mainPreview.httpServer.address().port}`;
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==", "base64");
  const packDirectory = fileURLToPath(new URL("../../qa-evidence/ceo-pack/", import.meta.url));
  for (const side of ["before", "after"]) { await rm(`${packDirectory}/${side}`, { recursive: true, force: true }); await mkdir(`${packDirectory}/${side}`, { recursive: true }); }
  const dealer = completed.find(row => row.kind === "dealer"), garage = completed.find(row => row.kind === "garage");
  const comparisons = [], redirects = [], failures = [], contexts = [];
  const pages = [];
  await writeFile(`${packDirectory}/pack-progress.log`, "");
  const progress = message => appendFile(`${packDirectory}/pack-progress.log`, `${new Date().toISOString()} ${message}\n`).catch(() => {});
  const makePages = async () => {
    pages.length = 0;
    for (const [side, base] of [["before", beforeOrigin], ["after", origin]]) {
      const context = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(context);
      await context.addInitScript(({ token, user }) => { if (window === window.top) { localStorage.setItem("token", token); localStorage.setItem("user", JSON.stringify(user)); localStorage.setItem("cookieConsent", "true"); } }, { token: token(admin), user: { _id: String(admin._id), role: "admin" } });
      await context.route(/^https:\/\/res\.cloudinary\.com\/ceo-local\//, route => route.fulfill({ status: 200, contentType: "image/png", body: png }));
      const page = await context.newPage(); page.setDefaultTimeout(10000); page.setDefaultNavigationTimeout(45000);
      page.on("pageerror", error => failures.push({ side, path: new URL(page.url()).pathname, error: error.message }));
      page.on("response", response => { if (response.url().startsWith(base + "/api/") && response.status() >= 500) failures.push({ side, path: new URL(response.url()).pathname, status: response.status() }); });
      pages.push({ side, base, page });
    }
  };
  await makePages();
  const unchanged = [
    ["dashboard", "/admin/dashboard"], ["users", "/admin/users"], ["listings", "/admin/listings"], ["categories", "/admin/categories"],
    ["blogs", "/admin/blogs"], ["blog-categories", "/admin/blogs/categories"], ["blog-create", "/admin/blogs/create"], ["blog-comments", "/admin/blogs/comments"], ["blog-media", "/admin/blogs/media"],
    ["testimonials", "/admin/testimonials"], ["analytics", "/admin/analytics"], ["activity-log", "/admin/activity-log"], ["chat-monitoring", "/admin/chat-monitoring"],
    ["support-chat", "/admin/support-chat"], ["customer-requests", "/admin/customer-requests"], ["valuations", "/admin/valuations"], ["account-deletion", "/admin/account-deletion-requests"],
    ["promotions", "/admin/promotions"], ["notifications", "/admin/notifications"], ["auctions", "/admin/auctions"], ["banners", "/admin/banners"],
    ["settings-general", "/admin/settings"], ["settings-roles", "/admin/settings", "User Role"],
  ];
  const changed = [
    ["dealer-management-list", "/admin/dealers", "/admin/dealers"],
    ["dealer-verification-and-access", "/admin/business-membership", `/admin/dealers?tab=verification${dealer ? `&owner=${dealer.owner}` : ""}`],
    ["settings-business-plans", "/admin/business-membership", "/admin/settings?tab=memberships", "Plans & payments"],
    ["settings-business-memberships", "/admin/business-membership", `/admin/settings?tab=memberships&view=members${dealer ? `&owner=${dealer.owner}` : ""}`],
    ["settings-auction-memberships", "/admin/auction-membership", "/admin/settings?tab=memberships&view=auction"],
    ["settings-listing-packages", "/admin/payments", "/admin/settings?tab=memberships&view=listing", "Subscriptions"],
    ["settings-featured-packages", "/admin/payments", "/admin/settings?tab=memberships&view=featured", "Featured Packages"],
    ["vehicle-inspections", "/admin/inspection-marketplace", "/admin/inspection-marketplace"],
  ];
  const paymentTabs = [["wallets", "Wallets"], ["deposits", "Deposits"], ["refunds", "Refunds"], ["settings", "Platform Settings"], ["audit", "Audit Log"], ["payments", "All transactions"], ["provider-withdrawals", "Provider withdrawals"], ["featured", "Featured Packages"], ["featured-orders", "Featured Orders"]];
  for (const [key, label] of paymentTabs) changed.push([`payments-${key}`, key === "provider-withdrawals" ? "/admin/inspection-marketplace" : "/admin/payments", `/admin/payments?tab=${key}`, key === "provider-withdrawals" ? "Withdrawals" : key === "payments" ? "Subscriptions" : label]);
  const capture = async ({ side, base, page }, label, path, action, width = 1366) => {
    await progress(`start ${side} ${label} ${width}`);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 768 });
    await page.goto(base + path, { waitUntil: "domcontentloaded", timeout: 45000 });
    const main = page.locator("main").last(); await main.waitFor();
    const consent = page.getByRole("button", { name: "Got it", exact: true }); if (await consent.isVisible()) await consent.click();
    if (action) await page.getByRole("button", { name: action, exact: true }).click();
    await page.waitForFunction(() => (document.querySelector("main")?.innerText.trim().length || 0) > 0, null, { timeout: 8000 }).catch(() => {});
    await page.evaluate(async () => {
      const step = Math.max(320, window.innerHeight * 0.8);
      for (let y = 0; y < document.body.scrollHeight && y < 15000; y += step) { window.scrollTo(0, y); await new Promise(resolve => setTimeout(resolve, 55)); }
      window.scrollTo(0, 0);
    });
    await page.waitForLoadState("networkidle", { timeout: 1500 }).catch(() => {});
    await page.evaluate(async () => {
      await Promise.race([document.fonts.ready, new Promise(resolve => setTimeout(resolve, 2000))]);
      await Promise.race([Promise.all([...document.images].filter(img => !img.complete).map(img => new Promise(resolve => {
        img.addEventListener("load", resolve, { once: true }); img.addEventListener("error", resolve, { once: true });
        setTimeout(resolve, 2500);
      }))), new Promise(resolve => setTimeout(resolve, 4000))]);
    });
    await page.waitForTimeout(1200);
    const screenshot = `${packDirectory}/${side}/${label}-${width}.png`;
    await page.screenshot({ path: screenshot, fullPage: true });
    const data = { screenshot, url: page.url().replace(base, ""), headings: await page.locator("h1,h2,h3").allTextContents(), text: await main.innerText() };
    await progress(`done ${side} ${label} ${width}`);
    return data;
  };
  try {
    for (const width of [1366, 390]) {
      for (const [label, path, action] of unchanged) {
        const pair = { name: label, width, intentionallyChanged: false };
        for (const current of pages) {
          try { pair[current.side] = await capture(current, label, path, action, width); }
          catch (error) { pair[current.side] = { error: error.message }; failures.push({ side: current.side, path, error: error.message }); }
        }
        pair.sameContentText = pair.before?.text === pair.after?.text;
        comparisons.push(pair);
      }
    }
    for (const [label, beforePath, afterPath, beforeAction] of changed) {
      const pair = { name: label, width: 1366, intentionallyChanged: true };
      for (const current of pages) {
        try { pair[current.side] = await capture(current, label, current.side === "before" ? beforePath : afterPath, current.side === "before" ? beforeAction : null); }
        catch (error) { pair[current.side] = { error: error.message }; failures.push({ side: current.side, path: beforePath, error: error.message }); }
      }
      comparisons.push(pair);
    }
    for (const business of [dealer, garage].filter(Boolean)) {
      for (const current of pages) {
        await current.page.setViewportSize({ width: 1366, height: 768 }); await current.page.goto(`${current.base}/admin/dealers`);
        await current.page.getByPlaceholder("Search by name or email...", { exact: true }).fill(business.email);
        const details = current.page.getByRole("button", { name: new RegExp(`^View details for dealer (?:${business.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}|${business.kind === "dealer" ? business.name : "CEO garage"})`) });
        if (current.side === "after" || business.kind === "dealer") { await details.first().waitFor(); await details.first().click(); await current.page.getByRole("button", { name: "Close dealer details modal", exact: true }).waitFor(); }
        await current.page.screenshot({ path: `${packDirectory}/${current.side}/${business.kind}-detail-1366.png`, fullPage: true });
      }
    }
    await progress("closing admin contexts before redirects");
    for (const context of contexts.splice(0)) await Promise.race([context.close().catch(() => {}), new Promise(resolve => setTimeout(resolve, 4000))]);
    await makePages();
    for (const [old, target] of [["/admin/business-membership", "/admin/dealers?tab=verification"], ["/admin/auction-membership", "/admin/settings?tab=memberships&view=auction"], ["/admin/inspection-marketplace?section=withdrawals", "/admin/payments?tab=provider-withdrawals"]]) {
      try {
        await progress(`redirect ${old}`);
        const page = pages[1].page; await page.goto(origin + old, { timeout: 30000 });
        if (old.includes("section=withdrawals")) await page.getByRole("button", { name: "Withdrawals", exact: true }).click({ timeout: 8000 });
        await page.waitForURL(url => url.pathname + url.search === target, { timeout: 15000 });
        redirects.push({ old, target, actual: new URL(page.url()).pathname + new URL(page.url()).search, result: "PASS" });
      } catch (error) { failures.push({ side: "after", path: old, error: `Redirect check failed: ${error.message}` }); }
    }
    await progress("starting public captures");
    for (const width of [1366, 390]) for (const [label, path] of [["home", "/"], ["public-listings", "/listings"], ["public-auctions", "/auctions"], ["public-blogs", "/blog/all"], ["public-inspections", "/car-inspection"], ["privacy", "/privacy-policy"], ["refund", "/refund-policy"], ["service", "/service-policy"], ["terms", "/terms-conditions"], ["about", "/about"], ["contact", "/contact"]]) {
      const pair = { name: label, width, intentionallyChanged: false, public: true };
      for (const current of pages) {
        try { pair[current.side] = await capture(current, label, path, null, width); }
        catch (error) { pair[current.side] = { error: error.message }; failures.push({ side: current.side, path, error: error.message }); }
      }
      pair.sameContentText = pair.before?.text === pair.after?.text; comparisons.push(pair);
    }
    const sharp = (await import("../../client/node_modules/sharp/lib/index.js")).default;
    for (const pair of comparisons) {
      if (!pair.before?.screenshot || !pair.after?.screenshot) continue;
      await progress(`diff ${pair.name} ${pair.width}`);
      const before = await sharp(pair.before.screenshot).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const after = await sharp(pair.after.screenshot).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const left = pair.width === 1366 && !pair.public ? 256 : 0, width = Math.min(before.info.width, after.info.width), height = Math.min(before.info.height, after.info.height);
      let different = 0, total = 0;
      for (let y = 0; y < height; y++) for (let x = left; x < width; x++) {
        const a = (y * before.info.width + x) * before.info.channels, b = (y * after.info.width + x) * after.info.channels;
        total++; if (Math.abs(before.data[a] - after.data[b]) > 12 || Math.abs(before.data[a + 1] - after.data[b + 1]) > 12 || Math.abs(before.data[a + 2] - after.data[b + 2]) > 12) different++;
      }
      pair.contentPixelsDifferentPercent = Math.round(different / total * 10000) / 100;
      pair.screenshotHeights = [before.info.height, after.info.height];
    }
    await writeFile(`${packDirectory}/comparisons.json`, JSON.stringify({ main: "origin/main at 4dde97b", branch: "release/admin-integration", comparisons, redirects, failures,
      note: "Raw screenshots are unaltered. Pixel measurements exclude only the desktop Admin sidebar; no screenshot pixels were rewritten. Dynamic timestamps and chart animation can differ." }, null, 2));
    const readme = `# CEO Admin handoff pack\n\nLocal sello_test only. BEFORE is detached origin/main (4dde97b), AFTER is release/admin-integration. Screenshots are raw and unaltered.\n\n| Former screen | Canonical home |\n|---|---|\n| Business verification, dealer/garage access | Dealer Management → Verification & access |\n| Business plans and membership terms | Settings → Plans & Memberships |\n| Auction memberships, listing and featured packages | Categories inside the same Settings catalogue |\n| Membership/inspection payments and pending activation | Payments → All transactions |\n| Inspection refund review and provider withdrawals | Payments |\n| Providers, slots, bookings and reports | Inspection Marketplace |\n\nThe data models and purchased snapshots remain separate by product; this is one connected management interface, not a destructive data merge. See comparisons.json for exact routes, raw image paths, content differences, failures and redirect results.\n\nOnly gateway and storage boundaries are controlled in the connected walkthrough. No real payment, bank transfer, refund, Cloudinary delivery or live Google login is claimed. Captured public content uses temporary production-shaped local records with the exact _ceoRunPrefix marker; they are cleaned by that marker.\n`;
    await writeFile(`${packDirectory}/README.md`, readme);
    const escape = value => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
    await writeFile(`${packDirectory}/index.html`, `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>CEO before and after</title><style>body{font:15px system-ui;color:#050B20;margin:20px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #cbd5e1;padding:10px;vertical-align:top}img{width:100%;max-width:600px}small{display:block}</style><h1>CEO Admin handoff: before / after</h1><p>Local test data only. Raw screenshots, unmodified. <a href="README.md">Former screen locations</a> · <a href="comparisons.json">Measured differences and errors</a></p><table><tr><th>Screen</th><th>BEFORE origin/main</th><th>AFTER release branch</th></tr>${comparisons.map(row => `<tr><td>${escape(row.name)} · ${row.width}px<small>${row.intentionallyChanged ? "Intentional integration change" : `Same content text: ${row.sameContentText}; differing content pixels: ${row.contentPixelsDifferentPercent}%`}</small></td>${["before", "after"].map(side => `<td>${row[side]?.screenshot ? `<a href="${side}/${row.name}-${row.width}.png"><img loading="lazy" src="${side}/${row.name}-${row.width}.png"></a>` : escape(row[side]?.error || "NOT RUN")}</td>`).join("")}</tr>`).join("")}</table>`);
    results.push({ name: "CEO-screenshot-pack", width: "1366/390", status: failures.length ? "FAIL" : "PASS", comparisons: comparisons.length, failures, redirects, pack: `${packDirectory}/index.html` });
    assert.deepEqual(failures, [], "All paired pages must render without app errors");
  } finally {
    for (const context of contexts) await Promise.race([context.close().catch(() => {}), new Promise(resolve => setTimeout(resolve, 4000))]);
    await cleanup();
  }
}

test("production approval and login recordings: guarded real UI regressions", {
  skip: process.env.SELLO_INCIDENT_BROWSER !== "true", timeout: process.env.SELLO_CEO_BROWSER === "true" ? 3_000_000 : 300000,
}, async t => {
  const uri = "mongodb://127.0.0.1:27151/sello_test?directConnection=true&replicaSet=partner-qa";
  assert.equal(process.env.SELLO_TEST_URI, uri);
  const client = await new mongoose.mongo.MongoClient(uri, { serverSelectionTimeoutMS: 5000 }).connect();
  const db = client.db(); assert.equal(db.databaseName, "sello_test");
  const hello = await db.command({ hello: 1 });
  assert.equal(hello.setName, "partner-qa"); assert.equal(hello.isWritablePrimary, true);
  mongoose.connection.setClient(client);
  Object.assign(process.env, { MONGO_URI: uri, NODE_ENV: "development", SELLO_FEATURED_SANDBOX: "true",
    ENABLE_EMAIL_NOTIFICATIONS: "false", SAFEPAY_LIVE_ENABLED: "false", SAFEPAY_SANDBOX_ENABLED: "false",
    DEBUG_AUTH: "false", JWT_SECRET: randomBytes(32).toString("hex") });
  delete process.env.LEGACY_DEALER_GRACE_UNTIL;
  const prefix = `incident_${randomBytes(6).toString("hex")}`, collections = new Set(), results = [];
  const ceo = process.env.SELLO_CEO_BROWSER === "true";
  const controlledPaidTrackers = new Set(), plansOnSale = [];
  const markerKey = ceo ? "_ceoRunPrefix" : "_testRunPrefix";
  const output = fileURLToPath(new URL(`../../qa-evidence/${ceo ? "ceo-pack/" : ""}${prefix}/`, import.meta.url));
  await mkdir(output, { recursive: true });
  if (ceo) await writeFile(`${output}/environment.json`, JSON.stringify({ database: db.databaseName, replicaSet: hello.setName, writablePrimary: hello.isWritablePrimary, mongodbVersion: (await db.command({ buildInfo: 1 })).version }, null, 2));
  if (ceo) {
    // Controlled gateway/storage boundaries only; application APIs and writes are real.
    Object.assign(process.env, { SAFEPAY_SANDBOX_ENABLED: "true", SAFEPAY_SANDBOX_SECRET_KEY: randomBytes(20).toString("hex"),
      SAFEPAY_SANDBOX_PUBLIC_KEY: randomBytes(20).toString("hex"), SAFEPAY_SANDBOX_WEBHOOK_SECRET: randomBytes(32).toString("hex"),
      SAFEPAY_SANDBOX_INTENT: "CYBERSOURCE", SAFEPAY_SANDBOX_RETURN_URL: "http://localhost:5173/car-inspection" });
    const gateway = await import("../services/safepayCheckout.js");
    await t.mock.module("../services/safepayCheckout.js", { namedExports: { ...gateway, createSafepayCheckout: config => gateway.createSafepayCheckout(config, {
      payments: { session: { setup: async body => ({ data: { tracker: { token: `track_controlled_${randomBytes(8).toString("hex")}`, environment: "sandbox", purchase_totals: { quote_amount: { amount: body.amount, currency: body.currency } } } } }) } },
      reporter: { payments: { fetch: async tracker => {
        const order = await db.collection("paymentorders").findOne({ safepayTracker: tracker });
        return { data: { tracker: { token: tracker, environment: "sandbox", mode: "payment", state: controlledPaidTrackers.has(tracker) ? "TRACKER_ENDED" : "TRACKER_STARTED", purchase_totals: { quote_amount: { amount: order.amountPaisas, currency: order.currency } } } } };
      } } },
      client: { passport: { create: async () => ({ data: "controlled-passport" }) } },
      checkout: { createCheckoutUrl: args => `https://sandbox.api.getsafepay.com/ceo-controlled?order_id=${args.order_id}` },
    }) } });
    const { v2: cloudinary } = await import("cloudinary"), { Writable } = await import("node:stream");
    t.mock.method(cloudinary.uploader, "upload_stream", (_options, callback) => new Writable({ write(_chunk, _encoding, done) { done(); },
      final(done) { callback(null, { secure_url: `https://res.cloudinary.com/ceo-local/${prefix}/${_options?.resource_type === "raw" ? "document.pdf" : "avatar.png"}`, public_id: `${_options?.folder}/${_options?.public_id || "image"}`, version: 1 }); done(); } }));
    const actualFetch = globalThis.fetch;
    t.mock.method(globalThis, "fetch", (url, options) => String(url).startsWith(`https://res.cloudinary.com/ceo-local/${prefix}/`)
      ? Promise.resolve(new Response("%PDF-1.4 controlled local document", { headers: { "Content-Type": "application/pdf" } })) : actualFetch(url, options));
  }
  const { app } = await import("../app.js");
  for (const model of Object.values(mongoose.models)) {
    const c = model.collection; if (collections.has(c.name)) continue; collections.add(c.name);
    for (const method of ["insertOne", "insertMany"]) {
      const original = c[method].bind(c);
      t.mock.method(c, method, (row, ...args) => original(Array.isArray(row)
        ? row.map(value => ({ ...value, [markerKey]: prefix })) : { ...row, [markerKey]: prefix }, ...args));
    }
    for (const method of ["updateOne", "findOneAndUpdate"]) {
      const original = c[method].bind(c);
      t.mock.method(c, method, (filter, update, options, ...args) => original(filter, options?.upsert
        ? { ...update, $setOnInsert: { ...update.$setOnInsert, [markerKey]: prefix } } : update, options, ...args));
    }
  }
  let http, vite, browser;
  const previous = process.cwd();
  t.after(async () => {
    await browser?.close();
    if (vite?.close) await vite.close();
    else if (vite) { vite.httpServer.closeAllConnections(); await new Promise(resolve => vite.httpServer.close(resolve)); }
    if (http) { http.closeAllConnections(); await new Promise(resolve => http.close(resolve)); }
    for (const name of collections) await db.collection(name).deleteMany({ [markerKey]: prefix });
    // Runs before the connection closes: puts the plans that were on sale back on sale.
    if (plansOnSale.length) await db.collection("businessmembershipplans").updateMany({ _id: { $in: plansOnSale } }, { $set: { active: true } });
    let remaining = 0;
    for (const name of collections) remaining += await db.collection(name).countDocuments({ [markerKey]: prefix });
    await writeFile(`${output}/results.json`, JSON.stringify({ database: db.databaseName, prefix, cleanupRemaining: remaining,
      boundaries: ["JWT fixture login prepares sessions; subsequent actions use real UI and API", "Test gateway injects only HTTP 429/503 failures; all successful authentication and permission checks use the real API", "Paid orders and external refund references are marked local fixtures; no funds are transferred", "Google OAuth and payment gateway not called"], results }, null, 2));
    process.chdir(previous); await mongoose.disconnect(); assert.equal(remaining, 0);
    console.log(`Incident evidence: ${output}`);
  });
  const insert = async (name, data) => {
    collections.add(name); const row = { ...data, _id: new mongoose.Types.ObjectId(), [markerKey]: prefix };
    await db.collection(name).insertOne(row); return row;
  };
  const admin = await insert("users", { name: "Incident Admin", email: `${prefix}.admin@example.test`, role: "admin", adminRole: "Owner", status: "active" });
  const { default: bcrypt } = await import("bcrypt");
  const password = randomBytes(18).toString("hex"), hash = await bcrypt.hash(password, 10);
  const dealer = await insert("users", { name: "Incident Dealer", email: `${prefix}.dealer@example.test`, role: "dealer", status: "active",
    isEmailVerified: true, password: hash, dealerInfo: { verified: true, membershipEligibilityRequired: true } });
  const failures = new Map(), requests = new Map();
  let observeProfile, profileObserved = Promise.resolve();
  http = createHttpServer((request, response) => {
    const path = new URL(request.url, "http://local").pathname;
    requests.set(path, (requests.get(path) || 0) + 1);
    if (path === "/api/users/me") { observeProfile?.(); observeProfile = null; }
    const failure = failures.get(path);
    if (failure?.remaining > 0) {
      failure.remaining--;
      const send = () => {
        response.writeHead(failure.status, { "Content-Type": "application/json",
          ...(failure.retryAfter ? { "Retry-After": failure.retryAfter } : {}) });
        response.end(JSON.stringify({ success: false, message: "Controlled local HTTP failure" }));
      };
      if (failure.afterProfile) void profileObserved.then(() => setTimeout(send, 50));
      else send();
      return;
    }
    app(request, response);
  });
  http.listen(0, "127.0.0.1"); await once(http, "listening");
  const unauthorized = await fetch(`http://127.0.0.1:${http.address().port}/api/users/me`, { headers: { Origin: "http://localhost:5173" } });
  assert.equal(unauthorized.status, 401);
  assert.match(unauthorized.headers.get("access-control-expose-headers"), /Retry-After/);
  const root = fileURLToPath(new URL("../../client/", import.meta.url)); process.chdir(root);
  const { createServer, preview } = await import("../../client/node_modules/vite/dist/node/index.js");
  const proxy = { "^/(?:api(?:/|$)|socket\\.io(?:/|$))": { target: `http://127.0.0.1:${http.address().port}` } };
  // Use the same sandbox-build option as the existing integration suite. Running
  // multiple dev optimizers against one Vite cache races dependency rewrites.
  vite = process.env.SELLO_TEST_BUILT_CLIENT === "true"
    ? await preview({ root, mode: "sandbox", preview: { host: "127.0.0.1", port: 0, proxy } })
    : await createServer({ root, mode: "sandbox", define: { "import.meta.env.VITE_GOOGLE_CLIENT_ID": JSON.stringify("") },
      server: { host: "127.0.0.1", port: 0, proxy } });
  if (vite.listen) await vite.listen(); const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  const { chromium } = await import("playwright"); browser = await chromium.launch({ channel: "chrome", headless: true, ...(ceo && { slowMo: 55 }) });
  const token = user => jwt.sign({ id: String(user._id), type: "access" }, process.env.JWT_SECRET);
  if (ceo) {
    await db.collection("users").updateOne({ _id: admin._id, [markerKey]: prefix }, { $set: { password: hash } });
    await ceoHandoff({ t, db, browser, origin, output, prefix, insert, admin, password, hash, token, results, controlledPaidTrackers, plansOnSale });
    return;
  }
  // One decision card replaces the old Approve and Confirm buttons.
  const decide = async (card, choice, reason) => {
    await card.getByRole("radio", { name: new RegExp(`^${choice}`) }).check();
    await card.getByLabel("Reason (required)", { exact: true }).fill(reason);
    await card.getByRole("button", { name: choice, exact: true }).click();
  };
  for (const width of (process.env.SELLO_RECOVERY_WIDTHS ? process.env.SELLO_RECOVERY_WIDTHS.split(",").map(Number) : [1366, 390])) {
    const run = async (name, action) => t.test(`${width}: ${name}`, async () => {
      const context = await browser.newContext({ viewport: { width, height: 844 }, ...(process.env.SELLO_INCIDENT_VIDEO === "true" && { recordVideo: { dir: output } }) });
      await context.tracing.start({ screenshots: true, snapshots: true });
      const page = await context.newPage(); page.setDefaultTimeout(15000); page.setDefaultNavigationTimeout(60000);
      const errors = []; page.on("pageerror", e => errors.push(e.message));
      const row = { width, name, status: "FAIL" }; results.push(row);
      try { const crossChecks = await action(page, context); if (crossChecks) row.crossChecks = crossChecks; assert.deepEqual(errors, []); row.status = "PASS"; }
      catch (error) { row.error = error.message; throw error; }
      finally {
        await page.screenshot({ path: `${output}/${name}-${width}.png`, fullPage: true });
        await context.tracing.stop({ path: `${output}/${name}-${width}.zip` });
        await context.close(); row.video = await page.video()?.path();
      }
    });
    await run("background-429-account-retry-reaches-server", async page => {
      failures.clear(); requests.clear();
      profileObserved = new Promise(resolve => { observeProfile = resolve; });
      // Keep the account outage active while subscribers mount, then recover
      // only when the user clicks Retry; never stub a successful identity.
      failures.set("/api/users/me", { remaining: Infinity, status: 503 });
      failures.set("/api/auctions/live", { remaining: 1, status: 429, retryAfter: "900", afterProfile: true });
      await page.addInitScript(({ token, user }) => {
        if (window !== window.top || window.name === "fixture-loaded") return;
        window.name = "fixture-loaded";
        localStorage.setItem("token", token); localStorage.setItem("user", JSON.stringify(user));
      }, { token: token(dealer), user: { _id: String(dealer._id), role: "dealer", name: dealer.name } });
      await page.goto(`${origin}/dealer/dashboard`);
      await page.getByRole("heading", { name: "Couldn’t load your account", exact: true }).waitFor();
      await page.getByText("Auction status unavailable", { exact: true }).waitFor();
      const attempts = requests.get("/api/users/me");
      assert.ok(attempts >= 1);
      await page.screenshot({ path: `${output}/account-retry-before-${width}.png` });
      failures.get("/api/users/me").remaining = 0;
      const recovered = page.waitForResponse(r => new URL(r.url()).pathname === "/api/users/me" && r.request().method() === "GET", { timeout: 5000 });
      await page.getByRole("button", { name: "Retry", exact: true }).click();
      assert.equal((await recovered).status(), 200);
      assert.equal(requests.get("/api/users/me"), attempts + 1, "Retry must send a new account request despite public cooldown");
      await page.getByRole("heading", { name: "Overview", exact: true }).first().waitFor();
      const access = await page.evaluate(async () => {
        const headers = { Authorization: `Bearer ${localStorage.getItem("token")}` };
        const identity = await fetch("/api/users/me", { headers });
        const member = await fetch("/api/business-membership/me", { headers });
        const admin = await fetch("/api/admin/business-membership", { headers });
        const paid = await fetch("/api/business-membership/tools/overview", { headers });
        return { identity: (await identity.json()).data._id, member: (await member.json()).data.eligibility,
          adminStatus: admin.status, paidStatus: paid.status };
      });
      assert.equal(access.identity, String(dealer._id));
      assert.equal(access.member.auctions, false); assert.equal(access.member.inspections, false);
      assert.equal(access.adminStatus, 403); assert.equal(access.paidStatus, 403);
      assert.equal(await db.collection("businessmemberships").countDocuments({ owner: dealer._id }), 0);
    });
    await run("account-429-deadline-then-real-retry", async page => {
      failures.clear(); requests.clear();
      // Long enough to assert the disabled state even on slow CI frames, while
      // Playwright's click still waits for the real server deadline to expire.
      failures.set("/api/users/me", { remaining: 1, status: 429, retryAfter: "5" });
      await page.addInitScript(({ token, user }) => {
        if (window !== window.top || window.name === "fixture-loaded") return;
        window.name = "fixture-loaded";
        localStorage.setItem("token", token); localStorage.setItem("user", JSON.stringify(user));
      }, { token: token(dealer), user: { _id: String(dealer._id), role: "dealer" } });
      await page.goto(`${origin}/dealer/dashboard`);
      await page.getByRole("status").filter({ hasText: "Your account request was rate limited" }).waitFor();
      const retry = page.getByRole("button", { name: "Retry", exact: true });
      assert.equal(await retry.isDisabled(), true, "The account endpoint's own Retry-After must be honored");
      assert.equal(requests.get("/api/users/me"), 1);
      await page.screenshot({ path: `${output}/account-limit-wait-${width}.png` });
      const recovered = page.waitForResponse(r => new URL(r.url()).pathname === "/api/users/me" && r.status() === 200);
      await retry.click(); assert.equal((await recovered).status(), 200);
      await page.getByRole("heading", { name: "Overview", exact: true }).first().waitFor();
      assert.equal(requests.get("/api/users/me"), 2);
    });
    await run("expired-account-token-refreshes-without-losing-session", async (page, context) => {
      failures.clear(); requests.clear();
      const login = await context.request.post(`${origin}/api/auth/login`, { data: { email: dealer.email, password, rememberMe: true } });
      assert.equal(login.status(), 200);
      const expired = jwt.sign({ id: String(dealer._id), email: dealer.email, type: "access" }, process.env.JWT_SECRET, { expiresIn: -60 });
      await page.addInitScript(({ token, user }) => {
        if (window !== window.top || window.name === "fixture-loaded") return;
        window.name = "fixture-loaded";
        localStorage.setItem("token", token); localStorage.setItem("user", JSON.stringify(user));
      }, { token: expired, user: { _id: String(dealer._id), role: "dealer" } });
      const refreshed = page.waitForResponse(r => new URL(r.url()).pathname === "/api/auth/refresh-token" && r.request().method() === "POST");
      await page.goto(`${origin}/dealer/dashboard`);
      assert.equal((await refreshed).status(), 200);
      await page.getByRole("heading", { name: "Overview", exact: true }).first().waitFor();
      const identity = await page.evaluate(async () => {
        const response = await fetch("/api/users/me", { headers: { Authorization: `Bearer ${localStorage.getItem("token")}` } });
        return { status: response.status, id: (await response.json()).data?._id };
      });
      assert.deepEqual(identity, { status: 200, id: String(dealer._id) });
    });
    await run("cached-admin-cannot-bypass-server-identity", async page => {
      failures.clear(); requests.clear();
      await page.addInitScript(({ token, user }) => {
        if (window !== window.top || window.name === "fixture-loaded") return;
        window.name = "fixture-loaded";
        localStorage.setItem("token", token); localStorage.setItem("user", JSON.stringify(user));
      }, { token: token(dealer), user: { _id: String(dealer._id), role: "admin", name: "Stale cached Admin" } });
      await page.goto(`${origin}/admin/dashboard`);
      await page.waitForURL(url => !url.pathname.startsWith("/admin"));
      const denied = await page.evaluate(async () => (await fetch("/api/admin/business-membership", {
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
      })).status);
      assert.equal(denied, 403);
    });
    await run("rejected-session-still-returns-to-login", async page => {
      failures.clear(); requests.clear();
      // Seed once from the loaded login page; an init script would restore the
      // deliberately rejected token if the login route reloads the document.
      await page.goto(`${origin}/login`);
      await page.getByPlaceholder("Enter your email", { exact: true }).waitFor();
      await page.evaluate(({ token, user }) => {
        localStorage.setItem("token", token); localStorage.setItem("user", JSON.stringify(user));
      }, { token: jwt.sign({ id: String(dealer._id), type: "access" }, "intentionally-invalid-local-test-signing-value"),
        user: { _id: String(dealer._id), role: "admin" } });
      await page.goto(`${origin}/dealer/dashboard`);
      await page.waitForURL(url => url.pathname === "/login");
      await page.getByPlaceholder("Enter your email", { exact: true }).waitFor();
      assert.equal(await page.evaluate(() => localStorage.getItem("token")), null);
    });

    if (process.env.SELLO_RECOVERY_ONLY !== "true") {
    await run("admin-platform-one-review-membership-payment-provider-flow", async (page, context) => {
      failures.clear(); requests.clear();
      const owner = await insert("users", { name: `Business UI ${width}`, email: `${prefix}.${width}.business@example.test`, role: "dealer", status: "active", isEmailVerified: true, password: hash,
        dealerInfo: { verified: false, membershipEligibilityRequired: true } });
      const business = await insert("businessmemberships", { owner: owner._id, kind: "dealer", name: `Business UI ${width} ${prefix}`, verification: "pending", membership: "enabled", requiresActivationApproval: false, disabledTools: [], history: [],
        inspectionApplication: { path: "secp", submittedAt: new Date(), representative: "UI fixture", documentKinds: ["proof"] }, createdAt: new Date(), updatedAt: new Date() });
      // Gateway boundary only: the paid, verified order is a marked fixture.
      const order = await insert("paymentorders", { buyer: owner._id, target: business._id, product: new mongoose.Types.ObjectId(), type: "business_membership", amountPaisas: 500000, currency: "PKR", status: "paid",
        productSnapshot: { name: "UI paid term", durationDays: 30, graceDays: 0 }, payment: { verifiedAt: new Date(), verificationSource: "webhook" }, idempotencyKey: `${prefix}_${width}_paid`, createdAt: new Date() });
      await page.addInitScript(({ token, user }) => {
        if (window !== window.top || window.name === "fixture-loaded") return;
        window.name = "fixture-loaded"; localStorage.setItem("token", token); localStorage.setItem("user", JSON.stringify(user));
      }, { token: token(admin), user: { _id: String(admin._id), role: "admin" } });
      await page.goto(`${origin}/admin/dealers`);
      await page.getByPlaceholder("Search by name or email...", { exact: true }).fill(business.name);
      await page.getByRole("button", { name: `View details for dealer ${business.name}`, exact: true }).click();
      await page.getByRole("navigation", { name: "Related business records", exact: true }).getByRole("link", { name: "Verification & access", exact: true }).click();
      await page.waitForURL(url => url.searchParams.get("owner") === String(owner._id));
      assert.equal(await page.getByRole("button", { name: "Close dealer details modal", exact: true }).count(), 0);
      const card = page.getByRole("article").filter({ hasText: owner.email });
      await decide(card, "Approve documents only", "Business documents reviewed once");
      await page.getByText("Documents approved. Membership was not changed.", { exact: true }).first().waitFor();
      const active = await db.collection("businessmemberships").findOne({ _id: business._id });
      assert.equal(active.verification, "approved"); assert.ok(active.expiresAt > new Date());
      assert.equal((await db.collection("users").findOne({ _id: owner._id })).dealerInfo.verified, true);
      const provider = await db.collection("inspectionproviders").findOne({ owner: owner._id });
      assert.ok(provider); assert.equal(provider.setupComplete, false);
      await page.screenshot({ path: `${output}/unified-review-approved-${width}.png`, fullPage: true });
      await page.goto(`${origin}/admin/settings?tab=memberships&view=members&owner=${owner._id}`);
      const termCard = page.getByRole("article").filter({ hasText: owner.email });
      await termCard.getByText("active", { exact: true }).waitFor();
      assert.equal(await termCard.getByRole("radio", { name: /^Approve/ }).count(), 0);
      await termCard.getByRole("button", { name: "Suspend membership", exact: true }).click();
      await termCard.getByLabel("Decision reason", { exact: true }).fill("UI suspension check");
      await termCard.getByRole("button", { name: "Confirm suspended", exact: true }).click();
      await termCard.getByText("suspended", { exact: true }).waitFor();
      await termCard.getByRole("button", { name: "Reactivate membership", exact: true }).click();
      await termCard.getByLabel("Decision reason", { exact: true }).fill("UI reactivation check");
      await termCard.getByRole("button", { name: "Confirm enabled", exact: true }).click();
      await termCard.getByText("active", { exact: true }).waitFor();
      assert.equal(+(await db.collection("businessmemberships").findOne({ _id: business._id })).expiresAt, +active.expiresAt);
      await page.screenshot({ path: `${output}/unified-membership-${width}.png`, fullPage: true });
      await page.goto(`${origin}/admin/payments?owner=${owner._id}`);
      await page.getByRole("heading", { name: "All transactions", exact: true }).waitFor();
      await page.getByRole("cell", { name: "paid", exact: true }).waitFor();
      await page.getByRole("cell", { name: "PKR 5,000.00", exact: true }).waitFor();
      assert.equal((await db.collection("paymentorders").findOne({ _id: order._id })).fulfillment.status, "active");
      await page.screenshot({ path: `${output}/unified-payments-${width}.png`, fullPage: true });
      await page.goto(`${origin}/admin/inspection-marketplace`);
      await page.getByRole("button", { name: "Providers", exact: true }).click();
      await page.getByRole("searchbox", { name: "Find providers", exact: true }).fill(business.name);
      await page.getByText(business.name, { exact: true }).waitFor();
      await page.screenshot({ path: `${output}/unified-auto-provider-${width}.png`, fullPage: true });
      await context.clearCookies(); await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
      await page.goto(`${origin}/login`);
      await page.getByPlaceholder("Enter your email", { exact: true }).fill(owner.email);
      await page.getByPlaceholder("Enter your password", { exact: true }).fill(password);
      await page.getByRole("button", { name: "Sign In", exact: true }).click();
      await page.waitForURL(/dealer\/dashboard/);
      await page.getByRole("heading", { name: "Overview", exact: true }).first().waitFor();
      const result = await page.evaluate(async () => {
        const headers = { Authorization: `Bearer ${localStorage.getItem("token")}` };
        return (await (await fetch("/api/business-membership/me", { headers })).json()).data.eligibility;
      });
      assert.equal(result.auctions, true); assert.equal(result.inspections, true);
      assert.equal(await db.collection("inspectionproviders").countDocuments({ owner: owner._id }), 1);
      return { membershipActive: true, paymentAmountPaisas: 500000, termNotExtendedBySuspendReactivate: true, providerCount: 1, providerPublic: false,
        auctions: result.auctions, inspections: result.inspections, database: db.databaseName };
    });
    await run("admin-platform-settings-plan-edit-updates-client", async (page, context) => {
      failures.clear(); requests.clear();
      const name = `UI catalogue ${width} ${prefix}`, plans = db.collection("businessmembershipplans");
      // SELLO sells one plan. Local plans already on sale are closed for this check and put back afterwards.
      const onSale = (await plans.find({ active: true }).toArray()).map(plan => plan._id);
      plansOnSale.push(...onSale);
      await plans.updateMany({ _id: { $in: onSale } }, { $set: { active: false } });
      await page.addInitScript(({ token, user }) => {
        if (window !== window.top || window.name === "fixture-loaded") return;
        window.name = "fixture-loaded"; localStorage.setItem("token", token); localStorage.setItem("user", JSON.stringify(user));
      }, { token: token(admin), user: { _id: String(admin._id), role: "admin" } });
      await page.goto(`${origin}/admin/settings?tab=memberships`);
      await page.getByRole("button", { name: "Set up the plan", exact: true }).click();
      await page.getByLabel("Name", { exact: true }).fill(name);
      await page.getByLabel("Price (PKR)", { exact: true }).fill("121");
      await page.getByLabel("Length (days)", { exact: true }).fill("30");
      await page.getByLabel("On sale", { exact: true }).check();
      await page.getByRole("button", { name: "Save plan", exact: true }).click();
      await page.getByText("Plan saved.", { exact: true }).waitFor();
      const row = page.locator("p").filter({ hasText: name }).locator("../..");
      await row.getByRole("button", { name: "Edit", exact: true }).click();
      await page.getByLabel("Price (PKR)", { exact: true }).fill("143");
      await page.getByLabel("Length (days)", { exact: true }).fill("45");
      // Delay transport only: the list still comes from the real API/database.
      // Reopening a stale row here used to overwrite the saved price/duration.
      let releaseList, listStarted, listForwarded;
      const listGate = new Promise(resolve => { releaseList = resolve; });
      const listRequest = new Promise(resolve => { listStarted = resolve; });
      const listHandled = new Promise(resolve => { listForwarded = resolve; });
      const listPattern = /\/api\/admin\/business-membership(?:\?|$)/;
      await context.route(listPattern, async route => { listStarted(); await listGate; try { await route.continue(); } finally { listForwarded(); } });
      try {
        await page.getByRole("button", { name: "Save plan", exact: true }).click();
        await listRequest;
        assert.equal(await row.getByRole("button", { name: "Edit", exact: true }).isDisabled(), true);
      } finally { releaseList(); await listHandled; await context.unroute(listPattern); }
      await row.getByText(/PKR 143/).waitFor();
      await row.getByRole("button", { name: "Edit", exact: true }).click();
      await page.getByLabel("On sale", { exact: true }).uncheck();
      await page.getByRole("button", { name: "Save plan", exact: true }).click();
      await page.getByText("No plan is on sale. Businesses cannot buy a membership until you set one.", { exact: true }).waitFor();
      await page.getByText("Earlier plans", { exact: true }).click();
      await row.getByText(/Closed/).waitFor();
      const publicPlans = await page.evaluate(async () => (await (await fetch("/api/business-membership/plans")).json()).data);
      assert.equal(publicPlans.some(plan => plan.name === name), false);
      await row.getByRole("button", { name: "Edit", exact: true }).click();
      await page.getByLabel("On sale", { exact: true }).check();
      await page.getByRole("button", { name: "Save plan", exact: true }).click();
      await row.getByText(/On sale/).waitFor();
      const plan = await db.collection("businessmembershipplans").findOne({ name, _testRunPrefix: prefix });
      assert.equal(plan.pricePaisas, 14300); assert.equal(plan.durationDays, 45); assert.equal(plan.active, true);
      await page.screenshot({ path: `${output}/unified-catalogue-${width}.png`, fullPage: true });
      const owner = await insert("users", { name: "Catalogue dealer", email: `${prefix}.${width}.catalogue@example.test`, role: "dealer", status: "active", isEmailVerified: true, password: hash, dealerInfo: { verified: false, membershipEligibilityRequired: true } });
      await insert("businessmemberships", { owner: owner._id, kind: "dealer", name: "Catalogue business", verification: "pending", membership: "enabled", disabledTools: [], history: [], createdAt: new Date() });
      await context.clearCookies(); await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
      await page.goto(`${origin}/login`);
      await page.getByPlaceholder("Enter your email", { exact: true }).fill(owner.email);
      await page.getByPlaceholder("Enter your password", { exact: true }).fill(password);
      await page.getByRole("button", { name: "Sign In", exact: true }).click();
      await page.waitForURL(/dealer\/dashboard/);
      await page.goto(`${origin}/dealer/dashboard?tab=membership`);
      const consent = page.getByRole("button", { name: "Got it", exact: true });
      if (await consent.isVisible()) await consent.click();
      await page.getByRole("heading", { name: `${name} · 45 days`, exact: true }).waitFor();
      const offer = page.getByRole("article").filter({ hasText: name });
      await offer.getByText("PKR 143", { exact: true }).waitFor();
      // Payment opens only after the documents are approved.
      await offer.getByText("You can pay after SELLO approves your documents.", { exact: true }).waitFor();
      assert.equal(await db.collection("paymentorders").countDocuments({ buyer: owner._id }), 0);
      return { planPricePaisas: 14300, durationDays: 45, active: true, clientPrice: "PKR 143", automaticFreeTerm: false };
    });
    await run("admin-platform-refund-review-lives-in-payments", async page => {
      failures.clear(); requests.clear();
      const booking = await insert("marketplaceinspectionbookings", { customer: dealer._id, provider: new mongoose.Types.ObjectId(), service: new mongoose.Types.ObjectId(), serviceName: `Finance UI ${width} ${prefix}`,
        mode: "onsite", vehicle: { make: "Toyota", model: "Corolla", year: 2020, mileage: 20000 },
        startsAt: new Date(), endsAt: new Date(Date.now() + 3600000), occupiedUntil: new Date(Date.now() + 3600000),
        idempotencyKey: `${prefix}_${width}_booking`, status: "cancelled", basePricePaisas: 100000, totalPaisas: 100000, commissionPaisas: 20000, taxPaisas: 0, providerPayablePaisas: 80000, cancellation: { refundRequired: true }, createdAt: new Date() });
      const order = await insert("paymentorders", { buyer: dealer._id, type: "inspection_booking", target: booking._id, product: new mongoose.Types.ObjectId(), amountPaisas: 100000, currency: "PKR",
        status: "paid", productSnapshot: { name: booking.serviceName }, payment: { verifiedAt: new Date() }, idempotencyKey: `${prefix}_${width}_refund`, createdAt: new Date() });
      await db.collection("marketplaceinspectionbookings").updateOne({ _id: booking._id, _testRunPrefix: prefix }, { $set: { order: order._id } });
      await page.addInitScript(({ token, user }) => {
        if (window !== window.top || window.name === "fixture-loaded") return;
        window.name = "fixture-loaded"; localStorage.setItem("token", token); localStorage.setItem("user", JSON.stringify(user));
      }, { token: token(admin), user: { _id: String(admin._id), role: "admin" } });
      await page.goto(`${origin}/admin/payments?booking=${booking._id}`);
      await page.getByRole("heading", { name: "Inspection payment review", exact: true }).waitFor();
      const reference = `${prefix}_${width}_manual_fixture`;
      await page.getByLabel("External refund transfer reference", { exact: true }).fill(reference);
      await page.getByRole("button", { name: "Record for review", exact: true }).click();
      await page.getByText("External refund recorded for independent review.", { exact: true }).waitFor();
      const updated = await db.collection("paymentorders").findOne({ _id: order._id });
      assert.equal(updated.status, "paid"); assert.equal(updated.inspectionRefund.status, "needs_review");
      assert.equal(updated.inspectionRefund.manualReference, reference);
      return { controlledManualReference: true, paymentStatus: "paid", refundStatus: "needs_review", fundsTransferred: false, gatewayCalled: false };
    });
    await run("cached-token-must-not-lock-login", async page => {
      await page.addInitScript(() => {
        if (window !== window.top) return;
        localStorage.setItem("token", "stale-token-from-an-older-session");
        localStorage.setItem("user", JSON.stringify({ _id: "cached-old-account" }));
      });
      await page.goto(`${origin}/login`);
      await page.getByPlaceholder("Enter your email", { exact: true }).waitFor();
      await page.waitForTimeout(1200); assert.equal(new URL(page.url()).pathname, "/login");
      await page.getByPlaceholder("Enter your email", { exact: true }).fill(dealer.email);
      await page.getByPlaceholder("Enter your password", { exact: true }).fill(password);
      await page.getByRole("button", { name: "Sign In", exact: true }).click();
      await page.waitForURL(/dealer\/dashboard/);
      const identity = await page.evaluate(async () => {
        const response = await fetch("/api/users/me", { headers: { Authorization: `Bearer ${localStorage.getItem("token")}` } });
        return (await response.json()).data?._id;
      });
      assert.equal(identity, String(dealer._id));
    });
    await run("approval-feedback-at-the-action", async page => {
      const business = await insert("businessmemberships", { owner: dealer._id, kind: "dealer", name: `Missing evidence ${width}`,
        verification: "pending", membership: "enabled", history: [], disabledTools: [], createdAt: new Date() });
      // Deliberately no evidence: reproduce the recording without bypassing verification.
      await page.addInitScript(({ token, user }) => {
        if (window !== window.top || window.name === "fixture-loaded") return;
        window.name = "fixture-loaded";
        localStorage.setItem("token", token); localStorage.setItem("user", JSON.stringify(user));
      }, { token: token(admin), user: { ...admin, _id: String(admin._id) } });
      try {
        await page.goto(`${origin}/admin/business-membership`);
        await page.getByRole("textbox", { name: "Business name", exact: true }).fill(dealer.email);
        await page.getByRole("button", { name: "Search", exact: true }).click();
        const card = page.getByRole("article").filter({ hasText: dealer.email });
        // Without documents the approval is not offered, and the server refuses it too.
        await card.getByText(/^Business verification documents have not been submitted\./).waitFor();
        assert.equal(await card.getByRole("radio", { name: /^Approve/ }).count(), 0);
        const message = "The dealer must submit business verification documents before approval.";
        const refused = await fetch(`${origin}/api/admin/business-membership/${business._id}`, { method: "PATCH",
          headers: { Authorization: `Bearer ${token(admin)}`, "Content-Type": "application/json" }, body: JSON.stringify({ verification: "approved", reason: "Documents reviewed" }) });
        assert.equal(refused.status, 409); assert.equal((await refused.json()).message, message);
        // Documents that disappear after the page was opened must show the failure beside the action.
        const documents = { inspectionApplication: { submittedAt: new Date(), path: "secp", representative: "Local QA", documentKinds: ["proof"] } };
        const mine = { _id: business._id, _testRunPrefix: prefix };
        await db.collection("businessmemberships").updateOne(mine, { $set: documents });
        const reopen = async () => {
          await page.reload();
          await page.getByRole("textbox", { name: "Business name", exact: true }).fill(dealer.email);
          await page.getByRole("button", { name: "Search", exact: true }).click();
          await card.getByRole("radio", { name: /^Approve documents only/ }).waitFor();
        };
        await reopen();
        await db.collection("businessmemberships").updateOne(mine, { $unset: { inspectionApplication: 1 } });
        const response = page.waitForResponse(r => r.request().method() === "PATCH" && r.url().includes(`/business-membership/${business._id}`));
        await decide(card, "Approve documents only", "Documents reviewed");
        const rejected = await response; assert.equal(rejected.status(), 409);
        assert.equal((await rejected.json()).message, message);
        const alert = card.getByRole("alert").filter({ hasText: message });
        await alert.waitFor();
        await page.waitForFunction(() => document.activeElement?.getAttribute("role") === "alert");
        const bounds = await alert.boundingBox();
        assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 844, "Failure must be visible beside the action, including on mobile");
        assert.ok(await alert.evaluate(node => {
          const r = node.getBoundingClientRect();
          return node.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        }), "Floating notices must not cover the failure message");
        await page.screenshot({ path: `${output}/approval-error-visible-${width}.png` });
        assert.equal((await db.collection("businessmemberships").findOne({ _id: business._id })).verification, "pending");
        // Fixture preparation only; Admin approval itself still goes through the button.
        await db.collection("businessmemberships").updateOne(mine, { $set: documents });
        await reopen();
        await decide(card, "Approve documents only", "Documents reviewed");
        await page.getByText("Documents approved. Membership was not changed.", { exact: true }).first().waitFor();
        const updated = await db.collection("businessmemberships").findOne({ _id: business._id });
        assert.equal(updated.verification, "approved"); assert.equal(updated.expiresAt, undefined);
      } finally {
        await db.collection("businessmemberships").deleteOne({ _id: business._id, _testRunPrefix: prefix });
      }
    });
    }
  }
});
