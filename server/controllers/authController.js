import User from "../models/userModel.js";
import RefreshToken from "../models/refreshTokenModel.js";
import Notification from "../models/notificationModel.js";
import Category from "../models/categoryModel.js";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import bcrypt from "bcrypt";
import crypto from "crypto";
import {
    uploadCloudinary,
    uploadPrivateDocument,
    Logger,
    sendEmail,
    generateOtp,
    isValidEmail,
    createAuditLog,
    sendVerificationCode,
    parseArray,
    parseRequestTypesInput,
    DEALER_LICENSE_FIELDS,
} from "../utils/helpers.js";
import { getPasswordResetTemplate, getStaffCodeTemplate, getWelcomeTemplate } from "../utils/emailTemplates.js";
import client from "../config/googleClient.js";
import { getUserPermissions } from "../middlewares/permissionMiddleware.js";
import { isSuperAdmin } from "../config/rbacPolicy.js";
import { STAFF_CODE_KEY, staffEmailReady, staffLoginCodeOn } from "../services/staffControls.js";
import Settings from "../models/settingsModel.js";
import { assertSignupAllowed } from "../services/accountDeletion.js";
import { AUCTION_REQUEST_TYPES } from "../utils/auctionAccess.js";

const ACCESS_COOKIE_MAX_AGE_MS = 30 * 60 * 1000;
const isProduction = process.env.NODE_ENV === "production";

const getAccessCookieOptions = () => ({
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    path: "/",
    maxAge: ACCESS_COOKIE_MAX_AGE_MS,
});

const getRefreshCookieOptions = (ttlDays = 7) => ({
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    path: "/",
    maxAge: Math.max(1, Number(ttlDays || 7)) * 24 * 60 * 60 * 1000,
});

const setAuthCookies = (res, accessToken, refreshToken, ttlDays = 7) => {
    res.cookie("token", accessToken, getAccessCookieOptions());
    res.cookie("refreshToken", refreshToken, getRefreshCookieOptions(ttlDays));
};

const clearAuthCookies = (res) => {
    res.clearCookie("token", { ...getAccessCookieOptions(), maxAge: undefined });
    res.clearCookie("refreshToken", { ...getRefreshCookieOptions(7), maxAge: undefined });
};

const normalizeMultipartScalar = (value) => {
    if (Array.isArray(value)) {
        const candidate = value.find((item) => item !== undefined && item !== null && String(item).trim() !== "");
        return candidate === undefined ? "" : String(candidate).trim();
    }
    return value == null ? "" : String(value).trim();
};

const uploadDealerDocument = async (file) => {
    if (!file?.buffer) return null;
    // Dealer verification files are stored as reference documents only.
    // Avoid image transformations here because they can slow or fail small PNG uploads in production.
    return uploadPrivateDocument(file.buffer, { folder: "dealer_documents" });
};

const MAX_OTP_ATTEMPTS = 5;
const RESET_COOKIE = "passwordReset";
const hashToken = (value) => crypto.createHash("sha256").update(String(value)).digest("hex");
const normalizeEmail = (email) => (typeof email === "string" ? email.toLowerCase().trim() : "");
const sameCode = (saved, given) => {
    const [a, b] = [saved, given].map((value) => Buffer.from(String(value ?? "")));
    return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
};

/** The Admin setting "Allow new registrations". Existing accounts can always sign in. */
const assertRegistrationOpen = async () => {
    if ((await Settings.findOne({ key: "allowRegistration" }).lean())?.value === false) {
        throw Object.assign(new Error("New registrations are closed at the moment. Please try again later."), { status: 403 });
    }
};

/** Save a new six-digit code. It replaces any earlier code and reset permission. */
const issueResetCode = async (user) => {
    const otp = generateOtp();
    await User.updateOne({ _id: user._id }, { $set: {
        otp, otpExpiry: new Date(Date.now() + 10 * 60 * 1000), otpAttempts: 0, otpVerified: false, resetTokenHash: null,
    } });
    return otp;
};

/* -------------------------------------------------------------------------- */
/*                                AUTH SERVICE                                */
/* -------------------------------------------------------------------------- */

