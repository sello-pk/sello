// Explicitly invoked comparison harness; not a production entrypoint or node --test case.
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, writeFile } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import sharp from "../../client/node_modules/sharp/lib/index.js";
import { preview } from "../../client/node_modules/vite/dist/node/index.js";

const roots = { main: "C:/Users/Lenovo/.codex/worktrees/scope-main/sello", feature: "D:/sello-coding-room/sello" };
const artifacts = await mkdtemp(join(tmpdir(), "sello-scope-"));
const prefix = `sello_scope_${randomBytes(6).toString("hex")}`;
const password = randomBytes(18).toString("hex");
const secret = randomBytes(32).toString("hex");
const hosts = {};
const previews = [];
const rows = [], probes = [];
const adminOnly = process.argv.includes("--admin-only");
const theme = process.argv.includes("--dark") ? "dark" : "light";
const safe = (value) => String(value).replace(/https?:\/\/\S+/g, "[URL]").slice(0, 700);
console.log(`Evidence: ${artifacts}`);

async function start(variant) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(SMTP_|TWILIO_|SAFEPAY_|STRIPE_|GOOGLE_|JWT_|MONGO|ATLAS_|FREE_MEMBERSHIP_EMAIL|COMPLIMENTARY_DEALER_EMAIL)/.test(key)));
  Object.assign(env, { SELLO_SCOPE_ROOT: roots[variant], SELLO_SCOPE_PREFIX: prefix,
    SELLO_SCOPE_PASSWORD: password, JWT_SECRET: secret, ENABLE_EMAIL_NOTIFICATIONS: "false" });
  const child = fork(fileURLToPath(new URL("./scopeAuditApi.mjs", import.meta.url)), [], { env, silent: true });
  const log = createWriteStream(join(artifacts, `${variant}-api.log`));
  child.stdout.pipe(log); child.stderr.pipe(log);
  let sequence = 0;
  const pending = new Map();
  const ready = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code) => { if (!hosts[variant]) reject(Error(`${variant} API exited ${code}; see API log`)); });
    child.on("message", (message) => {
      if (message.ready) resolve(message.origin);
      else if (pending.has(message.id)) {
        const { resolve: done, reject: fail, timer } = pending.get(message.id);
        clearTimeout(timer); pending.delete(message.id);
        if (message.error) fail(Error(message.error)); else done(message.value);
      }
    });
  });
  const origin = await Promise.race([ready, new Promise((_, reject) => setTimeout(() => reject(Error(`${variant} API startup timeout; see log`)), 30000).unref())]);
  return { child, origin, rpc: (operation, args) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(Error(`${operation} timeout`)); }, 30000);
    pending.set(id, { resolve, reject, timer }); child.send({ id, operation, args });
  }) };
}

