import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const path = fileURLToPath(new URL("../.env.sandbox", import.meta.url));
const { parsed, error } = dotenv.config({ path, processEnv: {}, quiet: true });
if (error) {
  console.error("Create server/.env.sandbox from server/scripts/featuredSandbox.env.example.");
  process.exit(1);
}

for (const key of Object.keys(process.env)) {
  if (/^(MONGO|SAFEPAY|STRIPE|CLOUDINARY|SMTP|TWILIO|GOOGLE|REDIS|PRODUCTION_URL|CORS_EXTRA_ORIGINS|JWT)/i.test(key)) {
    delete process.env[key];
  }
}
for (const key of ["SECRET_KEY", "PUBLIC_KEY", "WEBHOOK_SECRET", "INTENT"]) {
  const name = `SAFEPAY_SANDBOX_${key}`;
  process.env[name] = parsed[name] || "";
}
Object.assign(process.env, {
  GOOGLE_CLIENT_ID: parsed.GOOGLE_SANDBOX_CLIENT_ID?.trim() || "",
  SELLO_FEATURED_SANDBOX: "true",
  NODE_ENV: "development",
  MONGO_URI: "mongodb://127.0.0.1:27019/sello_featured_dev?directConnection=true&replicaSet=sello-sandbox",
  PORT: "4100",
  CLIENT_URL: "http://localhost:5174,http://localhost:5173,http://127.0.0.1:5174,http://127.0.0.1:5173",
  JWT_SECRET: parsed.JWT_SECRET || randomBytes(32).toString("hex"),
  SAFEPAY_SANDBOX_ENABLED: "true",
  INSPECTION_BUSINESS_MEMBERSHIP_REQUIRED: "true",
  AUCTION_PAID_MEMBERSHIP_REQUIRED: "true",
  SAFEPAY_SANDBOX_RETURN_URL: "http://localhost:5173/profile",
});

await import("../server.js");
