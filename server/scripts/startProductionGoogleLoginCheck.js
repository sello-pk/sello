import express from "express";
import cookieParser from "cookie-parser";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { fileURLToPath } from "node:url";

const envFile = fileURLToPath(new URL("../.env", import.meta.url));
const { parsed } = dotenv.config({ path: envFile, processEnv: {}, quiet: true });
if (!parsed?.MONGO_URI || !parsed.GOOGLE_CLIENT_ID) {
  throw new Error("Production MongoDB and Google client ID must be configured in server/.env.");
}

process.env.NODE_ENV = "development";
process.env.SELLO_FEATURED_SANDBOX = "false";
process.env.GOOGLE_CLIENT_ID = parsed.GOOGLE_CLIENT_ID;
const sandboxEnv = fileURLToPath(new URL("../.env.sandbox", import.meta.url));
const { parsed: local } = dotenv.config({ path: sandboxEnv, processEnv: {}, quiet: true });
if (!local?.PRODUCTION_GOOGLE_CHECK_JWT_SECRET) {
  throw new Error("Set PRODUCTION_GOOGLE_CHECK_JWT_SECRET in server/.env.sandbox.");
}
process.env.JWT_SECRET = local.PRODUCTION_GOOGLE_CHECK_JWT_SECRET;

const { googleLogin, refreshToken, logout } = await import("../controllers/authController.js");
const { getUserProfile } = await import("../controllers/userDomainController.js");
const { auth } = await import("../middlewares/authMiddleware.js");
const { asyncHandler } = await import("../middlewares/errorHandler.js");
const { default: adminDomainRoutes } = await import("../routes/adminDomainRoutes.js");
await mongoose.connect(parsed.MONGO_URI, {
  autoCreate: false,
  autoIndex: false,
  serverSelectionTimeoutMS: 5000,
});
await mongoose.connection.db.command({ ping: 1 });

const app = express();
app.set("existing Google accounts only", true);
app.use(express.json({ limit: "16kb" }));
app.use(cookieParser());
app.post("/api/auth/google", googleLogin);
app.post("/api/auth/refresh-token", refreshToken);
app.post("/api/auth/logout", logout);
app.get("/api/users/me", auth, asyncHandler(getUserProfile));
app.use("/api", (req, res, next) => {
  const isAllowedAdminRead = req.path === "/admin/dashboard"
    || /^\/admin\/users(?:\/[a-f0-9]{24})?$/i.test(req.path);
  if (req.method === "GET" && isAllowedAdminRead) {
    return adminDomainRoutes(req, res, next);
  }
  next();
});
app.listen(4101, "127.0.0.1", () => {
  console.log("Local Google login check is connected to production MongoDB on 127.0.0.1:4101.");
});
