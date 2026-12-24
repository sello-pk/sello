/**
 * Security Middleware
 * File upload validation, ObjectId checks, and rate limiting (no extra file).
 */

import rateLimit from "express-rate-limit";
import Logger from "../utils/logger.js";
import { isValidObjectId } from "./sanitizeMiddleware.js";

const isProduction = process.env.NODE_ENV === "production";

/** Skip rate limit for localhost in development (avoids 429 from polling + many components) */
const isLocalhost = (req) => {
  const raw = req.ip || req.socket?.remoteAddress || req.headers["x-forwarded-for"];
  const ip = typeof raw === "string" ? raw.split(",")[0].trim() : raw;
  return ip === "::1" || ip === "127.0.0.1" || ip === "::ffff:127.0.0.1";
};

/** General API rate limit – leaves headroom for normal multi-request SPA sessions behind shared IPs. */
export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isProduction ? 900 : 10000,
  message: { success: false, message: "Too many requests. Please try again in a few minutes." },
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.path === "/health" || (!isProduction && isLocalhost(req)),
  handler: (req, res, _next, options) => {
    Logger.warn("Rate limit exceeded", { ip: req.ip || req.headers["x-forwarded-for"], path: req.originalUrl });
    res.status(429).json(options.message);
  },
});

/** Auction bid rate limit – 5 bids per 10 seconds per user (when authenticated) */
export const bidRateLimiter = rateLimit({
  windowMs: 10 * 1000,
  max: 5,
  message: { success: false, message: "Too many bids. Please slow down." },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    if (req.user?._id) return `bid:${req.user._id}`;
    return req.ip || req.socket?.remoteAddress || "anonymous";
  },
  handler: (req, res, _next, options) => {
    Logger.warn("Bid rate limit exceeded", { userId: req.user?._id, path: req.originalUrl });
    res.status(429).json(options.message);
  },
});

/**
 * Validate file upload security
 */
export const validateFileUpload = (req, res, next) => {
  if (!req.files || req.files.length === 0) {
    return next();
  }

  const allowedMimeTypes = [
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp",
  ];

  const maxFileSize = 20 * 1024 * 1024; // 20MB

  for (const file of req.files) {
    // Check MIME type
    if (!allowedMimeTypes.includes(file.mimetype)) {
      Logger.security("Invalid file type uploaded", {
        mimetype: file.mimetype,
        filename: file.originalname,
        userId: req.user?._id,
      });
      return res.status(400).json({
        success: false,
        message: `Invalid file type: ${file.mimetype}. Only images are allowed.`,
      });
    }

    // Check file size
    if (file.size > maxFileSize) {
      Logger.security("File too large uploaded", {
        size: file.size,
        filename: file.originalname,
        userId: req.user?._id,
      });
      return res.status(400).json({
        success: false,
        message: `File too large: ${(file.size / 1024 / 1024).toFixed(
          2
        )}MB. Maximum size is 20MB.`,
      });
    }

    // Check for suspicious file names
    if (
      file.originalname.includes("..") ||
      file.originalname.includes("/") ||
      file.originalname.includes("\\")
    ) {
      Logger.security("Suspicious filename detected", {
        filename: file.originalname,
        userId: req.user?._id,
      });
      return res.status(400).json({
        success: false,
        message: "Invalid filename.",
      });
    }
  }

  next();
};

/**
 * Validate ObjectId parameters
 */
export const validateObjectIds = (paramNames = ["id"]) => {
  return (req, res, next) => {
    for (const paramName of paramNames) {
      const id =
        req.params[paramName] || req.body[paramName] || req.query[paramName];
      if (id && !isValidObjectId(id)) {
        return res.status(400).json({
          success: false,
          message: `Invalid ${paramName}. Must be a valid MongoDB ObjectId.`,
        });
      }
    }
    next();
  };
};

/**
 * Check Cloudinary access (ensure proper folder structure)
 */
export const validateCloudinaryAccess = (folder) => {
  return (req, res, next) => {
    // In production, you might want to validate Cloudinary credentials
    // and ensure proper folder access
    req.cloudinaryFolder = folder || "sello_cars";
    next();
  };
};
