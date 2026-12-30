import { AuctionCar, Bid, Escrow } from "../models/auctionModel.js";
import { AUCTION_CONFIG } from "../config/auctionConfig.js";
import Notification from "../models/notificationModel.js";
import Logger from "../utils/logger.js";
import { runInTransaction } from "./auctionHolds.js";

const HOUR = 3600000;
const pkr = (value) => `PKR ${Number(value || 0).toLocaleString("en-PK")}`;
const when = (value) => new Date(value).toLocaleString("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" });
export const lotName = (lot) => [lot?.car?.year, lot?.car?.make, lot?.car?.model].filter(Boolean).join(" ") || "Vehicle";
const DEALER_URL = "/dealer/dashboard?tab=auctions&view=submissions";
const loadLot = (id) => AuctionCar.findById(id).populate("car", "make model year postedBy").populate("auction", "title startTime endTime")
  .populate("submittedBy", "role").populate("winner", "name").lean();

/**
 * Save a notice once and email it through the existing email job. The claim and the notice are one transaction,
 * so a repeat run, a second server or a retry can never send the same notice again.
 */
async function sendOnce(Model, id, key, notices, io) {
  try {
    const rows = await runInTransaction(async (session) => {
      const claimed = await Model.updateOne({ _id: id, noticesSent: { $ne: key } }, { $addToSet: { noticesSent: key } }, { session });
      return claimed.modifiedCount ? Notification.create(notices, { session, ordered: true }) : [];
    });
    for (const row of rows) {
      io?.to(row.recipient ? `user:${row.recipient}` : "admin:room")
        .emit("new-notification", { title: row.title, message: row.message, actionUrl: row.actionUrl });
    }
    return rows.length > 0;
  } catch (error) {
    Logger.error("Auction notice failed", { id: String(id), key, error: error?.message });
    return false;
  }
}

/** The person who listed the vehicle, unless an Admin added it from another seller's listing. */
const sellerOf = (lot) => lot.submittedBy && lot.submittedBy.role !== "admin" ? lot.submittedBy._id : lot.car?.postedBy;

async function tellSellerAndAdmin(lot, key, { title, message, adminMessage = message, type = "info", adminTab = "cars" }, io) {
  const seller = sellerOf(lot);
  const metadata = { auctionCar: String(lot._id), emailPending: true };
  return sendOnce(AuctionCar, lot._id, key, [
    ...(seller ? [{ recipient: seller, title, message, type, actionUrl: DEALER_URL, actionText: "My auction vehicles", metadata }] : []),
    { targetRole: "admin", title, message: adminMessage, type, actionUrl: `/admin/auctions?tab=${adminTab}`, actionText: "Auction Management",
      metadata: { ...metadata, emailPermission: "manageAuctions" } },
  ], io);
}

/** 48 hours and 24 hours before the end. An auction shorter than that time does not get that reminder. */
export async function sendAuctionReminders(auctions, io, now = new Date()) {
  let sent = 0;
  for (const auction of auctions) {
    const left = new Date(auction.endTime) - now;
    const total = new Date(auction.endTime) - new Date(auction.startTime);
    const hours = left <= 0 ? null : left <= 24 * HOUR ? 24 : left <= 48 * HOUR ? 48 : null;
    if (!hours || total <= hours * HOUR) continue;
    const lots = await AuctionCar.find({ auction: auction._id, status: { $in: ["approved", "live"] }, noticesSent: { $ne: `ending-${hours}` } }).distinct("_id");
    for (const id of lots) {
      const lot = await loadLot(id);
      if (await tellSellerAndAdmin(lot, `ending-${hours}`, {
        title: `Auction ends in less than ${hours} hours`,
        message: `${lotName(lot)} closes on ${when(auction.endTime)}. ${lot.bidCount ? `Highest bid ${pkr(lot.currentBid)} from ${lot.bidCount} bids.` : "No bids yet."}`,
      }, io)) sent++;
    }
  }
  return sent;
}

