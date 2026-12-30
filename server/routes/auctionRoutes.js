import express from "express";
import {
  auth,
  authorize,
  requireAuctionBidAccess,
} from "../middlewares/authMiddleware.js";
import { bidRateLimiter } from "../middlewares/securityMiddleware.js";
import { hasAnyPermission, hasPermission } from "../middlewares/permissionMiddleware.js";
import { upload, auctionSubmitCarUpload } from "../middlewares/multer.js";
import {
  getAuctions,
  getAuctionById,
  getLiveAuction,
  getAuctionCars,
  getAuctionCarDetail,
  getLiveAuctionByCarId,
  placeBid,
  setProxyBid,
  buyNow,
  placeOfflineBid,
  getBidsForCar,
  startTokenCheckout,
  submitTokenPayment,
  getTokenPaymentMeta,
  getMyTokenPayments,
  addToWatchlist,
  removeFromWatchlist,
  getMyWatchlist,
  getMyWonAuctions,
  getMyEscrows,
  getMyAuctionResult,
  getMyAuctionSubmissions,
  getMyAuctionSubmissionByCar,
  submitCarToAuction,
  updateMyAuctionSubmissionByCar,
  createAuction,
  updateAuction,
  goLive,
  endAuction,
  cancelAuction,
  approveAuctionCar,
  rejectAuctionCar,
  updateInspection,
  getAllTokenPayments,
  verifyTokenPayment,
  getAuctionDashboard,
  getAllAuctionCars,
  getMyBids,
  adminAddCarToAuction,
  adminUpdateAuctionCar,
  adminDeleteAuctionCar,
  adminUpdateEscrowStatus,
  adminGetAllEscrows,
  adminRefundToken,
  adminBulkRefundTokens,
  getPaymentStats,
  getMyWalletTransactions,
  getAuctionSettingsHandler,
  updateAuctionSettingsHandler,
  extendAuction,
  getAuctionStats,
  getTokenPaymentReceipt,
  getDealerAuctionAnalytics,
  adminGetAuctionExtensions,
  adminGetAuctions,
  adminGetAuctionResults,
  adminGetLotBids,
  getLotInspectionReport,
  adminGetSecurityEvents,
  adminResolveSecurityEvent,
  bookInspection,
  getMyInspectionBookings,
} from "../controllers/auctionController.js";

const router = express.Router();
const inspectionRouter = express.Router();