const AuthService = {
    generateAccessToken: (userId, email) => {
        return jwt.sign({ id: userId, email, type: "access" }, process.env.JWT_SECRET, {
            expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || "15m"
        });
    },

    generateRefreshToken: () => crypto.randomBytes(32).toString("hex"),

    storeRefreshToken: async (userId, token, userAgent, ipAddress, ttlDays = 7) => {
        const expiresAt = new Date();
        expiresAt.setDate(expiresAt.getDate() + ttlDays);
        await RefreshToken.create({ token, userId, expiresAt, userAgent, ipAddress, isRevoked: false });
    },

    generateTokens: async (userId, email, userAgent, ipAddress, ttlDays = 7) => {
        const accessToken = AuthService.generateAccessToken(userId, email);
        const refreshToken = AuthService.generateRefreshToken();
        await AuthService.storeRefreshToken(userId, refreshToken, userAgent, ipAddress, ttlDays);
        return { accessToken, refreshToken, ttlDays };
    },

    validatePassword: (password) => password && password.length >= 6,

    register: async (req) => {
        const {
            name,
            email,
            password,
            role,
            dealerName,
            businessName,
            mobileNumber,
            businessPhone,
            whatsappNumber,
            country,
            state,
            city,
            area,
            vehicleTypes,
            description,
            website,
            establishedYear,
            employeeCount,
            facebook,
            instagram,
            twitter,
            linkedin,
            paymentMethods,
            auctionRequestTypes,
        } = req.body;

        const normalizedName = normalizeMultipartScalar(name);
        const normalizedEmail = normalizeMultipartScalar(email).toLowerCase();
        const normalizedPassword = normalizeMultipartScalar(password);
        const normalizedRole = normalizeMultipartScalar(role) || "individual";

        await assertRegistrationOpen();
        if (!normalizedName || !normalizedEmail || !normalizedPassword) {
            throw new Error("Missing name, email or password");
        }
        if (!isValidEmail(normalizedEmail)) throw new Error("Invalid email format");
        if (!AuthService.validatePassword(normalizedPassword)) throw new Error("Password too short");
        if (!["individual", "dealer"].includes(normalizedRole)) throw new Error("Invalid registration role");

        const existing = await User.findOne({ email: normalizedEmail });
        if (existing) throw new Error("User already exists");
        await assertSignupAllowed({ email: normalizedEmail, phone: businessPhone || mobileNumber });

        const avatarFile = req.file || (req.files && req.files.avatar && req.files.avatar[0]);
        if (!avatarFile) throw new Error("Avatar is required");

        const avatarUrl = await uploadCloudinary(avatarFile.buffer, { folder: "avatars" });
        const hashedPassword = await bcrypt.hash(normalizedPassword, 12);

        const userData = {
            name: normalizedName,
            email: normalizedEmail,
            avatar: avatarUrl,
            password: hashedPassword,
            role: normalizedRole,
            status: "active",
            isEmailVerified: false
        };

        if (normalizedRole === "dealer") {
            const dealerDocFile =
                req.files?.cnicFile?.[0] ||
                req.files?.businessLicense?.[0] ||
                req.files?.businessLicenseFile?.[0];
            if (!dealerDocFile) {
                throw new Error("Business license / CNIC is required");
            }

            let businessLicenseUrl = null;
            try {
                businessLicenseUrl = await uploadDealerDocument(dealerDocFile);
            } catch (uploadError) {
                Logger.error("Dealer registration document upload failed", uploadError);
                if (uploadError.statusCode === 400) throw uploadError;
                throw new Error(
                    "We could not upload your business license / CNIC right now. Please try again."
                );
            }

            const parsedPaymentMethods = parseArray(paymentMethods);
            const parsedEstablishedYear = establishedYear ? parseInt(String(establishedYear), 10) : null;

            userData.dealerInfo = {
                businessName: businessName || dealerName || name,
                businessLicense: businessLicenseUrl,
                businessPhone: businessPhone || mobileNumber,
                whatsappNumber: whatsappNumber?.trim() || null,
                country: country?.trim() || null,
                state: state?.trim() || null,
                city: city?.trim() || null,
                area: area?.trim() || null,
                vehicleTypes: vehicleTypes?.trim() || null,
                description: description?.trim() || null,
                website: website?.trim() || null,
                socialMedia: {
                    facebook: facebook?.trim() || null,
                    instagram: instagram?.trim() || null,
                    twitter: twitter?.trim() || null,
                    linkedin: linkedin?.trim() || null,
                },
                paymentMethods: parsedPaymentMethods,
                services: [],
                employeeCount: employeeCount?.trim() || null,
                establishedYear: Number.isFinite(parsedEstablishedYear)
                    ? parsedEstablishedYear
                    : null,
                specialties: [],
                languages: [],
                verified: false,
            };
            userData.phone = businessPhone || mobileNumber;
        }

        const requestTypes = parseRequestTypesInput(auctionRequestTypes).filter((type) =>
            AUCTION_REQUEST_TYPES.includes(type)
        );

        if (requestTypes.length > 0) {
            const now = new Date();
            if (requestTypes.includes("auctionBidder")) {
                userData.auctionCapabilities = userData.auctionCapabilities || {};
                userData.auctionCapabilities.auctionBidder = {
                    status: "pending",
                    requestedAt: now,
                };
            }
            if (requestTypes.includes("auctionDealer") || requestTypes.includes("dealer")) {
                userData.auctionCapabilities = userData.auctionCapabilities || {};
                userData.auctionCapabilities.auctionDealer = {
                    status: "pending",
                    requestedAt: now,
                };
            }
        }

        const user = await User.create(userData);

        try {
            await sendEmail(user.email, "Welcome to SELLO", getWelcomeTemplate(user.name));
        } catch (e) { Logger.warn("Welcome email failed", e); }

        return user;
    },

    login: async (email, password) => {
        const user = await User.findOne({ email: normalizeEmail(email) }).select("+password");
        if (!user) throw new Error("Invalid email or password");

        if (user.status === "suspended") throw new Error("Account suspended");
        if (user.status === "inactive") throw new Error("Account inactive");

        const isMatch = await bcrypt.compare(String(password), user.password);
        if (!isMatch) throw new Error("Invalid email or password");

        user.lastLogin = new Date();
        await user.save({ validateBeforeSave: false });
        return user;
    }
};

