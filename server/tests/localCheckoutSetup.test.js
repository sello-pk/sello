import test from "node:test";
import assert from "node:assert/strict";
import { localSandboxEnvironment, LOCAL_SANDBOX_URI } from "../services/localSandboxEnvironment.js";
import { getSafepayConfig } from "../services/safepayCheckout.js";
import { mountGoogleIdentityButton } from "../../client/src/utils/googleIdentityButton.js";
import { shouldClearAuthOnUnauthorized, createReadRequestCooldown, readRateLimitDelayMs } from "../../client/src/utils/authRequestPolicy.js";

const sandbox = {
  SAFEPAY_SANDBOX_SECRET_KEY: "fixture-only", SAFEPAY_SANDBOX_PUBLIC_KEY: "fixture-only",
  SAFEPAY_SANDBOX_WEBHOOK_SECRET: "fixture-only", SAFEPAY_SANDBOX_INTENT: "CYBERSOURCE",
};

test("rate limit deadlines accept server seconds, HTTP dates and legacy epoch headers", () => {
  const now = Date.parse("2026-01-01T00:00:00Z");
  const response = values => ({ headers: new Headers(values) });
  assert.equal(readRateLimitDelayMs(response({ "Retry-After": "7" }), now), 7000);
  assert.equal(readRateLimitDelayMs(response({ "Retry-After": new Date(now + 9000).toUTCString() }), now), 9000);
  assert.equal(readRateLimitDelayMs(response({ "RateLimit-Reset": "12" }), now), 12000);
  assert.equal(readRateLimitDelayMs(response({ "X-RateLimit-Reset": String(now / 1000 + 15) }), now), 15000);
  assert.equal(readRateLimitDelayMs(response({ "Retry-After": "invalid" }), now), 0);
  assert.equal(readRateLimitDelayMs(undefined, now), 0);
  assert.equal(readRateLimitDelayMs({ headers: { get() { throw new Error("Opaque response"); } } }, now), 0);
});
test("credential errors reach the form without clearing its pending mutation; session failures still clear auth", () => {
  for (const url of ["/auth/login", "/auth/google", "/auth/register", "/auth/login?source=dealer", "https://example.test/api/auth/login"]) assert.equal(shouldClearAuthOnUnauthorized(url), false);
  for (const url of ["/users/me", "/auth/refresh-token", "/auth/logout"]) assert.equal(shouldClearAuthOnUnauthorized(url), true);
});
test("local checkout launcher supplies missing flags without inheriting a production database or gateway", () => {
  assert.equal(getSafepayConfig({ ...sandbox, NODE_ENV: "development" }), null);
  const env = localSandboxEnvironment({ MONGO_URI: "not-a-test-database", SAFEPAY_LIVE_ENABLED: "true", SMTP_PASSWORD: "fixture-only", LEGACY_DEALER_GRACE_UNTIL: "2099-01-01", JWT_SECRET: "existing-auth-fixture", GOOGLE_CLIENT_ID: "existing-client-fixture" }, sandbox, "fixture-only");
  assert.equal(env.MONGO_URI, LOCAL_SANDBOX_URI); assert.equal(env.PORT, "4000");
  assert.equal(env.SMTP_PASSWORD, undefined); assert.equal(env.LEGACY_DEALER_GRACE_UNTIL, undefined);
  assert.equal(env.SAFEPAY_LIVE_ENABLED, "false");
  assert.equal(env.JWT_SECRET, "existing-auth-fixture"); assert.equal(env.GOOGLE_CLIENT_ID, "existing-client-fixture");
  const config = getSafepayConfig(env); assert.equal(config.environment, "sandbox");
  assert.equal(config.host, "https://sandbox.api.getsafepay.com"); assert.ok(config.webhookSecret);
  assert.equal(config.returnUrl, "http://localhost:5173/profile");
});
test("local checkout launcher refuses production, missing credentials and invalid intent", () => {
  assert.throws(() => localSandboxEnvironment({ NODE_ENV: "production" }, sandbox, "fixture-only"), /cannot run in production/);
  assert.throws(() => localSandboxEnvironment({}, {}, "fixture-only"), /SAFEPAY_SANDBOX_WEBHOOK_SECRET/);
  assert.throws(() => localSandboxEnvironment({}, { ...sandbox, SAFEPAY_SANDBOX_INTENT: "invalid" }, "fixture-only"), /INTENT/);
});
test("Google identity initializes once across StrictMode remount and login/signup while callbacks stay current", () => {
  let initialized = 0, rendered = 0, callback; const results = [];
  const identity = { initialize: config => { initialized++; callback = config.callback; assert.equal(config.auto_select, false); }, renderButton: () => rendered++ };
  const props = { identity, clientId: "fixture-only", container: { replaceChildren() {} }, text: "signin_with", onSuccess: value => results.push(value.credential), onError: () => results.push("error") };
  const first = mountGoogleIdentityButton(props); first(); callback({ credential: "stale" });
  const second = mountGoogleIdentityButton(props); callback({ credential: "login" });
  second(); const third = mountGoogleIdentityButton({ ...props, text: "signup_with", onSuccess: () => results.push("signup") });
  callback({ credential: "new" }); callback({}); third(); callback({ credential: "stale" });
  assert.equal(initialized, 1); assert.equal(rendered, 3); assert.deepEqual(results, ["login", "signup", "error"]);
  assert.throws(() => mountGoogleIdentityButton({ ...props, clientId: "different" }), /Reload/);
});


