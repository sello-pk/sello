import Car from "../models/carModel.js";
import User from "../models/userModel.js";
import { Chat } from "../models/chatModel.js";
import { AuctionCar, Bid, Escrow, WalletTransaction } from "../models/auctionModel.js";
import { BusinessMembership } from "../models/businessMembershipModel.js";
import { InspectionProvider, MarketplaceInspectionBooking } from "../models/inspectionMarketplaceModel.js";

/** One listing state for the counts, filters and export. Old records without the newer fields still count. */
export const listingState = (car) => car.status === "sold" || (car.isSold && car.status !== "expired") ? "sold" :
  car.status === "expired" ? "expired" :
    car.isApproved === false ? (car.rejectionReason || car.approvedBy ? "rejected" : "pending") : car.saleInProgress ? "in_progress" : "active";

export const listingStateFilters = {
  sold: { $or: [{ status: "sold" }, { isSold: true, status: { $nin: ["expired", "deleted"] } }] },
  expired: { status: "expired" },
  pending: { status: { $nin: ["sold", "expired", "deleted"] }, isSold: { $ne: true }, isApproved: false, rejectionReason: { $in: [null, ""] }, approvedBy: null },
  rejected: { status: { $nin: ["sold", "expired", "deleted"] }, isSold: { $ne: true }, isApproved: false, $or: [{ rejectionReason: { $nin: [null, ""] } }, { approvedBy: { $ne: null } }] },
  active: { status: { $nin: ["sold", "expired", "deleted"] }, isSold: { $ne: true }, isApproved: { $ne: false }, saleInProgress: { $ne: true } },
  /** Won in an auction and not paid out yet: neither for sale nor sold. */
  in_progress: { status: { $nin: ["sold", "expired", "deleted"] }, isSold: { $ne: true }, isApproved: { $ne: false }, saleInProgress: true },
};

/** A lot that is waiting for, accepted into, or running in an auction. Its listing must not be sold or deleted. */
export const findOpenAuctionLots = async (carIds) => {
  const lots = await AuctionCar.find({ car: { $in: carIds }, status: { $in: ["pending", "approved", "live", "sold"] } })
    .select("car status auction").populate("auction", "title status endTime").lean();
  const won = lots.filter(({ status }) => status === "sold").map(({ _id }) => _id);
  const paying = won.length ? (await Escrow.distinct("auctionCar", { auctionCar: { $in: won }, status: { $in: ["pending", "in_escrow", "disputed"] } })).map(String) : [];
  // A won vehicle stays reserved until its payment is released, returned or expired, also after the auction has ended.
  return lots.filter(({ _id, status, auction }) => status === "sold" ? paying.includes(String(_id)) : auction && !["completed", "cancelled"].includes(auction.status));
};

const inquiryCounts = async (owner, carIds) => {
  const chats = await Chat.find({ chatType: "car", car: { $in: carIds }, participants: owner }).select("car unreadCount").lean();
  const byCar = new Map();
  let unread = 0;
  for (const chat of chats) {
    byCar.set(String(chat.car), (byCar.get(String(chat.car)) || 0) + 1);
    const counts = chat.unreadCount instanceof Map ? Object.fromEntries(chat.unreadCount) : chat.unreadCount || {};
    unread += Number(counts[String(owner)]) || 0;
  }
  return { byCar, unread, total: chats.length };
};

const profileCompletion = (user, business) => {
  const info = user?.dealerInfo || {};
  const profile = business?.profile || {};
  const fields = [
    ["Business name", business?.name || info.businessName],
    ["Logo or photo", business?.garageMedia?.logo || user?.avatar],
    ["Phone number", profile.contact || info.businessPhone || user?.phone],
    ["City", profile.city || info.city],
    ["Address", profile.address || info.businessAddress],
    ["Description", profile.description || info.description],
    ["Services", profile.services?.length || info.services?.length],
    ["Approved documents", business ? business.verification === "approved" : info.verified],
  ];
  const missing = fields.filter(([, value]) => !value).map(([label]) => label);
  return { percent: Math.round(((fields.length - missing.length) / fields.length) * 100), missing };
};