/* -------------------------------------------------------------------------- */
/*                         SECOND LOGIN STEP FOR STAFF                        */
/* -------------------------------------------------------------------------- */

const sessionUser = async (user) => ({ _id: user._id, name: user.name, email: user.email, role: user.role, avatar: user.avatar, status: user.status,
    adminRole: user.adminRole, roleId: user.roleId, permissions: user.role === "admin" ? await getUserPermissions(user) : user.permissions || {},
    dealerInfo: { verified: user.dealerInfo?.verified === true } });

const startSession = async (req, res, user, days) => {
    const { accessToken, refreshToken, ttlDays } = await AuthService.generateTokens(user._id, user.email, req.headers["user-agent"], req.ip, days);
    setAuthCookies(res, accessToken, refreshToken, ttlDays);
    return { user: await sessionUser(user), token: accessToken, accessToken };
};

const codeHash = (challenge, code) => hashToken(`${challenge}:${String(code).trim()}`);

/** Email a six-digit code. The browser gets a challenge, and both are needed to sign in. */
const sendStaffCode = async (user, remember) => {
    // Five unused codes in an hour, so nobody who knows a password can keep asking for new codes to guess.
    const since = new Date(Date.now() - 60 * 60 * 1000);
    const sentBefore = ((await User.findById(user._id).select("+loginCodesSent").lean())?.loginCodesSent || []).filter((at) => at > since);
    if (sentBefore.length >= 5) throw Object.assign(new Error("Too many codes were requested for this account. Please try again in an hour."), { status: 429 });
    const [challenge, code] = [crypto.randomBytes(32).toString("hex"), generateOtp()];
    await User.updateOne({ _id: user._id }, { $set: { loginCodesSent: [...sentBefore, new Date()], loginCode: { challenge: hashToken(challenge), code: codeHash(challenge, code),
        expiresAt: new Date(Date.now() + 10 * 60 * 1000), attempts: 0, remember: Boolean(remember) } } });
    const sent = await sendEmail(user.email, "Your SELLO Admin sign-in code", getStaffCodeTemplate(user.name, code)).catch(() => null);
    if (!sent?.actuallySent) throw Object.assign(new Error("The sign-in code could not be emailed. Please try again, or contact the server administrator."), { status: 503 });
    return challenge;
};

