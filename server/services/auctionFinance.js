/**
 * Fees & Charges Management and every money rule that depends on them.
 * Only the Super Admin can read or change the settings. Nothing here has a preset rate that is switched on.
 */
import { createHash } from "node:crypto";
import { AUCTION_CONFIG } from "../config/auctionConfig.js";
import { isSuperAdmin } from "../config/rbacPolicy.js";
import {
  AuctionBlock, AuctionBuyerFee, AuctionFinanceChange, AuctionFinanceSetting, AuctionParticipation, AuctionPenalty,
} from "../models/auctionFinanceModel.js";
import { Auction, AuctionCar, AuctionSettings } from "../models/auctionModel.js";
import Car from "../models/carModel.js";
import { PlatformSettings } from "../models/paymentModel.js";
import User from "../models/userModel.js";
import { changeWalletBalance, logWalletTxn, parseMoney, refuse, runInTransaction } from "./auctionHolds.js";
import { getFeeSettings, saveFeeRule } from "./saleFees.js";

const pkr = (value) => `PKR ${Number(value || 0).toLocaleString("en-PK")}`;
export const VEHICLE_CATEGORIES = Car.schema.path("vehicleType").enumValues;
/** Reads the account again from the database, so neither a changed request nor an old session can pass. */
export async function assertSuperAdmin(actor) {
  const user = actor?._id && await User.findById(actor._id).select("role adminRole status").lean();
  if (!isSuperAdmin(user)) throw refuse("Only the Super Admin can open or change Fees & Charges Management", 403);
  return user;
}

/**
 * SELLO's own accounts, ready to fill in under Payment accounts. JazzCash and Easypaisa came from the CEO on 28 December 2026.
 * The UBL account is from the earlier version of this website, so the CEO must confirm it before it is switched on.
 * Only the Super Admin sees this list. An account reaches customers after the Super Admin saves it and turns it on.
 */
export const READY_ACCOUNTS = [
  { method: "jazzcash", accountName: "Muhammad Adnan Amin", accountValue: "ENTER-IN-ADMIN-SETTINGS" },
  { method: "easypaisa", accountName: "Muhammad Adnan Amin", accountValue: "ENTER-IN-ADMIN-SETTINGS" },
  { method: "bank_transfer", accountName: "SELLO", accountValue: "ENTER-IN-ADMIN-SETTINGS", needsConfirmation: true },
];

// ─── Settings ───────────────────────────────────────────────────────────────

const has = (value) => value !== undefined && value !== null && value !== "";
const amount = (value, name) => {
  if (!has(value)) return null;
  const parsed = parseMoney(value);
  if (!parsed) throw refuse(`${name} must be a whole amount in PKR`);
  return parsed;
};
const percent = (value, name, { zero = false } = {}) => {
  if (!has(value)) return null;
  const parsed = Number(value);
  if (!(zero ? parsed >= 0 : parsed > 0) || parsed > 100 || Math.abs(Math.round(parsed * 100) - parsed * 100) > 1e-6) {
    throw refuse(`${name} must be a percentage up to 100, with up to two decimals`);
  }
  return parsed;
};
const flag = (value, name) => {
  if (typeof value !== "boolean") throw refuse(`Choose whether ${name} is on or off`);
  return value;
};
/** A rule may start on a later date. Auctions that open before it do not get the rule. */
const startDate = (body) => {
  if (!has(body.effectiveFrom)) return null;
  const date = new Date(body.effectiveFrom);
  if (Number.isNaN(+date)) throw refuse("Enter a valid start date");
  return date;
};
const started = (rule, now) => rule?.enabled && !(rule.effectiveFrom && new Date(rule.effectiveFrom) > now) ? rule : { ...rule, enabled: false };
const limits = (body) => {
  const range = { minPkr: amount(body.minPkr, "The lowest amount"), maxPkr: amount(body.maxPkr, "The highest amount") };
  if (range.minPkr && range.maxPkr && range.minPkr > range.maxPkr) throw refuse("The lowest amount cannot be above the highest amount");
  return range;
};

