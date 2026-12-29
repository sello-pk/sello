import { commercialFilter } from "../../client/src/utils/commercialFields.js";
import crypto from "node:crypto";
import mongoose from "mongoose";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { v2 as cloudinary } from "cloudinary";
import nodemailer from "nodemailer";
import { EMAIL_CONFIG } from "../config/index.js";
import AuditLog from "../models/auditLogModel.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/* -------------------------------------------------------------------------- */
/*                               LOGGER UTILITY                               */
/* -------------------------------------------------------------------------- */

export class Logger {
  static info(msg, meta = {}) {
    console.log(`[INFO] ${msg}`, meta);
  }
  static warn(msg, meta = {}) {
    console.warn(`[WARN] ${msg}`, meta);
  }
  static error(msg, err = null, meta = {}) {
    console.error(`[ERROR] ${msg}`, err, meta);
  }
  static analytics(event, userId, meta = {}) {
    console.log(`[ANALYTICS] ${event}`, { userId, ...meta });
  }
  static request(req, res, responseTime) {
    const url = req.originalUrl || req.url || "";
    // Keep logs readable: conditional/etag cache hits are expected and frequent.
    if (res.statusCode === 304) return;
    if (req.method === "OPTIONS") return;

    const msg = `${req.method} ${url} ${res.statusCode} ${responseTime}ms`;
    if (res.statusCode >= 500) this.error(`API Error: ${msg}`);
    else if (res.statusCode >= 400) {
      // 401 on refresh-token or blog comments is expected when not logged in – log as info to reduce noise
      const expected401 =
        res.statusCode === 401 &&
        (url.includes("/auth/refresh-token") || url.includes("/comments"));
      if (expected401) this.info(`API Request: ${msg}`);
      else this.warn(`API Warning: ${msg}`);
    } else this.info(`API Request: ${msg}`);
  }
  static query(operation, collection, duration, meta = {}) {
    const msg = `DB Query: ${operation} ${collection} (${duration}ms)`;
    if (duration > 500) this.warn(msg, meta);
    else this.info(msg, meta);
  }
}

export const createAuditLog = async (
  actor,
  action,
  details = {},
  target = null,
  req = null,
) => {
  try {
    if (req) req.auditLogged = true;
    await AuditLog.create({
      actor: actor._id || actor,
      actorEmail: actor.email,
      action,
      details: { ...(actor.role === "admin" ? { staffName: actor.name, staffRole: actor.adminRole || "Admin" } : {}), ...details },
      target: target?._id || target,
      ipAddress: req?.ip,
      userAgent: req?.headers?.["user-agent"],
      timestamp: new Date(),
    });
  } catch (e) {
    Logger.error("Activity Log entry could not be saved", e, { action });
  }
};

const PRIVATE_FIELD = /pass|otp|code|token|secret|cnic|iban|account.?number|document|receipt|image|photo|file|content|html|destination/i;
const PERSONAL_PATHS = /^\/(auth|chats?|car-chat|support-chat|notifications\/(read|mark)|users\/(me|save|unsave|saved|recently|profile|notifications)|recently-viewed|analytics\/track|saved-searches)(\/|$)|\/(read|mark-read|read-all|typing|preview)$/;

/** The fields a staff member sent, shortened, without anything private. */
const changedFields = (body = {}) => Object.fromEntries(Object.entries(body)
  .filter(([key, value]) => !PRIVATE_FIELD.test(key) && value !== undefined && value !== "").slice(0, 20)
  .map(([key, value]) => [key.replace(/[.$]/g, "_"), typeof value === "object" && value ? (Array.isArray(value) ? `${value.length} item(s)` : JSON.stringify(value, (k, v) => (PRIVATE_FIELD.test(k) ? "[hidden]" : v)).slice(0, 200)) : String(value).slice(0, 200)]));

/** Every change made by staff is written to the Activity Log, unless the action already wrote its own, fuller entry. */
export const logStaffChange = (req, res) => {
  if (req.user?.role !== "admin" || ["GET", "HEAD", "OPTIONS"].includes(req.method) || req.staffChangeWatched) return;
  req.staffChangeWatched = true;
  const path = String(req.originalUrl || "").split("?")[0].replace(/^\/api/, "");
  if (req.method !== "DELETE" && PERSONAL_PATHS.test(path)) return;
  res.on("finish", () => {
    if (req.auditLogged || res.statusCode >= 400) return;
    const id = path.match(/[a-f0-9]{24}/i)?.[0];
    createAuditLog(req.user, "staff_change", {
      operation: `${req.method} ${path.replace(/[a-f0-9]{24}/gi, ":id")}`, method: req.method, record: id,
      changes: changedFields(req.body), ...(req.auditDetails || {}),
      reason: String(req.body?.reason || req.body?.notes || req.body?.adminNotes || req.body?.rejectionReason || "").slice(0, 300) || undefined,
    }, null, req);
  });
};