/** Check a code once. Every try is counted before the code is compared. */
const useStaffCode = async (challenge, code) => {
    if (typeof challenge !== "string" || typeof code !== "string") return null;
    const user = await User.findOneAndUpdate(
        { "loginCode.challenge": hashToken(challenge), "loginCode.expiresAt": { $gt: new Date() }, "loginCode.attempts": { $lt: MAX_OTP_ATTEMPTS }, role: "admin", status: "active" },
        { $inc: { "loginCode.attempts": 1 } }, { new: true },
    ).select("+loginCode");
    if (!user || !sameCode(user.loginCode?.code, codeHash(challenge, code))) return null;
    const used = await User.updateOne({ _id: user._id, "loginCode.code": user.loginCode.code }, { $unset: { loginCode: 1, loginCodesSent: 1 } });
    return used.modifiedCount ? user : null;
};

const askForStaffCode = async (res, user, remember) => {
    const challenge = await sendStaffCode(user, remember);
    return res.status(200).json({ success: true, message: "Enter the code we emailed you.", data: { codeRequired: true, challenge } });
};

export const verifyStaffLoginCode = async (req, res) => {
    try {
        const user = await useStaffCode(req.body.challenge, req.body.code);
        if (!user) return res.status(401).json({ success: false, message: "This code is wrong or has expired. Sign in again to get a new one." });
        return res.status(200).json({ success: true, message: "Logged in successfully", data: await startSession(req, res, user, user.loginCode.remember ? 30 : 7) });
    } catch (error) {
        Logger.error("Staff code error", error);
        return res.status(500).json({ success: false, message: "Failed to check the code" });
    }
};

/** Settings: the code is mandatory. The Super Admin can prove that the email arrives, but nobody can switch the code off here. */
export const getStaffLoginCode = async (req, res) => {
    if (!isSuperAdmin(req.user)) return res.status(403).json({ success: false, message: "Only the Super Admin can see this setting." });
    return res.json({ success: true, data: { enabled: await staffLoginCodeOn(), stoppedOnServer: process.env.STAFF_LOGIN_CODE === "off", emailReady: staffEmailReady() } });
};
export const testStaffLoginCode = async (req, res) => {
    try {
        if (!isSuperAdmin(req.user)) return res.status(403).json({ success: false, message: "Only the Super Admin can change this setting." });
        return res.json({ success: true, message: "A code was sent to your email.", data: { challenge: await sendStaffCode(req.user) } });
    } catch (error) {
        return res.status(error.status || 500).json({ success: false, message: error.status === 429 ? error.message : error.status ? "The email could not be sent. Staff cannot sign in on the live server until this works." : "Failed to send the code" });
    }
};
export const setStaffLoginCode = async (req, res) => {
    try {
        if (!isSuperAdmin(req.user)) return res.status(403).json({ success: false, message: "Only the Super Admin can change this setting." });
        if (req.body.enabled !== true) return res.status(400).json({ success: false, message: "The emailed code is mandatory for all staff, so it cannot be switched off." });
        const user = await useStaffCode(req.body.challenge, req.body.code);
        if (String(user?._id) !== String(req.user._id)) return res.status(400).json({ success: false, message: "This code is wrong or has expired." });
        await Settings.findOneAndUpdate({ key: STAFF_CODE_KEY }, { value: true, type: "boolean", category: "general", description: "Email code when staff sign in", updatedBy: req.user._id }, { upsert: true });
        await createAuditLog(req.user, "settings_changed", { operation: "staff_login_code_checked", next: true }, null, req);
        return res.json({ success: true, message: "The email arrives. Staff need an emailed code to sign in.", data: { enabled: true } });
    } catch (error) {
        Logger.error("Staff code setting error", error);
        return res.status(500).json({ success: false, message: "Failed to save the setting" });
    }
};

/* -------------------------------------------------------------------------- */
/*                              AUTH CONTROLLERS                              */
/* -------------------------------------------------------------------------- */

