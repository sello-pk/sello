import { redirectTermsAliases } from "./middlewares/termsRedirect.js";
import cookieParser from "cookie-parser";
import express from "express";
import dotenv from "dotenv";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import mongoose from "mongoose";
import path from "path"; // Added for safe path resolving
import fs from "node:fs"; // For detecting the built client (single-service mode)
import { fileURLToPath } from "node:url"; // Resolves server dir regardless of cwd

import Logger from "./utils/logger.js";
import { performanceMonitor } from "./middlewares/performanceMiddleware.js";
import { SERVER_CONFIG, SITE_CONFIG } from "./config/index.js";

import {
  notFoundHandler,
  errorHandler,
  validationErrorHandler,
  duplicateKeyErrorHandler,
  castErrorHandler,
  multerErrorHandler,
} from "./middlewares/errorHandler.js";

// Routes
import apiRoutes from "./routes/index.js";
import feedRoutes from "./routes/feedRoutes.js";
import requestIdMiddleware from "./middlewares/requestIdMiddleware.js";
import { requestTimeout } from "./middlewares/requestTimeout.js";
import { sanitizeInput, plainInput } from "./middlewares/sanitizeMiddleware.js";
import { signPrivateLinks, UNAVAILABLE_DOCUMENT } from "./utils/helpers.js";
import { apiLimiter } from "./middlewares/securityMiddleware.js";
import { safepayWebhook } from "./controllers/safepayWebhookController.js";
import { stripeWebhook } from "./controllers/billingDomainController.js";
import { sandboxImageDirectory } from "./services/featuredSandboxImages.js";
import { INDEXNOW_KEY } from "./utils/indexNow.js";
import { cleanPath, isListingPath } from "../client/src/utils/listingUrl.js";
import { SITE_FOLDER, websiteState } from "./services/notificationDelivery.js";

if (process.env.SELLO_FEATURED_SANDBOX !== "true") dotenv.config();

export const app = express();

// Behind nginx/Cloudflare PM2 sees X-Forwarded-For. Without trust proxy,
// express-rate-limit throws ERR_ERL_UNEXPECTED_X_FORWARDED_FOR and blocks API traffic.
app.set("trust proxy", 1);

/* ------------------------ SINGLE-SERVICE CLIENT (STATIC) ------------------------ */
// When the built React client exists (../client/dist), Express serves it on the
// same origin as the API so the whole app runs as one Render Web Service.
// Path is resolved from THIS file, not process.cwd(), so it works no matter how
// the process is launched (Render, PM2, foreground, etc.).
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDist = path.resolve(__dirname, "../client/dist");
const clientIndex = path.join(clientDist, "index.html");
// The live release is refreshed every few minutes and can be rolled back. client/dist stays as the last build left it, so it is used only without a release.
const siteRoot = () => { const release = path.join(SITE_FOLDER, "current"); return fs.existsSync(path.join(release, "app-shell.html")) ? release : clientDist; };
// The app without the homepage's own title, text and canonical. Pages without a prepared file start from it.
const appShell = () => { const file = path.join(siteRoot(), "app-shell.html"); return fs.existsSync(file) ? file : clientIndex; };
// A new build empties client/dist for some minutes. A failed one can leave it empty. The live release is then enough.
const servesClient = fs.existsSync(clientIndex) || siteRoot() !== clientDist;