let browser;
try {
  hosts.feature = await start("feature");
  const fixtures = await hosts.feature.rpc("seed");
  hosts.main = await start("main");
  for (const variant of ["main", "feature"]) {
    const target = hosts[variant].origin;
    const frontend = await preview({ root: join(roots[variant], "client"), mode: "sandbox",
      preview: { host: "127.0.0.1", port: 0, strictPort: false,
        proxy: { "/api": { target, changeOrigin: true }, "/socket.io": { target, changeOrigin: true, ws: true } } } });
    previews.push(frontend);
    hosts[variant].origin = `http://127.0.0.1:${frontend.httpServer.address().port}`;
  }
  if (!process.argv.includes("--probe-only")) browser = await chromium.launch({ channel: "chrome" });
  for (const width of process.argv.includes("--probe-only") ? [] : [1366, 390]) {
    const height = width === 1366 ? 900 : 844;
    const pages = {};
    const contexts = [];
    async function getPage(variant, role = "public") {
      const key = `${variant}-${role}`;
      if (pages[key]) return pages[key];
      const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", colorScheme: theme });
      contexts.push(context);
      if (role === "admin") await context.addInitScript(theme => localStorage.setItem("admin-theme", theme), theme);
      if (role !== "public") {
        const response = await context.request.post(`${hosts[variant].origin}/api/auth/login`, {
          data: { email: fixtures.users[role].email, password },
        });
        assert.equal(response.status(), 200, `${variant} API password login for ${role}`);
        const result = await response.json();
        const data = result.data || result;
        const token = data.token || data.accessToken;
        assert.ok(token);
        await context.addInitScript(({ token, user }) => {
          localStorage.setItem("token", token); localStorage.setItem("user", JSON.stringify(user));
        }, { token, user: data.user });
      }
      const page = await context.newPage();
      page.setDefaultTimeout(10000); page.setDefaultNavigationTimeout(20000);
      const diagnostics = [];
      page.on("pageerror", (error) => diagnostics.push({ type: "pageerror", message: safe(error.message) }));
      page.on("console", (message) => { if (message.type() === "error") diagnostics.push({ type: "console", message: safe(message.text()) }); });
      page.on("response", (response) => {
        if (response.status() >= 400 && response.url().includes("/api/")) diagnostics.push({ type: "http", status: response.status(), path: new URL(response.url()).pathname,
          expected: response.status() === 404 && new URL(response.url()).pathname.startsWith("/api/auctions/live-by-car/") });
      });
      page.on("requestfailed", (request) => {
        if (!request.failure()?.errorText.includes("ERR_ABORTED")) diagnostics.push({ type: "requestfailed", message: request.failure()?.errorText, host: new URL(request.url()).hostname });
      });
      pages[key] = { page, diagnostics };
      return pages[key];
    }
    async function capture(name, path, role = "public", action) {
      const row = { page: name, viewport: width, path, expected: "Usable page, same non-feature behavior as main", variants: {} };
      const buffers = {};
      for (const variant of ["main", "feature"]) {
        const { page, diagnostics } = await getPage(variant, role);
        diagnostics.length = 0;
        try {
          const response = await page.goto(`${hosts[variant].origin}${path}`, { waitUntil: "domcontentloaded" });
          await page.locator("main").first().waitFor({ state: "visible" });
          if (role === "admin" && theme === "dark") await page.waitForFunction(() => document.documentElement.classList.contains("dark"));
          await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
          const consent = page.getByRole("button", { name: "Got it", exact: true });
          if (await consent.isVisible()) await consent.click();
          if (action) await action(page, variant);
          if (name.endsWith("-guide")) await page.waitForTimeout(450);
          await page.evaluate(async () => { await document.fonts.ready; });
          const text = await page.locator("body").innerText();
          const crashed = /Something went wrong|unexpected error occurred|useGoogleLogin.*GoogleOAuthProvider|application error/i.test(text);
          row.variants[variant] = { http: response.status(), crashed, pathname: new URL(page.url()).pathname,
            overflow: await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
            headings: await page.locator("h1:visible,h2:visible").allTextContents(),
            diagnostics: [...diagnostics], status: crashed || response.status() >= 400 || diagnostics.some((entry) =>
              entry.type === "pageerror" || (entry.type === "http" && entry.status >= 400 && !entry.expected)) ? "FAIL" : "PASS",
            bodyFont: await page.evaluate(() => getComputedStyle(document.body).fontFamily) };
          if (adminOnly) row.variants[variant].structure = await page.evaluate(() => {
            const visible = node => !!(node.getClientRects().length && getComputedStyle(node).visibility !== "hidden");
            const controls = [...document.querySelectorAll("main button, main input, main select, main textarea, main summary")].filter(visible);
            const root = document.querySelector(".admin-theme");
            const toggle = root?.querySelector('aside button[aria-label^="Switch to"]');
            return { controls: controls.map(node => ({ tag: node.tagName, label: node.getAttribute("aria-label") || node.getAttribute("placeholder") || node.textContent.trim().slice(0, 150), disabled: !!node.disabled,
              box: [node.getBoundingClientRect().x, node.getBoundingClientRect().y, node.getBoundingClientRect().width, node.getBoundingClientRect().height].map(Math.round) })),
              rootText: root && getComputedStyle(root).color, toggleBackground: toggle && getComputedStyle(toggle).backgroundColor };
          });
          if (name === "login") row.variants[variant].formVisible = await page.getByPlaceholder("Enter your email").isVisible();
          if (name === "sign-up") row.variants[variant].formVisible = await page.getByRole("button", { name: "Sign Up as a Dealer", exact: true }).isVisible();
          await page.evaluate(async () => {
            await Promise.all([...document.images].filter((image) => image.getBoundingClientRect().bottom > 0 &&
              image.getBoundingClientRect().top < innerHeight).map((image) => image.decode().catch(() => {})));
          });
          buffers[variant] = await page.screenshot({ animations: "disabled" });
        } catch (error) {
          row.variants[variant] = { status: "FAIL", error: safe(error.message), diagnostics: [...diagnostics] };
          buffers[variant] = await page.screenshot({ animations: "disabled" }).catch(() => null);
        }
        if (buffers[variant]) await writeFile(join(artifacts, `${width}-${name}-${variant}.png`), buffers[variant]);
      }
      if (buffers.main && buffers.feature) {
        await sharp({ create: { width: width * 2, height, channels: 4, background: "#ffffff" } })
          .composite([{ input: buffers.main, left: 0, top: 0 }, { input: buffers.feature, left: width, top: 0 }])
          .png().toFile(join(artifacts, `${width}-${name}-compare.png`));
        const a = await sharp(buffers.main).removeAlpha().raw().toBuffer();
        const b = await sharp(buffers.feature).removeAlpha().raw().toBuffer();
        let changed = 0, exactChangedPixels = 0, maxChannelDifference = 0;
        for (let i = 0; i < a.length; i += 3) {
          const difference = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
          if (difference > 30) changed++;
          if (difference > 0) exactChangedPixels++;
          maxChannelDifference = Math.max(maxChannelDifference, difference);
        }
        row.exactChangedPixels = exactChangedPixels;
        row.maxChannelDifference = maxChannelDifference;
        row.changedPixels = changed;
        row.pixelDifferencePercent = +(100 * changed / (width * height)).toFixed(3);
        row.evidence = join(artifacts, `${width}-${name}-compare.png`);
      }
      if (adminOnly && row.variants.main.structure && row.variants.feature.structure) {
        row.nonPaletteDifferences = ["headings", "overflow", "bodyFont"].filter(key => JSON.stringify(row.variants.main[key]) !== JSON.stringify(row.variants.feature[key]));
        if (JSON.stringify(row.variants.main.structure.controls) !== JSON.stringify(row.variants.feature.structure.controls)) row.nonPaletteDifferences.push("controls-or-layout");
        row.themeSupportDifferences = ["rootText", "toggleBackground"].filter(key => row.variants.main.structure[key] !== row.variants.feature.structure[key]);
      }
      if (name.endsWith("-guide")) row.guideVisualStatus = row.changedPixels === 0 ? "PASS" : "FAIL";
      rows.push(row);
      await writeFile(join(artifacts, "browser-results.json"), JSON.stringify({ prefix, rows, probes }, null, 2));
      console.log(`${width} ${name}: main=${row.variants.main.status}, feature=${row.variants.feature.status}, image difference=${row.pixelDifferencePercent ?? "n/a"}%`);
    }
    try {
      if (!adminOnly) {
      for (const [name, path] of [["login", "/login"], ["sign-up", "/sign-up"], ["home", "/"],
        ["listings", "/listings"], ["listing-detail", `/cars/${fixtures.carId}`], ["auctions", "/auctions"],
        ["auction-detail", `/auctions/car-detail?id=${fixtures.lots.main.legacy}`]]) await capture(name, path);
      const authRow = { page: "password-login", viewport: width, expected: "Password login works with Google unconfigured", variants: {} };
      for (const variant of ["main", "feature"]) {
        const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
        const page = await context.newPage();
        try {
          await page.goto(`${hosts[variant].origin}/login`);
          await page.getByPlaceholder("Enter your email").waitFor({ timeout: 5000 });
          await page.getByPlaceholder("Enter your email").fill(fixtures.users.legacy.email);
          await page.getByPlaceholder("Enter your password").fill(password);
          const response = page.waitForResponse((response) => response.url().endsWith("/auth/login") && response.request().method() === "POST");
          await page.getByRole("button", { name: "Sign In", exact: true }).click();
          const status = (await response).status();
          await page.waitForURL((url) => url.pathname !== "/login", { timeout: 10000 });
          authRow.variants[variant] = { status: status === 200 ? "PASS" : "FAIL", http: status, pathname: new URL(page.url()).pathname };
        } catch (error) { authRow.variants[variant] = { status: "FAIL", error: safe(error.message) }; }
        await page.screenshot({ path: join(artifacts, `${width}-password-login-${variant}.png`), animations: "disabled" });
        await context.close();
      }
      rows.push(authRow);
      for (const [name, path] of [["car-loan-guide", "/car-loan-calculator"], ["car-compare-guide", "/car-compare"],
        ["car-insurance-guide", "/car-insurance"], ["fuel-guide", "/fuel-prices"], ["verification-guide", "/vehicle-verification"], ["estimator-guide", "/car-estimator"],
        ["auction-guide", "/auctions"], ["province-guide", "/vehicle-verification/punjab"]]) {
        await capture(name, path, "public", async (page) => {
          const button = page.getByRole("button", { name: "Read More", exact: true }).first();
          if (await button.count()) await button.click();
          const expanded = page.locator("article").filter({ has: page.getByRole("button", { name: "Read Less", exact: true }) }).first();
          const article = await expanded.count() ? expanded : page.locator("article").filter({ has: page.locator("img") }).first();
          await article.evaluate((node) => { node.style.scrollMarginTop = "110px"; node.scrollIntoView({ block: "start", behavior: "instant" }); });
        });
      }
      await capture("profile", "/profile", "legacy");
      for (const tab of ["dashboard", "post-ad", "listings", "messages", "payments", "analytics", "settings"]) {
        await capture(`dealer-${tab}`, `/dealer/dashboard?tab=${tab}`, "legacy");
      }
      await capture("dealer-auctions", "/dealer/dashboard?tab=auctions", "legacy");
      await capture("auction-transactions", "/auctions/transactions", "legacy");
      await capture("auction-token", "/auctions/token-payment", "legacy");
      await capture("auction-watchlist", "/auctions/watchlist", "legacy");
      }
      for (const path of ["dashboard", "users", "listings", "valuations", "dealers", "categories", "blogs", "blogs/categories",
        "blogs/comments", "blogs/media", "promotions", "notifications", "payments", "analytics", "activity-log",
        "account-deletion-requests", "chat-monitoring", "support-chat", "customer-requests", "banners", "testimonials", "auctions", "settings"]) {
        await capture(`admin-${path.replaceAll("/", "-")}`, `/admin/${path}`, "admin");
      }
      if (!adminOnly) {
      for (const role of ["automatic", "legacy", "ineligible"]) {
        const row = { page: `bid-${role}`, viewport: width, expected: role === "ineligible" ? "Access denied; API 403" : "Eligible bid accepted", variants: {} };
        for (const variant of ["main", "feature"]) {
          const { page } = await getPage(variant, role);
          const lot = fixtures.lots[variant][role];
          try {
            await page.goto(`${hosts[variant].origin}/auctions/car-detail?id=${lot}`);
            await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
            const consent = page.getByRole("button", { name: "Got it", exact: true });
            if (await consent.isVisible()) await consent.click();
            const button = page.getByRole("button", { name: "Bid Now", exact: true });
            const denied = page.getByRole("button", { name: "Request Auction Access", exact: true });
            await page.waitForFunction(() => document.body.innerText.includes("Bid Now") || document.body.innerText.includes("Request Auction Access"));
            let status, via;
            if (await button.isVisible()) {
              via = "UI click";
              const amount = page.locator('input[type="number"]').first();
              const current = Number(await amount.inputValue()) || 150000;
              await amount.fill(String(Math.max(150000, current)));
              const response = page.waitForResponse((response) => response.url().endsWith("/auctions/bid") && response.request().method() === "POST");
              await button.click(); status = (await response).status();
            } else {
              via = "browser API bypass attempt";
              // Test denied-client bypass from the real browser, using its authenticated session.
              const detail = await hosts[variant].rpc("request", { path: `/auctions/car/${lot}` });
              const amount = (detail.body.data?.currentBid || 100000) + 50000;
              status = await page.evaluate(async ({ lot, amount }) => (await fetch("/api/auctions/bid", {
                method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token")}` },
                body: JSON.stringify({ auctionCarId: lot, amount }),
              })).status, { lot, amount });
            }
            row.variants[variant] = { apiStatus: status, via, button: await denied.isVisible() ? "Request Auction Access" : "Bid Now",
              status: role === "ineligible" ? (status === 403 ? "PASS" : "FAIL") : (status === 200 ? "PASS" : "FAIL") };
            await page.screenshot({ path: join(artifacts, `${width}-bid-${role}-${variant}.png`), animations: "disabled" });
          } catch (error) { row.variants[variant] = { status: "FAIL", error: safe(error.message) }; }
        }
        rows.push(row); console.log(`${width} bid-${role}: ${JSON.stringify(row.variants)}`);
      }
      await capture("old-inspection-report", "/car-inspection", "customer", async (page) => {
        await page.getByText("Report ready", { exact: true }).waitFor();
        await page.getByRole("button", { name: "View inspection report", exact: true }).click();
        await page.getByText("Satisfactory", { exact: true }).waitFor();
      });
      }
    } finally { for (const context of contexts) await context.close(); }
  }
  if (adminOnly) assert.equal(rows.length, 46, "Run all 23 Admin pages at both widths.");
  if (!adminOnly) for (const variant of ["main", "feature"]) {
    const host = hosts[variant];
    for (const role of ["legacy", "automatic", "ineligible", "stale"]) {
      const response = await host.rpc("request", { user: fixtures.users[role].id, path: "/users/auction-access/status" });
      probes.push({ variant, probe: `${role}-eligibility`, status: response.status,
        eligibility: response.body.data?.dealerFeatureEligibility, dealerVerified: response.body.data?.dealerVerified });
    }
    const providers = await host.rpc("request", { path: "/inspection-marketplace/providers" });
    const entries = providers.body.data || [];
    probes.push({ variant, probe: "legacy-inspection-provider", http: providers.status,
      legacyListed: entries.some((row) => row.id === fixtures.legacyProviderId),
      suspendedLegacyListed: entries.some((row) => row.id === fixtures.staleProviderId) });
    const stale = entries.find((row) => row.id === fixtures.staleProviderId);
    {
      const slots = await host.rpc("request", { path: `/inspection-marketplace/providers/${fixtures.staleProviderId}/slots?service=${stale?.services[0].id ?? fixtures.staleServiceId}` });
      probes.push({ variant, probe: "suspended-legacy-slot-access", http: slots.status,
        status: slots.status === (stale ? 200 : 404) ? "PASS" : "FAIL",
        expected: "A publicly listed provider should not be rejected as ineligible by its slot endpoint" });
    }
  }
  if (process.argv.includes("--probe-only")) {
    const before = await hosts.feature.rpc("request", { user: fixtures.users.legacy.id, path: "/users/auction-access/status" });
    const applied = await hosts.feature.rpc("request", { user: fixtures.users.legacy.id,
      path: "/business-membership/application", method: "POST", body: { kind: "dealer", name: `${prefix} pending application` } });
    const after = await hosts.feature.rpc("request", { user: fixtures.users.legacy.id, path: "/users/auction-access/status" });
    probes.push({ probe: "legacy-paid-inspection-after-new-pending-application", applicationStatus: applied.status,
      before: before.body.data?.dealerFeatureEligibility?.inspections,
      after: after.body.data?.dealerFeatureEligibility?.inspections,
      verification: applied.body.data?.verification,
      status: after.body.data?.dealerFeatureEligibility?.inspections ? "PASS" : "FAIL" });
    for (const variant of ["main", "feature"]) {
      const providers = await hosts[variant].rpc("request", { path: "/inspection-marketplace/providers" });
      const entry = providers.body.data?.find((row) => row.id === fixtures.legacyProviderId);
      const slots = entry && await hosts[variant].rpc("request", { path: `/inspection-marketplace/providers/${entry.id}/slots?service=${entry.services[0].id}` });
      probes.push({ variant, probe: "legacy-pending-application-public-list-vs-slots", listed: Boolean(entry), slotsStatus: slots?.status, status: Boolean(entry) && slots?.status === 200 ? "PASS" : "FAIL" });
    }
  }
} catch (error) {
  probes.push({ probe: "harness", status: "FAIL", error: safe(error.message) });
  console.log(`Audit harness issue: ${safe(error.message)}`);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  for (const frontend of previews) await new Promise((done) => frontend.httpServer.close(done));
  for (const variant of ["main", "feature"]) if (hosts[variant]) {
    try {
      const cleanup = await hosts[variant].rpc("stop", { cleanup: variant === "feature" });
      if (cleanup) probes.push({ probe: "cleanup", ...cleanup });
    } catch (error) { probes.push({ probe: `${variant}-cleanup`, status: "FAIL", error: safe(error.message) }); }
  }
  await writeFile(join(artifacts, "browser-results.json"), JSON.stringify({ prefix, rows, probes }, null, 2));
  const failures = rows.filter((row) => row.variants.feature?.status === "FAIL" || (adminOnly && row.variants.main?.status === "FAIL")).length + probes.filter((probe) => probe.status === "FAIL").length;
  if (failures) process.exitCode = 1;
  console.log(`Feature failure rows/probes: ${failures}`);
  console.log(`Rows executed: ${rows.length}. Evidence: ${artifacts}`);
}
