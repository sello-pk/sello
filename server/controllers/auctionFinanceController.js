import { AuctionBlock, AuctionBuyerFee, AuctionParticipation, AuctionPenalty } from "../models/auctionFinanceModel.js";
import { Escrow } from "../models/auctionModel.js";
import Notification from "../models/notificationModel.js";
import User from "../models/userModel.js";
import {
  activeBlock, assertSuperAdmin, blockBidder, blockMessage, decidePenalty, describeTerms, getFinanceSettings, previewFinance, recordBuyerFeeOutside, saveFinanceSection, saveSellerFee, unblockBidder,
} from "../services/auctionFinance.js";
import Logger from "../utils/logger.js";

const run = (work) => async (req, res) => {
  try {
    const { data, message } = await work(req);
    res.json({ success: true, data, ...(message && { message }) });
  } catch (error) {
    const status = error.statusCode || (error.name === "CastError" ? 404 : 500);
    if (status === 500) Logger.error("Auction finance error", error);
    res.status(status).json({ success: false, message: status === 500 ? "Something went wrong. Nothing was changed." : error.name === "CastError" ? "Record not found" : error.message });
  }
};
const notice = (recipient, title, message, type = "info") => Notification.create({ recipient, title, message, type, actionUrl: "/auctions/transactions?tab=auction-money", actionText: "Auction money", metadata: { emailPending: true } })
  .catch((error) => Logger.error("Auction finance notice failed", error));

/** First gate. Every service function that reads or changes the settings checks again. */
export const superAdminOnly = async (req, res, next) => {
  try { await assertSuperAdmin(req.user); next(); }
  catch (error) { res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : "Permission check failed" }); }
};

export const getFinance = run(async (req) => ({ data: await getFinanceSettings(req.user) }));
export const saveFinance = run(async (req) => ({ data: await saveFinanceSection(req.params.section, req.body, req.user), message: "Saved. Auctions that are already open keep their own terms." }));
export const saveSellerFeeRule = run(async (req) => ({ data: await saveSellerFee(req.params.accountType, req.params.channel, req.body, req.user), message: "Seller fee saved" }));
export const preview = run(async (req) => ({ data: await previewFinance(req.body, req.user) }));
export const decideOnPenalty = run(async (req) => {
  const data = await decidePenalty(req.params.id, req.body, req.user);
  if (req.body.action === "reverse") await notice(data.account, "Auction penalty reversed", `SELLO reversed a penalty of PKR ${data.deducted.toLocaleString()}. The money is back in your wallet.`, "success");
  return { data, message: "Decision saved" };
});

const lot = { path: "auctionCar", select: "car auction finalPrice", populate: [{ path: "car", select: "make model year" }, { path: "auction", select: "title" }] };
export const adminAuctionMoney = run(async () => {
  const [penalties, buyerFees, blocks, unpaid] = await Promise.all([
    AuctionPenalty.find().sort({ createdAt: -1 }).limit(200).populate(lot).populate("account", "name email phone").populate("dealer", "name email").populate("history.by", "name").lean(),
    AuctionBuyerFee.find().sort({ createdAt: -1 }).limit(200).populate(lot).populate("account", "name email phone").populate("history.by", "name").lean(),
    AuctionBlock.find().sort({ createdAt: -1 }).limit(200).populate("user", "name email").populate("by", "name").populate("liftedBy", "name").lean(),
    Escrow.aggregate([{ $match: { status: { $in: ["expired", "penalized"] }, buyer: { $ne: null } } }, { $group: { _id: "$buyer", wins: { $sum: 1 }, last: { $max: "$paymentDeadline" } } }, { $sort: { wins: -1 } }, { $limit: 100 }]),
  ]);
  const people = await User.find({ _id: { $in: unpaid.map((row) => row._id) } }).select("name email").lean();
  return { data: { penalties, buyerFees, blocks: blocks.map((row) => ({ ...row, active: !row.liftedAt && (row.kind === "permanent" || row.until > new Date()) })),
    unpaidWinners: unpaid.map((row) => ({ ...row, user: people.find((person) => String(person._id) === String(row._id)) || null })) } };
});
export const adminRecordBuyerFee = run(async (req) => ({ data: await recordBuyerFeeOutside(req.params.id, req.body, req.user._id), message: "Buyer fee updated" }));
export const addBlock = run(async (req) => {
  const data = await blockBidder(req.body, req.user._id);
  await notice(data.user, "Auction bidding stopped", blockMessage(data), "warning");
  return { data, message: "Bidding is stopped for this account" };
});
export const liftBlock = run(async (req) => {
  const data = await unblockBidder(req.params.id, req.body, req.user._id);
  await notice(data.user, "Auction bidding restored", "Your account can take part in SELLO Auctions again.", "success");
  return { data, message: "This account can bid again" };
});

/** One person's own auction money: deposits, buyer fees, penalties, compensation as a seller, and any block. */
export const myAuctionMoney = run(async (req) => {
  const user = req.user._id;
  const [joined, buyerFees, penalties, compensation, block] = await Promise.all([
    AuctionParticipation.find({ user }).sort({ acceptedAt: -1 }).limit(200).populate(lot).lean(),
    AuctionBuyerFee.find({ account: user }).select("-history.by").sort({ createdAt: -1 }).limit(200).populate(lot).lean(),
    AuctionPenalty.find({ account: user }).select("auctionCar winningBid deposit amount deducted outstanding remaining remainingReturned status createdAt").sort({ createdAt: -1 }).limit(200).populate(lot).lean(),
    AuctionPenalty.find({ dealer: user, dealerShare: { $gt: 0 } }).select("auctionCar dealerShare status createdAt").sort({ createdAt: -1 }).limit(200).populate(lot).lean(),
    activeBlock(user),
  ]);
  return { data: { participations: joined.map(({ terms, ...row }) => ({ ...row, terms: describeTerms(terms).lines })), buyerFees, penalties, compensation,
    block: block ? { message: blockMessage(block), kind: block.kind, until: block.until } : null } };
});