const readers = {
  deposit(body) {
    const mode = body.mode || null;
    if (mode && !["fixed", "percent"].includes(mode)) throw refuse("Choose a fixed or a percentage deposit");
    const rule = { enabled: flag(body.enabled, "the deposit rule"), mode, fixedPkr: amount(body.fixedPkr, "The deposit"), percent: percent(body.percent, "The deposit"), ...limits(body), effectiveFrom: startDate(body), categories: [] };
    for (const row of Array.isArray(body.categories) ? body.categories : []) {
      if (!has(row?.fixedPkr) && typeof row?.enabled !== "boolean") continue;
      if (!VEHICLE_CATEGORIES.includes(row.category) || rule.categories.some(({ category }) => category === row.category)) throw refuse("Choose each vehicle category once");
      rule.categories.push({ category: row.category, enabled: row.enabled !== false, fixedPkr: amount(row.fixedPkr, `The ${row.category} deposit`) });
    }
    // A type without its own amount uses the general deposit, so that one is needed unless every type is off or has an amount.
    const general = mode && (mode === "fixed" ? rule.fixedPkr : rule.percent), own = rule.categories.filter((row) => row.enabled);
    if (rule.enabled && !general) {
      if (rule.categories.length < VEHICLE_CATEGORIES.length || own.some((row) => !row.fixedPkr)) throw refuse("Enter the deposit before turning it on");
      if (!own.length) throw refuse("Turn on the deposit for at least one vehicle type");
    }
    return rule;
  },
  penalty(body) {
    const mode = body.mode || null;
    if (mode && !["fixed", "percent", "full"].includes(mode)) throw refuse("Choose a fixed, percentage or full deposit penalty");
    const rule = { enabled: flag(body.enabled, "the penalty"), mode, fixedPkr: amount(body.fixedPkr, "The penalty"), percent: percent(body.percent, "The penalty"),
      percentOf: body.percentOf || "winning_bid", ...limits(body), refundRemaining: body.refundRemaining !== false,
      selloSharePercent: percent(body.selloSharePercent, "The SELLO share", { zero: true }), effectiveFrom: startDate(body) };
    if (!["winning_bid", "deposit"].includes(rule.percentOf)) throw refuse("Choose what the percentage is taken from");
    if (rule.enabled) {
      if (!mode || (mode === "fixed" && !rule.fixedPkr) || (mode === "percent" && !rule.percent)) throw refuse("Enter the penalty before turning it on");
      if (rule.selloSharePercent === null) throw refuse("Enter the SELLO share. The rest goes to the Dealer.");
    }
    return rule;
  },
  buyerFee(body) {
    const rule = { enabled: flag(body.enabled, "the buyer fee"), amountPkr: amount(body.amountPkr, "The buyer fee"), effectiveFrom: startDate(body) };
    if (rule.enabled && !rule.amountPkr) throw refuse("Enter the buyer fee before turning it on");
    return rule;
  },
  deductions(body) {
    const rule = {
      losingBidderEnabled: flag(body.losingBidderEnabled, "the losing bidder deduction"), losingBidderPkr: amount(body.losingBidderPkr, "The losing bidder deduction"),
      refundEnabled: flag(body.refundEnabled, "the refund deduction"), refundPercent: percent(body.refundPercent, "The refund deduction"),
      declinedEnabled: flag(body.declinedEnabled, "the declined vehicle deduction"), declinedPercent: percent(body.declinedPercent, "The declined vehicle deduction"),
    };
    if ((rule.losingBidderEnabled && !rule.losingBidderPkr) || (rule.refundEnabled && !rule.refundPercent) || (rule.declinedEnabled && !rule.declinedPercent)) throw refuse("Enter each amount before turning it on");
    return rule;
  },
  extension(body) {
    const seconds = (value, name) => {
      const parsed = Number(value);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 3600) throw refuse(`${name} must be 1 to 3,600 seconds`);
      return parsed;
    };
    const enabled = flag(body.enabled, "the last-second extension");
    return { enabled, triggerSeconds: enabled || has(body.triggerSeconds) ? seconds(body.triggerSeconds, "The time before the end") : null,
      extendSeconds: enabled || has(body.extendSeconds) ? seconds(body.extendSeconds, "The added time") : null };
  },
  wallet(body) {
    const rule = { tokenDeposit: amount(body.tokenDeposit, "The auction token"), minDeposit: amount(body.minDeposit, "The smallest wallet deposit"),
      maxDeposit: amount(body.maxDeposit, "The largest wallet deposit"), isWalletSystemEnabled: flag(body.isWalletSystemEnabled, "the wallet") };
    if (!rule.tokenDeposit || !rule.minDeposit || !rule.maxDeposit) throw refuse("Enter the auction token and both wallet limits");
    if (rule.minDeposit > rule.maxDeposit) throw refuse("The smallest deposit cannot be above the largest");
    rule.depositTiers = (Array.isArray(body.depositTiers) ? body.depositTiers : []).map((tier) => {
      const row = { label: String(tier?.label || "").trim().slice(0, 40), minDeposit: amount(tier?.minDeposit, "The tier deposit"), maxBidLimit: amount(tier?.maxBidLimit, "The tier bid limit") };
      if (!row.minDeposit || !row.maxBidLimit) throw refuse("Complete every bid limit level or remove it");
      return row;
    });
    return rule;
  },
  paymentAccounts(body) {
    const accounts = Array.isArray(body.accounts) ? body.accounts : [];
    return { accounts: ["jazzcash", "easypaisa", "bank_transfer"].flatMap((method) => {
      const row = accounts.find((account) => account?.method === method);
      if (!row) return [];
      const accountName = String(row.accountName || "").trim().slice(0, 100), accountValue = String(row.accountValue || "").trim().slice(0, 200);
      const instructions = String(row.instructions || "").trim().slice(0, 500);
      const enabled = row.enabled === true;
      if (enabled && (!accountName || !accountValue)) throw refuse("Enter the account title and account number before showing a payment method to customers");
      return [{ method, accountName, accountValue, instructions, enabled }];
    }) };
  },
};
export const FINANCE_SECTIONS = Object.keys(readers);
const POLICY_SECTIONS = ["deposit", "penalty", "buyerFee", "deductions", "extension"];

