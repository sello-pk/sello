import { AuctionParticipation } from "../models/auctionFinanceModel.js";
import { createHash, randomBytes } from "node:crypto";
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
import AccountDeletionRequest, { AccountFileCleanup } from "../models/accountDeletionRequestModel.js";
import AuditLog from "../models/auditLogModel.js";
import BidAuditLog from "../models/bidAuditLogModel.js";
import ContactForm from "../models/contactFormModel.js";
import CustomerRequest from "../models/customerRequestModel.js";
import { Chat, Message } from "../models/chatModel.js";
import ProfileVerification, { ProfileVerificationDocument } from "../models/profileVerificationModel.js";
import { AuctionCar, AuctionWatchlist, Bid, Escrow, InspectionBooking, ProxyBid, TokenPayment, WalletTransaction } from "../models/auctionModel.js";
import { BusinessCustomer, BusinessMembership } from "../models/businessMembershipModel.js";
import { InspectionProvider, MarketplaceInspectionBooking } from "../models/inspectionMarketplaceModel.js";
import { Wallet } from "../models/paymentModel.js";
import { cloudinaryAsset, deleteCloudinaryFile } from "../utils/cloudinary.js";
import { escapeRegex } from "../utils/helpers.js";
import { onListingSeoChange } from "../utils/listingSeoNotify.js";
import Logger from "../utils/logger.js";

const refuse = (message) => { throw Object.assign(new Error(message), { status: 409 }); };
const releasedEmail = (id) => `deleted-${id}@account.invalid`;

/**
 * Fingerprints of an email and phone. They ignore "+tags", Gmail dots and phone prefixes, so a small change
 * does not get past a block, and the block still works after the email itself was removed.
 */
const signupKeys = ({ email, phone }) => {
  const [name, domain] = String(email || "").trim().toLowerCase().split("@");
  const gmail = ["gmail.com", "googlemail.com"].includes(domain);
  const base = name.split("+")[0];
  const digits = String(phone || "").replace(/\D/g, "").slice(-10);
  return [domain && `email:${gmail ? base.replaceAll(".", "") : base}@${gmail ? "gmail.com" : domain}`, digits.length === 10 && `phone:${digits}`]
    .filter(Boolean).map((value) => createHash("sha256").update(value).digest("hex"));
};

/** Stops a person whose suspended account was deleted from simply registering again. */
export async function assertSignupAllowed(identity) {
  if (await User.exists({ signupBlocked: true, signupBlockKeys: { $in: signupKeys(identity) } })) {
    throw Object.assign(new Error("This email or phone number cannot be used to register. Please contact SELLO support."), { status: 403 });
  }
}

/** Admin's way to lift that block. */
export async function allowSignupAgain(userId) {
  const { matchedCount } = await User.updateOne({ _id: userId, signupBlocked: true }, { $unset: { signupBlocked: 1, signupBlockKeys: 1 } });
  if (!matchedCount) refuse("This account does not block registration.");
}

/**
 * Closes an account without erasing anything. The person can no longer sign in and their ads leave the
 * website, while listings, auctions, payments, memberships and chats stay on record for Admin.
 */
