import test from "node:test";
import assert from "node:assert/strict";
import { localSandboxEnvironment, LOCAL_SANDBOX_URI } from "../services/localSandboxEnvironment.js";
import { getSafepayConfig } from "../services/safepayCheckout.js";
import { mountGoogleIdentityButton } from "../../client/src/utils/googleIdentityButton.js";
import { shouldClearAuthOnUnauthorized } from "../../client/src/utils/authRequestPolicy.js";

const sandbox = {
  SAFEPAY_SANDBOX_SECRET_KEY: "fixture-only", SAFEPAY_SANDBOX_PUBLIC_KEY: "fixture-only",
  SAFEPAY_SANDBOX_WEBHOOK_SECRET: "fixture-only", SAFEPAY_SANDBOX_INTENT: "CYBERSOURCE",
};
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