export const getAuditLogs = async (query = {}, options = {}) => {
  const { limit = 100, skip = 0, sort = { timestamp: -1 } } = options;
  return await AuditLog.find(query)
    .populate("actor", "name email")
    .populate("target", "name email")
    .sort(sort)
    .skip(skip)
    .limit(limit);
};

/** Page and size for a long list. Without a page the newest 500 records are returned. */
export const listPage = (query = {}, max = 500) => {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(max, Math.max(1, parseInt(query.limit, 10) || max));
  return { page, limit, skip: (page - 1) * limit };
};
export const pageInfo = ({ page, limit }, total) => ({ page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) });

/* -------------------------------------------------------------------------- */
/*                              VALIDATORS UTILITY                            */
/* -------------------------------------------------------------------------- */

export const isValidObjectId = (id) => mongoose.Types.ObjectId.isValid(id);
export const safeParseInt = (v, d = 0) =>
  isNaN(parseInt(v)) ? d : parseInt(v);
export const safeParseFloat = (v, d = 0) =>
  isNaN(parseFloat(v)) ? d : parseFloat(v);
export const safeParseJSON = (s, d = null) => {
  try {
    return JSON.parse(s);
  } catch {
    return d;
  }
};
export const isValidEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

export const parseArray = (val) => {
  if (!val) return [];
  if (Array.isArray(val))
    return val.map((v) => String(v).trim()).filter(Boolean);
  try {
    const p = JSON.parse(val);
    if (Array.isArray(p)) return p.map((v) => String(v).trim()).filter(Boolean);
  } catch {}
  return String(val)
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
};

/* -------------------------------------------------------------------------- */
/*                              CLOUDINARY UTILITY                            */
/* -------------------------------------------------------------------------- */

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

/** Max concurrent uploads to Cloudinary — balanced for speed + reliability */
const LISTING_UPLOAD_CONCURRENCY = Math.max(
  1,
  parseInt(process.env.CLOUDINARY_UPLOAD_CONCURRENCY, 10) || 3,
);
const LISTING_UPLOAD_RETRIES = Math.max(
  1,
  parseInt(process.env.CLOUDINARY_UPLOAD_RETRIES, 10) || 3,
);
const LISTING_UPLOAD_MAX_CONCURRENCY = Math.max(
  LISTING_UPLOAD_CONCURRENCY,
  parseInt(process.env.CLOUDINARY_UPLOAD_MAX_CONCURRENCY, 10) || 4,
);

function isTransientCloudinaryError(err) {
  const code = err?.http_code ?? err?.error?.http_code ?? err?.statusCode;
  const name = err?.name ?? err?.error?.name;
  const msg = (err?.message || "").toLowerCase();
  if (code === 502 || code === 503 || code === 499) return true;
  if (name === "TimeoutError") return true;
  if (
    msg.includes("502") ||
    msg.includes("timeout") ||
    msg.includes("unexpected status")
  )
    return true;
  return false;
}

/**
 * Upload buffer to Cloudinary (single call, no retry).
 * transformation: limit width/height so Cloudinary stores smaller derivatives.
 */
export const uploadCloudinary = (fileBuffer, options = {}) => {
  return new Promise((resolve, reject) => {
    if (!fileBuffer || !Buffer.isBuffer(fileBuffer)) {
      reject(new Error("Invalid file buffer for upload"));
      return;
    }

    // Scale timeout by payload size to reduce false timeouts on larger photos.
    const bytes = fileBuffer.length || 0;
    const timeoutMs =
      options.timeout ||
      Math.max(45000, Math.min(120000, 45000 + Math.ceil(bytes / 200000)));
    const timeout = setTimeout(() => {
      reject(new Error("Upload timeout"));
      stream.destroy();
    }, timeoutMs);

    const uploadOptions = {
      folder: options.folder || "sello_uploads",
      resource_type: "image",
      // Lighter processing = fewer 502s under load (no eager transform chain on upload)
      quality: options.quality ?? "auto:eco",
      fetch_format: "auto",
      transformation: options.transformation || [
        { width: 1200, height: 1200, crop: "limit" }, // Reduced size for faster upload
      ],
    };
    const stream = cloudinary.uploader.upload_stream(
      uploadOptions,
      (err, res) => {
        clearTimeout(timeout);
        if (err) reject(err);
        else if (!res?.secure_url)
          reject(new Error("Cloudinary returned no URL"));
        else resolve(res.secure_url);
      },
    );
    stream.on("error", (err) => {
      clearTimeout(timeout);
      reject(err);
    });
    stream.end(fileBuffer);
  });
};