export async function closeUserAccount(userId, actor, { staff = false } = {}) {
  const listings = await mongoose.connection.transaction(async (session) => {
    const user = await User.findById(userId).select("email phone status role deletedAt").session(session);
    if (!user) throw Object.assign(new Error("User not found"), { status: 404 });
    if (user.role === "admin" && !staff) refuse("This is a staff account. Delete it under Settings & Staff, Staff and roles.");
    if (user.deletedAt) return [];
    // Closing an account removes its adverts. SELLO's own adverts must not disappear with a staff member.
    const adverts = staff ? await Car.countDocuments({ postedBy: user._id, status: { $nin: ["deleted", "sold"] } }).session(session) : 0;
    if (adverts) refuse(`This account has ${adverts} advert${adverts === 1 ? "" : "s"} on the website. Delete ${adverts === 1 ? "it" : "them"} first, or suspend the account.`);
    // Other people depend on these, so they must be finished first.
    const lots = await AuctionCar.find({
      $or: [{ submittedBy: user._id, status: { $in: ["pending", "approved", "live"] } }, { currentBidder: user._id, status: "live" }],
    }).populate("auction", "status").session(session).lean();
    if (lots.some(({ auction }) => auction && !["completed", "cancelled"].includes(auction.status))) {
      refuse("This account has a vehicle or the highest bid in an open auction. Finish or withdraw it before deleting the account.");
    }
    const soldLots = await AuctionCar.find({ submittedBy: user._id, status: "sold" }).distinct("_id").session(session);
    if (await Escrow.exists({ $or: [{ buyer: user._id }, { auctionCar: { $in: soldLots } }], status: { $in: ["pending", "in_escrow", "disputed", "expired"] } }).session(session)) {
      refuse("This account has an unfinished auction payment. Settle it before deleting the account.");
    }
    if (await AuctionParticipation.exists({ user: user._id, depositStatus: { $in: ["held", "review"] } }).session(session)) {
      refuse("This account has a security deposit held for an auction. Settle it before deleting the account.");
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
    const banned = { $in: ["suspended", "revoked"] };
    // A staff member who left may still use SELLO as a customer or be invited again.
    const restricted = !staff && (user.status === "suspended" ||
      await BusinessMembership.exists({ owner: user._id, $or: [{ membership: "suspended" }, { verification: banned }] }).session(session) ||
      await InspectionProvider.exists({ owner: user._id, status: banned }).session(session));
    const now = new Date();
    const cars = await Car.find({ postedBy: user._id, status: { $ne: "deleted" } }).session(session).lean();
    await Car.updateMany({ _id: { $in: cars.map(({ _id }) => _id) } }, { $set: { status: "deleted", deletedAt: now, deletedBy: actor._id } }, { session });
    await ProxyBid.updateMany({ bidder: user._id, isActive: true }, { $set: { isActive: false } }, { session });
    await RefreshToken.deleteMany({ userId: user._id }, { session });
    await Invite.updateMany({ email: user.email.toLowerCase() }, { $set: { status: "cancelled" } }, { session });
    await User.updateOne({ _id: user._id }, { $set: {
      status: "inactive", statusBeforeDeletion: user.status, deletedAt: now, deletedBy: actor._id, deletedEmail: user.email, email: releasedEmail(user._id),
      otp: null, otpExpiry: null, otpVerified: false, phoneVerificationCode: null, phoneVerificationExpiry: null,
      ...(restricted && { signupBlocked: true, signupBlockKeys: signupKeys(user) }),
    } }, { session });
    // These serve only the person's own use of the site.
    for (const Model of [SavedSearch, RecentlyViewed, AuctionWatchlist]) await Model.deleteMany({ user: user._id }, { session });
    await Newsletter.deleteMany({ email: user.email }, { session });
    return cars;
  });
  for (const car of listings) onListingSeoChange(car, { removed: true });
  return { listings: listings.length };
}

/** Opens the same account again. Their old ads stay deleted, and a suspended account comes back suspended. */
export async function reopenUserAccount(userId) {
  return mongoose.connection.transaction(async (session) => {
    const user = await User.findById(userId).select("+deletedEmail").session(session);
    if (!user?.deletedAt) refuse("This account is not deleted.");
    if (user.personalDataErasedAt || !user.deletedEmail) refuse("The personal data of this account was removed, so it cannot be reopened. The person can register again.");
    if (await User.exists({ email: user.deletedEmail, _id: { $ne: user._id } }).session(session)) {
      refuse("This email is now used by a newer account, so the old account cannot be reopened.");
    }
    const status = user.statusBeforeDeletion === "suspended" ? "suspended" : "active";
    await User.updateOne({ _id: user._id }, { $set: { email: user.deletedEmail, deletedEmail: null, deletedAt: null, deletedBy: null, status },
      $unset: { statusBeforeDeletion: 1, signupBlocked: 1, signupBlockKeys: 1 } }, { session });
    return status;
  });
}

/** The person's own uploads, read from their own records. This is what proves whose file it is. */
async function personalFiles(user, business, session) {
  const { dealerInfo, auctionCapabilities } = user;
  const [verification, messages, requests, lots] = await Promise.all([
    Verification.findOne({ user: user._id }).session(session).lean(),
    Message.find({ sender: user._id, "attachments.0": { $exists: true } }).select("attachments").session(session).lean(),
    CustomerRequest.find({ user: user._id }).select("attachments").session(session).lean(),
    AuctionCar.find({ submittedBy: user._id }).select("documentUrls").session(session).lean(),
  ]);
  const groups = {
    "Profile photo": [user.avatar],
    "Identity document": [verification?.frontDocument, verification?.backDocument, ...(verification?.documents || []).map(({ url }) => url)],
    "Business document": [dealerInfo?.businessLicense, ...["auctionBidder", "auctionDealer"].flatMap((key) => (auctionCapabilities?.[key]?.documents || []).map(({ url }) => url))],
    "Business photo": [...(dealerInfo?.showroomImages || []), business?.garageMedia?.logo, ...(business?.garageMedia?.photos || [])],
    "Chat file": [...messages, ...requests].flatMap(({ attachments }) => attachments || []),
    "Vehicle document": lots.flatMap(({ documentUrls }) => documentUrls || []),
  };
  const files = new Map();
  for (const [kind, urls] of Object.entries(groups)) for (const url of urls) if (cloudinaryAsset(url)) files.set(url, kind);
  return files;
}

/**
 * Removes what identifies the person from a deleted account. The records other people and the books rely on
 * (listings, bids, payments, bookings, reports) stay, linked to "Deleted user". It cannot be undone.
 */
export async function erasePersonalData(userId) {
  await mongoose.connection.transaction(async (session) => {
    const user = await User.findById(userId).select("+deletedEmail").session(session).lean();
    if (!user?.deletedAt) refuse("Delete the account before removing its personal data.");
    if (user.personalDataErasedAt) return;
    const _id = user._id, gone = "Removed";
    const business = await BusinessMembership.findOne({ owner: _id }).select("garageMedia").session(session).lean();
    for (const [url, kind] of await personalFiles(user, business, session)) {
      await AccountFileCleanup.updateOne({ url }, { $set: { user: _id, kind, status: "waiting", attempts: 0, note: "" } }, { upsert: true, session });
    }
    await User.updateOne({ _id }, {
      $set: { name: "Deleted user", email: releasedEmail(_id), deletedEmail: null, phone: null, phoneVerified: false, avatar: null, lastLogin: null, savedCars: [], blockedUsers: [],
        password: randomBytes(32).toString("hex"), personalDataErasedAt: new Date() },
      $unset: { dealerInfo: 1, auctionCapabilities: 1 },
    }, { session });
    await Car.updateMany({ postedBy: _id }, { $set: { contactNumber: "0000000000", whatsappNumber: "" } }, { session });
    await AuctionCar.updateMany({ submittedBy: _id }, { $set: { documentUrls: [] } }, { session });
    for (const Model of [ProfileVerification, ProfileVerificationDocument, Verification]) await Model.deleteMany({ user: _id }, { session });
    await Notification.deleteMany({ recipient: _id }, { session });
    await AccountDeletionRequest.updateMany({ user: _id }, { $set: { ipAddress: "removed", userAgent: "removed", additionalComments: null } }, { session });

    // Their own words go. A reported chat stays readable, because it may be needed to settle the complaint.
    const chats = await Chat.find({ participants: _id, reported: { $ne: true } }).select("_id").session(session).lean();
    const inChats = { chat: { $in: chats.map((chat) => chat._id) } };
    await Message.updateMany({ ...inChats, sender: _id }, { $set: { message: gone, attachments: [] } }, { session });
    for (const chat of chats) {
      const last = await Message.findOne({ chat: chat._id }).sort({ createdAt: -1 }).select("sender").session(session).lean();
      if (String(last?.sender) === String(_id)) await Chat.updateOne({ _id: chat._id }, { $set: { lastMessage: gone } }, { session });
    }
    await Notification.updateMany({ message: new RegExp(`^${escapeRegex(user.name)} sent you a `) }, { $set: { message: "Deleted user sent you a message" } }, { session });
    await CustomerRequest.updateMany({ user: _id }, { $set: { subject: gone, description: gone, attachments: [] } }, { session });

    // The same email may already belong to a newer account, so only records from before the deletion are touched.
    const mail = user.deletedEmail || user.email, before = { createdAt: { $lte: user.deletedAt } };
    await ContactForm.updateMany({ email: mail, ...before }, { $set: { firstName: "Deleted", lastName: "user", email: releasedEmail(_id), subject: gone, message: gone } }, { session });
    await Invite.deleteMany({ email: mail, ...before }, { session });
    // Logs keep what was done, when and by which account.
    await AuditLog.updateMany({ actor: _id }, { $set: { actorEmail: releasedEmail(_id), ipAddress: null, userAgent: null } }, { session });
    await AuditLog.updateMany({ target: _id }, { $set: { targetEmail: null } }, { session });
    for (const path of ["targetEmail", "details.targetEmail", "details.email"]) await AuditLog.updateMany({ [path]: mail, ...before }, { $set: { [path]: null } }, { session });
    await BidAuditLog.updateMany({ bidder: _id }, { $set: { bidderName: "Deleted user", ip: null, userAgent: null } }, { session });
    await Bid.updateMany({ bidder: _id }, { $set: { bidderName: "Deleted user" } }, { session });

    if (business) {
      await BusinessCustomer.deleteMany({ business: business._id }, { session });
      await BusinessMembership.updateOne({ _id: business._id }, { $set: { name: "Deleted business" },
        $unset: { profile: 1, garageMedia: 1, "inspectionApplication.evidence": 1, "inspectionApplication.representative": 1 }, $inc: { __v: 1 } }, { session });
    }
    const providers = await InspectionProvider.find({ owner: _id }).distinct("_id").session(session);
    // Admin's booking notices start with the business name. The bookings themselves stay.
    const bookings = await MarketplaceInspectionBooking.find({ provider: { $in: providers } }).distinct("_id").session(session);
    await Notification.deleteMany({ targetRole: "admin", "metadata.inspectionBooking": { $in: bookings.map(String) } }, { session });
    await InspectionProvider.updateMany({ owner: _id }, { $set: { name: "Deleted provider", address: gone, status: "revoked" }, $unset: { latitude: 1, longitude: 1 } }, { session });
    await mongoose.connection.collection("businessmembershipmigrationbackups").deleteMany({ owner: _id }, { session });
    await InspectionBooking.updateMany({ user: _id }, { $set: { notes: "" } }, { session });
    await MarketplaceInspectionBooking.updateMany({ customer: _id }, { $unset: { contact: 1, visitAddress: 1, visitCoordinates: 1, notes: 1, "vehicle.registration": 1, "vehicle.vin": 1 } }, { session });
  });
  await cleanDeletedAccountFiles({ user: userId });
}

const textPaths = (schema, prefix = "") => Object.entries(schema.paths).flatMap(([path, type]) => {
  if (path.includes("$*")) return [];
  if (type.schema) return textPaths(type.schema, `${prefix}${path}.`);
  const kind = type.instance === "Array" ? (type.embeddedSchemaType || type.caster)?.instance : type.instance;
  return ["String", "Mixed"].includes(kind) ? [prefix + path] : [];
});

/** True when any SELLO record still points at the file, whoever it belongs to. */
async function fileInUse(id) {
  const link = new RegExp(`${escapeRegex(id)}(\\.|$|[^\\w-])`);
  for (const Model of Object.values(mongoose.models)) {
    if (Model === AccountFileCleanup) continue;
    const paths = textPaths(Model.schema);
    if (paths.length && await Model.collection.findOne({ $or: paths.map((path) => ({ [path]: link })) }, { projection: { _id: 1 } })) return true;
  }
  return false;
}

/**
 * Deletes the uploaded files of erased accounts from Cloudinary. Off until ACCOUNT_FILE_CLEANUP_ENABLED=true, so
 * until then the files only wait in the list. The nightly run stops after 5 failures; Admin can always retry.
 */
export async function cleanDeletedAccountFiles({ user, retry = false } = {}) {
  if (process.env.ACCOUNT_FILE_CLEANUP_ENABLED !== "true") {
    if (retry) refuse("File cleanup is turned off until the CEO approves it. The files stay on the waiting list.");
    return;
  }
  const files = await AccountFileCleanup.find({ ...(user && { user }), status: { $in: ["waiting", "failed"] }, ...(!retry && { attempts: { $lt: 5 } }) }).sort({ createdAt: 1 }).limit(100).lean();
  for (const { _id, url } of files) {
    let result;
    try {
      const asset = cloudinaryAsset(url);
      if (!asset) result = { status: "kept", note: "This file is not in SELLO's Cloudinary account." };
      else if (await fileInUse(asset.id)) result = { status: "kept", note: "Another SELLO record still uses this file." };
      else {
        await deleteCloudinaryFile(asset);
        result = { status: "deleted", note: "" };
      }
    } catch (error) {
      result = { status: "failed", note: String(error?.message || error?.error?.message || "Cloudinary did not answer").slice(0, 200) };
      Logger.warn("Account file cleanup failed", { file: String(_id), reason: result.note });
    }
    await AccountFileCleanup.updateOne({ _id }, { $set: { ...result, lastTriedAt: new Date() }, $inc: { attempts: 1 } });
  }
}

/** Runs nightly. Personal data is removed only after the CEO sets how many days a deleted account may keep it. */
export async function eraseExpiredPersonalData(now = new Date()) {
  const days = Number(process.env.DELETED_ACCOUNT_RETENTION_DAYS);
  let ids = [];
  if (Number.isInteger(days) && days > 0) {
    ids = await User.find({ deletedAt: { $ne: null, $lte: new Date(+now - days * 86400000) }, personalDataErasedAt: null }).limit(200).distinct("_id");
    for (const id of ids) await erasePersonalData(id);
  }
  await cleanDeletedAccountFiles();
  return ids.length;
}