/* ---------------------------- SECURITY (HELMET) --------------------------- */
app.use(
  helmet({
    crossOriginOpenerPolicy: { policy: "unsafe-none" },
    crossOriginEmbedderPolicy: { policy: "unsafe-none" },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: [
          "'self'",
          "https:",
          "http:",
          "data:",
          "blob:",
          "'unsafe-inline'",
        ],
        scriptSrc: [
          "'self'",
          "'unsafe-inline'",
          "'unsafe-eval'",
          "https://accounts.google.com",
          "https://apis.google.com",
          "https://connect.facebook.net",
          "https://www.facebook.com",
          "https://cdn.tiny.cloud",
          "https://*.tiny.cloud",
          // Google AdSense (loader + ad rendering)
          "https://pagead2.googlesyndication.com",
          "https://*.googlesyndication.com",
          "https://*.adtrafficquality.google",
          "https://*.doubleclick.net",
          "https://www.googletagservices.com",
          "https://adservice.google.com",
          "https://www.google.com",
          "https://www.googletagmanager.com",
        ],
        // The built pages load their stylesheet with this one handler:
        // this.onload=null;this.rel='stylesheet'
        scriptSrcAttr: ["'unsafe-hashes'", "'sha256-1jAmyYXcRq6zFldLe/GCgIDJBiOONdXjTLgEFMDnDSM='"],
        connectSrc: [
          "'self'",
          "https://api.sello.pk",
          "https://api2.autoones.com",
          "https://www.sello.pk",
          "https://sello.pk",
          "https://accounts.google.com",
          "https://nominatim.openstreetmap.org", // Finds an address on the map
          "https://www.googleapis.com",
          "https://*.gstatic.com",
          "https://connect.facebook.net",
          "https://www.facebook.com",
          "wss://api.sello.pk",
          "wss://localhost:4002",
          "ws://localhost:4002",
          "http://localhost:4002",
          "https://localhost:4002",
          // Google AdSense
          "https://pagead2.googlesyndication.com",
          "https://*.googlesyndication.com",
          "https://*.adtrafficquality.google",
          "https://*.doubleclick.net",
          "https://*.google.com",
        ],
        frameSrc: [
          "'self'",
          "https://*.tiny.cloud",
          "https://cdn.tiny.cloud",
          "https://accounts.google.com",
          "https://*.google.com",
          "https://www.facebook.com",
          // Google AdSense ad iframes
          "https://*.googlesyndication.com",
          "https://*.doubleclick.net",
          "https://*.adtrafficquality.google",
        ],
        styleSrc: [
          "'self'",
          "'unsafe-inline'",
          "https://fonts.googleapis.com",
          "https://cdn.tiny.cloud",
          "https://*.tiny.cloud",
          "https://accounts.google.com",
        ],
        fontSrc: [
          "'self'",
          "data:",
          "https://fonts.gstatic.com",
          "https://cdn.tiny.cloud",
          "https://*.tiny.cloud",
        ],
        imgSrc: [
          "'self'",
          "data:",
          "blob:",
          "https:",
          "http:",
          "https://res.cloudinary.com",
          "https://*.cloudinary.com",
          "https://api.sello.pk",
        ],
        workerSrc: [
          "'self'",
          "blob:",
          "https://cdn.tiny.cloud",
          "https://*.tiny.cloud",
        ],
      },
    },
  }),
);

/* -------------------------------- CORE MIDDLEWARE ---------------------------- */
app.use(compression());
app.use(requestIdMiddleware);
app.use(requestTimeout(60000)); // 60s
app.use(cookieParser());
app.post("/api/billing/webhook/safepay", express.raw({ type: "application/json", limit: "64kb" }), safepayWebhook);
// Stripe signs the raw bytes, so handle its webhook before JSON parsing and input sanitizing.
app.post("/api/billing/webhook/stripe", express.raw({ type: "application/json", limit: "1mb" }), stripeWebhook);
// Files are sent as multipart uploads, which have their own limits. Only these JSON requests are large:
// a token payment or a wallet deposit carries its receipt, and an article can carry long formatted text.
app.use(["/api/auctions/token-payment", "/api/payments/deposit"], express.json({ limit: "12mb" }));
app.use("/api/blogs", express.json({ limit: "10mb" }));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));
app.use(plainInput);
// No request may ask for an unlimited page. 500 rows is the most that any list returns at once. The blog list checks its own value.
app.use("/api", (req, _res, next) => {
  if (req.query?.limit !== undefined && !req.path.startsWith("/blogs") && !(Number(req.query.limit) >= 1 && Number(req.query.limit) <= 500)) req.query.limit = Number(req.query.limit) > 500 ? "500" : "20";
  next();
});

/* ------------------------------------ CORS ----------------------------------- */
const allowedOrigins = SERVER_CONFIG.getAllowedOrigins();

// The built public sitemap contains no private data. Keep browser extractors
// independent of the API's authenticated-origin policy in single-service mode.
if (servesClient) {
  const publicSitemapCors = cors({ origin: '*', credentials: false, methods: ['GET', 'HEAD', 'OPTIONS'] });
  app.options('/sitemap.xml', publicSitemapCors);
  app.get('/sitemap.xml', publicSitemapCors, (_req, res) => {
    res.type('application/xml');
    res.set('Cache-Control', 'public, max-age=300, must-revalidate');
    res.sendFile(path.join(clientDist, 'sitemap.xml'), (error) => {
      if (error && !res.headersSent) res.status(error.statusCode || 500).type('text/plain').send('Sitemap unavailable');
    });
  });
}

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (
        SERVER_CONFIG.NODE_ENV !== "production" &&
        (origin.includes("localhost") || origin.includes("127.0.0.1"))
      )
        return callback(null, true);
      if (allowedOrigins.includes(origin)) return callback(null, true);

      Logger.warn(`CORS blocked origin: ${origin}`);
      return callback(new Error("CORS not allowed"), false);
    },
    credentials: true,
    // Let the separate frontend honor server throttling without exposing credentials.
    exposedHeaders: ["Retry-After", "RateLimit-Limit", "RateLimit-Remaining", "RateLimit-Reset", "X-RateLimit-Reset"],
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-Requested-With",
      "Idempotency-Key",
      "email",
    ],
    optionsSuccessStatus: 200,
  }),
);