export const register = async (req, res) => {
    try {
        const user = await AuthService.register(req);
        const { accessToken, refreshToken, ttlDays } = await AuthService.generateTokens(user._id, user.email, req.headers["user-agent"], req.ip);

        setAuthCookies(res, accessToken, refreshToken, ttlDays);

        return res.status(201).json({
            success: true,
            message: "Registered successfully",
            data: { 
                user: { _id: user._id, name: user.name, email: user.email, role: user.role, avatar: user.avatar },
                token: accessToken,
                accessToken
            }
        });
    } catch (error) {
        Logger.error("Register Error", error);
        const cloudCode = error?.http_code ?? error?.error?.http_code;
        if (cloudCode) {
            return res.status(503).json({
                success: false,
                message: "File upload service error. Please try again in a moment.",
            });
        }
        if (error?.name === "ValidationError") {
            const message = Object.values(error.errors || {})
                .map((entry) => entry.message)
                .filter(Boolean)
                .join(" ");
            return res.status(400).json({
                success: false,
                message: message || "Please check the dealer details and try again.",
            });
        }
        const status = error.status || (error.message === "User already exists" ? 409 : 400);
        return res.status(status).json({ success: false, message: error.message });
    }
};

export const login = async (req, res) => {
    try {
        const { email, password, rememberMe } = req.body;
        if (!email || !password) return res.status(400).json({ success: false, message: "Email and password required" });

        const user = await AuthService.login(email, password);
        if (user.role === "admin" && await staffLoginCodeOn()) return await askForStaffCode(res, user, rememberMe);
        return res.status(200).json({ success: true, message: "Logged in successfully", data: await startSession(req, res, user, rememberMe ? 30 : 7) });
    } catch (error) {
        Logger.error("Login Error", error);
        return res.status(error.status || 401).json({ success: false, message: error.message });
    }
};

export const forgotPassword = async (req, res) => {
    try {
        const { email } = req.body;
        if (!email || !isValidEmail(email)) return res.status(400).json({ success: false, message: "Valid email required" });

        const user = await User.findOne({ email: email.toLowerCase().trim() });
        if (!user || user.status === "suspended") return res.status(200).json({ success: true, message: "If an account exists, OTP sent." });

        const otp = await issueResetCode(user);

        await sendEmail(user.email, "Password Reset Code", getPasswordResetTemplate(user.name, otp));
        return res.status(200).json({ success: true, message: "Password reset code sent." });
    } catch (error) {
        Logger.error("forgotPassword error", error);
        return res.status(500).json({ success: false, message: "Failed to send reset code" });
    }
};

export const verifyOtp = async (req, res) => {
    try {
        const email = normalizeEmail(req.body.email);
        const refused = () => res.status(400).json({ success: false, message: "Invalid or expired OTP. Please request a new code if you tried several times." });
        // Count the attempt before checking it, so parallel guesses cannot pass the limit.
        const user = email && await User.findOneAndUpdate(
            { email, otpExpiry: { $gt: new Date() }, otpAttempts: { $not: { $gte: MAX_OTP_ATTEMPTS } } },
            { $inc: { otpAttempts: 1 } },
            { new: true },
        ).select("+otp");
        if (!user || !sameCode(user.otp, req.body.otp)) return refused();

        // Only the browser that entered the right code may set the new password.
        const resetToken = crypto.randomBytes(32).toString("hex");
        const claimed = await User.updateOne(
            { _id: user._id, otp: user.otp },
            { $set: { otp: null, otpVerified: true, resetTokenHash: hashToken(resetToken), otpExpiry: new Date(Date.now() + 10 * 60 * 1000) } },
        );
        if (!claimed.modifiedCount) return refused();
        res.cookie(RESET_COOKIE, resetToken, { httpOnly: true, secure: isProduction, sameSite: "lax", path: "/", maxAge: 10 * 60 * 1000 });
        return res.status(200).json({ success: true, message: "OTP verified", data: { resetToken } });
    } catch (error) {
        Logger.error("verifyOtp error", error);
        return res.status(500).json({ success: false, message: "Failed to verify OTP" });
    }
};