// ── Admin (must come before /:id to avoid param collision) ──────────────────
router.post(
  "/admin/create",
  auth,
  authorize("admin"),
  hasPermission("manageAuctions"),
  createAuction,
);
router.get(
  "/admin/dashboard",
  auth,
  authorize("admin"),
  hasAnyPermission("viewAuctions", "viewAnalytics"),
  getAuctionDashboard,
);
router.get(
  "/admin/cars",
  auth,
  authorize("admin"),
  hasAnyPermission("viewAuctions", "viewListings"),
  getAllAuctionCars,
);
router.get("/admin/list", auth, authorize("admin"), hasAnyPermission("viewAuctions", "manageAuctions"), adminGetAuctions);
router.get("/admin/results", auth, authorize("admin"), hasAnyPermission("viewAuctions", "manageAuctions"), adminGetAuctionResults);
router.get("/admin/car/:id/bids", auth, authorize("admin"), hasAnyPermission("viewAuctions", "manageAuctions"), adminGetLotBids);
router.get(
  "/admin/token-payments",
  auth,
  authorize("admin"),
  hasAnyPermission("viewFinancialReports", "managePayments"),
  getAllTokenPayments,
);
router.get(
  "/admin/token-payments/:id/receipt",
  auth,
  authorize("admin"),
  hasAnyPermission("viewFinancialReports", "managePayments"),
  getTokenPaymentReceipt,
);
router.put(
  "/admin/token-payments/:id",
  auth,
  authorize("admin"),
  hasAnyPermission("managePayments", "manageCommission"),
  verifyTokenPayment,
);
router.put(
  "/admin/car/:id/approve",
  auth,
  authorize("admin"),
  hasAnyPermission("manageAuctions", "approveListings"),
  approveAuctionCar,
);
router.put(
  "/admin/car/:id/reject",
  auth,
  authorize("admin"),
  hasAnyPermission("manageAuctions", "approveListings"),
  rejectAuctionCar,
);
router.put(
  "/admin/car/:id/inspection",
  auth,
  authorize("admin"),
  hasAnyPermission("manageAuctions", "editListings"),
  updateInspection,
);
router.post(
  "/admin/offline-bid",
  auth,
  authorize("admin"),
  hasPermission("manageAuctions"),
  placeOfflineBid,
);
router.post(
  "/admin/add-car",
  auth,
  authorize("admin"),
  hasPermission("manageAuctions"),
  adminAddCarToAuction,
);
router.put(
  "/admin/car/:id",
  auth,
  authorize("admin"),
  hasAnyPermission("manageAuctions", "editListings"),
  adminUpdateAuctionCar,
);
router.delete(
  "/admin/car/:id",
  auth,
  authorize("admin"),
  hasPermission("manageAuctions"),
  adminDeleteAuctionCar,
);
router.get(
  "/admin/escrows",
  auth,
  authorize("admin"),
  hasAnyPermission("viewFinancialReports", "managePayments"),
  adminGetAllEscrows,
);
router.put(
  "/admin/escrow/:id",
  auth,
  authorize("admin"),
  hasAnyPermission("managePayments", "manageCommission"),
  adminUpdateEscrowStatus,
);
router.put(
  "/admin/token-refund/:id",
  auth,
  authorize("admin"),
  hasAnyPermission("managePayments", "manageCommission"),
  adminRefundToken,
);
router.post(
  "/admin/bulk-refund",
  auth,
  authorize("admin"),
  hasAnyPermission("managePayments", "manageCommission"),
  adminBulkRefundTokens,
);
router.get(
  "/admin/payment-stats",
  auth,
  authorize("admin"),
  hasAnyPermission("viewFinancialReports", "viewAnalytics"),
  getPaymentStats,
);
router.get(
  "/admin/auction-settings",
  auth,
  authorize("admin"),
  hasAnyPermission("viewAuctions", "manageAuctions", "managePlatformSettings"),
  getAuctionSettingsHandler,
);
router.put(
  "/admin/auction-settings",
  auth,
  authorize("admin"),
  hasAnyPermission("manageAuctions", "managePlatformSettings"),
  updateAuctionSettingsHandler,
);
router.get(
  "/admin/auction-extensions",
  auth,
  authorize("admin"),
  hasAnyPermission("viewAuctions", "viewAuditLogs"),
  adminGetAuctionExtensions,
);
router.get(
  "/admin/security-events",
  auth,
  authorize("admin"),
  hasAnyPermission("viewAuctions", "viewAuditLogs"),
  adminGetSecurityEvents,
);
router.put("/admin/security-events/:id", auth, authorize("admin"), hasPermission("manageAuctions"), adminResolveSecurityEvent);
router.put(
  "/admin/:id/go-live",
  auth,
  authorize("admin"),
  hasPermission("manageAuctions"),
  goLive,
);
router.put(
  "/admin/:id/end",
  auth,
  authorize("admin"),
  hasPermission("manageAuctions"),
  endAuction,
);
router.put(
  "/admin/:id/cancel",
  auth,
  authorize("admin"),
  hasPermission("manageAuctions"),
  cancelAuction,
);
router.put(
  "/admin/:id",
  auth,
  authorize("admin"),
  hasPermission("manageAuctions"),
  updateAuction,
);