const loadPolicy = async (session = null) => {
  const row = await AuctionFinanceSetting.findOne({ key: "auction" }).session(session).lean();
  return { version: row?.version || 0, ...Object.fromEntries(POLICY_SECTIONS.map((key) => [key, row?.[key] || {}])) };
};
const readSection = async (section) => {
  if (POLICY_SECTIONS.includes(section)) return (await loadPolicy())[section];
  const auction = await AuctionSettings.findOne().sort({ updatedAt: -1 }).lean() || new AuctionSettings().toObject();
  if (section === "paymentAccounts") return { accounts: (auction.paymentAccounts || []).map(({ method, accountName, accountValue, instructions = "", enabled }) => ({ method, accountName, accountValue, instructions, enabled })) };
  const platform = await PlatformSettings.findOne().lean() || new PlatformSettings().toObject();
  return { tokenDeposit: auction.tokenDeposit, minDeposit: platform.minDeposit, maxDeposit: platform.maxDeposit, isWalletSystemEnabled: platform.isWalletSystemEnabled,
    depositTiers: (platform.depositTiers || []).map(({ label, minDeposit, maxBidLimit }) => ({ label, minDeposit, maxBidLimit })) };
};

export async function getFinanceSettings(actor) {
  await assertSuperAdmin(actor);
  const [sections, sellerFees, changes] = await Promise.all([
    Promise.all(FINANCE_SECTIONS.map(async (key) => [key, await readSection(key)])), getFeeSettings(),
    AuctionFinanceChange.find().sort({ at: -1 }).limit(100).populate("by", "name email").lean(),
  ]);
  const data = Object.fromEntries(sections);
  data.buyerFee = { enabled: false, amountPkr: 2000, ...data.buyerFee }; // The CEO's proposed amount fills the empty form. It is off and charges nothing until it is saved and turned on.
  return { ...data, readyAccounts: READY_ACCOUNTS, sellerFees, changes, categories: VEHICLE_CATEGORIES, paymentHours: AUCTION_CONFIG.MAX_PAYMENT_HOURS };
}

const readReason = (value) => {
  const reason = String(value || "").trim().slice(0, 500);
  if (reason.length < 5) throw refuse("Write the reason for this change");
  return reason;
};

/** Account numbers are kept out of the change history. Only the last four characters are recorded. */
const forHistory = (section, value) => section !== "paymentAccounts" ? value
  : { accounts: value.accounts.map((row) => ({ ...row, accountValue: row.accountValue ? `…${row.accountValue.slice(-4)}` : "" })) };

export async function saveFinanceSection(section, body, actor) {
  const { _id: by } = await assertSuperAdmin(actor);
  if (!readers[section]) throw refuse("Choose a valid settings section", 404);
  const reason = readReason(body?.reason);
  const next = readers[section](body || {});
  await AuctionFinanceSetting.init();
  await AuctionFinanceSetting.updateOne({ key: "auction" }, { $setOnInsert: { key: "auction" } }, { upsert: true });
  await runInTransaction(async (session) => {
    const before = await readSection(section);
    if (POLICY_SECTIONS.includes(section)) {
      const row = await AuctionFinanceSetting.findOne({ key: "auction" }).session(session);
      const deposit = section === "deposit" ? next : row.deposit, penalty = section === "penalty" ? next : row.penalty;
      if (penalty?.enabled && !deposit?.enabled) {
        throw refuse(section === "penalty" ? "Turn on the security deposit first. The penalty can only be taken from it." : "Turn off the unpaid winner penalty first. It is taken from this deposit.");
      }
      row[section] = next;
      row.markModified(section);
      row.version += 1;
      await row.save({ session });
    } else if (section === "paymentAccounts") {
      await AuctionSettings.updateOne({}, { $set: { paymentAccounts: next.accounts, updatedBy: by } }, { upsert: true, session });
    } else {
      const { tokenDeposit, ...platform } = next;
      await AuctionSettings.updateOne({}, { $set: { tokenDeposit, updatedBy: by } }, { upsert: true, session });
      await PlatformSettings.updateOne({}, { $set: { ...platform, updatedBy: by } }, { upsert: true, session });
    }
    await AuctionFinanceChange.create([{ section, by, before: forHistory(section, before), after: forHistory(section, next), reason }], { session });
  }).catch((error) => {
    if (error.name === "VersionError") throw refuse("These settings were just changed. Refresh and try again.", 409);
    throw error;
  });
  return getFinanceSettings(actor);
}

