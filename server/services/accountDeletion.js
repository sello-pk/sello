import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import User from "../models/userModel.js";
import Car from "../models/carModel.js";
import Invite from "../models/inviteModel.js";
import RefreshToken from "../models/refreshTokenModel.js";
import SavedSearch from "../models/savedSearchModel.js";
import RecentlyViewed from "../models/recentlyViewedModel.js";
import Newsletter from "../models/newsletterModel.js";
import Notification from "../models/notificationModel.js";
import Verification from "../models/verificationModel.js";
import AccountDeletionRequest from "../models/accountDeletionRequestModel.js";
import ProfileVerification, { ProfileVerificationDocument } from "../models/profileVerificationModel.js";
import { AuctionCar, AuctionWatchlist, Escrow, ProxyBid, TokenPayment, WalletTransaction } from "../models/auctionModel.js";
import { BusinessCustomer, BusinessMembership } from "../models/businessMembershipModel.js";
import { InspectionProvider, MarketplaceInspectionBooking } from "../models/inspectionMarketplaceModel.js";
import { Wallet } from "../models/paymentModel.js";
import { onListingSeoChange } from "../utils/listingSeoNotify.js";

const refuse = (message) => { throw Object.assign(new Error(message), { status: 409 }); };
const releasedEmail = (id) => `deleted-${id}@account.invalid`;

/**
 * Closes an account without erasing anything. The person can no longer sign in and their ads leave the
 * website, while listings, auctions, payments, memberships and chats stay on record for Admin.
 */
export async function closeUserAccount(userId, actor) {
  const listings = await mongoose.connection.transaction(async (session) => {
    const user = await User.findById(userId).select("email status deletedAt").session(session);
    if (!user) throw Object.assign(new Error("User not found"), { status: 404 });
    if (user.deletedAt) return [];
    // Other people depend on these, so they must be finished first.
    const lots = await AuctionCar.find({
      $or: [{ submittedBy: user._id, status: { $in: ["pending", "approved", "live"] } }, { currentBidder: user._id, status: "live" }],
    }).populate("auction", "status").session(session).lean();
    if (lots.some(({ auction }) => auction && !["completed", "cancelled"].includes(auction.status))) {
      refuse("This account has a vehicle or the highest bid in an open auction. Finish or withdraw it before deleting the account.");
    }
    const soldLots = await AuctionCar.find({ submittedBy: user._id, status: "sold" }).distinct("_id").session(session);
    if (await Escrow.exists({ $or: [{ buyer: user._id }, { auctionCar: { $in: soldLots } }], status: { $in: ["pending", "in_escrow", "disputed"] } }).session(session)) {
      refuse("This account has an unfinished auction payment. Settle it before deleting the account.");
    }
    const providers = await InspectionProvider.find({ owner: user._id }).distinct("_id").session(session);
    if (await MarketplaceInspectionBooking.exists({ $or: [{ customer: user._id }, { provider: { $in: providers } }], $and: [{ $or: [
      { status: { $in: ["confirmed", "in_progress", "needs_reschedule"] } }, { status: "held", holdUntil: { $gt: new Date() } }, { status: "cancelled", "cancellation.refundRequired": true },
    ] }] }).session(session)) {
      refuse("This account has an open inspection booking or refund. Complete, cancel or refund it before deleting the account.");
    }
    const wallet = await Wallet.findOne({ user: user._id }).session(session).lean();
    if (wallet?.balance > 0 || wallet?.inspectionBalancePaisas > 0 ||
        await WalletTransaction.exists({ user: user._id, type: "inspection_withdrawal", "inspectionPayout.state": { $in: ["requested", "approved"] } }).session(session) ||
        await TokenPayment.exists({ user: user._id, status: "pending" }).session(session)) {
      refuse("SELLO still holds money or a pending payment for this account. Refund or pay it out before deleting the account.");
    }
    const now = new Date();
    const cars = await Car.find({ postedBy: user._id, status: { $ne: "deleted" } }).session(session).lean();
    await Car.updateMany({ _id: { $in: cars.map(({ _id }) => _id) } }, { $set: { status: "deleted", deletedAt: now, deletedBy: actor._id } }, { session });
    await ProxyBid.updateMany({ bidder: user._id, isActive: true }, { $set: { isActive: false } }, { session });
    await RefreshToken.deleteMany({ userId: user._id }, { session });
    await Invite.updateMany({ email: user.email.toLowerCase() }, { $set: { status: "cancelled" } }, { session });
    await User.updateOne({ _id: user._id }, { $set: {
      status: "inactive", deletedAt: now, deletedBy: actor._id, deletedEmail: user.email, email: releasedEmail(user._id),
      otp: null, otpExpiry: null, otpVerified: false, phoneVerificationCode: null, phoneVerificationExpiry: null,
    } }, { session });
    // These serve only the person's own use of the site.
    for (const Model of [SavedSearch, RecentlyViewed, AuctionWatchlist]) await Model.deleteMany({ user: user._id }, { session });
    await Newsletter.deleteMany({ email: user.email }, { session });
    return cars;
  });
  for (const car of listings) onListingSeoChange(car, { removed: true });
  return { listings: listings.length };
}

