import test from "node:test";
import assert from "node:assert/strict";
import { AUTH_SESSION_EVENT, AUTH_SESSION_REVISION, readAuthIdentity, clearAccountStorage,
  disableGoogleAutoSelect, announceAuthSessionChange, getAuthSessionRevision } from "../../client/src/utils/authSessionEvents.js";

const tokenFor = id => `e30.${Buffer.from(JSON.stringify({ id })).toString("base64url")}.unit-test-signature`;

const storage = () => {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key), clear: () => values.clear() };
};
function browser(t) {
  for (const [key, value] of Object.entries({ localStorage: storage(), sessionStorage: storage(), window: new EventTarget() })) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => before ? Object.defineProperty(globalThis, key, before) : delete globalThis[key]);
  }
}

test("session identity is anonymous after token removal, even if an old profile remains", t => {
  browser(t); localStorage.setItem("user", JSON.stringify({ _id: "old-account" }));
  assert.equal(readAuthIdentity(), "anonymous");
  localStorage.setItem("token", "local-test-token"); assert.equal(readAuthIdentity(), "old-account");
  localStorage.removeItem("token"); assert.equal(readAuthIdentity(), "anonymous");
});

test("logout erases account drafts and history while preserving consent and theme", t => {
  browser(t);
  const privateKeys = ["user", "userId", "email", "carValuations", "recentlyViewedCars", "sello_auction_saved_searches_v1"];
  for (const key of privateKeys) localStorage.setItem(key, "previous account");
  localStorage.setItem("admin-theme", "dark"); localStorage.setItem("consent", "1");
  sessionStorage.setItem("inspection-booking-draft", "private contact");
  clearAccountStorage();
  for (const key of privateKeys) assert.equal(localStorage.getItem(key), null);
  assert.equal(sessionStorage.getItem("inspection-booking-draft"), null);
  assert.equal(localStorage.getItem("admin-theme"), "dark"); assert.equal(localStorage.getItem("consent"), "1");
});

test("session change sends a deferred signal and a non-credential cross-tab revision", async t => {
  browser(t); let calls = 0;
  window.addEventListener(AUTH_SESSION_EVENT, () => calls++);
  const before = getAuthSessionRevision(); announceAuthSessionChange("logout");
  assert.notEqual(getAuthSessionRevision(), before); assert.equal(calls, 0);
  assert.equal(localStorage.getItem("token"), null);
  assert.match(localStorage.getItem(AUTH_SESSION_REVISION), /:logout$/);
  await Promise.resolve(); assert.equal(calls, 1);
});

test("Google auto-selection is disabled when available and absent SDK is harmless", t => {
  const before = Object.getOwnPropertyDescriptor(globalThis, "google"); let calls = 0;
  Object.defineProperty(globalThis, "google", { configurable: true, value: { accounts: { id: { disableAutoSelect: () => calls++ } } } });
  t.after(() => before ? Object.defineProperty(globalThis, "google", before) : delete globalThis.google);
  disableGoogleAutoSelect(); assert.equal(calls, 1);
  delete globalThis.google; assert.doesNotThrow(disableGoogleAutoSelect);
});

async function refreshClient(entry = "tokenRefresh") {
  const { build } = await import("../../client/node_modules/esbuild/lib/main.js");
  const { fileURLToPath } = await import("node:url");
  const result = await build({ entryPoints: [fileURLToPath(new URL(`../../client/src/utils/${entry}.js`, import.meta.url))],
    bundle: true, write: false, platform: "node", format: "esm", plugins: [{ name: "http-config-and-cache-boundaries", setup(builder) {
      builder.onResolve({ filter: /^@redux\/config$/ }, () => ({ path: "config", namespace: "test-boundary" }));
      builder.onResolve({ filter: /authCacheInvalidate\.js$/ }, () => ({ path: "cache", namespace: "test-boundary" }));
      builder.onLoad({ filter: /.*/, namespace: "test-boundary" }, args => ({ contents: args.path === "config"
        ? 'export const API_BASE_URL = "/api";' : 'export function invalidateAuthCaches() {}' }));
    } }] });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`);
}

test("an old refresh response cannot resurrect logout or overwrite a different signed-in account", async t => {
  browser(t);
  const { refreshAccessToken } = await refreshClient();
  let respond;
  t.mock.method(globalThis, "fetch", () => new Promise(resolve => { respond = resolve; }));
  localStorage.setItem("token", tokenFor("account-A"));
  const refreshing = refreshAccessToken();
  announceAuthSessionChange("logout");
  localStorage.setItem("token", tokenFor("account-B")); localStorage.setItem("user", JSON.stringify({ _id: "account-B" }));
  announceAuthSessionChange("login");
  respond({ ok: true, json: async () => ({ success: true, data: { accessToken: tokenFor("account-A") } }) });
  await assert.rejects(refreshing, { name: "AuthSessionChanged" });
  assert.equal(localStorage.getItem("token"), tokenFor("account-B"));
  assert.equal(JSON.parse(localStorage.getItem("user"))._id, "account-B");
});

test("a refresh cookie for another account cannot silently change the server identity", async t => {
  browser(t); const { refreshAccessToken } = await refreshClient();
  localStorage.setItem("token", tokenFor("account-B")); localStorage.setItem("user", JSON.stringify({ _id: "account-B" }));
  t.mock.method(globalThis, "fetch", async () => ({ ok: true, json: async () => ({ success: true, data: { accessToken: tokenFor("account-A") } }) }));
  await assert.rejects(refreshAccessToken(), { name: "AuthIdentityMismatch" });
  assert.equal(localStorage.getItem("token"), null); assert.equal(localStorage.getItem("user"), null);
});

test("normal refresh for the same account still succeeds", async t => {
  browser(t); const { refreshAccessToken } = await refreshClient();
  localStorage.setItem("token", tokenFor("account-B"));
  const fresh = tokenFor("account-B")+"-rotated";
  t.mock.method(globalThis, "fetch", async () => ({ ok: true, json: async () => ({ success: true, data: { accessToken: fresh } }) }));
  assert.equal((await refreshAccessToken()).accessToken, fresh); assert.equal(localStorage.getItem("token"), fresh);
});

test("expired access token preserves identity for a same-account cookie refresh", async t => {
  browser(t);
  const expired = `e30.${Buffer.from(JSON.stringify({ id: "account-A", exp: 1 })).toString("base64url")}.unit-test-signature`;
  localStorage.setItem("token", expired); localStorage.setItem("user", JSON.stringify({ _id: "account-A" }));
  const manager = await refreshClient("tokenManager");
  assert.equal(manager.isTokenExpired(expired), true);
  assert.ok(manager.getValidAccessToken() === expired, "Keep the expired subject until the server attempts refresh");
  assert.equal(manager.isAuthenticated(), true);
  const { refreshAccessToken } = await refreshClient();
  const fresh = tokenFor("account-A");
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    assert.ok(options.headers.Authorization === `Bearer ${expired}`, "Refresh binds the cookie to the current subject");
    return { ok: true, json: async () => ({ success: true, data: { accessToken: fresh } }) };
  });
  await refreshAccessToken(); assert.ok(localStorage.getItem("token") === fresh);
  assert.equal(JSON.parse(localStorage.getItem("user"))._id, "account-A");
});