app.options("*", cors());

/* ---------------------------- STATIC ASSETS --------------------------- */
// This serves as a backup to NGINX.
// Ensure the path correctly points to your build folder.
app.use(
  "/assets",
  express.static(path.join(process.cwd(), "build/assets"), {
    maxAge: "1y",
    immutable: true,
    index: false,
  }),
);

/* ---------------------------- BUSINESS LOGIC --------------------------- */
app.use(signPrivateLinks);
app.use(performanceMonitor);
app.use(
  sanitizeInput([
    "password",
    "token",
    "email",
    "name",
    "title",
    "description",
    "content",
  ]),
);
/* ----------------------------- ROUTES ----------------------------- */
app.use(feedRoutes);
if (process.env.SELLO_FEATURED_SANDBOX === "true") {
  app.use("/api/sandbox-listing-images", express.static(sandboxImageDirectory, { index: false }));
}
app.use("/api", apiLimiter, apiRoutes);

/* ---------------------- HEALTH & INFO ---------------------- */
// Opened instead of a private document when document storage is not available. It holds no file details.
app.get(UNAVAILABLE_DOCUMENT, (_req, res) => {
  res.status(503).set("Cache-Control", "no-store").type("html").send(`<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>Document not available | SELLO</title>
<body style="font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem;color:#0f172a">
<h1 style="font-size:1.4rem">This document cannot be opened right now</h1>
<p>Your document is safe and private. Our document storage is not available at the moment. Please try again later, or contact SELLO support.</p></body></html>`);
});
app.get("/api/health", (req, res) => {
  res.status(200).json({
    status: "OK",
    timestamp: new Date().toISOString(),
    database:
      mongoose.connection.readyState === 1 ? "Connected" : "Disconnected",
    uptime: process.uptime(),
    website: websiteState().state,
  });
});

app.get("/", (req, res, next) => {
  // In single-service mode the built client answers the root route.
  if (servesClient) return next();
  res.json({
    message: `🚀 ${SITE_CONFIG.NAME} API Server`,
    version: "2.0.0",
    environment: SERVER_CONFIG.NODE_ENV,
  });
});

/* ------------------ INDEXNOW KEY (also copied to client/public for nginx) ------------------ */
app.get(`/${INDEXNOW_KEY}.txt`, (_req, res) => {
  res.type("text/plain").send(INDEXNOW_KEY);
});

/* ------------------ ADS.TXT (Google AdSense authorized seller) ------------------ */
app.get("/ads.txt", (_req, res) => {
  res.type("text/plain").send("google.com, pub-9074113020959790, DIRECT, f08c47fec0942fa0\n");
});

/* ------------------ AGENTIC RESOURCE DISCOVERY & LLMS.TXT ------------------ */
app.get("/.well-known/ard.json", (_req, res) => {
  const ardPath = servesClient
    ? path.join(clientDist, ".well-known/ard.json")
    : path.resolve(__dirname, "../client/public/.well-known/ard.json");
  if (fs.existsSync(ardPath)) {
    res.type("application/json").sendFile(ardPath);
  } else {
    res.status(404).end();
  }
});

app.get("/llms.txt", (_req, res) => {
  const llmsPath = servesClient
    ? path.join(clientDist, "llms.txt")
    : path.resolve(__dirname, "../client/public/llms.txt");
  if (fs.existsSync(llmsPath)) {
    res.type("text/plain; charset=utf-8").sendFile(llmsPath);
  } else {
    res.status(404).end();
  }
});

