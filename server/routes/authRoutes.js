import express from "express";
import {
  register,
  login,
  forgotPassword,
  verifyOtp,
  resendOtp,
  resetPassword,
  googleLogin,
  logout,
  refreshToken,
  sendPhoneVerification,
  verifyPhone,
  logoutAllDevices,
  verifyStaffLoginCode,
  getStaffLoginCode,
  testStaffLoginCode,
  setStaffLoginCode,
} from "../controllers/authController.js";
import { upload } from "../middlewares/multer.js";
import { auth } from "../middlewares/authMiddleware.js";
import { loginLimiter, resetCodeLimiter } from "../middlewares/securityMiddleware.js";

const router = express.Router();

// Public Authentication Routes
// Use fields for dealer registration (avatar + cnicFile)
router.post(
  "/register",
  upload.fields([
    { name: "avatar", maxCount: 1 },
    { name: "cnicFile", maxCount: 1 },
    { name: "businessLicense", maxCount: 1 },
    { name: "businessLicenseFile", maxCount: 1 },
    { name: "license", maxCount: 1 },
  ]),
  register
);
router.post("/login", loginLimiter, login);
router.post("/login/code", loginLimiter, verifyStaffLoginCode);
router.get("/staff-login-code", auth, getStaffLoginCode);
router.post("/staff-login-code/test", auth, resetCodeLimiter, testStaffLoginCode);
router.put("/staff-login-code", auth, setStaffLoginCode);
router.post("/refresh-token", refreshToken); // Refresh token endpoint
router.post("/forgot-password", resetCodeLimiter, forgotPassword);
router.post("/verify-otp", verifyOtp);
router.post("/resend-otp", resetCodeLimiter, resendOtp);
router.post("/reset-password", resetPassword);
router.post("/google", googleLogin);
router.post("/logout", logout); // Can be used with or without auth

// Protected Routes
router.post("/logout-all", auth, logoutAllDevices); // Logout from all devices
router.post("/phone/send-code", auth, sendPhoneVerification);
router.post("/phone/verify", auth, verifyPhone);

export default router;
