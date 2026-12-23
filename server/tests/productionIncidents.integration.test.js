import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer as createHttpServer } from "node:http";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";

test("production approval and login recordings: guarded real UI regressions", {
  skip: process.env.SELLO_INCIDENT_BROWSER !== "true", timeout: 300000,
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
  const output = fileURLToPath(new URL(`../../qa-evidence/${prefix}/`, import.meta.url));
  await mkdir(output, { recursive: true });
  const { app } = await import("../app.js");
  for (const model of Object.values(mongoose.models)) {
    const c = model.collection; if (collections.has(c.name)) continue; collections.add(c.name);
    for (const method of ["insertOne", "insertMany"]) {
      const original = c[method].bind(c);
      t.mock.method(c, method, (row, ...args) => original(Array.isArray(row)
        ? row.map(value => ({ ...value, _testRunPrefix: prefix })) : { ...row, _testRunPrefix: prefix }, ...args));
    }
    for (const method of ["updateOne", "findOneAndUpdate"]) {
      const original = c[method].bind(c);
      t.mock.method(c, method, (filter, update, options, ...args) => original(filter, options?.upsert
        ? { ...update, $setOnInsert: { ...update.$setOnInsert, _testRunPrefix: prefix } } : update, options, ...args));
    }
  }
  let http, vite, browser;
  const previous = process.cwd();
  t.after(async () => {
    await browser?.close();
    if (vite?.close) await vite.close();
    else if (vite) { vite.httpServer.closeAllConnections(); await new Promise(resolve => vite.httpServer.close(resolve)); }
    if (http) { http.closeAllConnections(); await new Promise(resolve => http.close(resolve)); }
    for (const name of collections) await db.collection(name).deleteMany({ _testRunPrefix: prefix });
    let remaining = 0;
    for (const name of collections) remaining += await db.collection(name).countDocuments({ _testRunPrefix: prefix });
    await writeFile(`${output}/results.json`, JSON.stringify({ database: db.databaseName, prefix, cleanupRemaining: remaining,
      boundaries: ["JWT fixture login prepares sessions; subsequent actions use real UI and API", "Test gateway injects only HTTP 429/503 failures; all successful authentication and permission checks use the real API", "Paid orders and external refund references are marked local fixtures; no funds are transferred", "Google OAuth and payment gateway not called"], results }, null, 2));
    process.chdir(previous); await mongoose.disconnect(); assert.equal(remaining, 0);
    console.log(`Incident evidence: ${output}`);
  });
  const insert = async (name, data) => {
    collections.add(name); const row = { ...data, _id: new mongoose.Types.ObjectId(), _testRunPrefix: prefix };
    await db.collection(name).insertOne(row); return row;
  };
  const admin = await insert("users", { name: "Incident Admin", email: `${prefix}.admin@example.test`, role: "admin", status: "active" });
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
  const { chromium } = await import("playwright"); browser = await chromium.launch({ headless: true });
  const token = user => jwt.sign({ id: String(user._id), type: "access" }, process.env.JWT_SECRET);
  for (const width of (process.env.SELLO_RECOVERY_WIDTHS ? process.env.SELLO_RECOVERY_WIDTHS.split(",").map(Number) : [1366, 390])) {
    const run = async (name, action) => t.test(`${width}: ${name}`, async () => {
      const context = await browser.newContext({ viewport: { width, height: 844 }, recordVideo: { dir: output } });
      await context.tracing.start({ screenshots: true, snapshots: true });
      const page = await context.newPage(); page.setDefaultTimeout(15000); page.setDefaultNavigationTimeout(60000);
      const errors = []; page.on("pageerror", e => errors.push(e.message));
      const row = { width, name, status: "FAIL" }; results.push(row);
      try { const crossChecks = await action(page, context); if (crossChecks) row.crossChecks = crossChecks; assert.deepEqual(errors, []); row.status = "PASS"; }
      catch (error) { row.error = error.message; throw error; }
      finally {
        await page.screenshot({ path: `${output}/${name}-${width}.png`, fullPage: true });
        await context.tracing.stop({ path: `${output}/${name}-${width}.zip` });
        await context.close(); row.video = await page.video().path();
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
      await page.getByRole("heading", { name: "Dealer account", exact: true }).waitFor();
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
      failures.set("/api/users/me", { remaining: 1, status: 429, retryAfter: "2" });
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
      await page.getByRole("heading", { name: "Dealer account", exact: true }).waitFor();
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
      await page.getByRole("heading", { name: "Dealer account", exact: true }).waitFor();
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
      await card.getByRole("button", { name: "Verification → approved", exact: true }).click();
      await card.getByLabel("Decision reason", { exact: true }).fill("Business documents reviewed once");
      await card.getByRole("button", { name: "Confirm approved", exact: true }).click();
      await page.getByText("Decision recorded.", { exact: true }).first().waitFor();
      const active = await db.collection("businessmemberships").findOne({ _id: business._id });
      assert.equal(active.verification, "approved"); assert.ok(active.expiresAt > new Date());
      assert.equal((await db.collection("users").findOne({ _id: owner._id })).dealerInfo.verified, true);
      const provider = await db.collection("inspectionproviders").findOne({ owner: owner._id });
      assert.ok(provider); assert.equal(provider.setupComplete, false);
      await page.screenshot({ path: `${output}/unified-review-approved-${width}.png`, fullPage: true });
      await page.goto(`${origin}/admin/settings?tab=memberships&view=members&owner=${owner._id}`);
      const termCard = page.getByRole("article").filter({ hasText: owner.email });
      await termCard.getByText("active", { exact: true }).waitFor();
      assert.equal(await termCard.getByRole("button", { name: "Verification → approved", exact: true }).count(), 0);
      await termCard.getByRole("button", { name: "Membership → suspended", exact: true }).click();
      await termCard.getByLabel("Decision reason", { exact: true }).fill("UI suspension check");
      await termCard.getByRole("button", { name: "Confirm suspended", exact: true }).click();
      await termCard.getByText("suspended", { exact: true }).waitFor();
      await termCard.getByRole("button", { name: "Membership → enabled", exact: true }).click();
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
      await page.getByRole("heading", { name: "Dealer account", exact: true }).waitFor();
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
      const name = `UI catalogue ${width} ${prefix}`;
      await page.addInitScript(({ token, user }) => {
        if (window !== window.top || window.name === "fixture-loaded") return;
        window.name = "fixture-loaded"; localStorage.setItem("token", token); localStorage.setItem("user", JSON.stringify(user));
      }, { token: token(admin), user: { _id: String(admin._id), role: "admin" } });
      await page.goto(`${origin}/admin/settings?tab=memberships`);
      await page.getByRole("button", { name: "Add plan", exact: true }).click();
      await page.getByLabel("Name", { exact: true }).fill(name);
      await page.getByLabel("Price (PKR)", { exact: true }).fill("121");
      await page.getByLabel("Duration (days)", { exact: true }).fill("30");
      await page.getByLabel("Active", { exact: true }).check();
      await page.getByRole("button", { name: "Save plan", exact: true }).click();
      await page.getByText("Plan saved.", { exact: true }).waitFor();
      const row = page.locator("p").filter({ hasText: name }).locator("..");
      await row.getByRole("button", { name: "Edit", exact: true }).click();
      await page.getByLabel("Price (PKR)", { exact: true }).fill("143");
      await page.getByLabel("Duration (days)", { exact: true }).fill("45");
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
      await page.getByLabel("Active", { exact: true }).uncheck();
      await page.getByRole("button", { name: "Save plan", exact: true }).click();
      await row.getByText(/Unavailable for purchase/).waitFor();
      const publicPlans = await page.evaluate(async () => (await (await fetch("/api/business-membership/plans")).json()).data);
      assert.equal(publicPlans.some(plan => plan.name === name), false);
      await row.getByRole("button", { name: "Edit", exact: true }).click();
      await page.getByLabel("Active", { exact: true }).check();
      await page.getByRole("button", { name: "Save plan", exact: true }).click();
      await row.getByText(/Available for purchase/).waitFor();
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
      // Wait for catalogue data before checking the optional expansion button.
      // A count immediately after navigation can observe the loading frame.
      await page.getByRole("heading", { name: "Membership plans", exact: true }).waitFor();
      const consent = page.getByRole("button", { name: "Got it", exact: true });
      if (await consent.isVisible()) await consent.click();
      const expandPlans = page.getByRole("button", { name: /^Show all \d+ plans$/ });
      if (await expandPlans.count()) await expandPlans.click();
      await page.getByRole("heading", { name: `${name} · 45 days`, exact: true }).waitFor();
      const offer = page.getByRole("article").filter({ hasText: name });
      await offer.getByText("PKR 143", { exact: true }).waitFor();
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
        await card.getByRole("button", { name: "Verification → approved", exact: true }).click();
        await card.getByLabel("Decision reason", { exact: true }).fill("Documents reviewed");
        const response = page.waitForResponse(r => r.request().method() === "PATCH" && r.url().includes(`/business-membership/${business._id}`));
        await card.getByRole("button", { name: "Confirm approved", exact: true }).click();
        const rejected = await response; assert.equal(rejected.status(), 409);
        const message = "The dealer must submit business verification documents before approval.";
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
        await db.collection("businessmemberships").updateOne({ _id: business._id, _testRunPrefix: prefix }, { $set: {
          inspectionApplication: { submittedAt: new Date(), path: "secp", representative: "Local QA", documentKinds: ["proof"] },
        } });
        // Fixture preparation only; Admin approval itself still goes through the button.
        await card.getByRole("button", { name: "Confirm approved", exact: true }).click();
        await page.getByText("Decision recorded.", { exact: true }).first().waitFor();
        const updated = await db.collection("businessmemberships").findOne({ _id: business._id });
        assert.equal(updated.verification, "approved"); assert.equal(updated.expiresAt, undefined);
      } finally {
        await db.collection("businessmemberships").deleteOne({ _id: business._id, _testRunPrefix: prefix });
      }
    });
    }
  }
});
