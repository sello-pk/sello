import mongoose from "mongoose";
import User from "../models/userModel.js";
import Car from "../models/carModel.js";
import Invite from "../models/inviteModel.js";
import RefreshToken from "../models/refreshTokenModel.js";
import { AuctionCar, Escrow, ProxyBid } from "../models/auctionModel.js";
import { InspectionProvider, MarketplaceInspectionBooking } from "../models/inspectionMarketplaceModel.js";
import { onListingSeoChange } from "../utils/listingSeoNotify.js";

const refuse = (message) => { throw Object.assign(new Error(message), { status: 409 }); };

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
    if (await MarketplaceInspectionBooking.exists({ $or: [{ customer: user._id }, { provider: { $in: providers } }], status: { $in: ["confirmed", "in_progress", "needs_reschedule"] } }).session(session)) {
      refuse("This account has an open inspection booking. Complete or cancel it before deleting the account.");
    }
    const now = new Date();
    const cars = await Car.find({ postedBy: user._id, status: { $ne: "deleted" } }).session(session).lean();
    await Car.updateMany({ _id: { $in: cars.map(({ _id }) => _id) } }, { $set: { status: "deleted", deletedAt: now, deletedBy: actor._id } }, { session });
    await ProxyBid.updateMany({ bidder: user._id, isActive: true }, { $set: { isActive: false } }, { session });
    await RefreshToken.deleteMany({ userId: user._id }, { session });
    await Invite.updateMany({ email: user.email.toLowerCase() }, { $set: { status: "cancelled" } }, { session });
    await User.updateOne({ _id: user._id }, { $set: { status: "inactive", deletedAt: now, deletedBy: actor._id } }, { session });
    return cars;
  });
  for (const car of listings) onListingSeoChange(car, { removed: true });
  return { listings: listings.length };
}
