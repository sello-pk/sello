import { refreshListingCache } from "../middlewares/cacheMiddleware.js";
import express from "express";
import { auth, authorize } from "../middlewares/authMiddleware.js";
import { hasPermission, hasAnyPermission } from "../middlewares/permissionMiddleware.js";

// Controllers
import {
  getDashboardStats, getAllUsers, getUserById, updateUser, deleteUser, eraseUserPersonalData, getAccountFileCleanup, runAccountFileCleanup, allowUserSignup, approveCar, deleteCar, getAllCars, featureCar, getAllDealers, verifyUser, verifyDealer, getListingHistory, getAuditLogsController, getAnalyticsSummary, trackAnalyticsEvent, getAuctionAccessRequests, reviewAuctionAccessRequest
} from "../controllers/adminController.js";
import {
  getAllRoles, getRoleById, createRole, updateRole, deleteRole, inviteUser, getAllInvites, updateInvite, deleteInvite, resendInvite, cancelInvite, getPermissionMatrix, getInviteByToken, acceptInvite, assignUserRole, fixCustomRoles, getStaff, setStaffStatus, deleteStaff
} from "../controllers/roleController.js";
import {
  getAllSettings, getSetting, upsertSetting, deleteSetting
} from "../controllers/settingsController.js";
import {
  adminGetInspectionBookings,
  adminUpdateInspectionBooking,
} from "../controllers/auctionController.js";

const router = express.Router();

/* ---------------------------------- ADMIN --------------------------------- */
router.use("/admin", auth, authorize("admin"));
router.get(
  "/admin/dashboard",
  hasAnyPermission(
    "viewAnalytics",
    "viewListings",
    "viewDealers",
    "viewBlogs",
    "viewPromotions",
    "viewNotifications",
    "viewAuctions",
    "manageUsers",
    "manageSupportTickets",
    "viewInquiries",
    "viewFinancialReports",
    "viewAuditLogs",
  ),
  getDashboardStats,
);
router.get("/admin/users", hasAnyPermission("manageUsers", "viewUserProfiles"), getAllUsers);
router.get("/admin/account-file-cleanup", hasPermission("manageUsers"), getAccountFileCleanup);
router.post("/admin/account-file-cleanup", hasPermission("manageUsers"), runAccountFileCleanup);
router.post("/admin/users/:userId/allow-registration", hasPermission("manageUsers"), allowUserSignup);
router.get("/admin/users/:userId", hasAnyPermission("manageUsers", "viewUserProfiles"), getUserById);
router.put("/admin/users/:userId", hasPermission("manageUsers"), updateUser);
router.delete("/admin/users/:userId", hasPermission("manageUsers"), deleteUser);
router.post("/admin/users/:userId/erase-personal-data", hasPermission("manageUsers"), eraseUserPersonalData);
router.put("/admin/users/:userId/verify", hasPermission("manageUsers"), verifyUser);
router.get("/admin/listings", hasPermission("viewListings"), getAllCars);
router.get(
  "/admin/listings/history",
  hasAnyPermission("viewListings", "viewAnalytics"),
  getListingHistory,
);
router.put("/admin/listings/:carId/approve", hasAnyPermission("approveListings", "editListings"), refreshListingCache, approveCar);
router.put("/admin/listings/:carId/feature", hasAnyPermission("featureListings", "editListings"), refreshListingCache, featureCar);
router.delete("/admin/listings/:carId", hasAnyPermission("deleteListings", "editListings"), refreshListingCache, deleteCar);
router.get("/admin/dealers", hasPermission("viewDealers"), getAllDealers);
router.put(
  "/admin/dealers/:userId/verify",
  hasAnyPermission("approveDealers", "editDealers"),
  verifyDealer,
);
router.get("/admin/auction-access/requests", hasAnyPermission("viewDealers", "approveDealers"), getAuctionAccessRequests);
router.put(
  "/admin/auction-access/review/:userId",
  hasAnyPermission("approveDealers", "editDealers"),
  reviewAuctionAccessRequest,
);
router.get(
  "/admin/inspection-bookings",
  hasAnyPermission("viewAuctions", "manageAuctions", "viewListings"),
  adminGetInspectionBookings,
);
router.patch(
  "/admin/inspection-bookings/:id",
  hasAnyPermission("manageAuctions", "approveListings"),
  adminUpdateInspectionBooking,
);
router.get("/admin/analytics/summary", hasAnyPermission("viewAnalytics", "createReports", "exportReports"), getAnalyticsSummary);
router.get(
  "/admin/audit-logs",
  hasAnyPermission("viewAuditLogs", "manageUsers"),
  getAuditLogsController,
);

/* ---------------------------------- ROLES --------------------------------- */
// Public invites
router.get("/roles/invite/:token", getInviteByToken);
router.post("/roles/invite/:token/accept", acceptInvite);
// Protected Roles
router.use("/roles", auth, authorize("admin"));
router.get("/roles", hasAnyPermission("manageUsers", "createRoles"), getAllRoles);
router.get("/roles/matrix", hasAnyPermission("manageUsers", "createRoles"), getPermissionMatrix);
router.get("/roles/invites/all", hasPermission("manageUsers"), getAllInvites);

router.get("/roles/staff", hasPermission("manageUsers"), getStaff);
router.put("/roles/staff/:userId/status", hasPermission("manageUsers"), setStaffStatus);
router.delete("/roles/staff/:userId", hasPermission("manageUsers"), deleteStaff);

// Roles CRUD
router.post("/roles", hasPermission("createRoles"), createRole);
router.get("/roles/:roleId", hasAnyPermission("manageUsers", "createRoles"), getRoleById);
router.put("/roles/:roleId", hasPermission("editRoles"), updateRole);
router.delete("/roles/:roleId", hasPermission("deleteRoles"), deleteRole);
router.post("/roles/normalize", hasPermission("editRoles"), fixCustomRoles);

// Invites management
router.post("/roles/invite", hasPermission("inviteUsers"), inviteUser);
router.put("/roles/invites/:inviteId", hasPermission("inviteUsers"), updateInvite);
router.delete("/roles/invites/:inviteId", hasPermission("inviteUsers"), deleteInvite);
router.post("/roles/invites/:inviteId/resend", hasPermission("inviteUsers"), resendInvite);
router.post("/roles/invites/:inviteId/cancel", hasPermission("inviteUsers"), cancelInvite);
router.put(
  "/roles/assign/:userId",
  hasAnyPermission("manageUsers", "inviteUsers"),
  assignUserRole,
);

/* -------------------------------- SETTINGS -------------------------------- */
router.use("/settings", auth, authorize("admin"));
router.get("/settings", hasAnyPermission("viewSettings", "managePlatformSettings"), getAllSettings);
router.get("/settings/:key", hasAnyPermission("viewSettings", "managePlatformSettings"), getSetting);
router.post("/settings", hasPermission("managePlatformSettings"), upsertSetting);

export default router;
