import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import { once } from "node:events";
import { readFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { redirectTermsAliases } from "../middlewares/termsRedirect.js";
import { getRouteSeo, staticSeoPaths } from "../../client/src/utils/routeSeo.js";

const paths = ["/terms-condition", "/terms-condition/", "/terms-and-conditions", "/terms-and-conditions/", "/terms-conditions/"];
const source = path => readFile(new URL("../../" + path, import.meta.url), "utf8");

test("Terms aliases permanently redirect once, preserve query strings, and leave unrelated requests alone", async t => {
  const app = express(); app.use(redirectTermsAliases); app.get("/terms-conditions", (_req, res) => res.send("Canonical Terms"));
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening");
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  for (const path of paths) for (const method of ["GET", "HEAD"]) {
    const response = await fetch(origin + path + "?from=signup&next=%2Fprofile", { method, redirect: "manual" });
    assert.equal(response.status, 301); assert.equal(response.headers.get("location"), "/terms-conditions?from=signup&next=%2Fprofile");
    const canonical = await fetch(origin + response.headers.get("location"), { method, redirect: "manual" });
    assert.equal(canonical.status, 200); assert.equal(canonical.headers.get("location"), null);
  }
  assert.equal((await fetch(origin + "/terms-condition-extra", { redirect: "manual" })).status, 404);
  assert.equal((await fetch(origin + "/terms-condition", { method: "POST", redirect: "manual" })).status, 404);
});

test("Terms has one canonical SEO/build route and old internal links use it directly", async () => {
  const canonical = getRouteSeo("/terms-conditions");
  for (const path of paths) assert.deepEqual(getRouteSeo(path), canonical);
  assert.equal(staticSeoPaths.filter(path => path === "/terms-conditions").length, 1);
  for (const path of ["/terms-condition", "/terms-and-conditions"]) assert.equal(staticSeoPaths.includes(path), false);
  const renderer = await source("client/scripts/render-static-html.js");
  for (const path of ["/terms-condition", "/terms-and-conditions"]) assert.equal(renderer.includes(`"${path}"`), false);
  const routes = await source("client/src/routes/AppRouter.jsx"); assert.equal((routes.match(/element={<TermsCondition \/>}/g) || []).length, 1);
  for (const file of ["client/src/pages/auth/SignUp.jsx", "client/src/pages/auth/DealerSignup.jsx", "client/index.html"]) assert.equal((await source(file)).includes('"/terms-condition"'), false);
});

test("static-host and Nginx redirects agree and run before SPA fallback", async () => {
  const rules = await source("client/public/_redirects"), nginx = await source("client/deploy/nginx-sello.conf.sample");
  for (const path of paths) {
    assert.ok(rules.includes(`${path}  /terms-conditions  301`));
    assert.ok(rules.indexOf(`${path}  `) < rules.indexOf("/*  /app-shell.html"));
    assert.ok(nginx.includes(`location = ${path} { return 301 /terms-conditions$is_args$args; }`));
  }
  // The web server, the static host and the app send every old address to the same place.
  const { CATEGORY_TYPES, OLD_ADDRESSES, categorySlug } = await import("../../client/src/utils/listingUrl.js");
  for (const [old, right] of Object.entries(OLD_ADDRESSES)) {
    assert.ok(rules.includes(`${old}  ${right}  301`), old);
    assert.ok(nginx.split("\n").some(line => line.includes(old) && line.includes(`return 301 ${right}`)), old);
  }
  for (const one of ["car", "bike", "e-bike", "bus", "truck", "van"]) {
    assert.ok(Object.hasOwn(CATEGORY_TYPES, categorySlug(one)));
    assert.ok(rules.includes(`/listings/${one}  /listings/${categorySlug(one)}  301`)); assert.ok(nginx.includes(`^/listings/${one}/?$ { return 301 /listings/${categorySlug(one)}$is_args$args; }`));
  }
  assert.ok(nginx.includes("try_files /terms-conditions/index.html /app-shell.html;"));
  // The web server asks the API about every vehicle, so a deleted one is never sent from its old file.
  assert.ok(nginx.includes("location ^~ /cars/      { try_files /.made-by-the-api @vehicle; }"));
});

test("Terms redirects and a single content page work in the real browser at desktop and mobile", { skip: process.env.SELLO_TERMS_BROWSER !== "true", timeout: 120000 }, async t => {
  const uri = "mongodb://127.0.0.1:27151/sello_test?directConnection=true&replicaSet=partner-qa";
  Object.assign(process.env, { SELLO_FEATURED_SANDBOX: "true", NODE_ENV: "development", MONGO_URI: uri, ENABLE_EMAIL_NOTIFICATIONS: "false" });
  const { default: mongoose } = await import("mongoose");
  const client = await new mongoose.mongo.MongoClient(uri, { serverSelectionTimeoutMS: 5000 }).connect();
  assert.equal(client.db().databaseName, "sello_test"); assert.equal((await client.db().command({ hello: 1 })).setName, "partner-qa"); mongoose.connection.setClient(client);
  const { app } = await import("../app.js"); const server = app.listen(0, "127.0.0.1"); await once(server, "listening");
  const origin = `http://127.0.0.1:${server.address().port}`;
  const { preview } = await import("../../client/node_modules/vite/dist/node/index.js");
  const previous = process.cwd(); const root = fileURLToPath(new URL("../../client/", import.meta.url)); process.chdir(root);
  const vite = await preview({ root, mode: "sandbox", preview: { host: "127.0.0.1", port: 0, proxy: { "/api": { target: origin }, "/socket.io": { target: origin, ws: true } } } });
  const browserOrigin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  const { chromium } = await import("playwright"); const browser = await chromium.launch({ headless: true });
  const out = fileURLToPath(new URL("../../qa-evidence/terms-canonical/", import.meta.url)); await mkdir(out, { recursive: true });
  t.after(async () => { await browser.close(); vite.httpServer.closeAllConnections(); await new Promise(resolve => vite.httpServer.close(resolve)); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); process.chdir(previous); await mongoose.disconnect(); });
  for (const width of [1366, 390]) await t.test(`${width}: direct HTTP 301 and client routing converge without losing query or fragment`, async () => {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    await context.route(/^https:\/\/pagead2\.googlesyndication\.com\//, route => route.fulfill({ contentType: "application/javascript", body: "/* cosmetic QA fixture */" }));
    const page = await context.newPage(); page.setDefaultTimeout(20000);
    try {
      for (const path of paths) {
        const response = await fetch(origin + path + "?from=legacy", { redirect: "manual" }); assert.equal(response.status, 301); assert.equal(response.headers.get("location"), "/terms-conditions?from=legacy");
        // Vite preview intentionally has no server redirect: this executes the real React fallback.
        await page.goto(browserOrigin + path + "?from=legacy#terms", { waitUntil: "domcontentloaded" });
        await page.waitForURL(url => url.pathname === "/terms-conditions");
        assert.equal(new URL(page.url()).search, "?from=legacy"); assert.equal(new URL(page.url()).hash, "#terms");
        await page.getByRole("heading", { name: "Terms & Conditions – Sello.pk", exact: true }).waitFor();
        assert.equal(await page.getByRole("heading", { name: "Terms & Conditions – Sello.pk", exact: true }).count(), 1);
        await page.waitForFunction(() => document.querySelector('link[rel="canonical"]')?.href === "https://sello.pk/terms-conditions");
        assert.equal(await page.locator('link[rel="canonical"]').getAttribute("href"), "https://sello.pk/terms-conditions");
      }
      await page.screenshot({ path: out + `canonical-${width}.png`, fullPage: true });
      const canonical = await fetch(origin + "/terms-conditions", { redirect: "manual" }); assert.equal(canonical.status, 200); assert.equal(canonical.headers.get("location"), null);
    } finally { await context.close(); }
  });
});

test("analytics events are sent once, only after success and consent, and never with personal details", async () => {
  const sent = [], kept = new Map(), saved = { window: globalThis.window, localStorage: globalThis.localStorage };
  globalThis.localStorage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) };
  globalThis.window = { location: { hostname: "sello.pk" }, gtag: (...row) => sent.push(row) };
  try {
    const { analyticsMiddleware, trackEvent, trackSellerContact } = await import("../../client/src/utils/analyticsEvents.js");
    const answer = (endpointName, payload, originalArgs, end = "fulfilled") => analyticsMiddleware()((action) => action)({ type: `api/executeMutation/${end}`, payload, meta: { arg: { endpointName, originalArgs } } });
    const names = () => sent.splice(0).map(([, name]) => name);
    answer("registerUser", {}); assert.deepEqual(names(), [], "nothing before consent");
    kept.set("sello-cookie-consent-v1", "1");
    window.location.hostname = "localhost"; answer("registerUser", {}); assert.deepEqual(names(), [], "nothing outside the live website");
    window.location.hostname = "sello.pk";
    answer("registerUser", { user: { email: "a@b.pk" } }, { email: "a@b.pk", phone: "03001234567", password: "secret" }); answer("registerUser", {}, {}, "rejected"); answer("registerUser", {}, {}, "pending"); assert.deepEqual(names(), ["sign_up"]);
    answer("loginUser", { user: { role: "individual" } }); answer("loginUser", { user: { role: "admin" } }); answer("loginUser", { data: { codeRequired: true } }); assert.deepEqual(names(), ["login"]);
    answer("googleLogin", { user: { role: "individual" }, isNewUser: true }); answer("googleLogin", { user: { role: "dealer" }, isNewUser: false }); assert.deepEqual(names(), ["sign_up", "login"]);
    const form = new FormData(); for (const [key, value] of Object.entries({ make: "Honda", model: "Civic", year: "2016", contactNumber: "03001234567", vehicleType: "Car" })) form.append(key, value);
    answer("createCar", {}, form); assert.deepEqual(sent[0][2], { vehicle_type: "Car", make: "Honda", model: "Civic", year: 2016, send_to: "G-81SP569LXT" }); assert.deepEqual(names(), ["ad_posted"]);
    answer("createValuation", { insufficient: true }, { category: "Bike" }); assert.deepEqual(names(), [], "no estimate is not a finished estimate");
    answer("createValuation", { estimation: {} }, { category: "Bike", make: "Honda" }); answer("placeBid", {}, { amount: 1 }); assert.deepEqual(names(), ["estimator_complete", "auction_bid"]);
    answer("startFeaturedCheckout", { url: "x" }, "order1"); answer("getFeaturedOrder", { _id: "order1", status: "awaiting_payment" }); assert.deepEqual(names(), [], "opening Safepay is not a payment");
    answer("getFeaturedOrder", { _id: "order1", status: "paid", amountPaisas: 150000 }); assert.equal(sent[0][2].value, 1500); answer("getFeaturedOrder", { _id: "order1", status: "paid", amountPaisas: 150000 }); assert.deepEqual(names(), ["payment_success", "featured_purchase"], "one payment is counted once");
    answer("bookInspectionVisit", { id: "visit1", status: "held" }); answer("myInspectionVisits", [{ id: "visit1", paymentStatus: "paid", totalPaisas: 300000 }, { id: "old", paymentStatus: "paid" }]); answer("bookInspectionVisit", { id: "visit2", status: "confirmed" });
    assert.deepEqual(names(), ["payment_success", "inspection_booking_complete", "inspection_booking_complete"]);
    answer("businessCheckout", { url: "x" }); answer("myBusinessMembership", { orders: [{ _id: "m1", status: "awaiting_payment" }, { _id: "m0", status: "paid", amountPaisas: 1 }] }); assert.deepEqual(names(), []);
    answer("myBusinessMembership", { orders: [{ _id: "m1", status: "paid", amountPaisas: 500000 }] }); assert.deepEqual(names(), ["payment_success"]);
    trackSellerContact("whatsapp", { make: "Honda", contactNumber: "03001234567" }); trackSellerContact("phone", {}); assert.doesNotMatch(JSON.stringify(sent), /0300/); assert.deepEqual(names(), ["whatsapp_click", "contact_seller", "phone_click", "contact_seller"]);
    trackEvent("search_vehicle", { search: "03001234567", email: "a@b.pk", cnic: "1", results: 3 }); assert.deepEqual(sent[0][2], { results: 3, send_to: "G-81SP569LXT" });
  } finally { Object.assign(globalThis, saved); if (saved.window === undefined) delete globalThis.window; if (saved.localStorage === undefined) delete globalThis.localStorage; }
});