/** Sent once when a bid first reaches the reserve price. The auction stays open. */
export async function noticeReserveReached(lotId, io) {
  const ready = await AuctionCar.exists({ _id: lotId, status: { $in: ["approved", "live"] }, reservePrice: { $gt: 0 },
    noticesSent: { $ne: "reserve" }, $expr: { $gte: ["$currentBid", "$reservePrice"] } });
  if (!ready) return false;
  const lot = await loadLot(lotId);
  return tellSellerAndAdmin(lot, "reserve", {
    title: "Reserve price reached", type: "success",
    message: `Bidding on ${lotName(lot)} has reached ${pkr(lot.currentBid)}. The auction stays open until ${when(lot.auction.endTime)}, so the price can still go up.`,
  }, io);
}

/** The auction result for the seller, the Admin team and the winner. Safe to call again for the same vehicle. */
export async function sendResultNotices(lotId, io) {
  const lot = await loadLot(lotId);
  if (!lot || !["sold", "unsold"].includes(lot.status)) return;
  const escrow = lot.status === "sold" ? await Escrow.findOne({ auctionCar: lot._id }).sort({ createdAt: -1 }).lean() : null;
  const name = lotName(lot);
  const bids = `${lot.bidCount || 0} bid${lot.bidCount === 1 ? "" : "s"}`;
  if (escrow) {
    const winner = lot.winner?.name || lot.floorWinner?.name || "The winner";
    const payment = escrow.amountDue > 0 ? `Payment is due by ${when(escrow.paymentDeadline)}.` : "The winning amount is already held by SELLO.";
    await tellSellerAndAdmin(lot, "result", {
      title: "Auction ended: winner selected", type: "success", adminTab: "results",
      message: `${name} sold to ${winner} for ${pkr(lot.finalPrice)} (${bids}). ${payment}`,
      adminMessage: `${name} sold to ${winner} for ${pkr(lot.finalPrice)} (${bids}). ${payment}${lot.floorWinner?.name ? " The winner bid in the yard, so contact them to collect the payment." : ""}`,
    }, io);
    if (lot.winner) await sendOnce(Escrow, escrow._id, "won", [{
      recipient: lot.winner._id, title: "Auction Won!", type: "success",
      message: escrow.amountDue > 0
        ? `Congratulations! You won ${name} for ${pkr(lot.finalPrice)}. Remaining payment: ${pkr(escrow.amountDue)}, due by ${when(escrow.paymentDeadline)}. Add this amount to your SELLO wallet, then open Transactions, Sale payments and press Pay.`
        : `Congratulations! You won ${name} for ${pkr(lot.finalPrice)}. Your wallet balance covered the full amount.`,
      actionUrl: `/auctions/result?car_id=${lot._id}`, actionText: "Auction result", metadata: { emailPending: true },
    }], io);
    return;
  }
  await tellSellerAndAdmin(lot, "result", {
    title: lot.bidCount ? "Auction ended: reserve price not reached" : "Auction ended without bids", type: "warning", adminTab: "results",
    message: lot.bidCount
      ? `${name} was not sold. The highest bid was ${pkr(lot.currentBid)} (${bids})${lot.reservePrice ? ` and the reserve price was ${pkr(lot.reservePrice)}` : ""}.`
      : `${name} was not sold because it received no bids.`,
  }, io);
}

/** One reminder to a winner who still owes money when 24 hours or less remain. */
export async function sendPaymentReminders(io, now = new Date()) {
  const due = await Escrow.find({ status: "pending", amountDue: { $gt: 0 }, paidAt: null, buyer: { $ne: null }, noticesSent: { $ne: "payment-24" },
    paymentDeadline: { $gt: now, $lte: new Date(+now + 24 * HOUR) } }).lean();
  for (const escrow of due) {
    const lot = await loadLot(escrow.auctionCar);
    await sendOnce(Escrow, escrow._id, "payment-24", [{
      recipient: escrow.buyer, title: "Auction payment due soon", type: "warning",
      message: `${pkr(escrow.amountDue)} for ${lotName(lot)} is due by ${when(escrow.paymentDeadline)}. Open Transactions, Sale payments and press Pay.`,
      actionUrl: "/auctions/transactions?tab=escrow", actionText: "Transactions", metadata: { emailPending: true },
    }], io);
  }
}