export async function saveSellerFee(accountType, channel, body, actor) {
  const { _id: by } = await assertSuperAdmin(actor);
  const reason = readReason(body?.reason);
  const pick = (settings) => {
    const { enabled, model, percent: rate, fixedPkr, approvalReference, effectiveFrom } = settings[accountType]?.rules.find((rule) => rule.channel === channel) || {};
    return { enabled, model, percent: rate, fixedPkr, approvalReference, effectiveFrom };
  };
  const before = pick(await getFeeSettings());
  await saveFeeRule(accountType, channel, body, by);
  await AuctionFinanceChange.create({ section: `sellerFee.${accountType}.${channel}`, by, before, after: pick(await getFeeSettings()), reason });
  return getFinanceSettings(actor);
}

// ─── Calculations ───────────────────────────────────────────────────────────

const clamp = (value, { minPkr, maxPkr }) => Math.min(Math.max(value, minPkr || 0), maxPkr || Number.MAX_SAFE_INTEGER);
/** The category amount comes first, then the fixed amount or percentage. The limits apply to all of them. */
export function depositFor(rule, vehicleValue, category) {
  if (!rule?.enabled) return 0;
  const own = rule.categories?.find((row) => row.category === category);
  if (own?.enabled === false) return 0; // This vehicle type is switched off.
  return clamp(own?.fixedPkr || (rule.mode === "fixed" ? rule.fixedPkr : Math.round(vehicleValue * rule.percent / 100)), rule);
}
/** Never more than the deposit is taken. What is missing is only written down for review. */
export function penaltyFor(rule, winningBid, deposit) {
  if (!rule?.enabled) return null;
  const owed = rule.mode === "full" ? deposit : rule.mode === "fixed" ? rule.fixedPkr
    : clamp(Math.round((rule.percentOf === "deposit" ? deposit : winningBid) * rule.percent / 100), rule);
  const deducted = Math.min(owed, deposit), selloShare = Math.round(deducted * rule.selloSharePercent / 100);
  return { amount: owed, deducted, outstanding: owed - deducted, remaining: deposit - deducted, selloShare, dealerShare: deducted - selloShare };
}
export async function previewFinance(body, actor) {
  await assertSuperAdmin(actor);
  const value = parseMoney(body?.vehicleValue);
  if (!value) throw refuse("Enter an example price in PKR");
  const deposit = depositFor(readers.deposit({ ...body.deposit, enabled: true }), value, body.category);
  const penalty = body.penalty?.mode ? penaltyFor(readers.penalty({ ...body.penalty, enabled: true }), value, deposit) : null;
  return { deposit, penalty };
}

// ─── Snapshots ──────────────────────────────────────────────────────────────

/** Copied to an auction when it opens. Later changes never reach an auction that is already open. */
export async function currentAuctionPolicy() {
  const { deductions, ...policy } = await loadPolicy(), now = new Date();
  for (const key of ["deposit", "penalty", "buyerFee"]) policy[key] = started(policy[key], now);
  if (!policy.deposit.enabled) policy.penalty = { ...policy.penalty, enabled: false }; // The penalty can only be taken from the deposit.
  return { ...policy, losingBidderPkr: deductions.losingBidderEnabled ? deductions.losingBidderPkr : 0, lockedAt: new Date() };
}

