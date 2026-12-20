export const LOCAL_SANDBOX_URI = "mongodb://127.0.0.1:27151/sello_test?directConnection=true&replicaSet=partner-qa";

// Local QA entry point only. Never infer a database or gateway from .env.
export function localSandboxEnvironment(base, sandbox, jwtSecret) {
  if (base.NODE_ENV === "production") throw new Error("Local sandbox cannot run in production.");
  const env = { ...base };
  for (const key of Object.keys(env)) {
    if (/^(MONGO|SAFEPAY|STRIPE|CLOUDINARY|SMTP|TWILIO|GOOGLE|REDIS|JWT|PRODUCTION_URL|CORS_EXTRA_ORIGINS|LEGACY_DEALER_GRACE_UNTIL)/i.test(key)) delete env[key];
  }
  const required = ["SECRET_KEY", "PUBLIC_KEY", "WEBHOOK_SECRET", "INTENT"];
  const missing = required.map(key => `SAFEPAY_SANDBOX_${key}`).filter(key => !sandbox[key]?.trim());
  if (missing.length) throw new Error(`Missing sandbox variables: ${missing.join(", ")}`);
  if (!["CYBERSOURCE", "MPGS"].includes(sandbox.SAFEPAY_SANDBOX_INTENT)) throw new Error("SAFEPAY_SANDBOX_INTENT must be CYBERSOURCE or MPGS.");
  for (const suffix of required) env[`SAFEPAY_SANDBOX_${suffix}`] = sandbox[`SAFEPAY_SANDBOX_${suffix}`];
  return Object.assign(env, {
    SELLO_FEATURED_SANDBOX: "true", NODE_ENV: "development", MONGO_URI: LOCAL_SANDBOX_URI,
    PORT: "4000", CLIENT_URL: "http://localhost:5173,http://127.0.0.1:5173",
    JWT_SECRET: sandbox.JWT_SECRET || base.JWT_SECRET || jwtSecret,
    GOOGLE_CLIENT_ID: sandbox.GOOGLE_SANDBOX_CLIENT_ID?.trim() || base.GOOGLE_CLIENT_ID?.trim() || "",
    FREE_MEMBERSHIP_EMAIL: "local-free@example.test",
    SAFEPAY_SANDBOX_ENABLED: "true", SAFEPAY_LIVE_ENABLED: "false",
    SAFEPAY_SANDBOX_RETURN_URL: "http://localhost:5173/profile",
    ENABLE_EMAIL_NOTIFICATIONS: "false", ENABLE_CRON_JOBS: "false", DEBUG_AUTH: "false",
  });
}
