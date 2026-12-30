import { compareUsage, readCommercialFields } from "../../client/src/utils/commercialFields.js";
import { getPaymentMethods, openManualMethods, paymentReferenceInUse, reconcileAuctionFunds, startAuctionCheckout } from "../services/paymentMethods.js";
import { checkSharedAddress, recordRisk } from "../services/riskEvents.js";
import { closeCase, openCase } from "../services/customerCases.js";
import { moneySummary } from "../services/moneySummary.js";
import { firstConfirmation, needsSecondPerson, refuseOwnMoney, sameAccount, SECOND_PERSON_MESSAGE, stillHandlesMoney, waitsForSecondRefundPerson } from "../services/staffControls.js";
import { userHasPermission } from "../middlewares/permissionMiddleware.js";
import Settings from "../models/settingsModel.js";
import { publicContactSettings } from "../services/publicSiteSettings.js";
import { publicAuctionCar, publicRecordFilter } from "../services/publicRecordVisibility.js";
import { describeLots, noticeReserveReached, sendPaymentReminders } from "../services/auctionNotices.js";
import { AuctionBuyerFee } from "../models/auctionFinanceModel.js";
import { cancelBuyerFee, collectBuyerFee, describeTerms, joinAuction, lotTerms, recordBuyerFee, returnDeposits } from "../services/auctionFinance.js";
import { describeFee, feeForAccount, recordAuctionFee } from "../services/saleFees.js";
import { attachableReport, sameVehicle, sharedReportView } from "../services/inspectionReportPhoto.js";
import { publicAuctionMatch } from "../services/publicAuctionView.js";
import mongoose from "mongoose";
import {
  Auction,
  AuctionCar,
  Bid,
  ProxyBid,
  TokenPayment,
  AuctionWatchlist,
  Escrow,
  WalletTransaction,
  AuctionSettings,
  InspectionBooking,
} from "../models/auctionModel.js";
import { BidAuditLog } from "../models/bidAuditLogModel.js";
import { Wallet, PlatformSettings } from "../models/paymentModel.js";
import Car from "../models/carModel.js";
import Notification from "../models/notificationModel.js";
import Logger from "../utils/logger.js";
import User from "../models/userModel.js";
import {
  createAuditLog,
  uploadListingImagesToCloudinary,
  uploadPrivateDocument,
  keepSavedDocuments,
  listPage,
  pageInfo,
  parseArray,
} from "../utils/helpers.js";
import {
  LISTING_MAX_IMAGES,
  LISTING_MAX_TOTAL_BYTES,
  MSG_IMAGE_TOO_MANY,
  MSG_IMAGE_TOTAL_EXCEEDED,
} from "../constants/listingUpload.js";
import { findOpenAuctionLots } from "../services/dealerDashboardSummary.js";
import { loadAccountFeatureEligibility } from "../services/dealerFeatureEligibility.js";
import { AUCTION_CONFIG } from "../config/auctionConfig.js";
import {
  validateBid as engineValidateBid,
  getMinNextBid as engineGetMinNextBid,
  getAuctionSettings as engineGetAuctionSettings,
  activateAuction,
  extendAuctionIfNeeded,
  remindEndingAuctions,
  applyProxyBids as engineApplyProxyBids,
  createEscrowForWinner,
  processExpiredAuctions as engineProcessExpiredAuctions,
  processExpiredEscrows as engineProcessExpiredEscrows,
  getActiveBidderCount as engineGetActiveBidderCount,
  settleAuctionParticipantTokens,
  completeAuction,
  isLotSeller,
  publicLiveBid,
  syncSaleInProgress,
} from "../services/auctionEngine.js";
import {
  changeWalletBalance, closeLotWithoutSale, logWalletTxn, parseMoney, refuse,
  releaseBidHold, runInTransaction, syncVerifiedTokenCredits as syncVerifiedTokenCreditsToWallet,
} from "../services/auctionHolds.js";
import * as auctionEmailService from "../services/auctionEmailService.js";
import {
  getAuctionSettings,
  invalidateAuctionSettingsCache,
} from "../services/auctionEngine.js";
import { AuctionExtensionLog } from "../models/auctionExtensionLogModel.js";
import { SecurityEvent } from "../models/securityEventModel.js";

/** SELLO does not call this escrow (CEO rule). The saved status names stay the same. */
const SALE_PAYMENT_STATES = { pending: "waiting for payment", in_escrow: "paid" };

const MIN_BID_INCREMENT = AUCTION_CONFIG.MIN_BID_INCREMENT;
const MAX_PROXY_BID = AUCTION_CONFIG.MAX_PROXY_BID ?? 100_000_000;

const normalizeAuctionString = (str) => {
  if (!str || typeof str !== "string") return str;
  return str.trim().split(" ").map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(" ");
};

/**
 * Auto-generate listing title from vehicle fields.
 * Format: "Make Model Year for Sale" (PakWheels style)
 */
const generateCarTitle = (data) => {
  const make = normalizeAuctionString(data.make) || "";
  const model = normalizeAuctionString(data.model) || "";
  const year = data.year || "";
  const variant = normalizeAuctionString(data.variant);
  const condition = normalizeAuctionString(data.condition);
  const city = normalizeAuctionString(data.city);
  const parts = [make, model, year];
  if (condition) parts.push(condition);
  parts.push("for sale");
  if (city) parts.push("in", city);
  return parts.join(" ");
};

const sanitizeBidsForPublic = (bids = []) => {
  const map = new Map();
  return bids.map((bid) => {
    if (bid?.bidType === "offline") {
      return { ...bid, bidder: null, placedBy: null, bidderName: "Floor Bid" };
    }
    const bidderKey =
      bid?.bidder?._id?.toString() ||
      bid?.bidder?.toString() ||
      bid?.bidderName ||
      "anonymous";
    if (!map.has(bidderKey)) map.set(bidderKey, map.size + 1);
    return {
      ...bid,
      bidder: null,
      placedBy: null,
      bidderName: `Bidder #${map.get(bidderKey)}`,
    };
  });
};

const inAnotherOpenAuction = async (carId, auctionId) =>
  (await findOpenAuctionLots([carId])).some(({ auction }) => String(auction._id) !== String(auctionId));

const hasAuctionDealerSubmissionAccess = async (user) => {
  if (!user) return false;
  if (user.role === "admin") return userHasPermission(user, "manageAuctions");
  const eligibility = await loadAccountFeatureEligibility(user);
  if (eligibility) return eligibility.auctionSubmissions;
  const dealerCapability = user?.auctionCapabilities?.auctionDealer?.status;
  return dealerCapability === "approved";
};

/** Another payment that is not rejected already uses this transaction ID. */
const tokenTransactionInUse = (transactionId, exceptId = null) => paymentReferenceInUse(transactionId, { token: exceptId });

/** A security deposit held for this vehicle is money SELLO has already checked, so it also counts as the token. */
const requireVerifiedBidToken = async (userId, lot) => {
  if ((await lotTerms(lot))?.deposit > 0) return true;
  const verifiedToken = await TokenPayment.findOne({
    user: userId,
    status: "verified",
  }).lean();
  return !!verifiedToken;
};

/** Take a refunded token back out of the wallet. Runs inside the caller's transaction. */
const reverseTokenCreditFromWallet = async (payment, session) => {
  const user = payment.user?._id || payment.user;
  const entry = { user, reference: payment._id, referenceModel: "TokenPayment" };
  const credited = payment.walletCreditedAt && await WalletTransaction
    .exists({ ...entry, type: "token_deposit", amount: { $gt: 0 } }).session(session);
  if (!credited || await WalletTransaction.exists({ ...entry, type: "token_refund", amount: { $lt: 0 } }).session(session)) return;
  const amount = Number(payment.amount || 0);
  await changeWalletBalance(user, -amount, {
    totals: { totalWithdrawn: amount }, session,
    message: `Wallet balance is too low to refund this token of PKR ${amount.toLocaleString()}.`,
  });
  await logWalletTxn({ ...entry, type: "token_refund", amount: -amount, description: "Token deposit refunded from wallet", session });
};

/** Show the real reason for an expected refusal, and a general message for anything else. */
const sendAuctionError = (res, error, name, message) => {
  if (error?.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message,
    ...(error.code === "AUCTION_TERMS" && { code: error.code, terms: error.terms }) });
  Logger.error(`${name} error`, error);
  return res.status(500).json({ success: false, message });
};

const collapseAccidentalAuctionDuplicates = (items = []) => {
  const deduped = new Map();

  for (const item of items) {
    const car = item?.car || {};
    const submittedBy = item?.submittedBy?.toString?.() || "unknown";
    const make = String(car.make || "").trim().toLowerCase();
    const model = String(car.model || "").trim().toLowerCase();
    const year = Number(car.year || 0);
    const mileage = Number(car.mileage || 0);
    const startingBid = Number(item?.startingBid || car.price || 0);
    const createdBucket = item?.createdAt
      ? Math.floor(new Date(item.createdAt).getTime() / (10 * 60 * 1000))
      : "na";

    const signature = [
      submittedBy,
      make,
      model,
      year,
      mileage,
      startingBid,
      createdBucket,
    ].join("|");

    const existing = deduped.get(signature);
    if (!existing) {
      deduped.set(signature, item);
      continue;
    }

    const existingCreatedAt = new Date(existing.createdAt || 0).getTime();
    const currentCreatedAt = new Date(item.createdAt || 0).getTime();

    if (currentCreatedAt < existingCreatedAt) {
      deduped.set(signature, item);
    }
  }

  return Array.from(deduped.values());
};

const getAuctionSubmissionFiles = (files = {}) => ({
  inspectionReportFile:
    files?.inspectionReport?.[0] ||
    files?.["inspectionReport[]"]?.[0] ||
    files?.inspectionReportFile?.[0] ||
    files?.inspection_report?.[0] ||
    null,
  imageFiles: [
    ...(files?.images || []),
    ...(files?.["images[]"] || []),
    ...(files?.image || []),
    ...(files?.photos || []),
    ...(files?.photo || []),
  ],
  damageFiles: [
    ...(files?.damageImages || []),
    ...(files?.["damageImages[]"] || []),
    ...(files?.damageImage || []),
  ],
  documentFiles: [
    ...(files?.documents || []),
    ...(files?.["documents[]"] || []),
    ...(files?.document || []),
  ],
});

/** The map point a seller chose, or undefined. No default city is used. */
const normalizeAuctionGeoLocation = (geoLocation) => {
  let parsed = geoLocation;
  if (typeof parsed === "string") {
    try { parsed = JSON.parse(parsed); } catch { return undefined; }
  }
  const coordinates = (Array.isArray(parsed) ? parsed : parsed?.coordinates)?.map?.(Number);
  if (coordinates?.length !== 2 || coordinates.some((value) => !Number.isFinite(value)) ||
      (coordinates[0] === 0 && coordinates[1] === 0)) return undefined;
  return { type: "Point", coordinates };
};

const normalizeAuctionCondition = (value) => {
  const normalized = String(value || "")
    .trim()
    .toLowerCase();
  return normalized === "new" ? "New" : "Used";
};

const normalizeAuctionFuelType = (value) => {
  const normalized = String(value || "")
    .trim()
    .toLowerCase();
  if (normalized === "diesel") return "Diesel";
  if (normalized === "hybrid") return "Hybrid";
  if (normalized === "electric") return "Electric";
  return "Petrol";
};

const normalizeAuctionTransmission = (value) => {
  const normalized = String(value || "")
    .trim()
    .toLowerCase();
  return normalized === "automatic" ? "Automatic" : "Manual";
};

const parseStringArrayField = (rawValue) => {
  if (rawValue === undefined || rawValue === null) return [];
  if (Array.isArray(rawValue)) {
    return rawValue
      .flatMap((item) => parseStringArrayField(item))
      .filter(Boolean);
  }
  if (typeof rawValue !== "string") {
    return [String(rawValue)].filter(Boolean);
  }

  const trimmed = rawValue.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    try {
      return parseArray(trimmed).filter(Boolean);
    } catch {
      return [trimmed];
    }
  }
  return [trimmed];
};

const getEditableAuctionSubmission = async (carId, user) => {
  const car = await Car.findById(carId);
  if (!car) {
    const error = new Error("Car not found");
    error.statusCode = 404;
    throw error;
  }

  const staff = await userHasPermission(user, "manageAuctions");
  const ownsCar = car.postedBy?.toString() === user?._id?.toString() || staff;
  if (!ownsCar) {
    const error = new Error("You can only manage your own auction submissions");
    error.statusCode = 403;
    throw error;
  }

  const query = { car: carId };
  if (!staff) {
    query.submittedBy = user._id;
  }

  const auctionCar = await AuctionCar.findOne(query)
    .populate("auction", "title status startTime endTime")
    .sort({ createdAt: -1 });

  if (!auctionCar) {
    const error = new Error("Auction submission not found");
    error.statusCode = 404;
    throw error;
  }

  return { car, auctionCar };
};

// ═══════════════════════════════════════════════════════════════════════════
// PUBLIC  –  Auctions
// ═══════════════════════════════════════════════════════════════════════════

export const getAuctions = async (req, res) => {
  try {
    const { status, page = 1, limit = 20 } = req.query;
    const filter = publicAuctionMatch(status, new Date());

    const auctions = await Auction.find(filter).select("-createdBy")
      .sort({ startTime: status === "scheduled" ? 1 : -1 })
      .skip((page - 1) * limit)
      .limit(Number(limit))
      .lean();

    const total = await Auction.countDocuments(filter);

    res.json({
      success: true,
      data: auctions,
      pagination: { page: Number(page), limit: Number(limit), total },
    });
  } catch (error) {
    Logger.error("getAuctions error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to fetch auctions" });
  }
};

export const getAuctionById = async (req, res) => {
  try {
    const auction = await Auction.findById(req.params.id).select("-createdBy").lean();
    if (!auction)
      return res
        .status(404)
        .json({ success: false, message: "Auction not found" });
    res.json({ success: true, data: auction });
  } catch (error) {
    Logger.error("getAuctionById error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to fetch auction" });
  }
};