/** The final terms of one vehicle, fixed the first time they are needed. Null: an auction opened before these rules existed. */
export async function lotTerms({ _id }, session = null) {
  // Read on its own: these internal rules are hidden from every ordinary query, so no public answer can include them.
  const lot = await AuctionCar.findById(_id).select("financeTerms auction car reservePrice startingBid").session(session).lean();
  if (!lot || lot.financeTerms) return lot?.financeTerms || null;
  const auction = await Auction.findById(lot.auction).select("financePolicy status").session(session).lean();
  const policy = auction?.financePolicy;
  if (!policy || auction.status !== "live") return null;
  const car = await Car.findById(lot.car).select("vehicleType").session(session).lean();
  const terms = {
    version: policy.version, lockedAt: new Date(), deposit: depositFor(policy.deposit, lot.reservePrice || lot.startingBid, car?.vehicleType || "Car"),
    penalty: policy.penalty?.enabled ? policy.penalty : { enabled: false }, buyerFee: policy.buyerFee?.enabled ? policy.buyerFee.amountPkr : 0,
    losingBidderPkr: policy.losingBidderPkr || 0, paymentHours: AUCTION_CONFIG.MAX_PAYMENT_HOURS,
  };
  await AuctionCar.updateOne({ _id: lot._id, financeTerms: null }, { $set: { financeTerms: terms } }, { session });
  return (await AuctionCar.findById(lot._id).select("financeTerms").session(session).lean()).financeTerms;
}
export async function lockAuctionTerms(auctionId) {
  for (const lot of await AuctionCar.find({ auction: auctionId, status: { $in: ["approved", "live"] }, financeTerms: null }).select("_id").lean()) await lotTerms(lot);
}

/** The same words for every bidder, and a key that proves which words were accepted. SELLO and Dealer shares stay internal. */
export function describeTerms(terms) {
  if (!terms) return null;
  const { penalty } = terms;
  const lines = [
    terms.deposit ? `Security deposit: ${pkr(terms.deposit)} is held from your wallet for this vehicle. It returns to your wallet if you do not win, or when you pay in time.`
      : "Security deposit: no extra deposit is held for this vehicle.",
    terms.buyerFee ? `Buyer fee: if you win, you also pay a SELLO buyer fee of ${pkr(terms.buyerFee)}. It is due with the winning payment. You pay nothing if you do not win.`
      : "Buyer fee: no SELLO buyer fee for this vehicle.",
    `Payment: if you win, you have ${terms.paymentHours} hours to pay in full.`,
    penalty?.enabled ? `If you win and do not pay in time: ${penalty.mode === "full" ? "you lose the full security deposit"
      : `a penalty of ${penalty.mode === "fixed" ? pkr(penalty.fixedPkr) : `${penalty.percent}% of the ${penalty.percentOf === "deposit" ? "security deposit" : "winning bid"}${
        penalty.minPkr ? `, at least ${pkr(penalty.minPkr)}` : ""}${penalty.maxPkr ? `, at most ${pkr(penalty.maxPkr)}` : ""}`} is taken from your security deposit. ${
        penalty.refundRemaining ? "The rest returns to your wallet" : "SELLO reviews what happens to the rest"}`}. You may be stopped from bidding again.`
      : "If you win and do not pay in time: the sale expires. No penalty is taken, but you may be stopped from bidding again.",
  ];
  if (terms.losingBidderPkr) lines.push(`If you bid and win nothing in this auction: ${pkr(terms.losingBidderPkr)} is taken from your wallet once.`);
  return { lines, key: createHash("sha256").update(lines.join("\n")).digest("hex").slice(0, 24), deposit: terms.deposit, buyerFee: terms.buyerFee };
}

// ─── Taking part ────────────────────────────────────────────────────────────

export const activeBlock = (user, session = null) => AuctionBlock.findOne({
  user, liftedAt: null, $or: [{ kind: "permanent" }, { until: { $gt: new Date() } }],
}).sort({ createdAt: -1 }).session(session).lean();
export const blockMessage = (block) => block.kind === "permanent" ? "Your account cannot bid in SELLO Auctions. Contact SELLO support."
  : `Your account cannot bid in SELLO Auctions until ${new Date(block.until).toLocaleString("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" })}. Contact SELLO support.`;

/**
 * Before the first bid on a vehicle: the bidder accepts its exact terms and the deposit is held, once.
 * A repeat or a second request at the same moment finds the first one and holds nothing more.
 */
