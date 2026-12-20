// Local browser verification only. No production URI, phone, gateway or mail access.
import assert from "node:assert/strict";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { chromium } from "playwright";
import { normalizePakistanPhone } from "../../client/src/utils/pakistanPhone.js";

const uri = process.env.SELLO_TEST_URI;
assert.ok(uri, "SELLO_TEST_URI must be set for local browser verification.");
const parsed = new URL(uri);
assert.equal(parsed.protocol, "mongodb:"); assert.equal(parsed.hostname, "127.0.0.1");
assert.equal(parsed.port, "27151"); assert.equal(parsed.pathname, "/sello_test");
const origin = "http://127.0.0.1:5198";
const evidence = join(tmpdir(), "sello-official-contact-evidence");
await mkdir(evidence, { recursive: true });
const client = new mongoose.mongo.MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
await client.connect(); const db = client.db(); assert.equal(db.databaseName, "sello_test");
assert.equal((await db.command({ hello: 1 })).setName, "partner-qa");
const original = await db.collection("settings").findOne({ key: "officialContactPhone" });
assert.equal(original?._localSeedSource, "sello_seed_local_v1", "Refusing to edit an unmarked Admin setting.");
const password = /Local-only password: `([^`]+)`/.exec(await readFile(new URL("../docs/local-seed.md", import.meta.url), "utf8"))[1];
const fake = original.value; assert.equal(normalizePakistanPhone(fake), ["+92", "300", "0000000"].join(""));
const pages = ["/", "/contact", "/about", "/privacy-policy", "/refund-policy", "/service-policy", "/terms-conditions", "/car-inspection"];
const runPrefix = `sello_contact_qa_${randomBytes(6).toString("hex")}`;
const rows = [], tokens = [];
let browser;
try {
  browser = await chromium.launch({ channel: "chrome" });
  for (const width of [1366, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, userAgent: runPrefix });
    await context.route(/https:\/\/(?:www\.)?google\.com\/maps/, r => r.fulfill({ status: 200, contentType: "text/html", body: "<html></html>" }));
    const login = await context.request.post(origin + "/api/auth/login", { data: { email: "local-admin@example.test", password } });
    assert.equal(login.status(), 200); const session = (await login.json()).data;
    for (const c of await context.cookies()) if (c.name === "refreshToken") tokens.push(c.value);
    await context.addInitScript(({ token, user }) => { localStorage.setItem("token", token); localStorage.setItem("user", JSON.stringify(user)); }, { token: session.token, user: session.user });
    const page = await context.newPage();
    for (const [state, value] of [["configured", fake], ["empty", ""], ["restored", fake]]) {
      await page.goto(origin + "/admin/settings");
      const input = page.getByLabel("Official contact number", { exact: true });
      await input.waitFor(); await input.fill(value);
      const response = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/settings") && r.request().postDataJSON()?.key === "officialContactPhone");
      await page.getByRole("button", { name: "Save contact number", exact: true }).click();
      assert.equal((await response).status(), 200);
      const expected = normalizePakistanPhone(value);
      const api = await context.request.get(origin + "/api/public/site-settings");
      assert.deepEqual((await api.json()).data, { officialContactPhone: expected });
      for (const path of pages) {
        const errors = []; const onError = e => errors.push(e.message); page.on("pageerror", onError);
        const fetched = page.waitForResponse(r => r.url().endsWith("/public/site-settings"));
        await page.goto(origin + path); await page.locator("footer").waitFor();
        await fetched;
        if (expected) {
          await page.locator(`footer a[href="tel:${expected}"]`).waitFor();
          await page.locator(`footer a[href="https://wa.me/${expected.slice(1)}"]`).waitFor();
        } else {
          assert.equal(await page.locator('a[href^="tel:"], a[href^="https://wa.me/92"]').count(), 0);
          assert.equal(await page.locator("[data-official-contact]").count(), 0);
          if (path === "/contact") assert.equal(await page.getByRole("heading", { name: "Phone Number", exact: true }).count(), 0);
        }
        if (path === "/contact") {
          await page.waitForFunction(expected => {
            const numbers = [];
            const walk = item => { if (!item || typeof item !== "object") return;
              for (const [key, value] of Object.entries(item)) {
                if (key === "telephone") numbers.push(value);
                else if (value && typeof value === "object") Array.isArray(value) ? value.forEach(walk) : walk(value);
              }
            };
            for (const script of document.querySelectorAll('script[type="application/ld+json"]')) walk(JSON.parse(script.textContent));
            return expected ? numbers.length >= 3 && numbers.every(value => value === expected) : numbers.length === 0;
          }, expected);
        }
        assert.deepEqual(errors, []); page.off("pageerror", onError);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        const shot = join(evidence, `${width}-${state}-${path.slice(1).replaceAll("/", "-") || "home"}.png`);
        if (state !== "restored") await page.screenshot({ path: shot, fullPage: true, animations: "disabled" });
        rows.push({ width, state, path, expected: expected ? "Configured number on Call and WhatsApp" : "No phone line, Call or direct WhatsApp control", actual: "Matched", status: "PASS", screenshot: state !== "restored" ? shot : undefined });
      }
    }
    console.log(JSON.stringify({ width, cases: rows.filter(row => row.width === width).length, status: "PASS" }));
    await context.close();
  }
  await writeFile(join(evidence, "results.json"), JSON.stringify({ rows }, null, 2));
  console.log(JSON.stringify({ cases: rows.length, failed: 0, evidence }));
} finally {
  if (browser) await browser.close();
  await db.collection("settings").replaceOne({ _id: original._id, _localSeedSource: original._localSeedSource }, original);
  if (tokens.length) await db.collection("refreshtokens").deleteMany({ token: { $in: tokens } });
  const auditIds = await db.collection("auditlogs").find({ userAgent: runPrefix }, { projection: { _id: 1 } }).toArray();
  if (auditIds.length) await db.collection("auditlogs").deleteMany({ _id: { $in: auditIds.map(x => x._id) }, userAgent: runPrefix });
  await client.close();
}