/** Lets the person sign in again with the same account. Their old ads stay deleted. */
export async function reopenUserAccount(userId) {
  return mongoose.connection.transaction(async (session) => {
    const user = await User.findById(userId).select("+deletedEmail").session(session);
    if (!user?.deletedAt) refuse("This account is not deleted.");
    if (user.personalDataErasedAt || !user.deletedEmail) refuse("The personal data of this account was removed, so it cannot be reopened. The person can register again.");
    if (await User.exists({ email: user.deletedEmail, _id: { $ne: user._id } }).session(session)) {
      refuse("This email is now used by a newer account, so the old account cannot be reopened.");
    }
    await User.updateOne({ _id: user._id }, { $set: { email: user.deletedEmail, deletedEmail: null, deletedAt: null, deletedBy: null, status: "active" } }, { session });
  });
}

/**
 * Removes what identifies the person from a deleted account. The records other people and the books rely on
 * (listings, bids, payments, chats, bookings, reports) stay, linked to "Deleted user". It cannot be undone.
 */
export async function erasePersonalData(userId) {
  await mongoose.connection.transaction(async (session) => {
    const user = await User.findById(userId).select("deletedAt personalDataErasedAt").session(session);
    if (!user?.deletedAt) refuse("Delete the account before removing its personal data.");
    if (user.personalDataErasedAt) return;
    const _id = user._id;
    const cars = { postedBy: _id };
    await User.updateOne({ _id }, {
      $set: { name: "Deleted user", email: releasedEmail(_id), deletedEmail: null, phone: null, phoneVerified: false, avatar: null, lastLogin: null, savedCars: [],
        password: randomBytes(32).toString("hex"), personalDataErasedAt: new Date() },
      $unset: { dealerInfo: 1, auctionCapabilities: 1 },
    }, { session });
    await Car.updateMany(cars, { $set: { contactNumber: "0000000000", whatsappNumber: "" } }, { session });
    for (const Model of [ProfileVerification, ProfileVerificationDocument, Verification]) await Model.deleteMany({ user: _id }, { session });
    await Notification.deleteMany({ recipient: _id }, { session });
    await AccountDeletionRequest.updateMany({ user: _id }, { $set: { ipAddress: "removed", userAgent: "removed", additionalComments: null } }, { session });
    const business = await BusinessMembership.findOne({ owner: _id }).select("_id").session(session).lean();
    if (business) {
      await BusinessCustomer.deleteMany({ business: business._id }, { session });
      await BusinessMembership.updateOne({ _id: business._id }, { $unset: { profile: 1, garageMedia: 1, "inspectionApplication.evidence": 1, "inspectionApplication.representative": 1 }, $inc: { __v: 1 } }, { session });
    }
    await MarketplaceInspectionBooking.updateMany({ customer: _id }, { $unset: { contact: 1, visitAddress: 1, visitCoordinates: 1, notes: 1 } }, { session });
  });
}

/** Runs nightly, and only after the CEO sets how many days a deleted account may keep personal data. */
export async function eraseExpiredPersonalData(now = new Date()) {
  const days = Number(process.env.DELETED_ACCOUNT_RETENTION_DAYS);
  if (!Number.isInteger(days) || days < 1) return 0;
  const ids = await User.find({ deletedAt: { $ne: null, $lte: new Date(+now - days * 86400000) }, personalDataErasedAt: null }).limit(200).distinct("_id");
  for (const id of ids) await erasePersonalData(id);
  return ids.length;
}