/** First part of every address in client/src/routes/AppRouter.jsx. Add new pages here too. */
const APP_PAGES = new Set(["", "about", "accept-invite", "admin", "auction-membership", "auctions", "blog", "business-membership",
  "businesses", "car-compare", "car-details", "car-estimator", "car-inspection", "car-insurance", "car-loan-calculator", "cars", "contact",
  "create-post", "dealer", "driving-licence", "edit-auction-car", "edit-car", "filter", "forgot-password", "fuel-prices", "garage", "help",
  "help-center", "home", "inspection-report", "listings", "login", "my-chats", "my-listings", "my-requests", "petrol-prices", "privacy-policy", "profile",
  "refund-policy", "reset-password", "reset-success", "saved-cars", "search-results", "seller", "service-policy", "sign-up",
  "terms-and-conditions", "terms-condition", "terms-conditions", "used-cars", "vehicle-verification", "verify-otp", "view-all-brands"]);

/* ------------------ SINGLE-SERVICE STATIC + SPA FALLBACK ------------------ */
if (servesClient) {
  Logger.info(`Serving built client from ${clientDist}`);
  // Register before express.static so stale alias folders cannot serve duplicates.
  app.use(redirectTermsAliases);
  app.get('/terms-conditions', (_req, res) => {
    const shell = path.join(clientDist, 'terms-conditions', 'index.html');
    res.set('Cache-Control', 'no-cache');
    res.sendFile(fs.existsSync(shell) ? shell : clientIndex);
  });
  // One address for every page, reached in one step: no slash at the end, plural categories, no old address.
  app.use((req, res, next) => {
    if (!['GET', 'HEAD'].includes(req.method) || req.path === '/' || req.path.startsWith('/api')) return next();
    // cleanPath always starts with a single slash, so the address can never point to another website.
    const clean = cleanPath(req.path);
    if (clean === req.path) return next();
    const queryIndex = req.originalUrl.indexOf('?');
    return res.redirect(301, `${clean}${queryIndex >= 0 ? req.originalUrl.slice(queryIndex) : ''}`);
  });
  app.get('/car-estimator', (_req, res) => {
    const estimatorShell = path.join(clientDist, 'car-estimator', 'index.html');
    res.set('Cache-Control', 'no-cache');
    res.sendFile(fs.existsSync(estimatorShell) ? estimatorShell : clientIndex);
  });
  app.get(['/cars/compare', '/car-compare/'], (req, res, next) => {
    if (req.path === '/car-compare') return next();
    const query = req.originalUrl.slice(req.path.length);
    return res.redirect(301, `/car-compare${query}`);
  });
  app.get('/car-compare', (_req, res) => {
    const shell = path.join(clientDist, 'car-compare', 'index.html');
    res.set('Cache-Control', 'no-cache');
    res.sendFile(fs.existsSync(shell) ? shell : clientIndex);
  });
  app.get('/car-insurance', (_req, res) => {
    const shell = path.join(clientDist, 'car-insurance', 'index.html');
    res.set('Cache-Control', 'no-cache');
    res.sendFile(fs.existsSync(shell) ? shell : clientIndex);
  });
  // Redirect only the duplicate listing root, retaining filters in old links.
  app.get(['/cars', '/cars/'], (req, res) => {
    const queryIndex = req.originalUrl.indexOf('?');
    const query = queryIndex >= 0 ? req.originalUrl.slice(queryIndex) : '';
    res.redirect(301, `/listings${query}`);
  });
  // Mail apps show these pictures from another address, so only this folder may be used there.
  app.use("/email", (_req, res, next) => { res.set("Cross-Origin-Resource-Policy", "cross-origin"); next(); });
  app.use(express.static(clientDist, { redirect: false }));
  // SPA fallback: every non-API GET returns the app shell.
  // Prefer a build-time SEO shell when present; otherwise inject meta quickly
  // (hard timeout) so DB slowness never blocks the SPA.
  app.get("*", async (req, res, next) => {
    if (req.path.startsWith("/api")) return next();
    // Paginated listing pages (?page=2+): render the correct page server-side so
    // deep pages are crawlable and out-of-range returns 404 (not a page-1 soft-200).
    // Page 1 and all other requests fall through to the existing handling below.
    const listingsPage = req.path.match(/^\/listings(?:\/([\w-]+))?$/);
    if (listingsPage && Number(req.query.page) > 1 && mongoose.connection.readyState === 1) {
      try {
        const { buildListingsPageHtml } = await import("./utils/seoHtmlInject.js");
        const html = await buildListingsPageHtml(appShell(), { category: listingsPage[1] || "", page: req.query.page });
        if (html) return res.type("html").send(html);
        return res.status(404).set("X-Robots-Tag", "noindex").sendFile(appShell());
      } catch (error) {
        Logger.warn("Listings page inject skipped", { message: error?.message });
      }
    }
    // A page prepared by the build, for example /used-cars/lahore.
    // A vehicle is checked in the database first (below), so the page of a deleted one is never sent.
    const carMatch = req.path.match(/^\/cars\/([^/]+)\/?$/);
    if (!carMatch && /^(?:\/[\w-]+)+$/.test(req.path)) {
      const prepared = path.join(siteRoot(), req.path, "index.html");
      if (fs.existsSync(prepared)) return res.set("Cache-Control", "no-cache").sendFile(prepared);
    }
    const city = req.path.match(/^\/used-cars\/([^/]+)$/)?.[1];
    if (city && mongoose.connection.readyState === 1) {
      try {
        const { buildCityHtml } = await import("./utils/seoHtmlInject.js");
        const html = await buildCityHtml(appShell(), decodeURIComponent(city));
        if (html) return res.type("html").send(html);
        // The app then shows its own "not found" page.
        return res.status(404).set("X-Robots-Tag", "noindex").sendFile(appShell());
      } catch (error) {
        Logger.warn("City page skipped", { message: error?.message });
      }
    }
    if (req.path === "/search-results" && mongoose.connection.readyState === 1) {
      try {
        const { buildBrandHtml } = await import("./utils/seoHtmlInject.js");
        const html = await buildBrandHtml(appShell(), req.query);
        if (html) return res.type("html").send(html);
      } catch (error) {
        Logger.warn("Brand page skipped", { message: error?.message });
      }
    }
    if (carMatch) {
      const slug = carMatch[1];
      const preparedCar = /^[\w-]+$/.test(slug) ? path.join(siteRoot(), "cars", slug, "index.html") : "";
      const sendPrepared = () => preparedCar && fs.existsSync(preparedCar) && (res.set("Cache-Control", "no-cache").sendFile(preparedCar), true);
      try {
        const { buildCarDetailHtml, listingNotFoundHtml } = await import(
          "./utils/seoHtmlInject.js"
        );
        let timedOut = false;
        const html = await Promise.race([
          buildCarDetailHtml(appShell(), slug),
          new Promise((resolve) =>
            setTimeout(() => {
              timedOut = true;
              resolve(undefined);
            }, 2500),
          ),
        ]);
        if (html?.redirect) {
          const queryIndex = req.originalUrl.indexOf("?");
          return res.redirect(301, `${html.redirect}${queryIndex >= 0 && !html.redirect.includes("?") ? req.originalUrl.slice(queryIndex) : ""}`);
        }
        // The prepared page has the full content. The vehicle exists, so it may be sent.
        if (html) return sendPrepared() || res.type("html").send(html);
        // Inject finished with null → invalid/missing listing. Do not soft-404.
        if (!timedOut) {
          return res.status(404).type("html").send(listingNotFoundHtml(slug));
        }
        // DB/inject slow: fall back to SPA so real listings still open.
      } catch (error) {
        Logger.warn("Car SEO HTML inject skipped", { message: error?.message });
      }
      if (sendPrepared()) return;
    }
    // Pages the app does not have, and articles that do not exist, answer 404. The app still shows its own "not found" page.
    let known = APP_PAGES.has(req.path.split("/")[1] || "") && isListingPath(req.path);
    const article = known && req.path.match(/^\/blog\/([^/]+)\/?$/)?.[1];
    if (article && article !== "all" && mongoose.connection.readyState === 1) {
      try {
        const slug = decodeURIComponent(article);
        const { Blog } = await import("./models/blogModel.js");
        known = Boolean(await Blog.exists({
          status: "published", $or: [{ slug }, ...(/^[a-f\d]{24}$/i.test(slug) ? [{ _id: slug }] : [])],
        }).maxTimeMS(2500));
      } catch { /* a slow database must not hide a real article */ }
    }
    if (!known) res.status(404).set("X-Robots-Tag", "noindex");
    res.sendFile(req.path === "/" ? clientIndex : appShell());
  });
} else {
  Logger.info("Client build not found at ../client/dist — running API-only mode");
}

/* ---------------------- ERROR HANDLERS ---------------------- */
app.use(notFoundHandler);
app.use(validationErrorHandler);
app.use(duplicateKeyErrorHandler);
app.use(castErrorHandler);
app.use(multerErrorHandler);
app.use(errorHandler);

export default app;