export const resetPassword = async (req, res) => {
    try {
        const { password } = req.body;
        const email = normalizeEmail(req.body.email);
        if (typeof password !== "string" || password.length < 6) return res.status(400).json({ success: false, message: "Password too short" });

        const resetToken = req.body.resetToken || req.cookies?.[RESET_COOKIE];
        const user = email && resetToken && await User.findOneAndUpdate(
            { email, otpVerified: true, resetTokenHash: hashToken(resetToken), otpExpiry: { $gt: new Date() } },
            { $set: {
                password: await bcrypt.hash(password, 12), otp: null, otpExpiry: null, otpAttempts: 0, otpVerified: false, resetTokenHash: null,
                // The code was sent to this email, so its owner is confirmed.
                isEmailVerified: true,
            } },
        );
        if (!user) return res.status(400).json({ success: false, message: "Your code has expired. Please request a new code." });
        await RefreshToken.deleteMany({ userId: user._id });
        res.clearCookie(RESET_COOKIE, { httpOnly: true, secure: isProduction, sameSite: "lax", path: "/" });

        return res.status(200).json({ success: true, message: "Password updated" });
    } catch (error) {
        Logger.error("resetPassword error", error);
        return res.status(500).json({ success: false, message: "Failed to reset password" });
    }
};

export const logout = async (req, res) => {
    const refreshToken = req.cookies.refreshToken;
    if (refreshToken) await RefreshToken.updateOne({ token: refreshToken }, { isRevoked: true, revokedAt: new Date() });
    clearAuthCookies(res);
    return res.status(200).json({ success: true, message: "Logged out" });
};

export const refreshToken = async (req, res) => {
    try {
        const token = req.cookies.refreshToken;
        if (!token) {
            clearAuthCookies(res);
            return res.status(401).json({ success: false, message: "Refresh token missing" });
        }

        // An expired, signed access token binds refresh to the identity already in the SPA.
        // Cookie-only callers remain compatible; no unverified JWT payload is trusted.
        let expectedUserId;
        if (req.headers.authorization) {
            try {
                const match = /^Bearer (\S+)$/i.exec(req.headers.authorization);
                if (!match) throw new Error("Invalid access identity");
                const claims = jwt.verify(match[1], process.env.JWT_SECRET, { ignoreExpiration: true, algorithms: ["HS256"] });
                if (typeof claims.id !== "string" || !claims.id || (claims.type && claims.type !== "access")) throw new Error("Invalid access identity");
                expectedUserId = claims.id;
            } catch {
                clearAuthCookies(res);
                return res.status(401).json({ success: false, message: "Session identity is invalid. Please sign in again." });
            }
        }

        const revokedDoc = await RefreshToken.findOne({ token, isRevoked: true }).select("userId");
        if (expectedUserId && revokedDoc && String(revokedDoc.userId) !== expectedUserId) {
            clearAuthCookies(res);
            return res.status(401).json({ success: false, message: "Session identity changed. Please sign in again." });
        }
        if (revokedDoc?.userId) {
            // Reuse of a revoked token indicates possible session theft; invalidate all sessions for this user.
            await RefreshToken.deleteMany({ userId: revokedDoc.userId });
            clearAuthCookies(res);
            return res.status(401).json({ success: false, message: "Session expired. Please login again." });
        }

        const doc = await RefreshToken.findOne({ token, isRevoked: false }).populate("userId");
        if (!doc || doc.expiresAt < new Date()) {
            if (doc) {
                doc.isRevoked = true;
                doc.revokedAt = new Date();
                await doc.save();
            }
            clearAuthCookies(res);
            return res.status(401).json({ success: false, message: "Invalid or expired refresh token" });
        }

        if (expectedUserId && doc.userId && String(doc.userId._id) !== expectedUserId) {
            clearAuthCookies(res);
            return res.status(401).json({ success: false, message: "Session identity changed. Please sign in again." });
        }

        if (!doc.userId || doc.userId.status === "suspended" || doc.userId.status === "inactive") {
            await RefreshToken.deleteMany({ userId: doc.userId?._id || doc.userId });
            clearAuthCookies(res);
            return res.status(401).json({ success: false, message: "Session no longer valid. Please login again." });
        }

        // Rotate refresh token on every refresh request.
        doc.isRevoked = true;
        doc.revokedAt = new Date();
        await doc.save();

        const remainingTtlDays = Math.max(
            1,
            Math.ceil((new Date(doc.expiresAt).getTime() - Date.now()) / (24 * 60 * 60 * 1000))
        );

        const { accessToken, refreshToken: newRefreshToken, ttlDays } = await AuthService.generateTokens(
            doc.userId._id,
            doc.userId.email,
            req.headers["user-agent"],
            req.ip,
            remainingTtlDays
        );

        setAuthCookies(res, accessToken, newRefreshToken, ttlDays);

        return res.status(200).json({
            success: true,
            data: {
                accessToken,
                token: accessToken,
            },
        });
    } catch (error) {
        Logger.error("refreshToken error", error);
        return res.status(500).json({ success: false, message: "Failed to refresh token" });
    }
};