export async function joinAuction(lot, user, acceptedKey) {
  const terms = await lotTerms(lot);
  if (!terms) return null;
  const mine = { user, auctionCar: lot._id };
  const existing = await AuctionParticipation.findOne(mine).lean();
  if (existing && !(existing.deposit > 0 && existing.depositStatus === "returned")) return existing;
  const shown = describeTerms(terms);
  if (acceptedKey !== shown.key) {
    throw Object.assign(refuse("Read and accept the auction terms for this vehicle before you bid", 409), { code: "AUCTION_TERMS", terms: shown });
  }
  await AuctionParticipation.init();
  const hold = async (session) => {
    if (!terms.deposit) return;
    await changeWalletBalance(user, -terms.deposit, { totals: { totalDepositHeld: terms.deposit }, session,
      message: `This vehicle needs a security deposit of ${pkr(terms.deposit)}. Add money to your wallet first.` });
    await logWalletTxn({ user, type: "security_deposit", amount: -terms.deposit, reference: lot._id, referenceModel: "AuctionCar", description: "Security deposit held for an auction vehicle", session });
  };
  try {
    return await runInTransaction(async (session) => {
      // Also a lock: a vehicle that closes at the same moment can never leave a deposit behind.
      const open = await AuctionCar.updateOne({ _id: lot._id, status: "live" }, { $set: { updatedAt: new Date() } }, { session });
      if (!open.matchedCount) throw refuse("Bidding for this vehicle has ended", 409);
      if (existing) {
        const again = await AuctionParticipation.findOneAndUpdate({ ...mine, depositStatus: "returned" }, { $set: { depositStatus: "held", acceptedAt: new Date() } }, { new: true, session });
        if (again) await hold(session);
        return again || AuctionParticipation.findOne(mine).session(session);
      }
      const [joined] = await AuctionParticipation.create([{ ...mine, auction: lot.auction?._id || lot.auction, terms, acceptedAt: new Date(),
        deposit: terms.deposit, depositStatus: terms.deposit ? "held" : "none" }], { session });
      await hold(session);
      return joined;
    });
  } catch (error) {
    if (error?.code === 11000) return AuctionParticipation.findOne(mine).lean();
    throw error;
  }
}

const returnDeposit = async (row, session) => {
  const claimed = await AuctionParticipation.findOneAndUpdate({ _id: row._id, depositStatus: "held" }, { $set: { depositStatus: "returned", depositSettledAt: new Date() } }, { new: true, session });
  if (!claimed) return 0;
  await changeWalletBalance(row.user, row.deposit, { totals: { totalDepositHeld: -row.deposit }, session });
  await logWalletTxn({ user: row.user, type: "security_deposit_return", amount: row.deposit, reference: row.auctionCar, referenceModel: "AuctionCar", description: "Security deposit returned", session });
  return row.deposit;
};
/** Return held deposits of one vehicle, except the winner's when one is named. */
export async function returnDeposits(auctionCar, session, { except, only } = {}) {
  const rows = await AuctionParticipation.find({ auctionCar, depositStatus: "held", ...(only ? { user: only } : except ? { user: { $ne: except } } : {}) }).session(session);
  for (const row of rows) await returnDeposit(row, session);
}

// ─── Buyer fee ──────────────────────────────────────────────────────────────

/** Written when a winner is selected, from the terms this winner accepted. One per sale. */
export async function recordBuyerFee(lot, escrow, session, { floorAccepted = false } = {}) {
  const terms = escrow.buyer
    ? (await AuctionParticipation.findOne({ user: escrow.buyer, auctionCar: lot._id }).session(session).lean())?.terms
    : floorAccepted ? await lotTerms(lot, session) : null;
  if (!terms?.buyerFee) return null;
  const [fee] = await AuctionBuyerFee.create([{ escrow: escrow._id, auctionCar: lot._id, ...(escrow.buyer ? { account: escrow.buyer } : { floorBuyer: escrow.floorBuyer }),
    amount: terms.buyerFee, dueAt: escrow.paymentDeadline, history: [{ status: "payable", at: new Date(), note: "Winner selected" }] }], { session });
  return fee;
}
/** Take the fee from the winner's wallet, inside the caller's transaction. A second try changes nothing. */
export async function collectBuyerFee(escrow, session) {
  const fee = await AuctionBuyerFee.findOneAndUpdate({ escrow, status: "payable", account: { $ne: null } }, {
    $set: { status: "paid", paidAt: new Date(), method: "wallet" }, $push: { history: { status: "paid", at: new Date(), note: "Paid from the wallet" } },
  }, { new: true, session });
  if (!fee) return 0;
  await changeWalletBalance(fee.account, -fee.amount, { session, message: `Insufficient balance. The SELLO buyer fee is ${pkr(fee.amount)}.` });
  await logWalletTxn({ user: fee.account, type: "buyer_fee", amount: -fee.amount, reference: fee.escrow, referenceModel: "Escrow", description: "SELLO buyer fee for a won auction", session });
  return fee.amount;
}
/** The sale did not happen: an unpaid fee ends, and one paid from the wallet goes back. */
export async function cancelBuyerFee(escrow, session, by = null) {
  const fee = await AuctionBuyerFee.findOne({ escrow, status: { $in: ["payable", "paid"] } }).session(session);
  if (!fee) return;
  const back = fee.status === "paid" && fee.method === "wallet";
  if (fee.status === "paid" && !back) return; // Paid outside the wallet: Admin returns it by hand and records it.
  const status = back ? "refunded" : "cancelled";
  const { modifiedCount } = await AuctionBuyerFee.updateOne({ _id: fee._id, status: fee.status }, { $set: { status }, $push: { history: { status, at: new Date(), by, note: "The sale was not completed" } } }, { session });
  if (!modifiedCount || !back) return;
  await changeWalletBalance(fee.account, fee.amount, { session });
  await logWalletTxn({ user: fee.account, type: "buyer_fee_refund", amount: fee.amount, reference: escrow, referenceModel: "Escrow", description: "SELLO buyer fee returned", session });
}
export async function recordBuyerFeeOutside(id, body, by) {
  const reference = String(body?.reference || "").trim().slice(0, 100), status = body?.status;
  if (!["paid", "refunded"].includes(status)) throw refuse("Choose paid or refunded");
  if (reference.length < 3) throw refuse("Enter the payment reference");
  const own = await AuctionBuyerFee.exists({ _id: id, account: by });
  if (own) throw refuse("This is your own account. Another staff member must do this.", 403);
  const fee = await AuctionBuyerFee.findOneAndUpdate({ _id: id, ...(status === "paid" ? { status: "payable" } : { status: "paid", method: "outside" }) }, {
    $set: { status, ...(status === "paid" ? { paidAt: new Date(), method: "outside", reference } : {}) }, $push: { history: { status, at: new Date(), by, note: `Reference ${reference}` } },
  }, { new: true });
  if (!fee) throw refuse("This fee was already updated", 409);
  return fee;
}