/** The payment time ended. Says exactly what was taken from the deposit, if anything. */
export async function sendExpiredPaymentNotices(escrow, io, penalty = null) {
  const lot = await loadLot(escrow.auctionCar);
  if (!lot) return;
  const name = lotName(lot);
  if (escrow.buyer) await sendOnce(Escrow, escrow._id, "expired", [{
    recipient: escrow.buyer, title: "Auction payment time ended", type: "warning",
    message: `${pkr(escrow.amountDue)} for ${name} was not paid within ${AUCTION_CONFIG.MAX_PAYMENT_HOURS} hours. ${penalty?.deducted
      ? `As you accepted before bidding, ${pkr(penalty.deducted)} was taken from your security deposit.${penalty.remainingReturned ? ` The rest, ${pkr(penalty.remaining)}, is back in your wallet.` : penalty.remaining ? " SELLO will review the rest." : ""}`
      : "Nothing was taken from your wallet."} Contact SELLO to discuss this purchase.`,
    actionUrl: "/auctions/transactions?tab=escrow", actionText: "Transactions", metadata: { emailPending: true },
  }], io);
  await tellSellerAndAdmin(lot, "payment-expired", {
    title: "Winner did not pay in time", type: "warning", adminTab: "escrows",
    message: `The winner of ${name} did not pay within the time allowed.${penalty?.dealerShare ? ` ${pkr(penalty.dealerShare)} was added to your wallet as compensation.` : ""} SELLO will contact you about the next step.`,
    adminMessage: `The winner of ${name} did not pay ${pkr(escrow.amountDue)} in time. ${penalty ? `Penalty ${pkr(penalty.amount)}, taken ${pkr(penalty.deducted)}, outstanding ${pkr(penalty.outstanding)}.` : "No penalty applies to this auction."} Decide whether to accept a late payment or close the sale.`,
  }, io);
}

/** Paid, pending, failed or expired, for every screen that shows a winner's payment. */
export const paymentState = (escrow) => {
  if (!escrow) return null;
  if (["refunded", "disputed", "expired"].includes(escrow.status)) return escrow.status;
  if (escrow.status === "penalized") return "expired";
  if (escrow.paidAt || escrow.status !== "pending") return "completed";
  return escrow.failedAttempts > 0 ? "failed" : "pending";
};

/** Everything the final result must show. Contact details of the winner are for Admin only. */
export async function describeLots(lots, { admin = false } = {}) {
  const ids = lots.map((lot) => lot._id);
  const [escrows, bidders] = await Promise.all([
    Escrow.find({ auctionCar: { $in: ids } }).sort({ createdAt: 1 }).lean(),
    Bid.aggregate([{ $match: { auctionCar: { $in: ids } } }, { $group: { _id: "$auctionCar", people: { $addToSet: { $ifNull: ["$bidder", "$bidderName"] } } } }]),
  ]);
  const escrowOf = new Map(escrows.map((row) => [String(row.auctionCar), row]));
  const peopleOf = new Map(bidders.map((row) => [String(row._id), row.people.length]));
  return lots.map(({ winner, floorWinner, noticesSent: _sent, ...lot }) => {
    const escrow = escrowOf.get(String(lot._id));
    const person = winner?.name ? { name: winner.name, ...(admin && { email: winner.email, phone: winner.phone, account: winner._id }) }
      : floorWinner?.name ? { name: floorWinner.name, yard: true, ...(admin && { phone: floorWinner.phone }) } : null;
    return { ...lot, bidders: peopleOf.get(String(lot._id)) || 0, winner: person,
      reserveMet: lot.bidCount > 0 ? !lot.reservePrice || lot.currentBid >= lot.reservePrice : false,
      payment: escrow ? { state: paymentState(escrow), amount: escrow.amount, amountDue: escrow.paidAt ? 0 : escrow.amountDue,
        deadline: escrow.paymentDeadline, paidAt: escrow.paidAt, released: escrow.status === "released", ...(admin && { escrow: escrow._id, failedAttempts: escrow.failedAttempts || 0, lastFailureReason: escrow.lastFailureReason }) } : null };
  });
}
