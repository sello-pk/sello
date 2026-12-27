import express from "express";
import { auth, authorize } from "../middlewares/authMiddleware.js";
import { hasAnyPermission, hasPermission } from "../middlewares/permissionMiddleware.js";
import {
  getMyWallet,
  createDeposit,
  getMyDeposits,
  createRefundRequest,
  getMyRefundRequests,
  adminGetAllWallets,
  adminUpdateWalletBalance,
  adminGetWalletAdjustments,
  adminDecideWalletAdjustment,
  adminGetAllDeposits,
  adminProcessDeposit,
  adminGetAllRefunds,
  adminProcessRefund,
  adminGetAuditLog,
  adminGetSaleFees,
  adminChangeSaleFee,
  getMySaleFees,
} from "../controllers/paymentController.js";

import {
  addBlock, adminAuctionMoney, adminRecordBuyerFee, decideOnPenalty, getFinance, liftBlock, myAuctionMoney, preview, saveFinance, saveSellerFeeRule, superAdminOnly,
} from "../controllers/auctionFinanceController.js";

const router = express.Router();

// ── Admin (prefix routes first) ─────────────────────────────────────────────
router.get(
  "/admin/wallets",
  auth,
  authorize("admin"),
  hasAnyPermission("viewFinancialReports", "managePayments"),
  adminGetAllWallets,
);
router.put(
  "/admin/wallet/:userId",
  auth,
  authorize("admin"),
  hasPermission("managePayments"),
  adminUpdateWalletBalance,
);
router.get("/admin/wallet-adjustments", auth, authorize("admin"), hasAnyPermission("viewFinancialReports", "managePayments"), adminGetWalletAdjustments);
router.put("/admin/wallet-adjustments/:id", auth, authorize("admin"), hasPermission("managePayments"), adminDecideWalletAdjustment);
router.get(
  "/admin/deposits",
  auth,
  authorize("admin"),
  hasAnyPermission("viewFinancialReports", "managePayments"),
  adminGetAllDeposits,
);
router.put(
  "/admin/deposit/:id",
  auth,
  authorize("admin"),
  hasAnyPermission("managePayments", "manageCommission"),
  adminProcessDeposit,
);
router.get(
  "/admin/refunds",
  auth,
  authorize("admin"),
  hasAnyPermission("viewFinancialReports", "managePayments"),
  adminGetAllRefunds,
);
router.put(
  "/admin/refund/:id",
  auth,
  authorize("admin"),
  hasAnyPermission("managePayments", "manageCommission"),
  adminProcessRefund,
);
router.get(
  "/admin/audit-log",
  auth,
  authorize("admin"),
  hasAnyPermission("viewAuditLogs", "viewFinancialReports"),
  adminGetAuditLog,
);

// Auction Financial Settings: Super Admin only. The service checks the account in the database again.
router.use("/admin/auction-finance", auth, superAdminOnly);
router.get("/admin/auction-finance", getFinance);
router.post("/admin/auction-finance/preview", preview);
router.put("/admin/auction-finance/seller-fees/:accountType/:channel", saveSellerFeeRule);
router.put("/admin/auction-finance/penalties/:id", decideOnPenalty);
router.put("/admin/auction-finance/:section", saveFinance);
// Records only, no settings: staff keep the access their role already gives them.
const readMoney = [auth, authorize("admin"), hasAnyPermission("viewFinancialReports", "managePayments", "manageAuctions")];
router.get("/admin/auction-money", ...readMoney, adminAuctionMoney);
router.put("/admin/auction-money/buyer-fee/:id", auth, authorize("admin"), hasPermission("managePayments"), adminRecordBuyerFee);
router.post("/admin/auction-blocks", auth, authorize("admin"), hasPermission("manageAuctions"), addBlock);
router.put("/admin/auction-blocks/:id/lift", auth, authorize("admin"), hasPermission("manageAuctions"), liftBlock);
router.get("/my-auction-money", auth, myAuctionMoney);

// Seller fee records: reading needs a finance role, updating a record needs "manage commission".
const readFees = [auth, authorize("admin"), hasAnyPermission("viewFinancialReports", "manageCommission")];
const changeFees = [auth, authorize("admin"), hasPermission("manageCommission")];
router.get("/admin/sale-fees", ...readFees, adminGetSaleFees);
router.put("/admin/sale-fees/:id", ...changeFees, adminChangeSaleFee);

// ── Authenticated User ─────────────────────────────────────────────────────
router.get("/wallet", auth, getMyWallet);
router.post("/deposit", auth, createDeposit);
router.get("/deposits", auth, getMyDeposits);
router.post("/refund-request", auth, createRefundRequest);
router.get("/refund-requests", auth, getMyRefundRequests);
router.get("/my-fees", auth, getMySaleFees);

export default router;