test('public 429 cannot block account, membership, or unrelated reads', () => {
  const policy = createReadRequestCooldown({ now: () => 1000 });
  policy.limited('/auctions/live', 'dealer', 900000, 'Limited');
  assert.ok(policy.get('/auctions/live', 'dealer'));
  for (const url of ['/users/me', '/business-membership/me', '/cars']) assert.equal(policy.get(url, 'dealer'), null);
});
test('account 429 exposes a server deadline without swallowing a later Retry', () => {
  let clock = 1000;
  const policy = createReadRequestCooldown({ now: () => clock });
  assert.equal(policy.limited('/users/me', 'dealer', 2000).retryAt, 3000);
  assert.equal(policy.get('/users/me', 'dealer').retryAt, 3000);
  clock = 3000;
  assert.equal(policy.get('/users/me', 'dealer'), null);
  assert.equal(policy.limited('/users/me', 'dealer', undefined).retryAt, 8000);
});
test('same-endpoint cooldown honors Retry-After and becomes reachable at the deadline', () => {
  let clock = 1000;
  const policy = createReadRequestCooldown({ now: () => clock });
  const entry = policy.limited('/cars?page=1', 'session', 120000);
  assert.equal(entry.retryAt, 121000);
  assert.equal(policy.get({ url: '/cars', method: 'HEAD' }, 'session').retryAt, 121000);
  clock = entry.retryAt;
  assert.equal(policy.get('/cars?page=2', 'session'), null);
});
test('success only resets that endpoint, not unrelated backoff', () => {
  let clock = 0;
  const policy = createReadRequestCooldown({ now: () => clock, baseDelay: 1000, maxDelay: 8000 });
  policy.limited('/auctions/live', 'session', 0);
  policy.success('/users/me', 'session'); clock = 1000;
  assert.equal(policy.limited('/auctions/live', 'session', 0).retryAt, 3000);
  policy.success('/auctions/live', 'session');
  assert.equal(policy.get('/auctions/live', 'session'), null);
  assert.equal(policy.limited('/auctions/live', 'session', 0).retryAt, 2000);
});
test('login/logout/session changes cannot inherit another account cooldown', () => {
  const policy = createReadRequestCooldown({ now: () => 0 });
  policy.limited('/cars', 'old-session', 900000);
  assert.equal(policy.get('/cars', 'new-session'), null);
  policy.limited('/cars', 'new-session', 900000);
  assert.equal(policy.get('/cars', 'logged-out-session'), null);
});
test('writes are never suppressed and endpoint storage stays bounded', () => {
  const policy = createReadRequestCooldown({ now: () => 0, maxEntries: 2 });
  policy.limited('/cars', 'session', 1000);
  assert.equal(policy.get({ url: '/cars', method: 'POST' }, 'session'), null);
  policy.limited({ url: '/business-membership/checkout', method: 'POST' }, 'session', 1000);
  assert.equal(policy.get('/business-membership/checkout', 'session'), null);
  policy.limited('/b', 'session', 1000); policy.limited('/c', 'session', 1000);
  assert.equal(policy.get('/cars', 'session'), null);
  assert.ok(policy.get('/b', 'session')); assert.ok(policy.get('/c', 'session'));
});
test('only exact account lookup uses the short recovery fallback, including normalized API URLs', () => {
  const policy = createReadRequestCooldown({ now: () => 0 });
  policy.limited('https://example.test/api/users/me/?x=1', 'session');
  assert.equal(policy.get('/users/me', 'session').retryAt, 5000);
  policy.limited('/users/me/private', 'session');
  assert.equal(policy.get('/users/me/private', 'session').retryAt, 60000);
});