export const getLiveAuction = async (req, res) => {
  try {
    const auction = await Auction.findOne(publicAuctionMatch("live")).select("-createdBy")
      .sort({ endTime: 1 })
      .lean();
    res.json({ success: true, data: auction || null });
  } catch (error) {
    Logger.error("getLiveAuction error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to fetch live auction" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// PUBLIC  –  Auction Cars
// ═══════════════════════════════════════════════════════════════════════════

export const getAuctionCars = async (req, res) => {
  try {
    const { auctionId } = req.params;
    const {
      search,
      make,
      condition,
      transmission,
      fuelType,
      yearMin,
      yearMax,
      priceMin,
      priceMax,
      sortBy = "ending_soon",
      page = 1,
      limit = 30,
    } = req.query;

    const auction = await Auction.findOne({ $and: [{ _id: auctionId }, publicAuctionMatch("all")] }).select("status").lean();
    if (!auction) return res.status(404).json({ success: false, message: "Auction not found" });
    const visibleStatuses = ["approved", "live"];

    const filter = {
      ...publicRecordFilter([]), auction: auctionId,
      status: { $in: visibleStatuses },
    };

    const cars = await AuctionCar.find(filter)
      .populate({
        path: "car", match: publicRecordFilter(["title"]),
        select:
          "title make model year condition mileage fuelType transmission images colorExterior registrationCity vehicleType price bodyType hoursUsed equipmentType implements equipmentCapacity payloadTons seatingCapacity permitAvailable routePermitDetails cargoCapacityKg",
      })
      .lean();

    // Client-side-friendly filtering (car fields are nested)
    let result = cars.filter((ac) => ac.car);
    result = collapseAccidentalAuctionDuplicates(result);

    if (search) {
      const q = search.toLowerCase();
      result = result.filter((ac) => {
        const c = ac.car;
        return `${c.make} ${c.model} ${c.year}`.toLowerCase().includes(q);
      });
    }
    if (make && make !== "all")
      result = result.filter((ac) => ac.car.make === make);
    if (condition && condition !== "all")
      result = result.filter(
        (ac) => ac.car.condition?.toLowerCase() === condition.toLowerCase(),
      );
    if (transmission && transmission !== "all")
      result = result.filter(
        (ac) =>
          ac.car.transmission?.toLowerCase() === transmission.toLowerCase(),
      );
    if (fuelType && fuelType !== "all")
      result = result.filter(
        (ac) => ac.car.fuelType?.toLowerCase() === fuelType.toLowerCase(),
      );
    if (yearMin) result = result.filter((ac) => ac.car.year >= Number(yearMin));
    if (yearMax) result = result.filter((ac) => ac.car.year <= Number(yearMax));
    if (priceMin)
      result = result.filter(
        (ac) => (ac.currentBid || ac.startingBid) >= Number(priceMin),
      );
    if (priceMax)
      result = result.filter(
        (ac) => (ac.currentBid || ac.startingBid) <= Number(priceMax),
      );

    const sortFns = {
      price_low: (a, b) =>
        (a.currentBid || a.startingBid) - (b.currentBid || b.startingBid),
      price_high: (a, b) =>
        (b.currentBid || b.startingBid) - (a.currentBid || a.startingBid),
      year_new: (a, b) => b.car.year - a.car.year,
      year_old: (a, b) => a.car.year - b.car.year,
      mileage_low: (a, b) => compareUsage(a.car, b.car),
    };
    if (sortFns[sortBy]) result.sort(sortFns[sortBy]);

    const total = result.length;
    const startIndex = Math.max(0, (Number(page) - 1) * Number(limit));
    const paginatedResult = result.slice(startIndex, startIndex + Number(limit));
    const safeResult = paginatedResult.map(publicAuctionCar);
    res.json({ success: true, data: safeResult, total });
  } catch (error) {
    Logger.error("getAuctionCars error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to fetch auction cars" });
  }
};

/** GET /auctions/live-by-car/:carId – for marketplace car detail: is this car in a live/scheduled auction? */
export const getLiveAuctionByCarId = async (req, res) => {
  try {
    const { carId } = req.params;
    const ac = await AuctionCar.findOne({
      ...publicRecordFilter([]), car: carId,
      status: { $in: ["approved", "live"] },
    })
      .populate("auction", "title status startTime endTime")
      .lean();
    if (!ac || !ac.auction) {
      return res.status(404).json({
        success: false,
        data: null,
        message: "Not in an active auction",
      });
    }
    const auctionStatus = ac.auction.status;
    const visibleAuction = await Auction.exists({ $and: [{ _id: ac.auction._id }, publicAuctionMatch("all")],
      endTime: { $gt: new Date() } });
    if (!visibleAuction || (auctionStatus !== "live" && auctionStatus !== "scheduled")) {
      return res.status(404).json({
        success: false,
        data: null,
        message: "Not in an active auction",
      });
    }
    res.json({
      success: true,
      data: {
        auctionCarId: ac._id,
        auction: ac.auction,
        currentBid: ac.currentBid,
        startingBid: ac.startingBid,
        bidCount: ac.bidCount,
        status: ac.status,
      },
    });
  } catch (error) {
    Logger.error("getLiveAuctionByCarId error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to check auction" });
  }
};

export const getAuctionCarDetail = async (req, res) => {
  try {
    const ac = await AuctionCar.findOne({ ...publicRecordFilter([]), _id: req.params.id })
      .populate({
        path: "car", match: publicRecordFilter(["title"]),
        select:
          "title make model variant year condition mileage fuelType transmission images colorExterior colorInterior registrationCity engineCapacity features description vehicleType price bodyType hoursUsed equipmentType implements equipmentCapacity payloadTons seatingCapacity permitAvailable routePermitDetails cargoCapacityKg",
      })
      .populate({ path: "auction", select: "title startTime endTime status location", match: publicAuctionMatch("all") })
      .lean();

    if (!ac || !ac.car || !ac.auction)
      return res
        .status(404)
        .json({ success: false, message: "Auction car not found" });

    const bids = await Bid.find({ auctionCar: ac._id })
      .sort({ amount: -1 })
      .limit(20)
      .populate("bidder", "name")
      .lean();

    const totalBidders = await Bid.distinct("bidder", {
      auctionCar: ac._id,
      bidder: { $exists: true, $ne: null },
    }).then((arr) => arr.length);
    const settings = await getAuctionSettings();
    const bidIncrement = Number(ac?.bidIncrement || settings?.minBidIncrement || MIN_BID_INCREMENT);
    const minimumNextBid = engineGetMinNextBid(ac, settings?.minBidIncrement);
    const quickBidSuggestions = [1, 2, 5, 10].map(
      (step) => minimumNextBid + step * bidIncrement,
    );
    const reserveMet = ac?.reservePrice ? Number(ac.currentBid || 0) >= Number(ac.reservePrice) : null;
    const priceChart = [...(bids || [])]
      .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
      .map((bid) => ({
        amount: bid.amount,
        at: bid.createdAt,
        type: bid.bidType || "online",
      }));

    res.json({
      success: true,
      data: {
        ...publicAuctionCar(ac),
        bidderTerms: describeTerms(await lotTerms(ac)),
        bidIncrement,
        minimumNextBid,
        quickBidSuggestions,
        reserveMet,
        totalBidders,
        priceChart,
        bids: sanitizeBidsForPublic(bids),
      },
    });
  } catch (error) {
    Logger.error("getAuctionCarDetail error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to fetch car details" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// AUTH  –  Bidding
// ═══════════════════════════════════════════════════════════════════════════

export const placeBid = async (req, res) => {
  try {
    const { auctionCarId } = req.body;
    const amount = parseMoney(req.body.amount);
    const userId = req.user._id;
    await syncVerifiedTokenCreditsToWallet(userId);

    const ac = await AuctionCar.findById(auctionCarId).populate("auction");
    if (!ac)
      return res
        .status(404)
        .json({ success: false, message: "Auction car not found" });

    // Server-side validation (engine; use per-lot bidIncrement or settings)
    const settings = await engineGetAuctionSettings();
    const validation = engineValidateBid(
      ac.auction,
      ac,
      amount,
      settings?.minBidIncrement,
    );
    if (!validation.valid)
      return res
        .status(400)
        .json({ success: false, message: validation.message });

    if (await isLotSeller(ac, userId)) {
      return res.status(403).json({ success: false, message: "You cannot bid on your own vehicle" });
    }

    const wallet = await Wallet.findOne({ user: userId });
    if (wallet && wallet.isActive === false) {
      return res.status(403).json({
        success: false,
        message: "Your wallet is frozen. Contact support to resolve.",
      });
    }
    const hasVerifiedToken = await requireVerifiedBidToken(userId, ac);
    if (!hasVerifiedToken) {
      return res.status(403).json({
        success: false,
        message:
          "Your token payment is still pending admin verification. You can place bids only after it is verified.",
      });
    }
    await joinAuction(ac, userId, req.body.acceptTerms);
    const hasWallet = Number((await Wallet.findOne({ user: userId }).select("balance").lean())?.balance || 0) >= amount;

    // Check bid limit based on deposit tier only when the bidder is actually using wallet funds
    if (hasWallet) {
      const settings = await PlatformSettings.findOne();
      if (settings?.depositTiers?.length > 0) {
        const sorted = [...settings.depositTiers].sort(
          (a, b) => b.minDeposit - a.minDeposit,
        );
        const tier = sorted.find((t) => wallet.totalDeposited >= t.minDeposit);
        if (tier && amount > tier.maxBidLimit) {
          return res.status(400).json({
            success: false,
            message: `Your deposit tier (${tier.label}) allows bids up to PKR ${tier.maxBidLimit.toLocaleString()}. Deposit more to increase your limit.`,
          });
        }
      }
    }

    const session = await mongoose.startSession();
    let bid;
    let prevWinningBid = null;
    let extendedEndTime = null;
    try {
      await session.withTransaction(async () => {
        const liveAuctionCar = await AuctionCar.findById(auctionCarId)
          .populate("auction")
          .session(session);
        if (!liveAuctionCar) {
          throw refuse("Auction car not found", 404);
        }

        const liveValidation = engineValidateBid(
          liveAuctionCar.auction,
          liveAuctionCar,
          amount,
          settings?.minBidIncrement,
        );
        if (!liveValidation.valid) {
          throw refuse(liveValidation.message);
        }

        prevWinningBid = await Bid.findOne({
          auctionCar: auctionCarId,
          isWinning: true,
        })
          .populate("bidder", "email name")
          .session(session);

        const ext = await extendAuctionIfNeeded(liveAuctionCar.auction, session);
        if (ext.extended && ext.newEndTime) {
          await Auction.findByIdAndUpdate(
            liveAuctionCar.auction._id,
            { endTime: ext.newEndTime },
            { session },
          );
          liveAuctionCar.auction.endTime = ext.newEndTime;
          extendedEndTime = ext.newEndTime;
        }

        const released = await releaseBidHold(prevWinningBid, {
          logWalletTxn, session, description: "Outbid refund for auction car",
        });
        // Raising your own leading bid: the money just released covers the new hold.
        const raisesOwnBid = released > 0 &&
          String(prevWinningBid.bidder?._id || prevWinningBid.bidder) === String(userId);

        await Bid.updateMany(
          { auctionCar: auctionCarId, isWinning: true },
          { isWinning: false },
          { session },
        );

        const createdBids = await Bid.create(
          [
            {
              auction: liveAuctionCar.auction._id,
              auctionCar: auctionCarId,
              bidder: userId,
              bidderName: req.user.name || "Bidder",
              amount,
              bidType: "online",
              isWinning: true,
            },
          ],
          { session },
        );
        bid = createdBids[0];

        const funded = hasWallet || (raisesOwnBid &&
          Number((await Wallet.findOne({ user: userId }).session(session))?.balance || 0) >= amount);
        if (funded) {
          const heldWallet = await Wallet.findOneAndUpdate(
            {
              user: userId,
              balance: { $gte: amount },
              $or: [{ isActive: { $exists: false } }, { isActive: { $ne: false } }],
            },
            {
              $inc: { balance: -amount, totalBidHeld: amount },
              $set: { lastTransactionAt: new Date() },
            },
            { new: true, session },
          );
          if (!heldWallet) {
            throw refuse("Insufficient balance. Please refresh and try again.");
          }
          await logWalletTxn({
            user: userId,
            type: "bid_hold",
            amount: -amount,
            reference: bid._id,
            referenceModel: "Bid",
            description: `Bid placed – PKR ${amount.toLocaleString()}`,
            session,
          });
        }

        liveAuctionCar.currentBid = amount;
        liveAuctionCar.currentBidder = userId;
        liveAuctionCar.bidCount += 1;
        if (liveAuctionCar.status === "approved") liveAuctionCar.status = "live";
        await liveAuctionCar.save({ session });
        await Auction.findByIdAndUpdate(
          liveAuctionCar.auction._id,
          { $inc: { totalBids: 1 } },
          { session },
        );

        ac.currentBid = liveAuctionCar.currentBid;
        ac.currentBidder = liveAuctionCar.currentBidder;
        ac.bidCount = liveAuctionCar.bidCount;
        ac.status = liveAuctionCar.status;
        ac.auction.endTime = liveAuctionCar.auction.endTime;
      });
    } finally {
      await session.endSession();
    }

    if (extendedEndTime) {
      const io = req.app.get("io");
      if (io) {
        io.to(`auction:${ac.auction._id}`).emit("auction-status-change", {
          auctionId: ac.auction._id,
          status: "live",
          endTime: extendedEndTime,
        });
        io.to(`auction:${ac.auction._id}`).emit("auction:extended", {
          auctionId: ac.auction._id,
          newEndTime: extendedEndTime,
        });
      }
    }

    // Immutable bid audit log (outside transaction)
    try {
      await BidAuditLog.create({
        auction: ac.auction._id,
        auctionCar: auctionCarId,
        bid: bid._id,
        bidder: userId,
        bidderName: req.user.name || "Bidder",
        amount,
        bidType: "online",
        isProxy: false,
        placedBy: userId,
        ip: req.ip || req.connection?.remoteAddress || null,
        userAgent: req.get("user-agent") || null,
      });
    } catch (logErr) {
      Logger.error("BidAuditLog create error", logErr);
    }
    void checkSharedAddress({ ip: req.ip, bidder: userId, auctionId: ac.auction._id, auctionCarId });

    // Proxy bids (engine)
    const proxied = await engineApplyProxyBids(auctionCarId, amount, userId, ac.auction._id, {
      logWalletTxn,
      getIo: () => req.app.get("io"),
    });

    // Real-time broadcast (keep existing event; add aliases)
    const io = req.app.get("io");
    if (io) {
      const populatedBid = publicLiveBid(bid);
      io.to(`auction:${ac.auction._id}`).emit("new-bid", {
        auctionCarId,
        bid: populatedBid,
        currentBid: ac.currentBid,
        bidCount: ac.bidCount,
      });
      io.to(`auction:${ac.auction._id}`).emit("auction:bid", {
        auctionCarId,
        bid: populatedBid,
        currentBid: ac.currentBid,
      });
      if (prevWinningBid?.bidder && String(prevWinningBid.bidder._id) !== String(userId)) {
        io.to(`user:${prevWinningBid.bidder._id}`).emit("auction:outbid", {
          auctionCarId,
          auctionId: ac.auction._id,
          newBid: amount,
          bid: populatedBid,
        });
      }
    }

    // In-app + email: outbid notification
    if (proxied?.outbid) await noticeOutbidByProxy(proxied.outbid, ac, proxied.bid.amount);
    if (prevWinningBid?.bidder && String(prevWinningBid.bidder._id) !== String(userId)) {
      const resultUrl = `${process.env.CLIENT_URL || "http://localhost:5173"}/auctions/car-detail?id=${auctionCarId}`;
      await Notification.create({
        recipient: prevWinningBid.bidder._id || prevWinningBid.bidder,
        title: "You were outbid",
        message: `Your bid was exceeded. New high: PKR ${amount.toLocaleString()}. ${ac.car?.title || "Auction car"}`,
        type: "info",
        actionUrl: resultUrl,
      }).catch(() => {});
      if (prevWinningBid.bidder.email) {
        auctionEmailService
          .sendOutbid(prevWinningBid.bidder.email, {
            auctionTitle: ac.auction.title,
            carLabel: ac.car?.title || "Auction car",
            newBidAmount: amount,
            resultUrl,
          })
          .catch(() => {});
      }
    }

    await noticeReserveReached(auctionCarId, io);

    res.json({ success: true, data: bid, message: "Bid placed successfully" });
  } catch (error) {
    sendAuctionError(res, error, "placeBid", "Failed to place bid");
  }
};

/** Tell the person whose bid was passed by an automatic bid. */
const noticeOutbidByProxy = (recipient, lot, amount) => Notification.create({
  recipient, title: "You were outbid", type: "info",
  message: `An automatic bid is now higher than yours. New high: PKR ${Number(amount).toLocaleString()}.`,
  actionUrl: `/auctions/car-detail?id=${lot._id}`, actionText: "Auction vehicle", metadata: { emailPending: true },
}).catch((error) => Logger.error("Outbid notice failed", error));

export const setProxyBid = async (req, res) => {
  try {
    const { auctionCarId } = req.body;
    const maxAmount = parseMoney(req.body.maxAmount);
    if (!maxAmount) return res.status(400).json({ success: false, message: "Enter a valid maximum amount in PKR" });
    const userId = req.user._id;
    await syncVerifiedTokenCreditsToWallet(userId);
  
    const ac = await AuctionCar.findById(auctionCarId).populate("auction");
    if (!ac || ac.auction?.status !== "live" || !["approved", "live"].includes(ac.status) || new Date(ac.auction.endTime) <= new Date())
      return res
        .status(400)
        .json({ success: false, message: "Auction not live" });

    if (await isLotSeller(ac, userId)) {
      return res.status(403).json({ success: false, message: "You cannot bid on your own vehicle" });
    }

    const minimum = engineGetMinNextBid(ac, (await engineGetAuctionSettings()).minBidIncrement);
    if (maxAmount < minimum)
      return res.status(400).json({
        success: false,
        message: `Your maximum must be at least PKR ${minimum.toLocaleString()}`,
      });
    if (maxAmount > MAX_PROXY_BID)
      return res.status(400).json({
        success: false,
        message: `Proxy bid cannot exceed PKR ${MAX_PROXY_BID.toLocaleString()}`,
      });

    const hasVerifiedToken = await requireVerifiedBidToken(userId, ac);
    if (!hasVerifiedToken) {
      return res.status(403).json({
        success: false,
        message:
          "Your token payment is still pending admin verification. You can set proxy bids only after it is verified.",
      });
    }

    await joinAuction(ac, userId, req.body.acceptTerms);
    const proxy = await ProxyBid.findOneAndUpdate(
      { auctionCar: auctionCarId, bidder: userId },
      { maxAmount, isActive: true },
      { upsert: true, new: true },
    );

    // The automatic bid answers the current price now, not only after somebody else bids.
    const io = req.app.get("io");
    const placed = await engineApplyProxyBids(auctionCarId, ac.currentBid || 0, ac.currentBidder, ac.auction._id, { logWalletTxn, getIo: () => io });
    if (placed) {
      if (placed.outbid) await noticeOutbidByProxy(placed.outbid, ac, placed.bid.amount);
      await noticeReserveReached(auctionCarId, io);
    }

    res.json({ success: true, data: proxy, message: "Proxy bid set" });
  } catch (error) {
    sendAuctionError(res, error, "setProxyBid", "Failed to set proxy bid");
  }
};

/**
 * Buy now: immediately purchase the lot at buyNowPrice. Ends bidding for this auction car.
 */
export const buyNow = async (req, res) => {
  try {
    const { auctionCarId } = req.body;
    const userId = req.user._id;
    await syncVerifiedTokenCreditsToWallet(userId);
  
    const ac = await AuctionCar.findById(auctionCarId)
      .populate("auction")
      .populate("car", "title make model year");
    if (!ac)
      return res
        .status(404)
        .json({ success: false, message: "Auction car not found" });
    if (ac.auction.status !== "live")
      return res
        .status(400)
        .json({ success: false, message: "Auction is not live" });
    if (!["approved", "live"].includes(ac.status))
      return res.status(400).json({
        success: false,
        message: "This lot is not available for buy now",
      });
    const buyNowPrice = ac.buyNowPrice != null ? Number(ac.buyNowPrice) : null;
    if (buyNowPrice == null || buyNowPrice <= 0)
      return res.status(400).json({
        success: false,
        message: "Buy now is not available for this lot",
      });
    if (await isLotSeller(ac, userId)) {
      return res.status(403).json({ success: false, message: "You cannot buy your own vehicle" });
    }

    const hasVerifiedToken = await requireVerifiedBidToken(userId, ac);
    if (!hasVerifiedToken) {
      return res.status(403).json({
        success: false,
        message:
          "Your token payment is still pending admin verification. You can use buy now only after it is verified.",
      });
    }
    await joinAuction(ac, userId, req.body.acceptTerms);
    const wallet = await Wallet.findOne({ user: userId });
    const hasWallet = wallet && wallet.balance >= buyNowPrice;
    if (!hasWallet)
      return res.status(403).json({
        success: false,
        message:
          wallet && wallet.balance < buyNowPrice
            ? `Insufficient balance. Buy now price is PKR ${buyNowPrice.toLocaleString()} and your wallet has PKR ${wallet.balance.toLocaleString()}.`
            : "Add funds to your wallet before using buy now.",
      });

    const session = await mongoose.startSession();
    let bid;
    let escrow;
    let prevWin = null;
    let amountDue = 0;
    try {
      await session.withTransaction(async () => {
        const liveAuctionCar = await AuctionCar.findById(auctionCarId)
          .populate("auction")
          .populate("car", "title make model year")
          .session(session);
        if (!liveAuctionCar) {
          throw refuse("Auction car not found", 404);
        }
        if (liveAuctionCar.auction.status !== "live") {
          throw refuse("Auction is not live");
        }
        if (new Date(liveAuctionCar.auction.endTime) <= new Date()) {
          throw refuse("Auction has already ended");
        }
        if (!["approved", "live"].includes(liveAuctionCar.status)) {
          throw refuse("This lot is not available for buy now");
        }
        if (liveAuctionCar.status === "sold" || liveAuctionCar.winner) {
          throw refuse("This lot has already been sold");
        }

        const buyingWallet = await Wallet.findOneAndUpdate(
          {
            user: userId,
            balance: { $gte: buyNowPrice },
            $or: [{ isActive: { $exists: false } }, { isActive: { $ne: false } }],
          },
          {
            $inc: { balance: -buyNowPrice, totalBidHeld: buyNowPrice },
            $set: { lastTransactionAt: new Date() },
          },
          { new: true, session },
        );
        if (!buyingWallet) {
          throw refuse(
            `Insufficient balance. Buy now price is PKR ${buyNowPrice.toLocaleString()}.`,
          );
        }

        prevWin = await Bid.findOne({
          auctionCar: auctionCarId,
          isWinning: true,
        }).session(session);
        await releaseBidHold(prevWin, {
          logWalletTxn, session, description: "Refund – lot sold via buy now",
        });

        await Bid.updateMany(
          { auctionCar: auctionCarId, isWinning: true },
          { isWinning: false },
          { session },
        );

        const createdBids = await Bid.create(
          [
            {
              auction: liveAuctionCar.auction._id,
              auctionCar: auctionCarId,
              bidder: userId,
              bidderName: req.user.name || "Bidder",
              amount: buyNowPrice,
              bidType: "online",
              isWinning: true,
            },
          ],
          { session },
        );
        bid = createdBids[0];

        await logWalletTxn({
          user: userId,
          type: "bid_hold",
          amount: -buyNowPrice,
          reference: bid._id,
          referenceModel: "Bid",
          description: `Buy now – PKR ${buyNowPrice.toLocaleString()}`,
          session,
        });

        liveAuctionCar.status = "sold";
        liveAuctionCar.winner = userId;
        liveAuctionCar.finalPrice = buyNowPrice;
        liveAuctionCar.soldAt = new Date();
        liveAuctionCar.currentBid = buyNowPrice;
        liveAuctionCar.currentBidder = userId;
        await liveAuctionCar.save({ session });

        await ProxyBid.updateMany(
          { auctionCar: auctionCarId },
          { isActive: false },
          { session },
        );

        amountDue = 0;
        escrow = await createEscrowForWinner(
          auctionCarId,
          userId,
          buyNowPrice,
          buyNowPrice,
          amountDue,
          { session },
        );

        await recordBuyerFee(liveAuctionCar, escrow, session);
        await syncSaleInProgress([liveAuctionCar.car?._id || liveAuctionCar.car], session);
        await returnDeposits(liveAuctionCar._id, session);
        await Wallet.updateOne({ _id: buyingWallet._id }, { $inc: { totalBidHeld: -buyNowPrice } }, { session });
        await logWalletTxn({
          user: userId,
          type: "escrow_payment",
          amount: -buyNowPrice,
          reference: escrow._id,
          referenceModel: "Escrow",
          description: "Winning buy now moved to the sale payment",
          session,
        });

        await Auction.findByIdAndUpdate(
          liveAuctionCar.auction._id,
          { $inc: { totalSold: 1 } },
          { session },
        );

        ac.status = liveAuctionCar.status;
        ac.winner = liveAuctionCar.winner;
        ac.finalPrice = liveAuctionCar.finalPrice;
        ac.soldAt = liveAuctionCar.soldAt;
        ac.currentBid = liveAuctionCar.currentBid;
        ac.currentBidder = liveAuctionCar.currentBidder;
      });
    } finally {
      await session.endSession();
    }

    await Notification.create({
      title: "Auction Won (Buy Now)!",
      message: `You purchased this lot at PKR ${buyNowPrice.toLocaleString()}. ${amountDue > 0 ? `Remaining payment: PKR ${amountDue.toLocaleString()} due within 48 hours.` : ""}`,
      type: "success",
      recipient: userId,
      actionUrl: `/auctions/result?car_id=${ac._id}`,
    });

    const io = req.app.get("io");
    if (io) {
      io.to(`auction:${ac.auction._id}`).emit("auction:ended", {
        auctionCarId,
        auctionId: ac.auction._id,
      });
      io.to(`auction:${ac.auction._id}`).emit("new-bid", {
        auctionCarId,
        bid: publicLiveBid(bid),
        currentBid: buyNowPrice,
        bidCount: ac.bidCount,
      });
      io.to(`user:${userId}`).emit("auction:won", {
        auctionCarId,
        auctionId: ac.auction._id,
        finalPrice: buyNowPrice,
        actionUrl: `/auctions/result?car_id=${ac._id}`,
      });
      io.to(`user:${userId}`).emit("new-notification", {
        title: "Auction Won (Buy Now)!",
        message: "You purchased this lot. Check your results.",
        actionUrl: `/auctions/result?car_id=${ac._id}`,
      });
    }

    const user = await User.findById(userId).select("email").lean();
    if (user?.email) {
      const resultUrl = `${process.env.CLIENT_URL || "http://localhost:5173"}/auctions/result?car_id=${ac._id}`;
      auctionEmailService
        .sendAuctionWon(user.email, {
          carLabel: ac.car?.title || "Auction car",
          finalPrice: buyNowPrice,
          amountDue,
          resultUrl,
        })
        .catch(() => {});
    }

    res.json({
      success: true,
      data: { bid, escrow, auctionCar: ac },
      message: "Buy now successful. You have won this lot.",
    });
  } catch (error) {
    sendAuctionError(res, error, "buyNow", "Failed to process buy now");
  }
};

// Admin offline bid
export const placeOfflineBid = async (req, res) => {
  try {
    const { auctionCarId } = req.body;
    const bidderName = String(req.body.bidderName || "").trim().slice(0, 100) || "Floor Bid";
    const bidderPhone = String(req.body.bidderPhone || "").replace(/[\s()-]/g, "");
    if (bidderPhone && !/^\+?\d{9,15}$/.test(bidderPhone)) {
      return res.status(400).json({ success: false, message: "Enter a valid phone number for the yard bidder" });
    }
    const amount = parseMoney(req.body.amount);
    if (!amount) return res.status(400).json({ success: false, message: "Enter a valid bid amount in PKR" });
    const { minBidIncrement } = await engineGetAuctionSettings();
    const target = await AuctionCar.findById(auctionCarId);
    const terms = target && describeTerms(await lotTerms(target));
    const termsAccepted = Boolean(terms) && req.body.acceptTerms === terms.key;
    if (terms?.buyerFee && !termsAccepted) {
      throw Object.assign(refuse("Read these terms to the yard bidder and confirm that they accept them", 409), { code: "AUCTION_TERMS", terms });
    }

    const { bid, lot, outbid } = await runInTransaction(async (session) => {
      const lot = await AuctionCar.findById(auctionCarId).populate("auction").session(session);
      // Yard bids follow the same closing time, starting price and increment as online bids.
      const check = engineValidateBid(lot?.auction, lot, amount, minBidIncrement);
      if (!check.valid) throw refuse(check.message);
      const previous = await Bid.findOne({ auctionCar: lot._id, isWinning: true }).session(session);
      await releaseBidHold(previous, { logWalletTxn, session, description: "Outbid refund (floor bid)" });
      await Bid.updateMany({ auctionCar: lot._id, isWinning: true }, { isWinning: false }, { session });
      const [bid] = await Bid.create([{
        auction: lot.auction._id,
        auctionCar: lot._id,
        bidder: null,
        bidderName,
        ...(bidderPhone && { bidderPhone }),
        ...(termsAccepted && { floorTermsAccepted: true }),
        amount,
        bidType: "offline",
        isWinning: true,
        placedBy: req.user._id,
      }], { session });
      lot.currentBid = amount;
      lot.currentBidder = null;
      lot.bidCount += 1;
      lot.status = "live";
      await lot.save({ session });
      await Auction.updateOne({ _id: lot.auction._id }, { $inc: { totalBids: 1 } }, { session });
      return { bid, lot, outbid: previous?.bidder };
    });

    const io = req.app.get("io");
    if (io) {
      io.to(`auction:${lot.auction._id}`).emit("new-bid", {
        auctionCarId,
        bid: publicLiveBid(bid),
        currentBid: amount,
        bidCount: lot.bidCount,
      });
    }

    if (outbid) await Notification.create({
      recipient: outbid, title: "You were outbid", type: "info",
      message: `A bid in the auction yard is now higher than yours. New high: PKR ${amount.toLocaleString()}.`,
      actionUrl: `/auctions/car-detail?id=${lot._id}`, actionText: "Auction vehicle", metadata: { emailPending: true },
    }).catch((error) => Logger.error("Outbid notice failed", error));
    const proxied = await engineApplyProxyBids(auctionCarId, amount, null, lot.auction._id, { logWalletTxn, getIo: () => io });
    await noticeReserveReached(auctionCarId, io);

    res.json({ success: true, data: bid, message: proxied
      ? `Offline bid placed. An online automatic bid is now higher: PKR ${proxied.bid.amount.toLocaleString()}.` : "Offline bid placed" });
  } catch (error) {
    sendAuctionError(res, error, "placeOfflineBid", "Failed to place offline bid");
  }
};

export const getBidsForCar = async (req, res) => {
  try {
    const { auctionCarId } = req.params;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    const sort =
      req.query.sort === "oldest" ? { createdAt: 1 } : { amount: -1 };

    const [bids, total] = await Promise.all([
      Bid.find({ auctionCar: auctionCarId })
        .sort(sort)
        .skip((page - 1) * limit)
        .limit(limit)
        .populate("bidder", "name")
        .lean(),
      Bid.countDocuments({ auctionCar: auctionCarId }),
    ]);

    res.json({
      success: true,
      data: sanitizeBidsForPublic(bids),
      pagination: { page, limit, total },
    });
  } catch (error) {
    Logger.error("getBidsForCar error", error);
    res.status(500).json({ success: false, message: "Failed to fetch bids" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// AUTH  –  Token Payments
// ═══════════════════════════════════════════════════════════════════════════

export const submitTokenPayment = async (req, res) => {
  try {
    const eligibility = await loadAccountFeatureEligibility(req.user);
    if (eligibility && !eligibility.auctions) {
      return res.status(403).json({ success: false, message: eligibility.reasons.join(" ") });
    }
    const paymentMethod = String(req.body?.paymentMethod || "").trim().toLowerCase();
    const transactionId = String(req.body?.transactionId || "").trim();
    const receiptUrl = String(req.body?.receiptUrl || "").trim();
    const allowedMethods = (await openManualMethods()).map(({ id }) => id);

    if (!paymentMethod || !transactionId || !receiptUrl) {
      return res.status(400).json({
        success: false,
        message: "Payment method, transaction ID, and receipt proof are required",
      });
    }
    if (!allowedMethods.includes(paymentMethod)) {
      return res.status(400).json({
        success: false,
        message: "This payment method is not available right now",
      });
    }
    if (transactionId.length < 4 || transactionId.length > 64) {
      return res.status(400).json({
        success: false,
        message: "Transaction ID must be between 4 and 64 characters",
      });
    }
    
    // Validate receipt URL - support both data URLs and HTTP URLs
    const isDataUrl = receiptUrl.startsWith("data:");
    const isHttpUrl =
      receiptUrl.startsWith("http://") || receiptUrl.startsWith("https://");
    
    const receipt = isDataUrl && /^data:(?:image\/(?:jpe?g|png|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/.exec(receiptUrl);
    const looksValidReceipt = isDataUrl
      ? Boolean(receipt) && receiptUrl.length <= 11 * 1024 * 1024
      : isHttpUrl && receiptUrl.length <= 4096;

    if (!looksValidReceipt) {
      Logger.warn("Invalid receipt format", {
        isDataUrl,
        isHttpUrl,
        length: receiptUrl.length,
        userId: req.user._id,
      });
      return res.status(400).json({
        success: false,
        message: "Receipt proof looks invalid. Please upload a valid image or PDF.",
      });
    }
    
    // Check for duplicate pending/verified payments
    const existing = await TokenPayment.findOne({
      user: req.user._id,
      status: { $in: ["pending", "verified"] },
    });
    if (existing) {
      return res.status(400).json({
        success: false,
        message:
          existing.status === "verified"
            ? "You already have a verified token"
            : "Your previous payment is still pending verification",
      });
    }
    
    // The same transfer cannot pay for two tokens, whichever account sends it.
    const existingTx = await TokenPayment.exists({ user: req.user._id, transactionId }) ||
      await tokenTransactionInUse(transactionId);
    if (existingTx) {
      return res.status(400).json({
        success: false,
        message: "This transaction ID has already been submitted",
      });
    }

    const settings = await getAuctionSettings();
    const tokenAmount = Number(settings?.tokenDeposit || 10000);
    // The receipt is stored as a private file. The database keeps only its reference.
    const savedReceipt = receipt
      ? await uploadPrivateDocument(Buffer.from(receipt[1], "base64"), { folder: "auction_receipts" })
      : receiptUrl;

    const payment = await TokenPayment.create({
      user: req.user._id,
      amount: tokenAmount,
      paymentMethod,
      transactionId,
      receiptUrl: savedReceipt,
    });

    Logger.info("Token payment submitted", {
      paymentId: payment._id,
      userId: req.user._id,
      paymentMethod,
      receiptType: isDataUrl ? "base64" : "url",
      receiptLength: receiptUrl.length,
    });

    res.status(201).json({
      success: true,
      data: payment,
      message: "Payment submitted for verification",
    });
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
    Logger.error("submitTokenPayment error", error);
    
    // Handle request entity too large errors
    if (error.type === 'entity.too.large' || error.status === 413) {
      return res.status(413).json({
        success: false,
        message: "Receipt image is too large. Please use a smaller image or take a screenshot with lower resolution.",
      });
    }
    
    res
      .status(500)
      .json({ success: false, message: "Failed to submit payment. Please try again." });
  }
};

/** The same token, paid by card. The token is added only after Safepay confirms the payment. */
export const startTokenCheckout = async (req, res) => {
  try {
    const eligibility = await loadAccountFeatureEligibility(req.user);
    if (eligibility && !eligibility.auctions) throw refuse(eligibility.reasons.join(" "), 403);
    await reconcileAuctionFunds(req.user._id);
    const existing = await TokenPayment.findOne({ user: req.user._id, status: { $in: ["pending", "verified"] } }).lean();
    if (existing) throw refuse(existing.status === "verified" ? "You already have a verified token" : "Your previous payment is still pending verification");
    const amount = Number((await getAuctionSettings())?.tokenDeposit || 10000);
    const url = await startAuctionCheckout({ user: req.user._id, type: "auction_token_card", amount, returnPath: "/auctions/token-payment" });
    res.json({ success: true, data: { url } });
  } catch (error) {
    sendAuctionError(res, error, "startTokenCheckout", "Failed to start the payment");
  }
};

export const getMyTokenPayments = async (req, res) => {
  try {
    await reconcileAuctionFunds(req.user._id);
    const syncedWallet = await syncVerifiedTokenCreditsToWallet(req.user._id);
    const settings = await getAuctionSettings();
    const payments = await TokenPayment.find({ user: req.user._id }).select("-firstApproval -verifiedBy")
      .sort({ createdAt: -1 })
      .lean();
    const verified = payments.find((p) => p.status === "verified");
    const wallet =
      syncedWallet || (await Wallet.findOne({ user: req.user._id }).lean());
    res.json({
      success: true,
      data: {
        // A receipt saved inside an older record can be several MB, so it is not repeated in this list.
        payments: payments.map((payment) => payment.receiptUrl?.startsWith("data:") ? { ...payment, receiptUrl: "" } : payment),
        tokenBalance: Number(wallet?.balance || 0),
        hasVerifiedToken: !!verified,
        tokenDepositAmount: Number(settings?.tokenDeposit || 10000),
        paymentWindowHours: Number(settings?.paymentWindowHours || 48),
      },
    });
  } catch (error) {
    Logger.error("getMyTokenPayments error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to fetch payments" });
  }
};

export const getTokenPaymentMeta = async (req, res) => {
  try {
    const settings = await getAuctionSettings();
    const contactSetting = await Settings.findOne({ key: "officialContactPhone" }).select("value _localSeedSource _qaRunPrefix").lean();
    const { officialContactPhone } = publicContactSettings(contactSetting, { database: Settings.db.name, environment: process.env.NODE_ENV });
    res.json({
      success: true,
      data: {
        tokenDepositAmount: Number(settings?.tokenDeposit || 10000),
        paymentWindowHours: Number(settings?.paymentWindowHours || 48),
        methods: await openManualMethods(),
        paymentMethods: await getPaymentMethods({ auction: true }),
        supportPhone: officialContactPhone,
      },
    });
  } catch (error) {
    Logger.error("getTokenPaymentMeta error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to fetch token payment info" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// AUTH  –  Watchlist
// ═══════════════════════════════════════════════════════════════════════════

export const addToWatchlist = async (req, res) => {
  try {
    const { auctionCarId } = req.body;
    const item = await AuctionWatchlist.findOneAndUpdate(
      { user: req.user._id, auctionCar: auctionCarId },
      { user: req.user._id, auctionCar: auctionCarId },
      { upsert: true, new: true },
    );
    res.json({ success: true, data: item });
  } catch (error) {
    Logger.error("addToWatchlist error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to add to watchlist" });
  }
};

export const removeFromWatchlist = async (req, res) => {
  try {
    await AuctionWatchlist.findOneAndDelete({
      user: req.user._id,
      auctionCar: req.params.auctionCarId,
    });
    res.json({ success: true, message: "Removed from watchlist" });
  } catch (error) {
    Logger.error("removeFromWatchlist error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to remove from watchlist" });
  }
};

export const getMyWatchlist = async (req, res) => {
  try {
    const items = await AuctionWatchlist.find({ user: req.user._id })
      .populate({
        path: "auctionCar",
        populate: [
          {
            path: "car",
            select:
              "make model year mileage hoursUsed vehicleType condition images fuelType transmission",
          },
          { path: "auction", select: "title endTime status" },
        ],
      })
      .sort({ createdAt: -1 })
      .lean();

    res.json({ success: true, data: items.filter((i) => i.auctionCar) });
  } catch (error) {
    Logger.error("getMyWatchlist error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to fetch watchlist" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// AUTH  –  Buyer Transactions
// ═══════════════════════════════════════════════════════════════════════════

export const getMyWonAuctions = async (req, res) => {
  try {
    const won = await AuctionCar.find({ winner: req.user._id, status: "sold" })
      .populate("car", "make model year images")
      .populate("auction", "title")
      .sort({ soldAt: -1 })
      .lean();

    res.json({ success: true, data: won });
  } catch (error) {
    Logger.error("getMyWonAuctions error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to fetch won auctions" });
  }
};

export const getMyAuctionSubmissions = async (req, res) => {
  try {
    const lots = await AuctionCar.find({ submittedBy: req.user._id })
      .select("car auction status startingBid currentBid bidCount reservePrice buyNowPrice finalPrice soldAt closedAt createdAt winner floorWinner inspectionBooking inspectionReportPdfUrl")
      .populate("car", "make model year images status")
      .populate("auction", "title status startTime endTime")
      .populate("winner", "name")
      .sort({ createdAt: -1 })
      .lean();
    res.json({ success: true, data: await describeLots(lots) });
  } catch (error) {
    Logger.error("getMyAuctionSubmissions error", error);
    res.status(500).json({ success: false, message: "Failed to fetch your auction submissions" });
  }
};

export const getMyBids = async (req, res) => {
  try {
    const bids = await Bid.find({ bidder: req.user._id })
      .populate({
        path: "auctionCar",
        populate: [
          { path: "car", select: "make model year images mileage hoursUsed vehicleType" },
          { path: "auction", select: "title status" },
        ],
      })
      .sort({ createdAt: -1 })
      .lean();

    res.json({ success: true, data: bids });
  } catch (error) {
    Logger.error("getMyBids error", error);
    res.status(500).json({ success: false, message: "Failed to fetch bids" });
  }
};

export const getMyEscrows = async (req, res) => {
  try {
    const escrows = await Escrow.find({ buyer: req.user._id })
      .populate({
        path: "auctionCar",
        populate: { path: "car", select: "make model year images" },
      })
      .sort({ createdAt: -1 })
      .lean();

    const fees = await AuctionBuyerFee.find({ escrow: { $in: escrows.map((row) => row._id) } }).select("escrow amount status paidAt").lean();
    res.json({ success: true, data: escrows.map((row) => ({ ...row, buyerFee: fees.find((fee) => String(fee.escrow) === String(row._id)) || null })) });
  } catch (error) {
    Logger.error("getMyEscrows error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to fetch escrows" });
  }
};

/** GET /api/escrow/:id – winner or admin fetches single escrow */
export const getEscrowById = async (req, res) => {
  try {
    const escrow = await Escrow.findById(req.params.id)
      .populate({
        path: "auctionCar",
        populate: { path: "car", select: "make model year images title" },
      })
      .populate("buyer", "name email")
      .lean();

    if (!escrow)
      return res
        .status(404)
        .json({ success: false, message: "Sale payment not found" });

    const isBuyer = escrow.buyer?._id?.toString() === req.user._id.toString();
    const isAdmin = await userHasPermission(req.user, "viewFinancialReports") || await userHasPermission(req.user, "managePayments");
    if (!isBuyer && !isAdmin)
      return res.status(403).json({
        success: false,
        message: "Not authorized to view this sale payment",
      });

    res.json({ success: true, data: escrow });
  } catch (error) {
    Logger.error("getEscrowById error", error);
    res.status(500).json({ success: false, message: "Failed to fetch escrow" });
  }
};

/** POST /api/escrow/pay – winner pays remaining balance (from wallet) */
export const payEscrow = async (req, res) => {
  try {
    const { escrowId } = req.body;
    if (!escrowId)
      return res
        .status(400)
        .json({ success: false, message: "escrowId required" });

    const { escrow, paid, fee } = await runInTransaction(async (session) => {
      const current = await Escrow.findById(escrowId).session(session);
      if (!current) throw refuse("Sale payment not found", 404);
      if (String(current.buyer) !== String(req.user._id)) throw refuse("Not authorized to pay this sale", 403);
      if (current.status !== "pending") {
        throw refuse(current.status === "expired"
          ? "The payment time for this purchase has ended. Contact SELLO before paying."
          : `This sale payment is already ${SALE_PAYMENT_STATES[current.status] || current.status}. No payment is needed.`);
      }
      if (Number(current.amountDue) > 0 && new Date(current.paymentDeadline) <= new Date()) {
        throw refuse("The payment time for this purchase has ended. Contact SELLO before paying.");
      }
      const due = Math.max(0, Number(current.amountDue || 0));
      // The winner's own deposit returns first, so it can be used for this payment.
      await returnDeposits(current.auctionCar, session, { only: req.user._id });
      if (due > 0) {
        await changeWalletBalance(req.user._id, -due, {
          session, message: `Insufficient balance. You need PKR ${due.toLocaleString()}.`,
        });
        await logWalletTxn({
          user: req.user._id,
          type: "escrow_payment",
          amount: -due,
          reference: current._id,
          referenceModel: "Escrow",
          description: "Remaining sale amount paid",
          session,
        });
      }
      const fee = await collectBuyerFee(current._id, session);
      current.status = "in_escrow";
      current.paidAt = new Date();
      await current.save({ session });
      return { escrow: current, paid: due + fee, fee };
    });
    if (!paid) {
      return res.json({ success: true, data: escrow, message: "No balance due. The sale is marked as paid." });
    }

    await Notification.create({
      title: "Sale Payment Received",
      message: `Your payment of PKR ${paid.toLocaleString()} has been received${fee ? `, including the SELLO buyer fee of PKR ${fee.toLocaleString()}` : ""}. The seller will be notified when funds are released.`,
      type: "success",
      recipient: req.user._id,
      actionUrl: "/auctions/transactions",
    }).catch((error) => Logger.error("payEscrow notification error", error));

    res.json({
      success: true,
      data: escrow,
      message: "Payment received.",
    });
  } catch (error) {
    // Keep a record of a payment that could not be taken. The money itself was never moved.
    await Escrow.updateOne({ _id: String(req.body?.escrowId || ""), buyer: req.user._id, status: "pending", paymentDeadline: { $gt: new Date() } }, {
      $inc: { failedAttempts: 1 }, $set: { lastFailureAt: new Date(), lastFailureReason: error?.statusCode ? error.message : "Payment could not be completed" },
    }).catch(() => {});
    if (error.statusCode === 400) void recordRisk({ type: "failed_wallet_payment", severity: "low", userId: req.user._id, details: { reason: error.message } });
    sendAuctionError(res, error, "payEscrow", "Failed to process the sale payment");
  }
};

/** POST /api/escrow/:id/buyer-fee – the winning amount was already covered, so only the buyer fee is left. */
export const payBuyerFee = async (req, res) => {
  try {
    const paid = await runInTransaction(async (session) => {
      const escrow = await Escrow.findOne({ _id: req.params.id, buyer: req.user._id, status: { $in: ["in_escrow", "released", "disputed"] } }).session(session);
      if (!escrow) throw refuse("Pay the winning amount first. The buyer fee is paid with it.", 404);
      return collectBuyerFee(escrow._id, session);
    });
    if (!paid) throw refuse("This buyer fee is already settled", 409);
    res.json({ success: true, data: { paid }, message: `Buyer fee of PKR ${paid.toLocaleString()} paid` });
  } catch (error) {
    if (error.name === "CastError") error.statusCode = 404;
    sendAuctionError(res, error, "payBuyerFee", "Failed to pay the buyer fee");
  }
};

/** POST /api/escrow/:id/dispute – buyer flags an issue (pending or in_escrow) */
export const raiseEscrowDispute = async (req, res) => {
  try {
    const { id } = req.params;
    const reason = String(req.body?.reason || "").trim();
    if (reason.length < 10) {
      return res.status(400).json({
        success: false,
        message: "Please describe the issue (at least 10 characters).",
      });
    }

    const escrow = await Escrow.findById(id).populate("buyer", "name email");
    if (!escrow) {
      return res
        .status(404)
        .json({ success: false, message: "Sale payment not found" });
    }

    if (escrow.buyer._id.toString() !== req.user._id.toString()) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to dispute this sale payment",
      });
    }

    if (!["pending", "in_escrow"].includes(escrow.status)) {
      return res.status(400).json({
        success: false,
        message: `This sale payment cannot be disputed now (${SALE_PAYMENT_STATES[escrow.status] || escrow.status}).`,
      });
    }

    escrow.status = "disputed";
    escrow.disputeReason = reason.slice(0, 4000);
    escrow.disputedAt = new Date();
    await escrow.save();
    await openCase({ user: req.user._id, kind: "escrow", record: escrow._id, subject: "Auction payment dispute", description: reason });

    await Notification.create({
      title: "Sale payment dispute submitted",
      message:
        "We received your dispute. Our team will review and contact you shortly.",
      type: "warning",
      recipient: req.user._id,
      actionUrl: "/auctions/transactions",
    });

    res.json({
      success: true,
      data: escrow,
      message: "Dispute submitted successfully.",
    });
  } catch (error) {
    Logger.error("raiseEscrowDispute error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to submit dispute" });
  }
};

export const getMyAuctionResult = async (req, res) => {
  try {
    const { auctionCarId } = req.params;
    const auctionCar = await AuctionCar.findById(auctionCarId)
      .populate({
        path: "car",
        select:
          "title make model variant year condition mileage fuelType transmission images colorExterior registrationCity vehicleType bodyType hoursUsed equipmentType implements equipmentCapacity payloadTons seatingCapacity permitAvailable routePermitDetails cargoCapacityKg",
      })
      .populate("auction", "title startTime endTime status location")
      .populate("winner", "name")
      .lean();

    if (!auctionCar) {
      return res
        .status(404)
        .json({ success: false, message: "Auction result not found" });
    }

    if (auctionCar.status !== "sold") {
      return res.status(400).json({
        success: false,
        message: "Auction is not finalized for this car",
      });
    }

    const isOwner =
      auctionCar.winner &&
      auctionCar.winner._id?.toString() === req.user._id.toString();
    const isAdmin = await userHasPermission(req.user, "viewAuctions") || await userHasPermission(req.user, "manageAuctions");

    if (!isOwner && !isAdmin) {
      return res.status(403).json({
        success: false,
        message: "You can only view your own auction results",
      });
    }

    const escrowQuery = { auctionCar: auctionCar._id };
    if (!isAdmin) {
      escrowQuery.buyer = req.user._id;
    }
    const escrow = await Escrow.findOne(escrowQuery).lean();

    return res.json({
      success: true,
      data: {
        ...auctionCar,
        escrow: escrow || null,
      },
    });
  } catch (error) {
    Logger.error("getMyAuctionResult error", error);
    return res
      .status(500)
      .json({ success: false, message: "Failed to fetch auction result" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// AUTH  –  Submit Car to Auction
// ═══════════════════════════════════════════════════════════════════════════

export const getMyAuctionSubmissionByCar = async (req, res) => {
  try {
    const { car, auctionCar } = await getEditableAuctionSubmission(
      req.params.carId,
      req.user,
    );

    return res.json({
      success: true,
      data: {
        auctionCar,
        car,
      },
    });
  } catch (error) {
    Logger.error("getMyAuctionSubmissionByCar error", error);
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || "Failed to fetch auction submission",
    });
  }
};

export const submitCarToAuction = async (req, res) => {
  try {
    if (!await hasAuctionDealerSubmissionAccess(req.user)) {
      return res.status(403).json({
        success: false,
        message: "Only approved auction dealers can submit cars to auction",
      });
    }

    const {
      auctionId,
      carId,
      startingBid,
      reservePrice,
      buyNowPrice,
      inspectionBookingId,
      acceptSaleFee,
      description,
      make,
      model,
      year,
      condition,
      price,
      colorExterior,
      color,
      colorInterior,
      fuelType,
      engine_type,
      engineCapacity,
      transmission,
      mileage,
      features,
      regionalSpec,
      bodyType,
      country,
      state,
      city,
      registration_city,
      location,
      carDoors,
      contactNumber,
      geoLocation,
      horsepower,
      warranty,
      numberOfCylinders,
      ownerType,
      batteryRange,
      motorPower,
      vehicleType,
      vehicleTypeCategory,
      videoUrls,
    } = req.body;

    if (!auctionId) {
      return res.status(400).json({
        success: false,
        message: "Auction is required for submission",
      });
    }

    const auction = await Auction.findById(auctionId).select("status title endTime");
    if (!auction || !["draft", "scheduled", "live"].includes(auction.status) || (auction.status === "live" && auction.endTime <= new Date())) {
      return res.status(400).json({
        success: false,
        message:
          "Auction not accepting submissions. Please select a draft, scheduled, or live auction.",
      });
    }

    const startPrice = parseMoney(startingBid || price);
    const reserve = reservePrice ? parseMoney(reservePrice) : null;
    const buyNowAmount = buyNowPrice ? parseMoney(buyNowPrice) : null;
    if ((startingBid && !startPrice) || (reservePrice && !reserve) || (buyNowPrice && !buyNowAmount)) {
      return res.status(400).json({ success: false, message: "Prices must be whole amounts in PKR" });
    }

    if (!reserve && req.user.role !== "admin") {
      return res.status(400).json({ success: false, message: "Enter the minimum (reserve) price. The vehicle is never sold below it." });
    }

    if (reserve && startPrice && reserve < startPrice) {
      return res.status(400).json({ success: false, message: "The reserve price cannot be lower than the starting bid" });
    }

    const parsedGeoLocation = normalizeAuctionGeoLocation(geoLocation);
    const { inspectionReportFile, imageFiles, damageFiles, documentFiles } =
      getAuctionSubmissionFiles(req.files);

    // Every submission needs a report: one from the seller's SELLO inspections, or an uploaded file.
    const savedReport = inspectionBookingId ? await attachableReport(inspectionBookingId, req.user) : null;
    if (inspectionBookingId && !savedReport) {
      return res.status(400).json({ success: false, message: "This SELLO inspection report was not found in your account" });
    }
    if (!savedReport && !inspectionReportFile?.buffer) {
      return res.status(400).json({
        success: false,
        message: "Inspection report is required. Choose one of your SELLO reports or upload the vehicle inspection file.",
      });
    }
    const feeRule = await feeForAccount(req.user, "auction");
    if (feeRule && acceptSaleFee !== describeFee(feeRule)) {
      return res.status(409).json({ success: false, code: "SALE_FEE", saleFee: describeFee(feeRule),
        message: `If this vehicle sells in the auction, you will owe SELLO a fee of ${describeFee(feeRule)}. Please confirm this before you submit.` });
    }
    const saleFeeTerms = feeRule ? { accountType: feeRule.accountType, model: feeRule.model, percent: feeRule.percent, fixedPkr: feeRule.fixedPkr, acceptedAt: new Date() } : undefined;
    let inspectionReportPdfUrl = null;
    // Uploaded before a vehicle record is created, so a failed upload never leaves an extra listing behind.
    const uploadReport = async () => {
      if (!savedReport) inspectionReportPdfUrl = await uploadPrivateDocument(inspectionReportFile.buffer, { folder: "auction_inspection" });
    };
    const reportFailed = (err) => {
      Logger.error("Inspection report upload failed", err);
      return res.status(err?.statusCode || 503).json({ success: false, message: err?.statusCode ? err.message : "Failed to upload inspection report. Try again." });
    };

    // Handle two scenarios:
    // 1. Submit existing car to auction (carId provided)
    // 2. Create new car and submit to auction (no carId, full car data provided)

    let car;
    const duplicateWindowMinutes = Math.max(
      1,
      parseInt(process.env.CREATE_CAR_DEDUP_WINDOW_MINUTES, 10) || 15,
    );
    const duplicateSince = new Date(
      Date.now() - duplicateWindowMinutes * 60 * 1000,
    );

    if (carId) {
      // Scenario 1: Submit existing car
      car = await Car.findById(carId);
      if (!car)
        return res
          .status(404)
          .json({ success: false, message: "Car not found" });
      if (
        car.postedBy.toString() !== req.user._id.toString() &&
        req.user.role !== "admin"
      ) {
        return res.status(403).json({
          success: false,
          message: "You can only submit your own cars",
        });
      }
      if (car.isSold || ["sold", "deleted", "expired"].includes(car.status)) {
        return res.status(400).json({ success: false, message: "This vehicle is sold or no longer listed, so it cannot join an auction" });
      }
      if (await inAnotherOpenAuction(car._id, auctionId)) {
        return res.status(409).json({ success: false, message: "This vehicle is already in another open auction" });
      }
      if (savedReport && !sameVehicle(savedReport, car)) {
        return res.status(400).json({ success: false, message: "This inspection report is for a different vehicle" });
      }
      if (startPrice === null && !parseMoney(car.price)) return res.status(400).json({ success: false, message: "Enter a starting bid" });
    } else {
      // Scenario 2: Create new car for auction
      // Validate required fields for new car creation
      if (!make || !model || !year) {
        return res.status(400).json({
          success: false,
          message:
            "Make, model, and year are required when creating a new listing",
        });
      }
      if (savedReport && !sameVehicle(savedReport, { make, model, year })) {
        return res.status(400).json({ success: false, message: "This inspection report is for a different vehicle" });
      }

      // Handle image uploads — parallel + total size cap (same as listing uploads)
      const totalBytes = imageFiles.reduce(
        (sum, img) => sum + (img.buffer?.length || 0),
        0,
      );
      if (totalBytes > LISTING_MAX_TOTAL_BYTES) {
        return res.status(400).json({
          success: false,
          message: MSG_IMAGE_TOTAL_EXCEEDED,
        });
      }
      let imageUrls = [];
      if (imageFiles.length > 0) {
        try {
          imageUrls = await uploadListingImagesToCloudinary(imageFiles, {
            folder: "auction_cars",
          });
        } catch (error) {
          Logger.error("Image upload failed for auction car", error);
          const code = error?.http_code ?? error?.error?.http_code;
          const msg =
            code === 502 || code === 503
              ? "Image service was busy. Try again with fewer photos."
              : error?.name === "TimeoutError" || code === 499
                ? "Image upload timed out. Use fewer or smaller images."
                : error?.message || "Image upload failed.";
          return res.status(503).json({ success: false, message: msg });
        }
      }

      let parsedFeatures = [];
      try {
        parsedFeatures = parseArray(features);
      } catch {
        parsedFeatures = [];
      }

      const details = readCommercialFields(vehicleType || "Car", req.body);
      if (details.problem) return res.status(400).json({ success: false, message: details.problem });
      const normalizedAuctionTitle = generateCarTitle({ make, model, year, city });
      const normalizedYear = Number(year);
      const normalizedMileage = Number(mileage || 0);
      const normalizedStartingBid = Number(startingBid || price || 0);

      const recentDuplicateCar = await Car.findOne({
        postedBy: req.user._id,
        listingType: "auction",
        title: normalizedAuctionTitle,
        make,
        model,
        year: normalizedYear,
        mileage: normalizedMileage,
        price: normalizedStartingBid,
        createdAt: { $gte: duplicateSince },
        status: { $ne: "deleted" },
      })
        .sort({ createdAt: -1 })
        .select("_id")
        .lean();

      if (recentDuplicateCar?._id) {
        const existingAuctionCar = await AuctionCar.findOne({
          auction: auctionId,
          car: recentDuplicateCar._id,
        }).sort({ createdAt: -1 });

        if (existingAuctionCar) {
          Logger.warn("submitCarToAuction deduplicated recent request", {
            userId: req.user._id,
            auctionId,
            auctionCarId: existingAuctionCar._id,
            carId: recentDuplicateCar._id,
            windowMinutes: duplicateWindowMinutes,
          });
          return res.status(200).json({
            success: true,
            data: existingAuctionCar,
            deduplicated: true,
            message: "This vehicle was already submitted to the selected auction.",
          });
        }
      }

      try { await uploadReport(); } catch (err) { return reportFailed(err); }

      // Create new car (listingType auction for hybrid model)
      car = await Car.create({
        title: generateCarTitle({ make, model, year, city }),
        description:
          description ||
          `Vehicle submitted for auction: ${make} ${model} ${year}`,
        vehicleType: vehicleType || "Car",
        make,
        model,
        year,
        condition: normalizeAuctionCondition(condition),
        price: startingBid || price || 0,
        colorExterior: colorExterior || color || "Not specified",
        colorInterior: colorInterior || "Not specified",
        fuelType: normalizeAuctionFuelType(fuelType || engine_type),
        engineCapacity,
        transmission: normalizeAuctionTransmission(transmission),
        mileage: mileage || 0,
        ...details.values,
        features: parsedFeatures,
        regionalSpec,
        bodyType,
        country: country || "Pakistan",
        state: state || "",
        city: city || registration_city || "Not specified",
        location: location || city || registration_city || "Not specified",
        carDoors,
        contactNumber,
        ...(parsedGeoLocation && { geoLocation: parsedGeoLocation }),
        horsepower,
        warranty,
        numberOfCylinders,
        ownerType,
        batteryRange,
        motorPower,
        images: imageUrls || [],
        postedBy: req.user._id,
        status: "active", // Changed from "pending" to "active" as that's the valid enum
        listingType: "auction",
        isApproved: true,
      });
    }

    const existing = await AuctionCar.findOne({
      auction: auctionId,
      car: car._id,
    });
    if (existing) {
      if (
        existing.status === "pending" &&
        existing.submittedBy?.toString() === req.user._id.toString()
      ) {
        const promotedStatus = auction.status === "live" ? "live" : "approved";
        existing.status = promotedStatus;
        await existing.save();
        return res.status(200).json({
          success: true,
          data: existing,
          message: "Existing pending submission is now active in auction",
        });
      }
      return res.status(400).json({
        success: false,
        message: "Car already submitted to this auction",
      });
    }

    const finalStart = startPrice || Number(car.price);
    if (reserve && reserve < finalStart) {
      return res.status(400).json({ success: false, message: "The reserve price cannot be lower than the starting bid" });
    }
    let damageImageUrls = [];
    let documentUrls = [];
    if (!inspectionReportPdfUrl) {
      try { await uploadReport(); } catch (err) { return reportFailed(err); }
    }
    if (damageFiles.length > 0) {
      try {
        damageImageUrls = await uploadListingImagesToCloudinary(damageFiles, {
          folder: "auction_damage",
        });
      } catch (err) {
        Logger.error("Damage image upload failed", err);
        return res.status(503).json({
          success: false,
          message: "Failed to upload damage images. Try fewer/smaller files.",
        });
      }
    }
    if (documentFiles.length > 0) {
      try {
        documentUrls = await Promise.all(
          documentFiles.map((f) =>
            uploadPrivateDocument(f.buffer, { folder: "auction_documents" }),
          ),
        );
      } catch (err) {
        Logger.error("Auction document upload failed", err);
        return res.status(503).json({
          success: false,
          message: "Failed to upload one or more documents. Please retry.",
        });
      }
    }
    const parsedVideoUrls = parseArray(videoUrls);

    const auctionCarStatus = auction.status === "live" ? "live" : "approved";

    let ac;
    try {
      ac = await AuctionCar.create({
        auction: auctionId,
        car: car._id,
        startingBid: finalStart,
        reservePrice: reserve,
        buyNowPrice: buyNowAmount,
        submittedBy: req.user._id,
        status: auctionCarStatus,
        inspectionBooking: savedReport?._id || null,
        saleFeeTerms,
        inspectionReportPdfUrl,
        damageImageUrls,
        documentUrls,
        videoUrls: parsedVideoUrls.filter(Boolean),
      });
    } catch (createError) {
      if (createError?.code === 11000) {
        const existingAuctionCar = await AuctionCar.findOne({
          auction: auctionId,
          car: car._id,
        });
        if (existingAuctionCar) {
          Logger.warn("submitCarToAuction resolved duplicate key", {
            userId: req.user._id,
            auctionId,
            auctionCarId: existingAuctionCar._id,
            carId: car._id,
          });
          return res.status(200).json({
            success: true,
            data: existingAuctionCar,
            deduplicated: true,
            message: "This vehicle was already submitted to the selected auction.",
          });
        }
      }
      throw createError;
    }

    await Auction.findByIdAndUpdate(auctionId, { $inc: { totalCars: 1 } });

    res.status(201).json({
      success: true,
      data: ac,
      message: carId
        ? "Car submitted to auction"
        : "Car created and submitted to auction",
    });
  } catch (error) {
    Logger.error("submitCarToAuction error", {
      message: error.message,
      stack: error.stack,
      name: error.name,
      user: req.user?._id,
      files: req.files ? Object.keys(req.files) : [],
    });
    res.status(500).json({
      success: false,
      message: error.message || "Failed to submit car",
    });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// ADMIN  –  Auction CRUD
// ═══════════════════════════════════════════════════════════════════════════

export const updateMyAuctionSubmissionByCar = async (req, res) => {
  try {
    if (!await hasAuctionDealerSubmissionAccess(req.user)) {
      return res.status(403).json({
        success: false,
        message: "Only approved auction dealers can update auction submissions",
      });
    }

    const { car, auctionCar } = await getEditableAuctionSubmission(
      req.params.carId,
      req.user,
    );

    if (["live", "sold", "unsold", "withdrawn"].includes(auctionCar.status)) {
      return res.status(400).json({
        success: false,
        message:
          "This auction listing can no longer be edited because it is already live or closed.",
      });
    }
    const details = readCommercialFields(car.vehicleType || "Car", req.body);
    if (details.problem) return res.status(400).json({ success: false, message: details.problem });

    if (Array.isArray(req.body.contactNumber)) {
      req.body.contactNumber =
        req.body.contactNumber[req.body.contactNumber.length - 1];
    }
    if (Array.isArray(req.body.whatsappNumber)) {
      req.body.whatsappNumber =
        req.body.whatsappNumber[req.body.whatsappNumber.length - 1];
    }

    const {
      title,
      description,
      make,
      model,
      year,
      condition,
      colorExterior,
      colorInterior,
      fuelType,
      engineCapacity,
      transmission,
      mileage,
      features,
      regionalSpec,
      bodyType,
      city,
      location,
      contactNumber,
      whatsappNumber,
      geoLocation,
      warranty,
      ownerType,
      startingBid,
      reservePrice,
      buyNowPrice,
      videoUrls,
    } = req.body;

    const { inspectionReportFile, imageFiles, damageFiles, documentFiles } =
      getAuctionSubmissionFiles(req.files);

    const totalBytes = imageFiles.reduce(
      (sum, img) => sum + (img.buffer?.length || 0),
      0,
    );
    if (totalBytes > LISTING_MAX_TOTAL_BYTES) {
      return res.status(400).json({
        success: false,
        message: MSG_IMAGE_TOTAL_EXCEEDED,
      });
    }

    const existingImages = parseStringArrayField(
      req.body["existingImages[]"] ?? req.body.existingImages,
    );
    if (imageFiles.length && existingImages.length + imageFiles.length > LISTING_MAX_IMAGES) {
      return res.status(400).json({ success: false, message: MSG_IMAGE_TOO_MANY });
    }

    let newImageUrls = [];
    if (imageFiles.length > 0) {
      try {
        newImageUrls = await uploadListingImagesToCloudinary(imageFiles, {
          folder: "auction_cars",
        });
      } catch (error) {
        Logger.error("Auction edit image upload failed", error);
        return res.status(503).json({
          success: false,
          message: "Failed to upload updated photos. Try fewer or smaller files.",
        });
      }
    }

    const newImagesFirst = req.body.newImagesFirst === "true";
    const images = (
      newImagesFirst
        ? [...newImageUrls, ...existingImages]
        : [...existingImages, ...newImageUrls]
    ).filter(Boolean);

    const editedStart = startingBid !== undefined && startingBid !== "" ? parseMoney(startingBid) : auctionCar.startingBid;
    const editedReserve = reservePrice === undefined ? auctionCar.reservePrice : reservePrice === "" ? null : parseMoney(reservePrice);
    if (!editedStart || (reservePrice && !editedReserve)) return res.status(400).json({ success: false, message: "Prices must be whole amounts in PKR" });
    if (reservePrice === "" && auctionCar.reservePrice && req.user.role !== "admin") {
      return res.status(400).json({ success: false, message: "Enter the minimum (reserve) price. The vehicle is never sold below it." });
    }
    if (editedReserve && editedReserve < editedStart) {
      return res.status(400).json({ success: false, message: "The reserve price cannot be lower than the starting bid" });
    }
    let inspectionReportPdfUrl = auctionCar.inspectionReportPdfUrl || null;
    let inspectionBooking = auctionCar.inspectionBooking || null;
    if (req.body.inspectionBookingId) {
      const savedReport = await attachableReport(req.body.inspectionBookingId, req.user);
      if (!savedReport || !sameVehicle(savedReport, { _id: car._id, make: make || car.make, model: model || car.model, year: year || car.year })) {
        return res.status(400).json({ success: false, message: "Choose a SELLO inspection report from your account for this vehicle" });
      }
      inspectionBooking = savedReport._id;
      inspectionReportPdfUrl = null;
    } else if (inspectionReportFile?.buffer) {
      try {
        inspectionReportPdfUrl = await uploadPrivateDocument(inspectionReportFile.buffer, { folder: "auction_inspection" });
        inspectionBooking = null;
      } catch (error) {
        Logger.error("Auction edit inspection report upload failed", error);
        return res.status(error?.statusCode || 503).json({
          success: false,
          message: error?.statusCode ? error.message : "Failed to upload updated inspection report. Try again.",
        });
      }
    }

    let damageImageUrls = parseStringArrayField(
      req.body["existingDamageImageUrls[]"] ?? req.body.existingDamageImageUrls,
    );
    if (damageFiles.length > 0) {
      try {
        const uploadedDamageUrls = await uploadListingImagesToCloudinary(
          damageFiles,
          {
            folder: "auction_damage",
          },
        );
        damageImageUrls = [...damageImageUrls, ...uploadedDamageUrls];
      } catch (error) {
        Logger.error("Auction edit damage image upload failed", error);
        return res.status(503).json({
          success: false,
          message: "Failed to upload updated damage images. Try again.",
        });
      }
    }

    // The browser may keep or remove saved papers, but it cannot add a link of its own.
    let documentUrls = keepSavedDocuments(
      parseStringArrayField(req.body["existingDocumentUrls[]"] ?? req.body.existingDocumentUrls),
      auctionCar.documentUrls,
    );
    if (documentFiles.length > 0) {
      try {
        const uploadedDocuments = await Promise.all(
          documentFiles.map((file) =>
            uploadPrivateDocument(file.buffer, { folder: "auction_documents" }),
          ),
        );
        documentUrls = [...documentUrls, ...uploadedDocuments];
      } catch (error) {
        Logger.error("Auction edit document upload failed", error);
        return res.status(503).json({
          success: false,
          message: "Failed to upload updated documents. Please retry.",
        });
      }
    }

    let parsedFeatures = car.features || [];
    if (features !== undefined) {
      try {
        parsedFeatures = parseArray(features);
      } catch {
        parsedFeatures = [];
      }
    }

    const normalizedGeoLocation = normalizeAuctionGeoLocation(geoLocation);

    car.title = generateCarTitle({ make: make || car.make, model: model || car.model, year: year || car.year, city: city || car.city });
    car.description = description ?? car.description;
    car.make = make || car.make;
    car.model = model || car.model;
    car.year = year ? Number(year) : car.year;
    car.condition = condition
      ? normalizeAuctionCondition(condition)
      : car.condition;
    car.price =
      startingBid !== undefined && startingBid !== ""
        ? Number(startingBid)
        : car.price;
    car.colorExterior = colorExterior ?? car.colorExterior;
    car.colorInterior = colorInterior ?? car.colorInterior;
    car.fuelType = fuelType ? normalizeAuctionFuelType(fuelType) : car.fuelType;
    car.transmission = transmission
      ? normalizeAuctionTransmission(transmission)
      : car.transmission;
    car.set(details.values);
    car.mileage =
      mileage !== undefined && mileage !== "" ? Number(mileage) : car.mileage;
    car.bodyType = bodyType ?? car.bodyType;
    car.city = city || car.city;
    car.location = location ?? car.location;
    if (contactNumber !== undefined && contactNumber !== null) {
      const normalizedContact = String(contactNumber)
        .replace(/[\s-]/g, "")
        .trim();
      if (normalizedContact) car.contactNumber = normalizedContact;
    }
    if (whatsappNumber !== undefined) {
      const w = String(whatsappNumber).replace(/[\s-]/g, "").trim();
      car.whatsappNumber = w || "";
    }
    if (normalizedGeoLocation) car.geoLocation = normalizedGeoLocation;
    car.warranty = warranty || car.warranty;
    car.ownerType = ownerType || car.ownerType;
    car.images = images.length > 0 ? images : car.images;
    car.features = parsedFeatures;
    if (regionalSpec !== undefined) {
      car.regionalSpec = regionalSpec || null;
    }
    if (engineCapacity !== undefined) {
      car.engineCapacity =
        engineCapacity === "" ? undefined : Number(engineCapacity);
    }
    await car.save();

    if (startingBid !== undefined && startingBid !== "") {
      auctionCar.startingBid = editedStart;
    }
    if (reservePrice !== undefined) {
      auctionCar.reservePrice = editedReserve;
    }
    if (buyNowPrice !== undefined) {
      auctionCar.buyNowPrice =
        buyNowPrice === "" ? null : Number(buyNowPrice);
    }
    auctionCar.inspectionReportPdfUrl = inspectionReportPdfUrl;
    auctionCar.inspectionBooking = inspectionBooking;
    auctionCar.damageImageUrls = damageImageUrls;
    auctionCar.documentUrls = documentUrls;
    if (videoUrls !== undefined) {
      auctionCar.videoUrls = parseArray(videoUrls).filter(Boolean);
    }
    await auctionCar.save();

    const refreshed = await AuctionCar.findById(auctionCar._id)
      .populate("auction", "title status startTime endTime")
      .populate("car");

    return res.json({
      success: true,
      data: {
        auctionCar: refreshed,
        car: refreshed?.car,
      },
      message: "Auction listing updated successfully",
    });
  } catch (error) {
    Logger.error("updateMyAuctionSubmissionByCar error", error);
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || "Failed to update auction submission",
    });
  }
};

/** Whole days, or null when nothing was entered. */
const parseAuctionDays = (value) => {
  if (value === undefined || value === null || value === "") return null;
  const days = Number(value);
  if (!Number.isInteger(days) || days < 1 || days > AUCTION_CONFIG.MAX_AUCTION_DAYS) {
    throw refuse(`The auction duration must be a whole number of days from 1 to ${AUCTION_CONFIG.MAX_AUCTION_DAYS}`);
  }
  return days;
};

export const createAuction = async (req, res) => {
  try {
    const { title, description, startTime, endTime, location } = req.body;
    if (!title || !startTime)
      return res.status(400).json({ success: false, message: "Title and start time are required" });
    // Days first: the ones typed for this auction, then the saved setting. A typed end time is used only without days.
    const { auctionDurationDays } = await getAuctionSettings();
    const typed = req.body.durationDays;
    const durationDays = parseAuctionDays(typed !== undefined && typed !== null && typed !== "" ? typed : endTime ? null : auctionDurationDays);
    if (!durationDays && !endTime) throw refuse("Enter how many days the auction stays open, or an end time");
    const start = new Date(startTime);
    const end = durationDays ? new Date(+start + durationDays * 86400000) : new Date(endTime);
    if (!(end > start)) throw refuse("The end time must be after the start time");

    const auction = await Auction.create({
      title,
      description,
      startTime: start,
      endTime: end,
      // A scheduled auction opens by itself at its start time. Anything else stays a draft until Go Live.
      status: req.body.status === "scheduled" ? "scheduled" : "draft",
      ...(durationDays && { durationDays }),
      location: location || undefined,
      createdBy: req.user._id,
    });

    res.status(201).json({ success: true, data: auction });
  } catch (error) {
    if (error.name === "ValidationError") error.statusCode = 400;
    sendAuctionError(res, error, "createAuction", "Failed to create auction");
  }
};

export const updateAuction = async (req, res) => {
  try {
    const auction = await Auction.findById(req.params.id);
    if (!auction)
      return res
        .status(404)
        .json({ success: false, message: "Auction not found" });
    // Going live, ending and cancelling have their own actions, because they also move money.
    for (const field of ["title", "description", "startTime", "endTime", "location", "isActive"]) {
      if (req.body[field] !== undefined) auction[field] = req.body[field];
    }
    const { status } = req.body;
    if (status !== undefined && status !== auction.status) {
      if (!["draft", "scheduled"].includes(auction.status) || !["draft", "scheduled"].includes(status)) {
        throw refuse("Use Go Live, End or Cancel to change this auction's status");
      }
      auction.status = status;
    }
    if (req.body.durationDays !== undefined) {
      if (!["draft", "scheduled"].includes(auction.status)) throw refuse("The duration can be changed only before the auction goes live");
      auction.durationDays = parseAuctionDays(req.body.durationDays) || undefined;
    }
    // Before it opens, the shown end time follows the days. After it opens, the running clock is not reset.
    if (auction.durationDays && ["draft", "scheduled"].includes(auction.status)) {
      auction.endTime = new Date(+new Date(auction.startTime) + auction.durationDays * 86400000);
    }
    if (!(new Date(auction.endTime) > new Date(auction.startTime))) {
      throw refuse("The end time must be after the start time");
    }
    await auction.save();
    res.json({ success: true, data: auction });
  } catch (error) {
    if (error.name === "ValidationError") error.statusCode = 400;
    sendAuctionError(res, error, "updateAuction", "Failed to update auction");
  }
};

export const goLive = async (req, res) => {
  try {
    const found = await Auction.findById(req.params.id);
    if (!found)
      return res
        .status(404)
        .json({ success: false, message: "Auction not found" });
    if (!["draft", "scheduled"].includes(found.status)) {
      return res.status(400).json({
        success: false,
        message: `Cannot go live from ${found.status} status`,
      });
    }
    if (!found.durationDays && new Date(found.endTime) <= new Date()) {
      return res.status(400).json({ success: false, message: "The end time has already passed. Set a duration or a later end time first." });
    }

    const auction = await activateAuction(found._id, { restartClock: true });
    if (!auction) return res.status(409).json({ success: false, message: "This auction was just updated. Refresh and try again." });

    const io = req.app.get("io");
    if (io)
      io.emit("auction-status-change", {
        auctionId: auction._id,
        status: "live",
      });

    res.json({ success: true, data: auction, message: "Auction is now live" });
  } catch (error) {
    Logger.error("goLive error", error);
    res.status(500).json({ success: false, message: "Failed to go live" });
  }
};

export const endAuction = async (req, res) => {
  try {
    const auction = await Auction.findById(req.params.id);
    if (!auction || auction.status !== "live")
      return res
        .status(400)
        .json({ success: false, message: "Auction is not live" });

    // Close bidding first; the auction is completed only when every vehicle has settled.
    if (new Date(auction.endTime) > new Date()) {
      auction.endTime = new Date();
      await auction.save();
    }

    const { completed, sold: totalSold, failed, settlement } = await completeAuction(auction, {
      logWalletTxn,
      io: req.app.get("io"),
      paymentHours: 48, // an auction ended by an Admin has always given the winner 48 hours
      onSold: (lot) => {
        const io = req.app.get("io");
        if (!io || !lot.winner) return;
        const actionUrl = `/auctions/result?car_id=${lot._id}`;
        io.to(`user:${lot.winner}`).emit("auction:won", {
          auctionCarId: lot._id,
          auctionId: auction._id,
          finalPrice: lot.finalPrice,
          actionUrl,
        });
      },
    });
    if (!completed) {
      return res.status(503).json({
        success: false,
        message: `Bidding is closed, but ${failed} vehicle(s) could not be settled. No money was lost. Please press End again.`,
      });
    }
    auction.status = "completed";
    auction.totalSold = totalSold;

    const io = req.app.get("io");
    if (io) {
      io.emit("auction-status-change", {
        auctionId: auction._id,
        status: "completed",
      });
      io.emit("auction:ended", {
        auctionId: auction._id,
        totalSold,
        status: "completed",
      });
    }

    res.json({
      success: true,
      data: auction,
      message: `Auction ended. ${totalSold} cars sold. ${settlement.settled} losing bidder settlements processed.`,
    });
  } catch (error) {
    Logger.error("endAuction error", error);
    res.status(500).json({ success: false, message: "Failed to end auction" });
  }
};

export const cancelAuction = async (req, res) => {
  try {
    const auction = await Auction.findById(req.params.id);
    if (!auction)
      return res
        .status(404)
        .json({ success: false, message: "Auction not found" });

    if (["completed", "cancelled"].includes(auction.status)) {
      return res.status(400).json({ success: false, message: `This auction is already ${auction.status}` });
    }

    auction.status = "cancelled";
    await auction.save();

    // Each vehicle is withdrawn and its held money returned together.
    const open = ["pending", "approved", "live"];
    const openLots = await AuctionCar.find({ auction: auction._id, status: { $in: open } }).distinct("_id");
    for (const lotId of openLots) {
      await closeLotWithoutSale(lotId, "withdrawn", { from: open, description: "Bid refund – auction cancelled" });
    }

    const io = req.app.get("io");
    if (io)
      io.emit("auction-status-change", {
        auctionId: auction._id,
        status: "cancelled",
      });

    res.json({ success: true, data: auction, message: "Auction cancelled" });
  } catch (error) {
    Logger.error("cancelAuction error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to cancel auction" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// ADMIN  –  Auction Car Management
// ═══════════════════════════════════════════════════════════════════════════

export const approveAuctionCar = async (req, res) => {
  try {
    const current = await AuctionCar.findById(req.params.id).populate("auction", "status");
    if (!current)
      return res
        .status(404)
        .json({ success: false, message: "Auction car not found" });
    if (!["pending", "rejected", "approved"].includes(current.status)) throw refuse(`This car is already ${current.status}`);
    const ac = await AuctionCar.findOneAndUpdate(
      { _id: current._id, status: current.status },
      { status: current.auction?.status === "live" ? "live" : "approved" },
      { new: true },
    ).populate("car", "make model year");
    if (!ac) throw refuse("This car was just updated. Refresh and try again.", 409);
    res.json({ success: true, data: ac, message: "Car approved" });
  } catch (error) {
    sendAuctionError(res, error, "approveAuctionCar", "Failed to approve car");
  }
};

export const rejectAuctionCar = async (req, res) => {
  try {
    const ac = await closeLotWithoutSale(req.params.id, "rejected", {
      from: ["pending", "approved", "live", "rejected"], description: "Bid refund – car removed from auction",
    });
    if (!ac)
      return res
        .status(404)
        .json({ success: false, message: "This car is not open in an auction" });
    res.json({ success: true, data: ac, message: "Car rejected" });
  } catch (error) {
    sendAuctionError(res, error, "rejectAuctionCar", "Failed to reject car");
  }
};

export const updateInspection = async (req, res) => {
  try {
    const ac = await AuctionCar.findByIdAndUpdate(
      req.params.id,
      { inspectionReport: req.body },
      { new: true },
    );
    if (!ac)
      return res
        .status(404)
        .json({ success: false, message: "Auction car not found" });
    res.json({ success: true, data: ac, message: "Inspection updated" });
  } catch (error) {
    Logger.error("updateInspection error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to update inspection" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// ADMIN  –  Token Payment Management
// ═══════════════════════════════════════════════════════════════════════════

export const getAllTokenPayments = async (req, res) => {
  try {
    const { status } = req.query;
    const filter = {};
    if (status && status !== "all") filter.status = status;

    const paging = listPage(req.query);
    const [payments, total] = await Promise.all([
      TokenPayment.find(filter)
        .populate("user", "name email phone")
        .populate("verifiedBy", "name")
        .sort({ createdAt: -1 })
        .skip(paging.skip)
        .limit(paging.limit)
        .lean(),
      TokenPayment.countDocuments(filter),
    ]);
    // Older receipts were saved inside the record. The list stays small: Admin opens those one at a time.
    const rows = payments.map((payment) => payment.receiptUrl?.startsWith("data:")
      ? { ...payment, receiptUrl: "", receiptStored: true } : payment);

    res.json({ success: true, data: rows, pagination: pageInfo(paging, total) });
  } catch (error) {
    Logger.error("getAllTokenPayments error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to fetch payments" });
  }
};

/** One stored receipt, for records saved before receipts became private files. */
export const getTokenPaymentReceipt = async (req, res) => {
  try {
    const payment = await TokenPayment.findById(req.params.id).select("receiptUrl").lean();
    if (!payment?.receiptUrl) return res.status(404).json({ success: false, message: "Receipt not found" });
    res.set("Cache-Control", "no-store");
    res.json({ success: true, data: { receiptUrl: payment.receiptUrl } });
  } catch (error) {
    sendAuctionError(res, error, "getTokenPaymentReceipt", "Failed to open the receipt");
  }
};

export const verifyTokenPayment = async (req, res) => {
  try {
    const { action, rejectionReason } = req.body;
    const payment = await TokenPayment.findById(req.params.id);
    if (!payment)
      return res
        .status(404)
        .json({ success: false, message: "Payment not found" });

    refuseOwnMoney(req.user, payment.user);

    if (!["verify", "reject"].includes(action)) {
      return res.status(400).json({
        success: false,
        message: "Invalid action. Use 'verify' or 'reject'.",
      });
    }
    if (payment.status !== "pending") {
      return res.status(400).json({
        success: false,
        message: `Only pending payments can be reviewed. Current status: ${payment.status}`,
      });
    }

    if (action === "verify" && await tokenTransactionInUse(payment.transactionId, payment._id)) {
      throw refuse("This transaction ID is already used by another payment. Check the receipts before verifying.");
    }
    if (action === "verify") {
      const firstApproval = await firstConfirmation(req.user, payment);
      if (firstApproval) {
        const saved = await TokenPayment.findOneAndUpdate({ _id: payment._id, status: "pending", "firstApproval.by": payment.firstApproval?.by || null }, { $set: { firstApproval } }, { new: true }).lean();
        if (!saved) throw refuse("Another staff member just reviewed this payment. Refresh and look again.", 409);
        await createAuditLog(req.user, "financial_access", { operation: "token_payment_first_confirmation", payment: String(payment._id), amount: payment.amount }, payment.user, req);
        return res.status(202).json({ success: true, data: saved, pendingApproval: true, message: "Confirmed by you. No money has moved yet: a second staff member must confirm it." });
      }
    }
    // Claim the review first, so two admins cannot process the same payment.
    const claimed = await TokenPayment.updateOne(
      { _id: payment._id, status: "pending" }, { $set: { verifiedBy: req.user._id, status: action === "verify" ? "verified" : "rejected" } },
    );
    if (!claimed.modifiedCount) throw refuse("This payment was just reviewed by another admin", 409);

    if (action === "verify") {
      Logger.info("Admin verifying token payment", {
        paymentId: payment._id,
        userId: String(payment.user),
        amount: Number(payment.amount || 0),
        adminId: String(req.user._id),
      });
      payment.status = "verified";
      payment.verifiedBy = req.user._id;
      payment.verifiedAt = new Date();
    } else if (action === "reject") {
      payment.status = "rejected";
      payment.verifiedBy = req.user._id;
      payment.verifiedAt = new Date();
      payment.rejectionReason = rejectionReason || "";
    }
    await payment.save();
    await createAuditLog(req.user, "financial_access", { operation: `token_payment_${payment.status}`, payment: String(payment._id), amount: payment.amount, firstApproval: payment.firstApproval?.name || null }, payment.user, req);
    let walletAfterCredit = null;
    if (action === "verify") {
      walletAfterCredit = await syncVerifiedTokenCreditsToWallet(payment.user);
      Logger.info("Token payment verification wallet sync completed", {
        paymentId: payment._id,
        userId: String(payment.user),
        walletBalance: Number(walletAfterCredit?.balance || 0),
        walletCreditedAt:
          payment.walletCreditedAt || payment.verifiedAt || new Date(),
      });
    }

    await Notification.create({
      title:
        action === "verify"
          ? "Token Payment Verified"
          : "Token Payment Rejected",
      message:
        action === "verify"
          ? "Your token deposit has been verified. You can now place bids!"
          : `Your token payment was rejected. ${rejectionReason || ""}`,
      type: action === "verify" ? "success" : "error",
      recipient: payment.user,
      actionUrl: "/auctions",
    });

    res.json({
      success: true,
      data: payment,
      message:
        action === "verify"
          ? "Payment verified and wallet updated successfully"
          : "Payment rejected",
    });
  } catch (error) {
    sendAuctionError(res, error, "verifyTokenPayment", "Failed to process payment");
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// ADMIN  –  Dashboard Stats
// ═══════════════════════════════════════════════════════════════════════════

export const getAuctionDashboard = async (req, res) => {
  try {
    const [
      totalAuctions,
      liveAuctions,
      totalCars,
      totalBids,
      totalUsers,
      pendingPayments,
      soldCount,
      unsoldCount,
      completedAuctions,
    ] = await Promise.all([
      Auction.countDocuments(),
      Auction.countDocuments({ status: "live" }),
      AuctionCar.countDocuments(),
      Bid.countDocuments(),
      TokenPayment.countDocuments({ status: "verified" }),
      TokenPayment.countDocuments({ status: "pending" }),
      AuctionCar.countDocuments({ status: "sold" }),
      AuctionCar.countDocuments({ status: "unsold" }),
      Auction.countDocuments({ status: "completed" }),
    ]);

    const soldPipeline = [
      { $match: { status: "sold", finalPrice: { $gt: 0 } } },
      {
        $group: {
          _id: null,
          total: { $sum: "$finalPrice" },
          count: { $sum: 1 },
        },
      },
    ];
    const soldAgg = await AuctionCar.aggregate(soldPipeline);
    const avgSalePrice = soldAgg[0]?.count
      ? soldAgg[0].total / soldAgg[0].count
      : 0;
    const auctionBidPipeline = [
      { $match: { status: { $in: ["completed", "live"] } } },
      {
        $group: {
          _id: null,
          totalBids: { $sum: "$totalBids" },
          count: { $sum: 1 },
        },
      },
    ];
    const auctionBidAgg = await Auction.aggregate(auctionBidPipeline);
    const bidsPerAuction = auctionBidAgg[0]?.count
      ? auctionBidAgg[0].totalBids / auctionBidAgg[0].count
      : 0;
    const lotsClosed = soldCount + unsoldCount;
    const conversionRate = lotsClosed > 0 ? (soldCount / lotsClosed) * 100 : 0;

    const recentAuctions = await Auction.find()
      .sort({ createdAt: -1 })
      .limit(5)
      .lean();
    const recentBids = await Bid.find()
      .sort({ createdAt: -1 })
      .limit(10)
      .populate("bidder", "name")
      .lean();

    res.json({
      success: true,
      data: {
        stats: {
          totalAuctions,
          liveAuctions,
          totalCars,
          totalBids,
          totalUsers,
          pendingPayments,
          soldCount,
          unsoldCount,
          completedAuctions,
          averageSalePrice: Math.round(avgSalePrice),
          bidsPerAuction: Math.round(bidsPerAuction * 100) / 100,
          conversionRate: Math.round(conversionRate * 100) / 100,
        },
        recentAuctions,
        recentBids,
      },
    });
  } catch (error) {
    Logger.error("getAuctionDashboard error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to fetch dashboard" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// ADMIN  –  All Auction Cars (for management)
// ═══════════════════════════════════════════════════════════════════════════

export const getAllAuctionCars = async (req, res) => {
  try {
    const { auctionId, status } = req.query;
    const filter = {};
    if (auctionId) filter.auction = auctionId;
    if (status && status !== "all") filter.status = status;

    const cars = await AuctionCar.find(filter)
      .populate("car", "make model year images condition price")
      .populate("submittedBy", "name email")
      .populate("auction", "title status startTime endTime")
      .sort({ createdAt: -1 })
      .limit(500)
      .lean();

    res.json({ success: true, data: cars });
  } catch (error) {
    Logger.error("getAllAuctionCars error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to fetch auction cars" });
  }
};

/** All auctions for Admin, drafts included. The public list never shows drafts. */
export const adminGetAuctions = async (req, res) => {
  try {
    const { status } = req.query;
    const paging = listPage(req.query, 200);
    const filter = Auction.schema.path("status").enumValues.includes(status) ? { status } : {};
    const [auctions, total] = await Promise.all([
      Auction.find(filter).sort({ startTime: -1 }).skip(paging.skip).limit(paging.limit).lean(), Auction.countDocuments(filter),
    ]);
    res.json({ success: true, data: auctions, pagination: pageInfo(paging, total) });
  } catch (error) {
    sendAuctionError(res, error, "adminGetAuctions", "Failed to load auctions");
  }
};

/** Finished vehicles with everything about their result. */
export const adminGetAuctionResults = async (req, res) => {
  try {
    const paging = listPage(req.query, 100);
    const filter = { status: ["sold", "unsold"].includes(req.query.status) ? req.query.status : { $in: ["sold", "unsold"] } };
    const [lots, total] = await Promise.all([
      AuctionCar.find(filter).select("-documentUrls -damageImageUrls -videoUrls -inspectionReportPdfUrl")
        .populate("car", "make model year images registrationCity city")
        .populate("auction", "title status startTime endTime")
        .populate("submittedBy", "name email phone")
        .populate("winner", "name email phone")
        .sort({ updatedAt: -1 }).skip(paging.skip).limit(paging.limit).lean(),
      AuctionCar.countDocuments(filter),
    ]);
    res.json({ success: true, data: await describeLots(lots, { admin: true }), pagination: pageInfo(paging, total) });
  } catch (error) {
    sendAuctionError(res, error, "adminGetAuctionResults", "Failed to load the auction results");
  }
};

/** Every bid on one vehicle, with real names. Staff only. */
export const adminGetLotBids = async (req, res) => {
  try {
    const bids = await Bid.find({ auctionCar: req.params.id }).select("+bidderPhone").sort({ amount: -1, createdAt: 1 }).limit(200)
      .populate("bidder", "name email phone").lean();
    res.json({ success: true, data: bids });
  } catch (error) {
    sendAuctionError(res, error, "adminGetLotBids", "Failed to load the bids");
  }
};

/**
 * The report of one auction vehicle, for signed-in people only. A SELLO report is shown without the registration
 * number, VIN and customer details. An uploaded file opens through a short-lived link.
 */
export const getLotInspectionReport = async (req, res) => {
  try {
    const lot = await AuctionCar.findById(req.params.id).select("status submittedBy winner inspectionBooking inspectionReportPdfUrl car").populate("car", "postedBy").lean();
    const me = String(req.user._id);
    const involved = await userHasPermission(req.user, "viewAuctions") || await userHasPermission(req.user, "manageAuctions") || [lot?.submittedBy, lot?.winner, lot?.car?.postedBy].some((id) => String(id || "") === me);
    const visible = lot && (involved || (["approved", "live"].includes(lot.status) && await AuctionCar.exists({ ...publicRecordFilter([]), _id: lot._id })));
    if (!visible || !(lot.inspectionBooking || lot.inspectionReportPdfUrl)) throw refuse("No inspection report is available for this vehicle", 404);
    if (!lot.inspectionBooking) return res.json({ success: true, data: { kind: "file", url: lot.inspectionReportPdfUrl } });
    const report = await sharedReportView(lot.inspectionBooking, { photos: true });
    if (!report) throw refuse("No inspection report is available for this vehicle", 404);
    res.json({ success: true, data: { kind: "sello", report } });
  } catch (error) {
    if (error.name === "CastError") error.statusCode = 404;
    sendAuctionError(res, error, "getLotInspectionReport", "Failed to load the inspection report");
  }
};

export const adminAddCarToAuction = async (req, res) => {
  try {
    const { auctionId, carId, startingBid, reservePrice, buyNowPrice, bidIncrement } =
      req.body;

    const auction = await Auction.findById(auctionId);
    if (!auction || !["draft", "scheduled", "live"].includes(auction.status)) {
      return res
        .status(400)
        .json({ success: false, message: "Auction not accepting cars" });
    }

    const car = await Car.findById(carId);
    if (!car)
      return res.status(404).json({ success: false, message: "Car not found" });
    if (car.isSold || ["sold", "deleted", "expired"].includes(car.status)) {
      return res.status(400).json({ success: false, message: "This vehicle is sold or no longer listed, so it cannot join an auction" });
    }
    if (await inAnotherOpenAuction(carId, auctionId)) {
      return res.status(409).json({ success: false, message: "This vehicle is already in another open auction" });
    }

    const existing = await AuctionCar.findOne({
      car: carId,
      auction: auctionId,
    });
    if (existing)
      return res
        .status(400)
        .json({ success: false, message: "Car already in this auction" });

    const status = auction.status === "live" ? "live" : "approved";
    
    // Fetch global auction settings for the fallback bid increment
    const settings = await AuctionSettings.findOne();
    const defaultBidIncrement = settings?.minBidIncrement || 50000;

    const auctionCar = await AuctionCar.create({
      auction: auctionId,
      car: carId,
      submittedBy: req.user._id,
      startingBid: startingBid || car.price || 500000,
      reservePrice: reservePrice || 0,
      buyNowPrice: buyNowPrice || 0,
      bidIncrement: bidIncrement || defaultBidIncrement,
      currentBid: 0,
      bidCount: 0,
      status,
    });

    await Auction.findByIdAndUpdate(auctionId, { $inc: { totalCars: 1 } });
    res.status(201).json({ success: true, data: auctionCar });
  } catch (error) {
    Logger.error("adminAddCarToAuction error", error);
    res.status(500).json({ success: false, message: "Failed to add car" });
  }
};

export const adminUpdateAuctionCar = async (req, res) => {
  try {
    const { id } = req.params;
    const { startingBid, reservePrice, buyNowPrice, bidIncrement, status } = req.body;

    const ac = await AuctionCar.findById(id);
    if (!ac) {
      return res.status(404).json({ success: false, message: "Auction car not found" });
    }

    const money = (value, name, required) => {
      if (value === "" || value === null || Number(value) === 0) {
        if (required) throw refuse(`${name} is required`);
        return null;
      }
      const amount = parseMoney(value);
      if (!amount) throw refuse(`${name} must be a whole amount in PKR`);
      return amount;
    };
    if (startingBid !== undefined) ac.startingBid = money(startingBid, "Starting bid", true);
    if (reservePrice !== undefined) ac.reservePrice = money(reservePrice, "Reserve price");
    if (buyNowPrice !== undefined) ac.buyNowPrice = money(buyNowPrice, "Buy now price");
    if (bidIncrement !== undefined) ac.bidIncrement = money(bidIncrement, "Bid increment");
    const nextStatus = status || ac.status;
    if (nextStatus !== ac.status) {
      if (ac.status === "sold" || nextStatus === "sold") {
        throw refuse("A sale is recorded by ending the auction, so this status cannot be changed here");
      }
      if (["rejected", "unsold", "withdrawn", "pending"].includes(nextStatus)) {
        await closeLotWithoutSale(ac._id, nextStatus, {
          from: [ac.status], description: "Bid refund – car removed from auction",
        });
      }
      // A vehicle put back into bidding gets its reminders and result again.
      if (ac.closedAt && ["approved", "live"].includes(nextStatus)) { ac.closedAt = null; ac.noticesSent = undefined; }
      ac.status = nextStatus;
    }

    await ac.save();

    res.json({ success: true, data: ac, message: "Auction car updated successfully" });
  } catch (error) {
    if (error.name === "ValidationError") error.statusCode = 400;
    sendAuctionError(res, error, "adminUpdateAuctionCar", "Failed to update auction car");
  }
};

export const adminDeleteAuctionCar = async (req, res) => {
  try {
    const { id } = req.params;
    const ac = await AuctionCar.findById(id);
    if (!ac) {
      return res.status(404).json({ success: false, message: "Auction car not found" });
    }

    if (ac.status === "sold") throw refuse("A sold vehicle cannot be removed. Its sale record must be kept.", 409);
    const { auction: auctionId } = ac;
    if (await Bid.exists({ auctionCar: ac._id })) {
      await closeLotWithoutSale(ac._id, "withdrawn", {
        from: [ac.status], description: "Bid refund – car removed from auction",
      });
      return res.json({
        success: true,
        message: "This vehicle had bids, so it was withdrawn and any held money was returned. The bid history is kept.",
      });
    }
    await AuctionCar.findByIdAndDelete(id);

    // Decrement totalCars in the auction
    await Auction.findByIdAndUpdate(auctionId, { $inc: { totalCars: -1 } });

    res.json({ success: true, message: "Car removed from auction" });
  } catch (error) {
    sendAuctionError(res, error, "adminDeleteAuctionCar", "Failed to remove car from auction");
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// ADMIN  –  Escrow Management
// ═══════════════════════════════════════════════════════════════════════════

const ESCROW_TRANSITIONS = {
  pending: ["in_escrow", "disputed", "refunded"],
  expired: ["in_escrow", "disputed", "refunded"], // Admin accepts a late payment, reviews it, or closes the sale
  in_escrow: ["released", "disputed", "refunded"],
  disputed: ["in_escrow", "released", "refunded"],
  penalized: [],
};

export const adminUpdateEscrowStatus = async (req, res) => {
  try {
    const { status: newStatus, notes } = req.body;
    const held = await Escrow.findById(req.params.id).populate({ path: "auctionCar", select: "car submittedBy", populate: { path: "car", select: "postedBy" } }).lean();
    if (held) for (const owner of [held.buyer, held.auctionCar?.submittedBy, held.auctionCar?.car?.postedBy]) refuseOwnMoney(req.user, owner);
    const twoPeople = held && ["released", "refunded"].includes(newStatus) && await needsSecondPerson(held.amount);
    if (twoPeople && ESCROW_TRANSITIONS[held.status]?.includes(newStatus)) {
      const first = held.confirmation?.status === newStatus && await stillHandlesMoney(held.confirmation.by) ? held.confirmation : null;
      if (!first) {
        await Escrow.updateOne({ _id: held._id, status: held.status }, { $set: { confirmation: { status: newStatus, by: req.user._id, name: req.user.name, at: new Date() } } });
        return res.status(202).json({ success: true, pendingApproval: true, message: "Saved. No money has moved yet: a second staff member must confirm it." });
      }
      if (sameAccount(req.user, first.by)) throw refuse("You asked for this, so another staff member must confirm it.", 403);
    }

    const { escrow, prev } = await runInTransaction(async (session) => {
      const escrow = await Escrow.findById(req.params.id)
        .populate("buyer", "name email")
        .populate({
          path: "auctionCar",
          populate: [
            { path: "car", select: "postedBy make model year title" },
            { path: "submittedBy", select: "name email" },
          ],
        })
        .session(session);
      if (!escrow) throw refuse("Sale payment not found", 404);
      const prev = escrow.status;
      if (!ESCROW_TRANSITIONS[prev]?.includes(newStatus)) {
        throw refuse(`Cannot transition from "${prev}" to "${newStatus}"`);
      }
      // Checked again here, so a change made at the same moment cannot skip the second person.
      if (twoPeople && (escrow.confirmation?.status !== newStatus || sameAccount(req.user, escrow.confirmation.by))) throw refuse("This sale was just changed. Refresh and look again.", 409);
      const buyerId = escrow.buyer?._id || escrow.buyer;
      const due = Math.max(0, Number(escrow.amountDue || 0));
      const fullyPaid = due === 0 || Boolean(escrow.paidAt);
      const entry = { reference: escrow._id, referenceModel: "Escrow", session };
      const credit = async (user, amount, type, description) => {
        await changeWalletBalance(user, amount, { session });
        await logWalletTxn({ ...entry, user, type, amount, description });
      };

      if (newStatus === "in_escrow" && !escrow.paidAt) {
        escrow.paidAt = new Date();
        if (buyerId) await returnDeposits(escrow.auctionCar?._id, session, { only: buyerId });
        // A late payment was accepted, so the sale and its buyer fee are active again.
        if (prev === "expired") await AuctionBuyerFee.updateOne({ escrow: escrow._id, status: "cancelled" }, { $set: { status: "payable" },
          $push: { history: { status: "payable", at: new Date(), by: req.user._id, note: "Late payment accepted" } } }, { session });
        // Paid outside the wallet, so the wallet balance does not change.
        if (due && buyerId) await logWalletTxn({
          ...entry, user: buyerId, type: "escrow_payment", amount: -due,
          description: `Sale payment received outside the wallet (was ${SALE_PAYMENT_STATES[prev] || prev})`,
        });
      } else if (newStatus === "released") {
        if (!fullyPaid) throw refuse("The buyer has not paid the remaining amount, so this cannot be released");
        escrow.releasedAt = new Date();
        if (buyerId) await logWalletTxn({
          ...entry, user: buyerId, type: "escrow_release", amount: 0, description: "Sale payment released to seller",
        });

        const ac = escrow.auctionCar;
        const finalPrice = escrow.amount || 0;
        // The whole price goes to the seller. A seller fee, when one applies, is recorded separately and never taken here.
        await recordAuctionFee({ lot: ac, escrow }, session);
        const sellerId = ac?.car?.postedBy;
        if (sellerId && finalPrice > 0) await credit(sellerId, finalPrice, "seller_payout", "Seller payout (auction sale)");
        // Paid and handed over, so the vehicle leaves the marketplace as sold. A deleted listing stays deleted.
        if (ac?.car?._id) await Car.updateOne({ _id: ac.car._id, status: { $ne: "deleted" }, isSold: { $ne: true } },
          { $set: { status: "sold", isSold: true, soldAt: new Date(), soldDate: new Date() }, $unset: { saleInProgress: 1 } }, { session });
      } else if (newStatus === "refunded" && buyerId) {
        // Return exactly what SELLO holds: the token or bid money, plus the rest if it was paid.
        const paid = Math.max(0, Number(escrow.amount || 0) - due) + (escrow.paidAt ? due : 0);
        if (paid > 0) await credit(buyerId, paid, "escrow_refund", "Sale payment refunded to buyer");
      }

      if (newStatus === "refunded") {
        if (buyerId) await returnDeposits(escrow.auctionCar?._id, session, { only: buyerId });
        await cancelBuyerFee(escrow._id, session, req.user._id);
      }
      escrow.status = newStatus;
      await escrow.save({ session });
      if (escrow.auctionCar?.car?._id) await syncSaleInProgress([escrow.auctionCar.car._id], session);
      return { escrow, prev };
    });

    if (prev === "disputed" && newStatus !== "disputed") await closeCase({ kind: "escrow", record: escrow._id, by: req.user._id, note: `The auction payment is now ${SALE_PAYMENT_STATES[newStatus] || newStatus}. ${notes || ""}` });
    if (escrow.buyer) await Notification.create({
      title: "Sale Payment Updated",
      message: `Your sale payment is now: ${SALE_PAYMENT_STATES[newStatus] || newStatus}.${notes ? ` Note: ${notes}` : ""}`,
      type:
        newStatus === "released"
          ? "success"
          : newStatus === "refunded"
            ? "info"
            : "warning",
      recipient: escrow.buyer?._id || escrow.buyer,
      actionUrl: "/auctions/transactions",
    }).catch((error) => Logger.error("escrow notification error", error));

    res.json({
      success: true,
      data: escrow,
      message: `Sale payment updated: ${SALE_PAYMENT_STATES[prev] || prev} → ${SALE_PAYMENT_STATES[newStatus] || newStatus}`,
    });
  } catch (error) {
    sendAuctionError(res, error, "adminUpdateEscrowStatus", "Failed to update escrow");
  }
};

export const adminGetAllEscrows = async (req, res) => {
  try {
    const { status, overdue } = req.query;
    const filter = {};
    if (status && status !== "all") filter.status = status;
    if (overdue === "true") {
      filter.status = "pending";
      filter.amountDue = { $gt: 0 };
      filter.paymentDeadline = { $lt: new Date() };
    }

    const escrows = await Escrow.find(filter)
      .populate("buyer", "name email phone")
      .populate({
        path: "auctionCar",
        populate: [
          { path: "car", select: "make model year images" },
          { path: "auction", select: "title" },
        ],
      })
      .sort({ createdAt: -1 })
      .limit(500)
      .lean();

    res.json({ success: true, data: escrows });
  } catch (error) {
    Logger.error("adminGetAllEscrows error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to fetch escrows" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// ADMIN  –  Token Refunds
// ═══════════════════════════════════════════════════════════════════════════

export const adminRefundToken = async (req, res) => {
  try {
    const payment = await TokenPayment.findById(req.params.id).populate(
      "user",
      "name email",
    );
    if (!payment)
      return res
        .status(404)
        .json({ success: false, message: "Payment not found" });
    refuseOwnMoney(req.user, payment.user);
    if (payment.status === "refunded")
      return res
        .status(400)
        .json({ success: false, message: "Already refunded" });
    if (payment.status !== "verified") {
      return res.status(400).json({
        success: false,
        message: `Only verified payments can be refunded. Current status: ${payment.status}`,
      });
    }
    if (await waitsForSecondRefundPerson(TokenPayment, payment, req.user, payment.amount)) {
      await createAuditLog(req.user, "financial_access", { operation: "token_refund_first_confirmation", payment: String(payment._id), amount: payment.amount }, payment.user?._id, req);
      return res.status(202).json({ success: true, pendingApproval: true, message: SECOND_PERSON_MESSAGE });
    }

    await runInTransaction(async (session) => {
      const claimed = await TokenPayment.updateOne(
        { _id: payment._id, status: "verified" }, { $set: { status: "refunded", refundedAt: new Date() } }, { session },
      );
      if (!claimed.modifiedCount) throw refuse("This payment was just updated by another admin", 409);
      await reverseTokenCreditFromWallet(payment, session);
    });
    payment.status = "refunded";

    await Notification.create({
      title: "Token Deposit Refunded",
      message: `Your token deposit of PKR ${payment.amount.toLocaleString()} has been refunded.`,
      type: "success",
      recipient: payment.user._id || payment.user,
      actionUrl: "/auctions/transactions",
    });

    res.json({
      success: true,
      data: payment,
      message: "Token refunded successfully",
    });
  } catch (error) {
    sendAuctionError(res, error, "adminRefundToken", "Failed to refund token");
  }
};

export const adminBulkRefundTokens = async (req, res) => {
  try {
    const { auctionId } = req.body;
    if (!auctionId)
      return res
        .status(400)
        .json({ success: false, message: "Auction ID required" });

    const auction = await Auction.findById(auctionId);
    if (!auction || auction.status !== "completed") {
      return res.status(400).json({
        success: false,
        message: "Auction must be completed to bulk refund",
      });
    }

    const settlement = await settleAuctionParticipantTokens(auction, {
      logWalletTxn,
    });

    res.json({
      success: true,
      message: `${settlement.settled} losing bidder settlements processed, ${settlement.skipped} already settled, ${settlement.failed} failed`,
    });
  } catch (error) {
    Logger.error("adminBulkRefundTokens error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to process bulk refund" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// ADMIN  –  Payment Stats / Revenue Analytics
// ═══════════════════════════════════════════════════════════════════════════

export const getPaymentStats = async (req, res) => {
  try {
    const [summary, refunds, overdueEscrows] = await Promise.all([
      moneySummary(),
      WalletTransaction.aggregate([
        { $match: { type: { $in: ["token_refund", "escrow_refund"] }, status: "completed" } },
        { $group: { _id: null, count: { $sum: 1 }, total: { $sum: { $abs: "$amount" } } } },
      ]),
      Escrow.countDocuments({ status: "pending", amountDue: { $gt: 0 }, paymentDeadline: { $lt: new Date() } }),
    ]);
    const income = summary.sources.filter(({ key }) => ["sellerFees", "buyerFees", "penalties", "oldDeductions"].includes(key));
    res.json({ success: true, data: {
      // Only money that SELLO keeps. Tokens, deposits and vehicle prices belong to customers.
      selloIncome: income.reduce((total, row) => total + row.total, 0), incomeSources: income,
      heldForCustomers: summary.heldForCustomers, vehicleMoneyPaidToSellers: summary.vehicleMoneyPaidToSellers,
      tokenPayments: summary.tokenPayments, escrows: summary.escrows,
      refunds: { count: refunds[0]?.count || 0, total: refunds[0]?.total || 0 }, overdueEscrows,
    } });
  } catch (error) {
    Logger.error("getPaymentStats error", error);
    res.status(500).json({ success: false, message: "Failed to load auction money" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// AUTH  –  User Wallet Transactions (Ledger)
// ═══════════════════════════════════════════════════════════════════════════

export const getMyWalletTransactions = async (req, res) => {
  try {
    await syncVerifiedTokenCreditsToWallet(req.user._id);
    const { page = 1, limit = 30 } = req.query;
    const skip = (page - 1) * limit;

    const [transactions, total] = await Promise.all([
      WalletTransaction.find({ user: req.user._id })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(Number(limit))
        .lean(),
      WalletTransaction.countDocuments({ user: req.user._id }),
    ]);

    const summary = await WalletTransaction.aggregate([
      { $match: { user: req.user._id, status: "completed" } },
      {
        $group: {
          _id: "$type",
          total: { $sum: "$amount" },
          count: { $sum: 1 },
        },
      },
    ]);

    const activeEscrows = await Escrow.countDocuments({
      buyer: req.user._id,
      status: { $in: ["pending", "in_escrow"] },
    });

    const summaryMap = {};
    summary.forEach((s) => {
      summaryMap[s._id] = { total: s.total, count: s.count };
    });

    res.json({
      success: true,
      data: {
        transactions,
        pagination: { page: Number(page), limit: Number(limit), total },
        summary: summaryMap,
        activeEscrows,
      },
    });
  } catch (error) {
    Logger.error("getMyWalletTransactions error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to fetch transactions" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// CRON  –  Auto-transition auctions based on time
// ═══════════════════════════════════════════════════════════════════════════

export const runAuctionLifecycle = async ({ io } = {}) => {
  try {
    const now = new Date();

    // Scheduled → Live
    const toGoLive = await Auction.find({ status: "scheduled", startTime: { $lte: now } }).select("_id").lean();
    for (const { _id } of toGoLive) {
      if (!await activateAuction(_id)) continue;
      io?.emit("auction-status-change", { auctionId: _id, status: "live" });
      Logger.info(`Auction ${_id} auto-transitioned to live`);
    }

    // Reminders at 48 and 24 hours, then Live → Completed (past end time)
    await remindEndingAuctions({ io });
    await engineProcessExpiredAuctions({ logWalletTxn, io });

    // Winners: one reminder in the last 24 hours, then expired. No penalty and no deduction.
    await sendPaymentReminders(io);
    await engineProcessExpiredEscrows({ io });
    await syncSaleInProgress(); // Also corrects vehicles that were won before this status existed.
  } catch (error) {
    Logger.error("runAuctionLifecycle error", error);
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// ADMIN  –  Auction Settings (DB-backed, editable via UI)
// ═══════════════════════════════════════════════════════════════════════════

const OPERATIONAL_SETTINGS = ["minBidIncrement", "maxProxyBid", "activeBidderWindowMinutes", "auctionDurationDays"];

export const getAuctionSettingsHandler = async (req, res) => {
  try {
    const settings = await getAuctionSettings();
    // Money settings are left out. They belong to Auction Financial Settings, for the Super Admin only.
    res.json({ success: true, data: Object.fromEntries(OPERATIONAL_SETTINGS.map((key) => [key, settings[key] ?? null])) });
  } catch (error) {
    Logger.error("getAuctionSettings error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to fetch auction settings" });
  }
};

export const updateAuctionSettingsHandler = async (req, res) => {
  try {
    const body = req.body || {};
    // Deposits, fees, penalties, extensions and payment accounts are refused here, whatever a request contains.
    const updatable = OPERATIONAL_SETTINGS.filter((key) => key !== "auctionDurationDays");
    const update = {};
    for (const k of updatable) {
      if (body[k] === undefined) continue;
      update[k] = Number(body[k]);
      if (!Number.isFinite(update[k]) || update[k] < 0) throw refuse(`${k} must be zero or a positive number`);
    }
    if (body.auctionDurationDays !== undefined) update.auctionDurationDays = parseAuctionDays(body.auctionDurationDays);
    if (Object.keys(update).length === 0) {
      return res
        .status(400)
        .json({ success: false, message: "No valid fields to update" });
    }
    update.updatedBy = req.user._id;
    const doc = await AuctionSettings.findOneAndUpdate(
      {},
      { $set: update },
      { upsert: true, new: true },
    ).lean();
    invalidateAuctionSettingsCache();
    const data = Object.fromEntries(OPERATIONAL_SETTINGS.map((key) => [key, doc[key] ?? null]));
    res.json({ success: true, data, message: "Auction settings updated" });
  } catch (error) {
    sendAuctionError(res, error, "updateAuctionSettings", "Failed to update auction settings");
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// AUCTION  –  Extend (manual seller/admin), Stats (active bidders)
// ═══════════════════════════════════════════════════════════════════════════

export const extendAuction = async (req, res) => {
  try {
    const auctionId = req.params.id;
    const { minutes } = req.body;
    const allowedMinutes = [2, 5, 10];
    if (!minutes || !allowedMinutes.includes(Number(minutes))) {
      return res.status(400).json({
        success: false,
        message: "minutes required: 2, 5, or 10",
      });
    }
    const auction = await Auction.findById(auctionId);
    if (!auction)
      return res
        .status(404)
        .json({ success: false, message: "Auction not found" });
    if (auction.status !== "live") {
      return res.status(400).json({
        success: false,
        message: "Only live auctions can be extended",
      });
    }
    if (!await userHasPermission(req.user, "manageAuctions")) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to extend this auction",
      });
    }
    const previousEndTime = new Date(auction.endTime);
    const extensionMs = Number(minutes) * 60 * 1000;
    const newEndTime = new Date(previousEndTime.getTime() + extensionMs);
    auction.endTime = newEndTime;
    await auction.save();
    await AuctionExtensionLog.create({
      auction: auctionId,
      extendedBy: req.user._id,
      extensionMinutes: Number(minutes),
      reason: "admin_extend",
      previousEndTime,
      newEndTime,
    });
    const io = req.app.get("io");
    if (io) {
      io.to(`auction:${auctionId}`).emit("auction:extended", {
        auctionId,
        newEndTime,
        extendedBy: minutes,
      });
    }
    res.json({
      success: true,
      data: { endTime: newEndTime, extendedMinutes: Number(minutes) },
      message: `Auction extended by ${minutes} minutes`,
    });
  } catch (error) {
    Logger.error("extendAuction error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to extend auction" });
  }
};

export const getAuctionStats = async (req, res) => {
  try {
    const { auctionId } = req.params;
    const settings = await getAuctionSettings();
    const windowMinutes = settings.activeBidderWindowMinutes || 15;
    const activeBidders = await engineGetActiveBidderCount(
      auctionId,
      windowMinutes,
    );
    const auction = await Auction.findById(auctionId)
      .select("totalBids totalCars totalSold status")
      .lean();
    if (!auction)
      return res
        .status(404)
        .json({ success: false, message: "Auction not found" });
    res.json({
      success: true,
      data: {
        activeBidders,
        totalBids: auction.totalBids || 0,
        totalCars: auction.totalCars || 0,
        totalSold: auction.totalSold || 0,
        status: auction.status,
      },
    });
  } catch (error) {
    Logger.error("getAuctionStats error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to fetch auction stats" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// DEALER  –  Auction analytics
// ═══════════════════════════════════════════════════════════════════════════

export const getDealerAuctionAnalytics = async (req, res) => {
  try {
    const userId = req.user._id;
    const cars = await AuctionCar.find({ submittedBy: userId })
      .populate("auction", "title status")
      .lean();
    const submitted = cars.length;
    const pending = cars.filter((c) => c.status === "pending").length;
    const approved = cars.filter(
      (c) => c.status === "approved" || c.status === "live",
    ).length;
    const inAuction = cars.filter((c) => c.status === "live").length;
    const sold = cars.filter((c) => c.status === "sold").length;
    const unsold = cars.filter((c) => c.status === "unsold").length;
    const soldCars = cars.filter((c) => c.status === "sold" && c.finalPrice);
    const totalRevenue = soldCars.reduce(
      (sum, c) => sum + (c.finalPrice || 0),
      0,
    );
    const averageSalePrice = soldCars.length
      ? totalRevenue / soldCars.length
      : 0;
    res.json({
      success: true,
      data: {
        carsSubmitted: submitted,
        pendingApproval: pending,
        approved: approved,
        inAuction,
        sold,
        unsold,
        totalAuctionRevenue: totalRevenue,
        averageSalePrice,
      },
    });
  } catch (error) {
    Logger.error("getDealerAuctionAnalytics error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to fetch dealer analytics" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// ADMIN  –  Auction extensions log, Risk (security events)
// ═══════════════════════════════════════════════════════════════════════════

export const adminGetAuctionExtensions = async (req, res) => {
  try {
    const { auctionId } = req.query;
    const filter = auctionId ? { auction: auctionId } : {};
    const list = await AuctionExtensionLog.find(filter)
      .populate("auction", "title status")
      .populate("extendedBy", "name email")
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();
    res.json({ success: true, data: list });
  } catch (error) {
    Logger.error("adminGetAuctionExtensions error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to fetch extension log" });
  }
};

export const adminGetSecurityEvents = async (req, res) => {
  try {
    const { resolved, type } = req.query;
    const { limit } = listPage({ limit: 100, ...req.query }, 200);
    const filter = {};
    if (resolved !== undefined) filter.resolved = resolved === "true";
    if (type) filter.type = type;
    const list = await SecurityEvent.find(filter)
      .populate("userId", "name email")
      .populate("auctionId", "title")
      .populate("resolvedBy", "name")
      .populate({ path: "auctionCarId", select: "car", populate: { path: "car", select: "title make model year" } })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();
    res.json({ success: true, data: list });
  } catch (error) {
    Logger.error("adminGetSecurityEvents error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to fetch security events" });
  }
};

/** A staff member checked an event. The note says what they found. */
export const adminResolveSecurityEvent = async (req, res) => {
  try {
    const note = String(req.body.note || "").trim();
    if (note.length < 5 || note.length > 300) throw refuse("Write what you found (5 to 300 characters).");
    const event = await SecurityEvent.findOneAndUpdate({ _id: req.params.id, resolved: false }, { $set: { resolved: true, resolvedBy: req.user._id, resolvedAt: new Date(), note } }, { new: true }).lean();
    if (!event) throw refuse("This event was already checked", 409);
    await createAuditLog(req.user, "risk_event_checked", { event: String(event._id), type: event.type, person: event.userId && String(event.userId), reason: note }, null, req);
    res.json({ success: true, data: event, message: "Marked as checked" });
  } catch (error) {
    if (error.name === "CastError") error.statusCode = 404;
    sendAuctionError(res, error, "adminResolveSecurityEvent", "Failed to save");
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// INSPECTION BOOKINGS (auction-related; used by /inspections routes & admin)
// ═══════════════════════════════════════════════════════════════════════════

/** Closed: auction vehicles are booked in the shared Vehicle Inspection system. Old yard visits stay readable. */
export const bookInspection = (req, res) =>
  res.status(410).json({ success: false, message: "Yard visits are now booked under Vehicle Inspection. Open the vehicle and choose Book a vehicle inspection." });

export const getMyInspectionBookings = async (req, res) => {
  try {
    const list = await InspectionBooking.find({ user: req.user._id })
      .populate("car", "title make model year images")
      .populate("auction", "title")
      .sort({ inspectionDate: -1, createdAt: -1 })
      .lean();
    res.json({ success: true, data: list });
  } catch (error) {
    Logger.error("getMyInspectionBookings error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to fetch bookings" });
  }
};

export const adminGetInspectionBookings = async (req, res) => {
  try {
    const { status, from, to } = req.query;
    const filter = {};
    if (status && status !== "all") filter.status = status;
    if (from || to) {
      filter.inspectionDate = {};
      if (from) filter.inspectionDate.$gte = new Date(from);
      if (to) filter.inspectionDate.$lte = new Date(to);
    }
    const list = await InspectionBooking.find(filter)
      .populate("user", "name email")
      .populate("car", "title make model year")
      .populate("auction", "title")
      .sort({ inspectionDate: 1, timeSlot: 1 })
      .lean();
    res.json({ success: true, data: list });
  } catch (error) {
    Logger.error("adminGetInspectionBookings error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to fetch inspection bookings" });
  }
};

export const adminUpdateInspectionBooking = async (req, res) => {
  try {
    const { status } = req.body;
    const allowed = ["pending", "confirmed", "completed", "cancelled"];
    if (!status || !allowed.includes(status)) {
      return res
        .status(400)
        .json({ success: false, message: "Valid status required" });
    }
    const booking = await InspectionBooking.findById(req.params.id);
    if (!booking)
      return res
        .status(404)
        .json({ success: false, message: "Booking not found" });
    booking.status = status;
    if (status === "confirmed") {
      booking.confirmedBy = req.user._id;
      booking.confirmedAt = new Date();
    }
    await booking.save();
    const populated = await InspectionBooking.findById(booking._id)
      .populate("user", "name email")
      .populate("car", "title make model year")
      .lean();
    res.json({ success: true, data: populated, message: "Booking updated" });
  } catch (error) {
    Logger.error("adminUpdateInspectionBooking error", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to update booking" });
  }
};