/**
 * Upload a raw file (e.g. PDF) to Cloudinary. Use for inspection reports and documents.
 */
export const uploadRawToCloudinary = (fileBuffer, options = {}) => {
  return new Promise((resolve, reject) => {
    if (!fileBuffer || !Buffer.isBuffer(fileBuffer)) {
      reject(new Error("Invalid file buffer for raw upload"));
      return;
    }

    // Add timeout to prevent hanging
    const timeoutMs = options.timeout || 90000; // 90 seconds timeout for PDFs/docs
    const timeout = setTimeout(() => {
      reject(new Error("Upload timeout"));
      stream.destroy();
    }, timeoutMs);

    const folder = options.folder || "sello_uploads";
    const stream = cloudinary.uploader.upload_stream(
      { folder, resource_type: "raw" },
      (err, res) => {
        clearTimeout(timeout);
        if (err) reject(err);
        else if (!res?.secure_url)
          reject(new Error("Cloudinary returned no URL"));
        else resolve(res.secure_url);
      },
    );
    stream.on("error", (err) => {
      clearTimeout(timeout);
      reject(err);
    });
    stream.end(fileBuffer);
  });
};

const PRIVATE_LINK_SECONDS = 30 * 60;
export const UNAVAILABLE_DOCUMENT = "/api/documents/unavailable";
const documentType = (buffer) => {
  if (buffer.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "jpg";
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buffer.subarray(0, 4).toString("latin1") === "RIFF" && buffer.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
  return null;
};

/**
 * Store an identity, licence, vehicle or payment document privately. The saved link does not open the file:
 * signPrivateLinks turns it into a short-lived link only in responses to people allowed to see the record.
 */
export const uploadPrivateDocument = async (fileBuffer, { folder }) => {
  const extension = Buffer.isBuffer(fileBuffer) ? documentType(fileBuffer) : null;
  if (!extension) {
    throw Object.assign(new Error("Invalid file type. Please use a JPG, PNG, WebP or PDF file."), { statusCode: 400 });
  }
  const resourceType = extension === "pdf" ? "raw" : "image";
  const name = crypto.randomUUID();
  const upload = () => new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream({
      folder, resource_type: resourceType, type: "authenticated", timeout: 120000,
      public_id: resourceType === "raw" ? `${name}.${extension}` : name,
    }, (error, result) => error || !result?.public_id ? reject(error || new Error("Cloudinary returned no file")) : resolve(result));
    stream.on("error", reject);
    stream.end(fileBuffer);
  });
  for (let attempt = 1; ; attempt++) {
    try {
      const { public_id: id, version = 1, format } = await upload();
      return `https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME}/${resourceType}/authenticated/v${version}/${id}${
        resourceType === "raw" ? "" : `.${format || extension}`}`;
    } catch (error) {
      if (attempt >= LISTING_UPLOAD_RETRIES || !isTransientCloudinaryError(error)) throw error;
      await new Promise((done) => setTimeout(done, 1000 * attempt));
    }
  }
};