// Phone sign-in uses an access token from Google's account window.
// Desktop still sends the ID token. The access token must belong to this app.
const verifyGoogleAccessToken = async (accessToken) => {
    const info = await client.getTokenInfo(accessToken);
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const audience = info.aud || info.azp || info.audience || info.issued_to;
    if (!clientId || audience !== clientId) {
        throw new Error("Google token audience mismatch");
    }

    const userRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
        headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!userRes.ok) {
        throw new Error("Google userinfo failed");
    }
    const profile = await userRes.json();
    const emailVerified = profile.email_verified === true || profile.email_verified === "true";
    if (!profile?.email || !emailVerified) {
        throw new Error("Google email not verified");
    }

    const fallbackName = String(profile.email).split("@")[0];
    return {
        email: profile.email,
        name: profile.name || profile.given_name || fallbackName,
        picture: profile.picture || "",
        email_verified: true,
    };
};

export const googleLogin = async (req, res) => {
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    const token = typeof req.body?.token === "string" ? req.body.token.trim() : "";
    const tokenType = req.body?.tokenType;
    if (!token || (tokenType != null && !["id", "access"].includes(tokenType))) {
        return res.status(400).json({ success: false, message: "A valid Google credential is required." });
    }
    if (!clientId) {
        return res.status(503).json({ success: false, message: "Google sign-in is not configured for this environment." });
    }
    if (tokenType !== "access" && !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) {
        return res.status(401).json({ success: false, message: "Google returned an invalid sign-in credential." });
    }
    let profile;
    try {
        profile = tokenType === "access"
            ? await verifyGoogleAccessToken(token)
            : (await client.verifyIdToken({ idToken: token, audience: clientId })).getPayload();
    } catch (error) {
        const message = String(error?.message || "Unknown verification error")
            .replaceAll(token, "[credential redacted]")
            .split(/[\r\n{]/, 1)[0]
            .slice(0, 200);
        Logger.warn("Google credential verification failed", { message });
        if (message.startsWith("Failed to retrieve verification certificates")) {
            return res.status(502).json({ success: false, message: "SELLO could not reach Google to verify your sign-in. Please try again." });
        }
        return res.status(401).json({ success: false, message: "Google could not verify this credential for SELLO. Try signing in again." });
    }
    const email = typeof profile?.email === "string" ? profile.email.trim().toLowerCase() : "";
    if (!isValidEmail(email) || profile.email_verified !== true) {
        return res.status(401).json({ success: false, message: "Sign in with a Google account that has a verified email address." });
    }
    if (mongoose.connection.readyState !== 1) {
        return res.status(503).json({ success: false, message: "The account database is unavailable. Please try again when it reconnects." });
    }

    try {
        let user = await User.findOne({ email }), isNewUser = false;
        if (!user && req.app?.get("existing Google accounts only")) {
            return res.status(403).json({ success: false, message: "Use an existing SELLO account for this login check." });
        }
        if (!user) {
            await assertRegistrationOpen();
            await assertSignupAllowed({ email });
            const name = typeof profile.name === "string" ? profile.name.trim().slice(0, 50) : "";
            const fallback = email.split("@")[0].slice(0, 50);
            const avatar = typeof profile.picture === "string" && profile.picture.startsWith("https://") ? profile.picture : undefined;
            try {
                user = await User.create({ name: name.length >= 2 ? name : fallback.length >= 2 ? fallback : "Google user",
                    email, avatar, password: crypto.randomBytes(32).toString("hex"), isEmailVerified: true, status: "active", role: "individual" });
                isNewUser = true;
            } catch (error) {
                if (error.code !== 11000) throw error;
                user = await User.findOne({ email });
                if (!user) throw error;
            }
        }
        if (["inactive", "suspended"].includes(user.status)) {
            return res.status(403).json({ success: false, message: "This account is inactive or suspended." });
        }
        if (!user.isEmailVerified) {
            // Nobody confirmed this email before, so a stranger may have registered it.
            // Google has now confirmed the owner: the old password and sessions stop working.
            await User.updateOne({ _id: user._id, email }, { $set: {
                isEmailVerified: true, password: await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 12),
            } });
            await RefreshToken.deleteMany({ userId: user._id });
            await Notification.create({
                title: "Your Google sign-in is ready",
                message: "For your safety, the old password on this account was switched off. Keep using Google, or choose Forgot password to set a new one.",
                type: "info", recipient: user._id,
            }).catch((error) => Logger.warn("Google sign-in notice failed", { message: error.message }));
        }
        if (user.role === "admin" && await staffLoginCodeOn()) return await askForStaffCode(res, user, false);
        return res.status(200).json({ success: true, data: { ...await startSession(req, res, user, 7), isNewUser } });
    } catch (error) {
        if (error.status === 403) return res.status(403).json({ success: false, message: error.message });
        if ([429, 503].includes(error.status)) return res.status(error.status).json({ success: false, message: error.message });
        Logger.error("Google sign-in account or session error", { name: error.name, code: error.code });
        return res.status(503).json({ success: false, message: "SELLO could not start your session. Please try again shortly." });
    }
};

