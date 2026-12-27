import PaymentOrder from "../models/paymentOrderModel.js";
import User from "../models/userModel.js";
import { SaleFee } from "../models/saleFeeModel.js";
import { AuctionBuyerFee, AuctionPenalty } from "../models/auctionFinanceModel.js";
import { MarketplaceInspectionBooking } from "../models/inspectionMarketplaceModel.js";
import { RefundRequest, Wallet } from "../models/paymentModel.js";
import { Escrow, TokenPayment, WalletTransaction } from "../models/auctionModel.js";

const TZ = "Asia/Karachi";
export const pakistanMonth = (date = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit" }).format(date);
/** The last months as "2026-12", oldest first. */
export const lastMonths = (count = 7, now = new Date()) => {
  const [year, month] = pakistanMonth(now).split("-").map(Number);
  return Array.from({ length: count }, (_, i) => new Date(Date.UTC(year, month - count + i, 1)).toISOString().slice(0, 7));
};

export const INCOME_SOURCES = {
  memberships: "Business and auction memberships", featured: "Featured listings", inspections: "Inspection commission",
  sellerFees: "Seller fees", buyerFees: "Auction buyer fees", penalties: "SELLO share of auction penalties", oldDeductions: "Old auction and refund deductions",
};

/** Real sandbox payments never count as income on the live site. */
const realOrders = () => process.env.NODE_ENV === "production" ? { safepayEnvironment: { $ne: "sandbox" } } : {};
const historyDate = (status) => ({ $ifNull: [{ $getField: { field: "at", input: { $last: { $filter: { input: { $ifNull: ["$history", []] }, as: "h", cond: { $eq: ["$$h.status", status] } } } } } }, "$updatedAt"] });
const paidAt = { $ifNull: ["$payment.verifiedAt", { $ifNull: ["$manualPayment.reviewedAt", "$updatedAt"] }] };

const monthly = (Model, match, date, amount) => Model.aggregate([
  { $match: match }, { $project: { at: date, amount } },
  { $group: { _id: { $dateToString: { date: "$at", format: "%Y-%m", timezone: TZ } }, total: { $sum: "$amount" }, count: { $sum: 1 } } },
]);

/**
 * What SELLO earned, by source and month in PKR. Refunded, cancelled and disputed payments are left out.
 * Deposits, wallet balances and the price of a vehicle belong to customers, so they are never income.
 */
export async function moneySummary({ since = null } = {}) {
  const orders = { status: "paid", "adjustment.state": { $nin: ["refunded", "disputed"] }, ...realOrders() };
  const paisas = { $divide: ["$amountPaisas", 100] };
  const [memberships, featured, inspections, sellerFees, buyerFees, penalties, deductions, refundFees, wallets, escrows, tokens, partial, legacy] = await Promise.all([
    monthly(PaymentOrder, { ...orders, type: { $in: ["business_membership", "auction_membership"] } }, paidAt, paisas),
    monthly(PaymentOrder, { ...orders, type: "featured_listing" }, paidAt, paisas),
    // The commission is earned when the inspection is finished. The rest belongs to the inspection provider.
    monthly(MarketplaceInspectionBooking, { status: "completed", commissionPaisas: { $gt: 0 }, "walletCredit.reversedAt": null }, { $ifNull: ["$walletCredit.creditedAt", { $ifNull: ["$settlement.recordedAt", "$updatedAt"] }] }, { $divide: ["$commissionPaisas", 100] }),
    monthly(SaleFee, { status: "paid" }, historyDate("paid"), "$amount"),
    monthly(AuctionBuyerFee, { status: "paid" }, { $ifNull: ["$paidAt", "$updatedAt"] }, "$amount"),
    monthly(AuctionPenalty, { status: { $in: ["applied", "closed"] }, selloShare: { $gt: 0 } }, "$createdAt", "$selloShare"),
    monthly(WalletTransaction, { type: "platform_fee", status: "completed", amount: { $lt: 0 } }, "$createdAt", { $abs: "$amount" }),
    monthly(RefundRequest, { status: "processed", platformFee: { $gt: 0 } }, { $ifNull: ["$processedAt", "$updatedAt"] }, "$platformFee"),
    Wallet.aggregate([{ $group: { _id: null, balance: { $sum: "$balance" }, bids: { $sum: "$totalBidHeld" }, deposits: { $sum: "$totalDepositHeld" } } }]),
    Escrow.aggregate([{ $group: { _id: "$status", count: { $sum: 1 }, total: { $sum: "$amount" } } }]),
    TokenPayment.aggregate([{ $group: { _id: "$status", count: { $sum: 1 }, total: { $sum: "$amount" } } }]),
    PaymentOrder.countDocuments({ ...realOrders(), "adjustment.state": "partial_refund" }),
    User.aggregate([{ $unwind: "$paymentHistory" }, { $match: { "paymentHistory.status": "completed" } }, { $group: { _id: { $ifNull: ["$paymentHistory.currency", "USD"] }, total: { $sum: "$paymentHistory.amount" }, count: { $sum: 1 } } }]),
  ]);
  const rows = { memberships, featured, inspections, sellerFees, buyerFees, penalties, oldDeductions: [...deductions, ...refundFees] };
  const from = since ? pakistanMonth(since) : "";
  const sum = (list) => Math.round(list.filter(({ _id }) => !from || _id >= from).reduce((total, row) => total + row.total, 0));
  const sources = Object.entries(INCOME_SOURCES).map(([key, label]) => ({ key, label, total: sum(rows[key]), count: rows[key].filter(({ _id }) => !from || _id >= from).reduce((n, row) => n + row.count, 0) }));
  const months = lastMonths(12).map((month) => ({ month, total: Math.round(Object.values(rows).flat().filter(({ _id }) => _id === month).reduce((total, row) => total + row.total, 0)) }));
  const status = (list, key) => list.find(({ _id }) => _id === key) || { count: 0, total: 0 };
  return {
    currency: "PKR", earned: sources.reduce((total, row) => total + row.total, 0), sources, months, partialRefundsToCheck: partial,
    heldForCustomers: {
      walletBalances: wallets[0]?.balance || 0, bids: wallets[0]?.bids || 0, securityDeposits: wallets[0]?.deposits || 0,
      vehiclePayments: status(escrows, "in_escrow").total + status(escrows, "disputed").total,
    },
    vehicleMoneyPaidToSellers: status(escrows, "released").total,
    escrows: Object.fromEntries(escrows.map(({ _id, count, total }) => [_id, { count, total }])),
    tokenPayments: Object.fromEntries(tokens.map(({ _id, count, total }) => [_id, { count, total }])),
    /** Card subscriptions from before December 2026. Another currency, so it is shown apart and never added. */
    oldCardSubscriptions: legacy.map(({ _id, count, total }) => ({ currency: _id, count, total })),
  };
}