/** Every number comes from all of the account's records, never from one loaded page. */
export async function getDealerDashboardSummary(user) {
  const owner = user._id;
  const [cars, account, business, lots, won, bidLots, providers] = await Promise.all([
    Car.find({ postedBy: owner }).select("make model variant year price status isSold isApproved approvedBy rejectionReason views actualSalePrice saleInProgress").lean(),
    User.findById(owner).select("avatar phone dealerInfo").lean(),
    BusinessMembership.findOne({ owner }).lean(),
    AuctionCar.find({ submittedBy: owner }).select("status finalPrice bidCount").populate("auction", "status").lean(),
    AuctionCar.find({ winner: owner, status: "sold" }).select("finalPrice").lean(),
    Bid.distinct("auctionCar", { bidder: owner }),
    InspectionProvider.find({ owner }).select("_id").lean(),
  ]);
  // Inquiries on deleted ads stay readable in Messages, so they stay in the counts.
  const inquiries = await inquiryCounts(owner, cars.map(({ _id }) => _id));
  const listings = { total: 0, active: 0, in_progress: 0, pending: 0, rejected: 0, sold: 0, expired: 0 };
  let views = 0, soldValue = 0;
  const kept = cars.filter((car) => car.status !== "deleted");
  for (const car of kept) {
    const state = listingState(car);
    listings.total += 1;
    listings[state] += 1;
    views += car.views || 0;
    if (state === "sold") soldValue += car.actualSalePrice ?? car.price ?? 0;
  }
  const top = kept.map((car) => ({ id: car._id, title: [car.year, car.make, car.model].filter(Boolean).join(" "),
    state: listingState(car), price: car.price, views: car.views || 0, inquiries: inquiries.byCar.get(String(car._id)) || 0 }))
    .sort((a, b) => b.views - a.views || b.inquiries - a.inquiries).slice(0, 5);

  const count = (status) => lots.filter((lot) => lot.status === status).length;
  const soldLots = lots.filter((lot) => lot.status === "sold");
  const open = (lot) => lot.auction && !["completed", "cancelled"].includes(lot.auction.status);
  const auctions = {
    submitted: lots.length, pending: count("pending"), rejected: count("rejected"), sold: soldLots.length, unsold: count("unsold"),
    active: lots.filter((lot) => ["approved", "live"].includes(lot.status) && open(lot)).length,
    live: lots.filter((lot) => lot.status === "live" && open(lot)).length,
    bidsReceived: lots.reduce((sum, lot) => sum + (lot.bidCount || 0), 0),
    revenue: soldLots.reduce((sum, lot) => sum + (lot.finalPrice || 0), 0),
    bidOn: bidLots.length, won: won.length, spent: won.reduce((sum, lot) => sum + (lot.finalPrice || 0), 0),
  };

  let inspections = null;
  if (providers.length) {
    const [states, ledger] = await Promise.all([
      MarketplaceInspectionBooking.aggregate([{ $match: { provider: { $in: providers.map(({ _id }) => _id) }, status: { $nin: ["held", "expired"] }, source: { $ne: "direct" } } },
        { $group: { _id: "$status", count: { $sum: 1 } } }]),
      WalletTransaction.aggregate([{ $match: { user: owner, type: { $in: ["inspection_credit", "inspection_reversal"] } } },
        { $group: { _id: null, amount: { $sum: "$amount" } } }]),
    ]);
    const by = Object.fromEntries(states.map((row) => [row._id, row.count]));
    inspections = { bookings: states.reduce((sum, row) => sum + row.count, 0), completed: by.completed || 0, cancelled: by.cancelled || 0,
      upcoming: (by.confirmed || 0) + (by.in_progress || 0) + (by.needs_reschedule || 0), earnings: ledger[0]?.amount || 0 };
  }
  return { listings, views, soldValue, inquiries: inquiries.total, unreadMessages: inquiries.unread, topListings: top,
    auctions, inspections, profile: profileCompletion(account, business) };
}

export async function getListingsExport(owner) {
  const cars = await Car.find({ postedBy: owner, status: { $ne: "deleted" } })
    .select("make model variant year price city status isSold isApproved approvedBy rejectionReason views actualSalePrice soldAt createdAt listingType")
    .sort("-createdAt").lean();
  const { byCar } = await inquiryCounts(owner, cars.map(({ _id }) => _id));
  return cars.map((car) => ({ id: car._id, year: car.year, make: car.make, model: car.model, variant: car.variant, city: car.city,
    type: car.listingType === "auction" ? "Auction" : "Listing", status: listingState(car), price: car.price, salePrice: car.actualSalePrice,
    views: car.views || 0, inquiries: byCar.get(String(car._id)) || 0, createdAt: car.createdAt, soldAt: car.soldAt }));
}
