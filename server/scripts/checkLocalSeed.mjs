// Explicit local verification; never imported by the production server.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import mongoose from "mongoose";
import { chromium } from "playwright";
import { localSeed, marker, seedId, validateLocalSeedUri } from "./localSeed.js";

const uri = process.env.SELLO_TEST_URI;
assert.equal(validateLocalSeedUri(uri, process.env.NODE_ENV), "sello_test");
assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:27151\/sello_test\?/);
const client = new mongoose.mongo.MongoClient(uri);
await client.connect();
const db = client.db();
assert.equal(db.databaseName, "sello_test");
const hello = await db.command({ hello: 1 });
assert.equal(hello.setName, "partner-qa");
assert.equal(hello.isWritablePrimary, true);
const artifacts = await mkdtemp(join(tmpdir(), "sello-local-seed-"));
const results = [], diagnostics = [];
let browser;
const unmarkedSnapshot = async () => {
  const snapshot = {};
  for (const { name } of await db.listCollections({}, { nameOnly: true }).toArray()) {
    if (name.startsWith("system.")) continue;
    const records = await db.collection(name).find({ _localSeedSource: { $ne: marker._localSeedSource } }).sort({ _id: 1 }).toArray();
    snapshot[name] = createHash("sha256").update(JSON.stringify(records)).digest("hex");
  }
  return snapshot;
};
const record = async (name, width, action, page) => {
  try { const actual = await action(); results.push({ name, width, status: "PASS", actual }); }
  catch (error) { results.push({ name, width, status: "FAIL", actual: error.message.slice(0, 500) }); }
  const screenshotName = name === "booking-after" ? "booking-confirmation" : name;
  if (page) await page.screenshot({ path: join(artifacts, `${width}-${screenshotName.replace(/[^a-zA-Z0-9_-]/g, "-")}.png`), fullPage: true });
  await writeFile(join(artifacts, "results.json"), JSON.stringify({ results, diagnostics }, null, 2));
};
try {
  const before = await unmarkedSnapshot();
  await localSeed({ uri, unseed: true });
  assert.deepEqual(await unmarkedSnapshot(), before, "Unseed must not modify any unmarked document.");
  results.push({ name: "unseed-isolation", status: "PASS", actual: "All unmarked document hashes unchanged" });
  const first = await localSeed({ uri });
  const second = await localSeed({ uri });
  assert.ok(Object.values(second.counts).every((value) => value === 0));
  results.push({ name: "seed-idempotency", status: "PASS", actual: first.counts });
  // Reproduce the reported missing catalogue with real, marked database data only.
  await db.collection("categories").deleteMany(marker);
  browser = await chromium.launch({ channel: "chrome" });
  for (const width of [1366, 390]) {
    const page = await browser.newPage({ viewport: { width, height: width === 1366 ? 900 : 844 } });
    await page.goto("http://localhost:5173/car-inspection");
    await page.getByRole("article").filter({ hasText: "[Local] Okara office" }).getByRole("button", { name: "Book inspection", exact: true }).click();
    await page.getByText("No makes available", { exact: true }).waitFor();
    await page.getByText("Vehicle and provider", { exact: true }).scrollIntoViewIfNeeded();
    await page.getByRole("combobox", { name: /^Make/ }).click();
    await page.screenshot({ path: join(artifacts, `${width}-booking-before.png`) });
    await page.close();
  }
  await localSeed({ uri });
  const readme = await readFile(new URL("../docs/local-seed.md", import.meta.url), "utf8");
  const password = /Local-only password: `([^`]+)`/.exec(readme)[1];
  for (const width of [1366, 390]) {
    const context = await browser.newContext({ viewport: { width, height: width === 1366 ? 900 : 844 }, reducedMotion: "reduce" });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    page.on("pageerror", (error) => diagnostics.push({ width, page: new URL(page.url()).pathname, type: "pageerror", message: error.message }));
    page.on("console", (event) => { if (event.type() === "error") diagnostics.push({ width, page: new URL(page.url()).pathname, type: "console", message: event.text() }); });
    page.on("response", (response) => { if (response.status() >= 400) diagnostics.push({ width, page: new URL(page.url()).pathname, type: "http", status: response.status(), path: new URL(response.url()).pathname }); });
    page.on("requestfailed", (request) => diagnostics.push({ width, page: new URL(page.url()).pathname, type: "requestfailed",
      path: new URL(request.url()).pathname, message: request.failure()?.errorText, expected: request.failure()?.errorText === "net::ERR_ABORTED" }));
    const login = async (account) => {
      await context.clearCookies();
      await page.goto("http://localhost:5173/login");
      await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
      await page.reload();
      await page.getByPlaceholder("Enter your email").fill(account.email);
      await page.getByPlaceholder("Enter your password").fill(password);
      const response = page.waitForResponse((r) => r.url().endsWith("/auth/login") && r.request().method() === "POST");
      await page.getByRole("button", { name: "Sign In", exact: true }).click();
      assert.equal((await response).status(), 200);
      await page.waitForURL((url) => url.pathname !== "/login");
    };
    for (const account of first.logins) await record(`login-${account.role}`, width, async () => {
      await login(account);
      if (account.role === "admin") {
        await page.goto("http://localhost:5173/admin/business-membership");
        await page.getByText("[Local] dealer-b business", { exact: false }).first().waitFor();
        await page.locator("p").filter({ hasText: /^Auctions (available|unavailable)/ }).filter({ visible: true }).first().waitFor();
        await page.getByText("[Local] Business monthly", { exact: false }).first().waitFor();
      } else if (account.role.startsWith("dealer")) {
        await page.goto("http://localhost:5173/dealer/dashboard");
        const token = await page.evaluate(() => localStorage.getItem("token"));
        const response = await context.request.get("http://localhost:5173/api/users/auction-access/status", { headers: { Authorization: `Bearer ${token}` } });
        assert.equal(response.status(), 200);
        const eligibility = (await response.json()).data.dealerFeatureEligibility;
        assert.equal(eligibility.auctions, ["dealer-a", "dealer-d"].includes(account.role));
        assert.equal(eligibility.inspections, account.role === "dealer-a");
        if (account.role === "dealer-a") {
          if (width === 390) await page.getByRole("button", { name: "Open menu", exact: true }).click();
          await page.getByRole("button", { name: "Vehicle Inspections", exact: true }).waitFor();
          await page.getByRole("button", { name: /^Auctions/ }).first().waitFor();
        }
        if (["dealer-b", "dealer-c"].includes(account.role)) {
          await page.goto("http://localhost:5173/business-membership");
          await page.getByText(`Business verification · ${account.role === "dealer-b" ? "pending" : "rejected"}`, { exact: true }).waitFor();
          if (account.role === "dealer-c") await page.getByText(/business registration document is unreadable/).waitFor();
        }
        if (account.role === "dealer-e") assert.equal(await page.getByRole("button", { name: "Vehicle Inspections", exact: true }).count(), 0);
      } else if (account.role === "free") {
        await page.goto("http://localhost:5173/business-membership");
        await page.getByRole("button", { name: "Apply as a dealer", exact: true }).waitFor();
      } else if (account.role === "inspector") {
        await page.goto("http://localhost:5173/garage/dashboard");
        await page.getByRole("heading", { name: "Garage Dashboard", exact: true }).waitFor();
        await page.getByText("Business verification · approved", { exact: true }).waitFor();
      } else if (account.role === "customer") {
        await page.goto("http://localhost:5173/car-inspection");
        await page.getByText("Report ready", { exact: true }).first().waitFor();
        await page.getByRole("button", { name: "View inspection report", exact: true }).first().click();
        await page.getByRole("heading", { name: "2020 Toyota Corolla", exact: true }).waitFor();
      }
      return "Browser password login and expected state confirmed";
    }, page);
    // Reuse customer login from the account loop by signing in only if needed.
    // Each width uses its own customer session for the actual booking.
    await login(first.logins.find((account) => account.role === "customer"));
    await record("booking-after", width, async () => {
      await page.goto("http://localhost:5173/car-inspection");
      await page.getByRole("article").filter({ hasText: "[Local] Okara office" }).getByRole("button", { name: "Book inspection", exact: true }).click();
      const model = page.getByRole("combobox", { name: /^Model/ });
      assert.equal(await model.getAttribute("aria-disabled"), "true");
      for (const [field, value] of [["Make", "Toyota"], ["Model", "Corolla"], ["Year", "2020"]]) {
        await page.getByRole("combobox", { name: new RegExp(`^${field}`) }).click();
        await page.getByRole("option", { name: value, exact: true }).click();
      }
      await page.locator('input[name="service"]').first().check();
      await page.locator('input[name="mode"]').first().check();
      await page.locator('input[name="time"]').first().check();
      await page.getByLabel("Your name", { exact: true }).fill("Local seed browser customer");
      await page.getByLabel("Phone number", { exact: true }).fill("+923001112233");
      await page.getByText("Vehicle and provider", { exact: true }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: join(artifacts, `${width}-booking-after.png`) });
      const reserved = page.waitForResponse((r) => r.url().endsWith("/inspection-marketplace/bookings") && r.request().method() === "POST");
      await page.getByRole("button", { name: "Confirm free booking", exact: true }).click();
      const response = await reserved;
      assert.equal(response.status(), 201);
      const booking = (await response.json()).data;
      const stored = await db.collection("marketplaceinspectionbookings").findOne({ _id: new mongoose.Types.ObjectId(booking.id), customer: seedId("user:customer") });
      assert.ok(stored);
      await db.collection("marketplaceinspectionbookings").updateOne({ _id: stored._id, customer: seedId("user:customer") }, { $set: { ...marker, _localSeedKey: `browser-booking:${width}` } });
      assert.equal(stored.vehicle.make, "Toyota"); assert.equal(stored.vehicle.model, "Corolla"); assert.equal(stored.vehicle.year, 2020);
      return `Booking persisted: ${booking.id}`;
    }, page);
    for (const path of ["/car-inspection", "/privacy-policy", "/refund-policy", "/service-policy", "/terms", "/listings", "/auctions", `/auctions/car-detail?id=${seedId("lot:0")}`, `/auctions/car-detail?id=${seedId("lot:2")}`, "/"]) {
      await record(`public-${path.replaceAll("/", "") || "home"}`, width, async () => {
        await page.evaluate(() => sessionStorage.clear());
        await page.goto(`http://localhost:5173${path}`);
        await page.locator("main").first().waitFor();
        assert.doesNotMatch(await page.locator("body").innerText(), /Something went wrong|Page Not Found/i);
        if (path === "/car-inspection") {
          const list = await context.request.get("http://localhost:5173/api/inspection-marketplace/providers");
          const providers = (await list.json()).data.filter((p) => p.name.startsWith("[Local]"));
          assert.equal(providers.length, 3);
          assert.ok(providers.flatMap((p) => p.services).filter((s) => s.description && s.options.some((o) => Number.isFinite(o.totalPaisas))).length >= 8);
          const localOffers = page.getByRole("article").filter({ has: page.getByRole("heading", { name: /^\[Local\] (Okara office|Dealer A inspections|Inspector service centre)$/ }) });
          await localOffers.first().waitFor();
          assert.equal(await localOffers.count(), 3);
          assert.equal(await localOffers.locator("li").count(), 9);
          assert.match(await localOffers.innerText().catch(async () => (await localOffers.allInnerTexts()).join(" ")), /PKR/);
          await page.locator("footer").getByText(/Okara/).first().waitFor();
          assert.match(await page.locator("footer").innerText(), /\+92|03\d/);
        }
        return "Page rendered";
      }, page);
    }
    await context.close();
  }
} finally {
  await browser?.close();
  await client.close();
  await writeFile(join(artifacts, "results.json"), JSON.stringify({ results, diagnostics }, null, 2));
  console.log(JSON.stringify({ artifacts, checks: results.length, pass: results.filter((r) => r.status === "PASS").length,
    failures: results.filter((r) => r.status === "FAIL"), browserDiagnostics: diagnostics.length,
    unexpectedBrowserDiagnostics: diagnostics.filter((event) => !event.expected).length }, null, 2));
  if (results.some((r) => r.status === "FAIL") || diagnostics.some((event) => !event.expected)) process.exitCode = 1;
}