// ── Authenticated User ─────────────────────────────────────────────────────
router.post("/bid", auth, requireAuctionBidAccess, bidRateLimiter, placeBid);
router.post("/proxy-bid", auth, requireAuctionBidAccess, setProxyBid);
router.post("/buy-now", auth, requireAuctionBidAccess, buyNow);
router.post("/token-payment", auth, submitTokenPayment);
router.post("/token-payment/checkout", auth, startTokenCheckout);
router.get("/token-payment/meta", auth, getTokenPaymentMeta);
router.get("/my/token-payments", auth, getMyTokenPayments);
router.post("/watchlist", auth, addToWatchlist);
router.delete("/watchlist/:auctionCarId", auth, removeFromWatchlist);
router.get("/my/watchlist", auth, getMyWatchlist);
router.get("/my/bids", auth, getMyBids);
router.get("/my/won", auth, getMyWonAuctions);
router.get("/my/escrows", auth, getMyEscrows);
router.get("/my/result/:auctionCarId", auth, getMyAuctionResult);
router.get("/my/submissions", auth, getMyAuctionSubmissions);
router.get("/my/submissions/by-car/:carId", auth, getMyAuctionSubmissionByCar);
router.get("/my/transactions", auth, getMyWalletTransactions);
router.get("/my/auction-analytics", auth, getDealerAuctionAnalytics);
router.post(
  "/submit-car",
  auth,
  auctionSubmitCarUpload.fields([
    { name: "images", maxCount: 15 },
    { name: "images[]", maxCount: 15 },
    { name: "image", maxCount: 15 },
    { name: "photos", maxCount: 15 },
    { name: "photo", maxCount: 15 },
    { name: "inspectionReport", maxCount: 1 },
    { name: "inspectionReport[]", maxCount: 1 },
    { name: "inspectionReportFile", maxCount: 1 },
    { name: "inspection_report", maxCount: 1 },
    { name: "damageImages", maxCount: 5 },
    { name: "damageImages[]", maxCount: 5 },
    { name: "damageImage", maxCount: 5 },
    { name: "documents", maxCount: 5 },
    { name: "documents[]", maxCount: 5 },
    { name: "document", maxCount: 5 },
  ]),
  submitCarToAuction
);
router.put(
  "/my/submissions/by-car/:carId",
  auth,
  auctionSubmitCarUpload.fields([
    { name: "images", maxCount: 15 },
    { name: "images[]", maxCount: 15 },
    { name: "image", maxCount: 15 },
    { name: "photos", maxCount: 15 },
    { name: "photo", maxCount: 15 },
    { name: "inspectionReport", maxCount: 1 },
    { name: "inspectionReport[]", maxCount: 1 },
    { name: "inspectionReportFile", maxCount: 1 },
    { name: "inspection_report", maxCount: 1 },
    { name: "damageImages", maxCount: 5 },
    { name: "damageImages[]", maxCount: 5 },
    { name: "damageImage", maxCount: 5 },
    { name: "documents", maxCount: 5 },
    { name: "documents[]", maxCount: 5 },
    { name: "document", maxCount: 5 },
  ]),
  updateMyAuctionSubmissionByCar,
);

// ── Public (specific routes first, then parameterized) ─────────────────────
router.get("/live", getLiveAuction);
router.get("/live-by-car/:carId", getLiveAuctionByCarId);
router.get("/car/:id", getAuctionCarDetail);
router.get("/car/:auctionCarId/bids", getBidsForCar);
router.get("/car/:id/inspection-report", auth, getLotInspectionReport);
router.get("/", getAuctions);
router.get("/:auctionId/cars", getAuctionCars);
router.get("/:auctionId/stats", getAuctionStats);
router.post("/:id/extend", auth, extendAuction);
router.get("/:id", getAuctionById);

// Inspection routes (mounted at /inspections in index)
inspectionRouter.post("/book", auth, bookInspection);
inspectionRouter.get("/my-bookings", auth, getMyInspectionBookings);

export default router;
export { inspectionRouter };