// ─── Winner did not pay ─────────────────────────────────────────────────────

/** Uses only the terms the winner accepted. Runs in the same transaction that marks the payment expired. */
export async function applyUnpaidPenalty(escrow, session) {
  await cancelBuyerFee(escrow._id, session);
  const joined = escrow.buyer && await AuctionParticipation.findOne({ user: escrow.buyer, auctionCar: escrow.auctionCar }).session(session).lean();
  if (!joined) return null;
  const deposit = joined.depositStatus === "held" ? joined.deposit : 0;
  const result = penaltyFor(joined.terms.penalty, escrow.amount, deposit);
  if (!result) { await returnDeposits(escrow.auctionCar, session, { only: escrow.buyer }); return null; }

  const lot = await AuctionCar.findById(escrow.auctionCar).select("car").session(session).lean();
  const car = await Car.findById(lot?.car).select("postedBy").session(session).lean();
  const dealer = car?.postedBy && await User.findOne({ _id: car.postedBy, role: { $ne: "admin" } }).select("_id").session(session).lean();
  const shares = dealer ? result : { selloShare: result.deducted, dealerShare: 0 };
  const keep = result.remaining > 0 && !joined.terms.penalty.refundRemaining;
  const review = result.outstanding > 0 || keep;
  const [penalty] = await AuctionPenalty.create([{ escrow: escrow._id, auctionCar: escrow.auctionCar, account: escrow.buyer, dealer: dealer?._id, rule: joined.terms.penalty,
    winningBid: escrow.amount, deposit, ...result, selloShare: shares.selloShare, dealerShare: shares.dealerShare, remainingReturned: result.remaining > 0 && !keep,
    status: review ? "review" : "applied", history: [{ status: review ? "review" : "applied", at: new Date(), note: "The winner did not pay in time" }] }], { session });
  if (deposit) {
    const { modifiedCount } = await AuctionParticipation.updateOne({ _id: joined._id, depositStatus: "held" }, { $set: { depositStatus: keep ? "review" : "used", depositSettledAt: new Date() } }, { session });
    if (!modifiedCount) throw refuse("This deposit was just updated", 409);
    const entry = { user: escrow.buyer, reference: penalty._id, referenceModel: "AuctionPenalty", session };
    const back = keep ? result.deducted : deposit;
    if (back) {
      await changeWalletBalance(escrow.buyer, back, { totals: { totalDepositHeld: -back }, session });
      await logWalletTxn({ ...entry, type: "security_deposit_return", amount: back, description: "Security deposit released to settle an unpaid auction win" });
    }
    if (result.deducted) {
      await changeWalletBalance(escrow.buyer, -result.deducted, { session });
      await logWalletTxn({ ...entry, type: "unpaid_win_penalty", amount: -result.deducted, description: "Penalty: the winning payment was not made in time" });
    }
  }
  if (shares.dealerShare) {
    await changeWalletBalance(dealer._id, shares.dealerShare, { session });
    await logWalletTxn({ user: dealer._id, type: "dealer_compensation", amount: shares.dealerShare, reference: penalty._id, referenceModel: "AuctionPenalty", description: "Compensation: the winner of your vehicle did not pay", session });
  }
  return penalty.toObject();
}

