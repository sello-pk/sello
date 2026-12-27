import { activeBlock, blockMessage } from "../services/auctionFinance.js";
import jwt from 'jsonwebtoken';
import User from '../models/userModel.js';
import { isStaffWithoutRights } from "./permissionMiddleware.js";
import { logStaffChange } from "../utils/helpers.js";
import Logger from '../utils/logger.js';
import { evaluateAuctionBidAccess } from "../utils/auctionAccess.js";
import { passesAuctionMembershipGate } from "../services/auctionMembership.js";
import { loadAccountFeatureEligibility } from "../services/dealerFeatureEligibility.js";

/** All that a staff account without a role may use: sign-in, its own profile and its own notices. */
const OWN_ACCOUNT_PATH = /^\/api\/(auth|users\/(me|profile)|notifications(\/me|\/read-all|\/[a-f0-9]{24}\/read)?)(\/|\?|$)/i;

/**
 * Authentication Middleware
 * Verifies JWT token and checks user status
 */
export const auth = async (req, res, next) => {
    try {
        let token = null;

        // Try to get token from Authorization header first
        const authHeader = req.headers.authorization;
        if (authHeader && authHeader.startsWith("Bearer ")) {
            token = authHeader.split(" ")[1];
        }

        // Fallback: try to get token from cookies
        if (!token && req.cookies && req.cookies.token) {
            token = req.cookies.token;
        }

        // Check if token exists
        if (!token) {
            return res.status(401).json({
                success: false,
                message: "Not authorized. No token provided or invalid format."
            });
        }

        // Verify token
        // Check if JWT_SECRET is configured (should be caught at startup, but check here as fallback)
        if (!process.env.JWT_SECRET) {
            Logger.error('JWT_SECRET not configured in auth middleware');
            return res.status(500).json({
                success: false,
                message: "Server configuration error. Please contact support."
            });
        }

        let decoded;
        try {
            decoded = jwt.verify(token, process.env.JWT_SECRET);
        } catch (jwtError) {
            if (jwtError.name === 'TokenExpiredError') {
                return res.status(401).json({
                    success: false,
                    message: "Token has expired. Please login again."
                });
            }
            return res.status(401).json({
                success: false,
                message: "Invalid token. Please login again."
            });
        }

        if (decoded?.type && decoded.type !== "access") {
            return res.status(401).json({
                success: false,
                message: "Invalid token type. Please login again."
            });
        }

        // Find user
        const user = await User.findById(decoded.id).select("-password -otp -otpExpiry");
        
        if (!user) {
            return res.status(401).json({
                success: false,
                message: "User not found. Token is invalid."
            });
        }

        // Check user status
        if (user.status === 'suspended') {
            return res.status(403).json({
                success: false,
                message: "Your account has been suspended. Please contact support."
            });
        }

        if (user.status === 'inactive') {
            return res.status(403).json({
                success: false,
                message: "Your account is inactive. Please contact support to activate it."
            });
        }

        if (await isStaffWithoutRights(user) && !OWN_ACCOUNT_PATH.test(req.originalUrl)) {
            return res.status(403).json({ success: false, message: "Your staff account has no role yet. Ask the Owner to give you one." });
        }

        // Attach user to request
        req.user = user;
        logStaffChange(req, res);
        next();
    } catch (error) {
        Logger.error("Auth Middleware Error", error);
        return res.status(500).json({
            success: false,
            message: "Authentication error. Please try again.",
            error: process.env.NODE_ENV === 'development' ? error.message : undefined
        });
    }
};

/**
 * Role-based Authorization Middleware
 * Use after auth middleware
 */
export const authorize = (...roles) => {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({
                success: false,
                message: "Not authorized. Please login first."
            });
        }

        if (!roles.includes(req.user.role)) {
            return res.status(403).json({
                success: false,
                message: "Access denied. Insufficient permissions."
            });
        }

        next();
    };
};

/**
 * Optional Authentication Middleware
 * Tries to authenticate user but silently continues if no token or token is invalid/expired.
 * Useful for routes that work with or without a logged-in user.
 */
export const optionalAuth = async (req, res, next) => {
  try {
    let token = null;

    // Try to get token from Authorization header first
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
      token = authHeader.split(" ")[1];
    }

    // Fallback: try to get token from cookies
    if (!token && req.cookies && req.cookies.token) {
      token = req.cookies.token;
    }

    // No token — continue without user
    if (!token) return next();

    // Token present — try to verify
    if (!process.env.JWT_SECRET) return next();

    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch {
      // Token expired or invalid — continue without user
      return next();
    }

    if (decoded?.type && decoded.type !== "access") return next();

    const user = await User.findById(decoded.id).select("-password -otp -otpExpiry");
    if (user && !["suspended", "inactive"].includes(user.status) && !(await isStaffWithoutRights(user))) {
      req.user = user;
    }
  } catch {
    // Silently continue on any error
  }
  next();
};

/**
 * Auction Bid Access Middleware
 * Centralized capability + verification enforcement for bidding APIs.
 */
export const requireAuctionBidAccess = async (req, res, next) => {
    try {
        if (!req.user) {
            return res.status(401).json({
                success: false,
                message: "Not authorized. Please login first."
            });
        }

        const block = await activeBlock(req.user._id);
        if (block) return res.status(403).json({ success: false, code: "AUCTION_BLOCKED", message: blockMessage(block) });
        const eligibility = await loadAccountFeatureEligibility(req.user);
        if (eligibility) {
            if (!eligibility.auctions) return res.status(403).json({
                success: false, code: "AUCTION_ACCESS_DENIED", message: eligibility.reasons.join(" "),
            });
            return next();
        }
        const access = evaluateAuctionBidAccess(req.user);
        req.auctionAccess = access;

        if (!access.allowed) {
            Logger.warn("Auction bid access denied", {
                userId: req.user?._id,
                role: req.user?.role,
                mode: access.mode,
                capabilities: access.capabilities,
                path: req.originalUrl
            });
            return res.status(403).json({
                success: false,
                message: access.reason,
                code: "AUCTION_ACCESS_DENIED",
                data: {
                    mode: access.mode,
                    capabilities: access.capabilities
                }
            });
        }

        if (!await passesAuctionMembershipGate(req.user)) {
            return res.status(403).json({ success: false, code: "AUCTION_MEMBERSHIP_REQUIRED",
                message: "An active Auction Membership and approved dealer eligibility are required." });
        }
        if (access.warning) {
            res.setHeader("x-auction-access-warning", access.warning);
        }

        next();
    } catch (error) {
        Logger.error("Auction access middleware error", error);
        return res.status(500).json({
            success: false,
            message: "Failed to validate auction access."
        });
    }
};