export const resendOtp = async (req, res) => {
    try {
        const { email } = req.body;
        if (!email || !isValidEmail(email)) return res.status(400).json({ success: false, message: "Valid email required" });

        const user = await User.findOne({ email: email.toLowerCase().trim() });
        if (!user || user.status === "suspended") return res.status(200).json({ success: true, message: "If an account exists, OTP sent." });

        const otp = await issueResetCode(user);

        await sendEmail(user.email, "Verification Code", getPasswordResetTemplate(user.name, otp));
        return res.status(200).json({ success: true, message: "OTP resent successfully" });
    } catch (error) { 
        Logger.error("Resend OTP Error", error);
        return res.status(500).json({ success: false, message: "Internal server error" }); 
    }
};

export const logoutAllDevices = async (req, res) => {
    try {
        const userId = req.user._id;
        await RefreshToken.deleteMany({ userId });
        clearAuthCookies(res);
        return res.status(200).json({ success: true, message: "Logged out from all devices" });
    } catch (error) {
        Logger.error("Logout All Devices Error", error);
        return res.status(500).json({ success: false, message: "Internal server error" });
    }
};

export const sendPhoneVerification = async (req, res) => {
    try {
        const { phone } = req.body;
        if (!phone) return res.status(400).json({ success: false, message: "Phone number required" });

        const otp = generateOtp();
        const user = await User.findById(req.user._id);
        
        user.phone = phone;
        user.phoneVerificationCode = otp;
        user.phoneVerificationExpiry = Date.now() + 10 * 60 * 1000;
        await user.save({ validateBeforeSave: false });

        await sendVerificationCode(phone, otp);
        return res.status(200).json({ success: true, message: "Verification code sent to phone" });
    } catch (error) {
        Logger.error("Send Phone Verification Error", error);
        return res.status(500).json({ success: false, message: "Internal server error" });
    }
};

export const verifyPhone = async (req, res) => {
    try {
        const { otp } = req.body;
        if (!otp) return res.status(400).json({ success: false, message: "OTP required" });

        const user = await User.findById(req.user._id).select("+phoneVerificationCode +phoneVerificationExpiry");
        if (!sameCode(user.phoneVerificationCode, otp) || Date.now() > user.phoneVerificationExpiry) {
            return res.status(400).json({ success: false, message: "Invalid or expired OTP" });
        }

        user.phoneVerified = true;
        user.phoneVerificationCode = null;
        user.phoneVerificationExpiry = null;
        await user.save({ validateBeforeSave: false });

        return res.status(200).json({ success: true, message: "Phone verified successfully" });
    } catch (error) {
        Logger.error("Verify Phone Error", error);
        return res.status(500).json({ success: false, message: "Internal server error" });
    }
};