const PRIVATE_LINK = /https:\/\/res\.cloudinary\.com\/[^/"\s]+\/(image|raw)\/authenticated\/v\d+\/([\w./-]+)/g;

/** Give every private document in an answer a link that works for 30 minutes. */
export const signPrivateLinks = (req, res, next) => {
  const sendJson = res.json.bind(res);
  res.json = (body) => {
    const text = body && typeof body === "object" ? JSON.stringify(body) : "";
    if (!text?.includes("/authenticated/")) return sendJson(body);
    res.set("Cache-Control", "no-store");
    const expires_at = Math.floor(Date.now() / 1000) + PRIVATE_LINK_SECONDS;
    return sendJson(JSON.parse(text.replace(PRIVATE_LINK, (_link, type, path) => {
      const [, id, format = ""] = type === "raw" ? [path, path] : /^(.*?)(?:\.(\w+))?$/.exec(path);
      try {
        const url = cloudinary.utils.private_download_url(id, format, { resource_type: type, type: "authenticated", expires_at });
        return `${url}#${path.split("/").pop()}`;
      } catch (error) {
        // Without storage keys the document cannot open, but the rest of the page still loads.
        // This link opens a short message. The file name stays, so saving a form keeps the document.
        Logger.warn("Private document link could not be signed", { message: error?.message });
        return `${req.protocol}://${req.get("host")}${UNAVAILABLE_DOCUMENT}#${path.split("/").pop()}`;
      }
    })));
  };
  next();
};

/** Match a link a browser sends back to one of the documents already saved on the record. */
export const keepSavedDocuments = (sent, saved) => (saved || []).filter((link) => (sent || []).some((value) => {
  const file = String(link).split("/").pop();
  return value === link || (file && String(value).endsWith(`#${file}`));
}));

/** Finds the stored file behind one of our own Cloudinary links. Any other link gives null. */
export const cloudinaryAsset = (url) => {
  const match = /^https:\/\/res\.cloudinary\.com\/([^/]+)\/(image|raw|video)\/(upload|authenticated)\/(?:.+\/)?v\d+\/([^?#]+)$/.exec(String(url || ""));
  if (!match || match[1] !== process.env.CLOUDINARY_CLOUD_NAME) return null;
  const path = decodeURIComponent(match[4]);
  return { type: match[2], id: match[2] === "raw" ? path : path.replace(/\.[^./]+$/, ""),
    ...(match[3] === "authenticated" && { delivery: "authenticated" }) };
};

export const deleteCloudinaryFile = async ({ id, type, delivery }) => {
  const { result } = await cloudinary.uploader.destroy(id, { resource_type: type, invalidate: true, ...(delivery && { type: delivery }) });
  if (!["ok", "not found"].includes(result)) throw new Error(`Cloudinary answered: ${result || "nothing"}`);
};

/**
 * Upload one buffer with retries (502/503/timeout).
 */
async function uploadCloudinaryWithRetry(fileBuffer, options = {}) {
  let lastErr;
  for (let attempt = 1; attempt <= LISTING_UPLOAD_RETRIES; attempt++) {
    try {
      return await uploadCloudinary(fileBuffer, options);
    } catch (err) {
      lastErr = err;
      if (
        !isTransientCloudinaryError(err) ||
        attempt === LISTING_UPLOAD_RETRIES
      ) {
        throw err;
      }
      const delayMs = 800 * attempt;
      Logger.warn("Cloudinary upload retry", {
        attempt,
        delayMs,
        http_code: err?.http_code,
        name: err?.name,
      });
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastErr;
}

/**
 * Upload one raw buffer (PDF/docs) with retries for transient Cloudinary failures.
 */
export async function uploadRawToCloudinaryWithRetry(fileBuffer, options = {}) {
  let lastErr;
  for (let attempt = 1; attempt <= LISTING_UPLOAD_RETRIES; attempt++) {
    try {
      return await uploadRawToCloudinary(fileBuffer, options);
    } catch (err) {
      lastErr = err;
      if (
        !isTransientCloudinaryError(err) ||
        attempt === LISTING_UPLOAD_RETRIES
      ) {
        throw err;
      }
      const delayMs = 1000 * attempt;
      Logger.warn("Cloudinary raw upload retry", {
        attempt,
        delayMs,
        http_code: err?.http_code,
        name: err?.name,
      });
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastErr;
}

/**
 * Upload many listing images with bounded concurrency + retries.
 * Avoids 15 parallel streams → 502 / Request Timeout (499).
 */
export async function uploadListingImagesToCloudinary(files, options = {}) {
  const folder = options.folder || "sello_cars";
  if (!files?.length) return [];

  const buffers = files.map((f) => f.buffer).filter(Boolean);
  const totalBytes = buffers.reduce((sum, b) => sum + (b?.length || 0), 0);
  let adaptiveConcurrency = LISTING_UPLOAD_CONCURRENCY;
  if (totalBytes <= 10 * 1024 * 1024) adaptiveConcurrency = 4;
  else if (totalBytes <= 30 * 1024 * 1024) adaptiveConcurrency = 3;
  else adaptiveConcurrency = 2;
  const effectiveConcurrency = Math.max(
    1,
    Math.min(LISTING_UPLOAD_MAX_CONCURRENCY, adaptiveConcurrency),
  );

  Logger.info("Listing image upload scheduling", {
    count: buffers.length,
    totalMB: Math.round((totalBytes / (1024 * 1024)) * 100) / 100,
    concurrency: effectiveConcurrency,
    retries: LISTING_UPLOAD_RETRIES,
  });

  const urls = [];

  for (let i = 0; i < buffers.length; i += effectiveConcurrency) {
    const chunk = buffers.slice(i, i + effectiveConcurrency);
    const chunkUrls = await Promise.all(
      // The browser already made the photo smaller. It is not shrunk a second time here.
      chunk.map((buffer) => uploadCloudinaryWithRetry(buffer, {
        folder, quality: "auto:good", transformation: [{ width: 1600, height: 1600, crop: "limit" }],
      })),
    );
    urls.push(...chunkUrls);
  }
  return urls;
}

/* -------------------------------------------------------------------------- */
/*                                EMAIL UTILITY                               */
/* -------------------------------------------------------------------------- */

let _transporter = null;

const getTransporter = () => {
  if (_transporter) return _transporter;
  _transporter = nodemailer.createTransport({
    host: EMAIL_CONFIG.HOST,
    port: EMAIL_CONFIG.PORT,
    secure: process.env.SMTP_SECURE === "true" ? true : EMAIL_CONFIG.PORT === 465,
    auth: { user: EMAIL_CONFIG.MAIL, pass: EMAIL_CONFIG.PASSWORD },
  });
  return _transporter;
};

export const sendEmail = async (to, subject, html) => {
  if (process.env.ENABLE_EMAIL_NOTIFICATIONS === "false")
    return { actuallySent: false };
  try {
    const transporter = getTransporter();
    const info = await transporter.sendMail({
      from: `"${process.env.SITE_NAME || "Sello"}" <${EMAIL_CONFIG.MAIL}>`,
      to,
      subject,
      html,
    });
    return { actuallySent: true, messageId: info.messageId };
  } catch (e) {
    Logger.error("Email failed", e);
    _transporter = null;
    throw e;
  }
};

/* -------------------------------------------------------------------------- */
/*                                PHONE UTILITY                               */
/* -------------------------------------------------------------------------- */

export const generateOtp = () =>
  crypto.randomInt(100000, 1000000).toString();

export const sendVerificationCode = async (phone, code) => {
  // A real code must never reach production logs.
  if (process.env.NODE_ENV !== "production") Logger.info(`OTP for ${phone}: ${code}`);
  return { success: true };
};

/* -------------------------------------------------------------------------- */
/*                              ANALYTICS UTILITY                            */
/* -------------------------------------------------------------------------- */

export const trackEvent = async (event, userId = null, metadata = {}) => {
  Logger.analytics(event, userId, metadata);
};

/* -------------------------------------------------------------------------- */
/*                                QUERY BUILDER                               */
/* -------------------------------------------------------------------------- */

/** Escape user input so it can be safely embedded in RegExp (prevents SyntaxError / ReDoS). */
export const escapeRegex = (s) =>
  String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** One spelling of a city name for saving: no spaces around it and single spaces inside. The letters stay as typed. */
export const cleanCityName = (value) => typeof value === "string" ? value.replace(/\s+/g, " ").trim() : value;
/** Finds a city in any letter case, also in older records that were saved with extra spaces. */
export const cityPattern = (city) => new RegExp(`^\\s*${cleanCityName(String(city)).split(" ").map(escapeRegex).join("\\s+")}\\s*$`, "i");

/** Words people use for a whole vehicle type. Longer names are read first, so "electric bike" is not read as "bike". */
const VEHICLE_WORDS = [
  [["electric scooters?", "electric scooty", "electric scooties", "electric motor ?(?:bikes?|cycles?)", "electric bikes?", "e[- ]?(?:bikes?|scooters?)", "ev bikes?", "scoot(?:y|ies)", "scooters?"], ["E-bike"]],
  [["motor ?(?:bikes?|cycles?)", "bikes?"], ["Bike", "E-bike"]],
  [["tractors?", "harvesters?", "farm (?:vehicles?|equipment|machinery)"], ["Farm"]],
  [["trucks?", "lorr(?:y|ies)"], ["Truck"]], [["bus(?:es)?", "coaches"], ["Bus"]], [["(?:mini)?vans?"], ["Van"]], [["cars?"], ["Car"]],
];
const SEARCH_FIELDS = ["title", "make", "model", "variant", "city", "description"];
/**
 * What a visitor types in the search box: the text exactly as typed, or every word of it somewhere in the listing.
 * A word for a vehicle type ("scooty", "tractor") also finds that whole category.
 */
export const keywordSearch = (value) => {
  const text = String(Array.isArray(value) ? value[0] : value).replace(/\s+/g, " ").trim().slice(0, 100);
  if (!text) return [{}];
  let rest = ` ${text.toLowerCase()} `, types = null;
  for (const [words, names] of VEHICLE_WORDS) {
    const word = new RegExp(`(?<=\\s)(?:${words.join("|")})(?=\\s)`, "g");
    if (types || !word.test(rest)) continue;
    types = names;
    rest = rest.replace(word, " ");
  }
  const words = rest.replace(/\s(?:for|in|sale)(?=\s)/g, " ").split(" ").filter(Boolean).slice(0, 8);
  const has = (word, fields = SEARCH_FIELDS) => ({ $or: [...fields.map((field) => ({ [field]: new RegExp(escapeRegex(word), "i") })), ...(/^(?:19|20)\d{2}$/.test(word) ? [{ year: Number(word) }] : [])] });
  const every = [...(types ? [{ vehicleType: { $in: types } }] : []), ...words.map((word) => has(word))];
  // A plain category word must not match every advert that only mentions it in its description.
  const asTyped = has(text, types && !words.length ? ["title", "make", "model"] : SEARCH_FIELDS);
  return [asTyped, ...(every.length ? [{ $and: every }] : [])];
};

export const buildCarQuery = (query) => {
  const filter = {};

  const safeRegex = (pattern, flags = "i") => {
    try {
      return new RegExp(pattern, flags);
    } catch {
      return null;
    }
  };

  // 1. Keyword search
  if (query.search) filter.$or = keywordSearch(query.search);

  // 2. Exact match fields (make needs exact match for brand filtering)
  const exactMatchFields = [
    "make",
    "variant",
    "condition",
    "transmission",
    "fuelType",
    "city",
    "vehicleType",
    "bodyType",
    "ownerType",
    "warranty",
    "country",
    "colorExterior",
    "colorInterior",
  ];

  exactMatchFields.forEach((field) => {
    if (query[field]) {
      const regex = field === "city" ? cityPattern(query.city) : safeRegex(`^${escapeRegex(query[field])}$`, "i");
      if (regex) filter[field] = { $regex: regex };
    }
  });

  // 2b. Partial match fields (model should be more flexible)
  if (query.model) {
    const regex = safeRegex(escapeRegex(query.model), "i");
    if (regex) filter.model = { $regex: regex };
  }

  // 3. Numeric range fields
  const rangeFields = [
    { key: "price", min: "priceMin", max: "priceMax" },
    { key: "year", min: "yearMin", max: "yearMax" },
    { key: "mileage", min: "mileageMin", max: "mileageMax" },
    { key: "batteryRange", min: "batteryRangeMin", max: "batteryRangeMax" },
    { key: "motorPower", min: "motorPowerMin", max: "motorPowerMax" },
  ];

  rangeFields.forEach(({ key, min, max }) => {
    if (query[min] || query[max]) {
      filter[key] = {};
      if (query[min]) filter[key].$gte = Number(query[min]);
      if (query[max]) filter[key].$lte = Number(query[max]);
    }
  });

  Object.assign(filter, commercialFilter(query));

  // 4. Specific boolean / flag fields
  if (query.featured === "true") filter.featured = true;
  if (query.isApproved === "true") filter.isApproved = true;

  return { filter };
};

// Licensed file field names accepted across multer configs for backward compatibility
export const DEALER_LICENSE_FIELDS = [
  "businessLicense",
  "businessLicenseFile",
  "license",
  "cnicFile",
];

export const parseRequestTypesInput = (value) => {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return String(value).split(",").map((v) => v.trim()).filter(Boolean);
  }
};

export default {
  Logger,
  createAuditLog,
  getAuditLogs,
  isValidObjectId,
  safeParseInt,
  parseArray,
  uploadCloudinary,
  sendEmail,
  generateOtp,
  trackEvent,
  buildCarQuery,
  escapeRegex,
  parseRequestTypesInput,
};