/** Exceptional cases. Every decision needs the Super Admin and a reason. */
export async function decidePenalty(id, body, actor) {
  const { _id: by } = await assertSuperAdmin(actor);
  const reason = readReason(body?.reason), action = body?.action;
  return runInTransaction(async (session) => {
    const row = await AuctionPenalty.findById(id).session(session);
    if (!row) throw refuse("Penalty not found", 404);
    if ([row.account, row.dealer].some((owner) => owner && String(owner) === String(by))) throw refuse("This is your own account. Another staff member must do this.", 403);
    if (row.status === "reversed") throw refuse("This penalty was already reversed", 409);
    const kept = row.remaining > 0 && !row.remainingReturned;
    const entry = { reference: row._id, referenceModel: "AuctionPenalty", session };
    const giveBack = async () => {
      row.remainingReturned = true;
      await changeWalletBalance(row.account, row.remaining, { totals: { totalDepositHeld: -row.remaining }, session });
      await logWalletTxn({ ...entry, user: row.account, type: "security_deposit_return", amount: row.remaining, description: "Rest of the security deposit returned" });
      await AuctionParticipation.updateOne({ user: row.account, auctionCar: row.auctionCar }, { $set: { depositStatus: "used" } }, { session });
    };
    if (action === "return_rest") {
      if (!kept) throw refuse("No deposit is waiting for a decision", 409);
      await giveBack();
    } else if (action === "close_outstanding") {
      if (!row.outstanding || row.status !== "review") throw refuse("Nothing is outstanding", 409);
      row.outstanding = 0;
    } else if (action === "reverse") {
      if (kept) await giveBack();
      if (row.dealerShare) {
        await changeWalletBalance(row.dealer, -row.dealerShare, { session, message: "The Dealer's wallet no longer holds this compensation. Settle it with the Dealer first." });
        await logWalletTxn({ ...entry, user: row.dealer, type: "dealer_compensation", amount: -row.dealerShare, description: "Compensation reversed by SELLO" });
      }
      if (row.deducted) {
        await changeWalletBalance(row.account, row.deducted, { session });
        await logWalletTxn({ ...entry, user: row.account, type: "penalty_reversal", amount: row.deducted, description: "Penalty reversed by SELLO" });
      }
      row.outstanding = 0;
      row.status = "reversed";
    } else throw refuse("Choose a valid decision");
    if (action !== "reverse") row.status = row.outstanding > 0 || (row.remaining > 0 && !row.remainingReturned) ? "review" : "closed";
    row.history.push({ status: action, at: new Date(), by, note: reason });
    row.increment();
    await row.save({ session });
    return row.toObject();
  });
}

// ─── Bidding blocks ─────────────────────────────────────────────────────────

export async function blockBidder(body, by) {
  const reason = readReason(body?.reason), kind = body?.kind, days = Number(body?.days);
  const user = await User.findById(String(body?.user || "")).select("role").lean().catch(() => null);
  if (!user || user.role === "admin") throw refuse("Choose a customer account", 404);
  if (!["temporary", "permanent"].includes(kind)) throw refuse("Choose a temporary or permanent block");
  if (kind === "temporary" && !(Number.isInteger(days) && days >= 1 && days <= 730)) throw refuse("Enter 1 to 730 days");
  if (await activeBlock(user._id)) throw refuse("This account is already blocked", 409);
  return AuctionBlock.create({ user: user._id, kind, reason, by, ...(kind === "temporary" && { until: new Date(Date.now() + days * 86400000) }) });
}
export async function unblockBidder(id, body, by) {
  const row = await AuctionBlock.findOneAndUpdate({ _id: id, liftedAt: null }, { $set: { liftedAt: new Date(), liftedBy: by, liftReason: readReason(body?.reason) } }, { new: true });
  if (!row) throw refuse("This block has already ended", 409);
  return row;
}

/** Deductions on wallet refunds. Zero until the Super Admin approves one. */
export async function refundDeductionPercent(type) {
  const { deductions } = await loadPolicy();
  if (type === "declined_car") return deductions.declinedEnabled ? deductions.declinedPercent : 0;
  return deductions.refundEnabled ? deductions.refundPercent : 0;
}
