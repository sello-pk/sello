import { AuctionCar, Escrow } from "../models/auctionModel.js";
import { BusinessMembership } from "../models/businessMembershipModel.js";
import { FEE_ACCOUNT_TYPES, FEE_CHANNELS, SaleFee, SaleFeeSetting } from "../models/saleFeeModel.js";
import User from "../models/userModel.js";
import { parseMoney, refuse } from "./auctionHolds.js";

const pkr = (value) => `PKR ${Number(value).toLocaleString("en-PK")}`;
const vehicleName = (car) => [car?.year, car?.make, car?.model].filter(Boolean).join(" ") || car?.title || "Vehicle";

/** Dealer means an approved dealer right now. Everyone else, except staff, is a Normal User. */
export async function feeAccountType(user, session = null) {
  if (!user || user.role === "admin") return null;
  if (user.role !== "dealer") return "normal_user";
  const approved = user.dealerInfo?.verified ||
    await BusinessMembership.exists({ owner: user._id, kind: "dealer", verification: "approved" }).session(session);
  return approved ? "dealer" : "normal_user";
}

/** A complete, switched-on rule or null. An incomplete rule never charges anyone. */
export const usableRule = (rule) => {
  if (!rule?.enabled || !rule.approvalReference || (rule.effectiveFrom && new Date(rule.effectiveFrom) > new Date())) return null;
  if (rule.model === "percent") return rule.percent > 0 && rule.percent <= 100 ? rule : null;
  return rule.model === "fixed" && rule.fixedPkr > 0 ? rule : null;
};
export async function activeFeeRule(accountType, channel, session = null) {
  if (!accountType) return null;
  const setting = await SaleFeeSetting.findOne({ accountType }).session(session).lean();
  const rule = usableRule(setting?.rules?.find((row) => row.channel === channel));
  return rule ? { accountType, channel, model: rule.model, percent: rule.percent, fixedPkr: rule.fixedPkr } : null;
}

/** Whole rupees, rounded to the nearest one. A percentage needs a confirmed sale amount. */
export const calculateSaleFee = (rule, saleAmount) => rule.model === "fixed" ? rule.fixedPkr
  : parseMoney(saleAmount) ? Math.round(saleAmount * rule.percent / 100) : null;

export const describeFee = (rule) => rule.model === "fixed" ? pkr(rule.fixedPkr) : `${rule.percent}% of the sale price`;

/** The fee this account would owe for a sale, so it is always shown before the sale is confirmed. */
export async function feeForAccount(user, channel) {
  return activeFeeRule(await feeAccountType(user), channel);
}

const record = async (entry, session) => {
  await SaleFee.init();
  const existing = await SaleFee.findOne({ saleKey: entry.saleKey }).session(session);
  if (existing) return existing;
  const [fee] = await SaleFee.create([{ ...entry,
    history: [{ status: entry.status, at: new Date(), amount: entry.amount, saleAmount: entry.saleAmount, note: entry.note }] }], { session });
  return fee;
};

/** A vehicle sold through a SELLO Auction belongs to the auction channel, so its listing is never charged too. */
const soldInAuction = async (car, session) => {
  const lots = await AuctionCar.find({ car, status: "sold" }).session(session).distinct("_id");
  return lots.length > 0 && Boolean(await Escrow.exists({ auctionCar: { $in: lots }, status: { $in: ["pending", "in_escrow", "disputed", "released"] } }).session(session));
};

/** Called when a seller, who was shown the fee, marks a listing as sold. Admin confirms the sale amount before it is payable. */
export async function recordMarketplaceFee({ car, saleAmount, rule }, session) {
  const seller = await User.findById(car.postedBy).select("role status dealerInfo").session(session).lean();
  const type = await feeAccountType(seller, session);
  if (!rule || type !== rule.accountType || await soldInAuction(car._id, session)) return null;
  const amount = calculateSaleFee(rule, saleAmount);
  return record({ ...rule, account: seller._id, car: car._id, vehicle: vehicleName(car), saleAmount: parseMoney(saleAmount), amount,
    status: "pending", saleKey: `car:${car._id}`, note: "Seller marked the listing as sold" }, session);
}

/**
 * Called once, when the money of a successful auction sale is released. Only a seller who accepted the fee when
 * submitting the vehicle is charged. If the account type changed since then, Admin must check the charge first.
 */
export async function recordAuctionFee({ lot, escrow }, session) {
  const terms = lot?.saleFeeTerms;
  const seller = terms?.acceptedAt && lot.car?.postedBy &&
    await User.findById(lot.car.postedBy).select("role status dealerInfo").session(session).lean();
  if (!seller) return null;
  const current = await activeFeeRule(await feeAccountType(seller, session), "auction", session);
  if (!current) return null;
  const sameType = current.accountType === terms.accountType;
  const rule = sameType ? { ...current, model: terms.model, percent: terms.percent, fixedPkr: terms.fixedPkr } : current;
  return record({ ...rule, account: seller._id, car: lot.car._id, auctionCar: lot._id, escrow: escrow._id, vehicle: vehicleName(lot.car),
    saleAmount: escrow.amount, amount: calculateSaleFee(rule, escrow.amount), status: sameType ? "payable" : "pending",
    saleKey: `lot:${lot._id}`, note: "Auction sale completed" }, session);
}

/** The seller put the vehicle back on sale, so an unpaid charge ends. A paid one stays for Admin to decide. */
export const reverseMarketplaceFee = (car, by, session = null) => SaleFee.updateOne(
  { saleKey: `car:${car}`, status: { $in: ["pending", "payable"] } },
  { $set: { status: "reversed" }, $unset: { saleKey: 1 },
    $push: { history: { status: "reversed", at: new Date(), by, note: "The vehicle was put back on sale" } } }, { session });

const emptyRule = (channel) => ({ channel, enabled: false, model: null, percent: null, fixedPkr: null, approvalReference: "", effectiveFrom: null });
export async function getFeeSettings() {
  const saved = await SaleFeeSetting.find().populate("history.by", "name").lean();
  return Object.fromEntries(FEE_ACCOUNT_TYPES.map((accountType) => {
    const row = saved.find((setting) => setting.accountType === accountType);
    return [accountType, {
      rules: FEE_CHANNELS.map((channel) => ({ ...emptyRule(channel), ...row?.rules.find((rule) => rule.channel === channel) })),
      history: [...(row?.history || [])].reverse().slice(0, 50),
    }];
  }));
}

export async function saveFeeRule(accountType, channel, body, by) {
  if (!FEE_ACCOUNT_TYPES.includes(accountType) || !FEE_CHANNELS.includes(channel)) throw refuse("Choose a valid account type and sale type");
  const { enabled, model } = body || {};
  if (typeof enabled !== "boolean") throw refuse("Choose whether the fee is on or off");
  if (model != null && model !== "" && !["percent", "fixed"].includes(model)) throw refuse("Choose a percentage or a fixed amount");
  const given = (value) => value !== undefined && value !== null && value !== "";
  const rule = { channel, enabled, updatedAt: new Date(), approvalReference: String(body.approvalReference || "").trim().slice(0, 200) };
  if (model) rule.model = model;
  if (given(body.percent)) {
    rule.percent = Number(body.percent);
    if (!(rule.percent > 0 && rule.percent <= 100) || Math.abs(Math.round(rule.percent * 100) - rule.percent * 100) > 1e-6) {
      throw refuse("The percentage must be above 0, at most 100, with up to two decimals");
    }
  }
  if (given(body.fixedPkr)) {
    rule.fixedPkr = parseMoney(body.fixedPkr);
    if (!rule.fixedPkr) throw refuse("The fixed fee must be a whole amount in PKR");
  }
  if (given(body.effectiveFrom)) {
    rule.effectiveFrom = new Date(body.effectiveFrom);
    if (Number.isNaN(+rule.effectiveFrom)) throw refuse("Enter a valid start date");
  }
  if (enabled) {
    if (!rule.model || (rule.model === "percent" ? !rule.percent : !rule.fixedPkr)) throw refuse("Enter the fee before turning it on");
    if (rule.approvalReference.length < 5) throw refuse("Write who approved this fee and when before turning it on");
  }
  await SaleFeeSetting.init();
  await SaleFeeSetting.updateOne({ accountType }, { $setOnInsert: { accountType } }, { upsert: true });
  const { updatedAt: at, ...change } = rule;
  const setting = await SaleFeeSetting.findOne({ accountType });
  setting.rules = [...setting.rules.filter((row) => row.channel !== channel), rule];
  setting.history.push({ ...change, at, by });
  try { await setting.save(); } catch (error) {
    if (error.name === "VersionError") throw refuse("These fees were just changed. Refresh and try again.", 409);
    throw error;
  }
  return (await getFeeSettings())[accountType];
}

const NEXT = { pending: ["payable", "waived", "reversed"], payable: ["paid", "waived", "reversed"], paid: ["reversed"], waived: ["reversed"], reversed: [] };
export async function changeFeeStatus(id, body, by, checkOwner = () => {}) {
  const status = body?.status;
  const note = String(body?.note || "").trim().slice(0, 500);
  const current = await SaleFee.findById(id);
  if (!current) throw refuse("Fee not found", 404);
  checkOwner(current.account);
  if (!NEXT[current.status].includes(status)) throw refuse(`A ${current.status} fee cannot become ${status}`);
  if (["waived", "reversed"].includes(status) && note.length < 3) throw refuse("Write a short reason");
  const set = { status };
  if (status === "payable") {
    set.saleAmount = parseMoney(body.saleAmount ?? current.saleAmount);
    if (!set.saleAmount) throw refuse("Enter the confirmed sale amount in PKR");
    set.amount = calculateSaleFee(current, set.saleAmount);
  }
  if (status === "paid") {
    set.paymentReference = String(body.paymentReference || "").trim().slice(0, 100);
    if (set.paymentReference.length < 3) throw refuse("Enter the payment reference");
  }
  const fee = await SaleFee.findOneAndUpdate({ _id: id, status: current.status }, {
    $set: set, ...(status === "reversed" ? { $unset: { saleKey: 1 } } : {}),
    $push: { history: { status, at: new Date(), by, amount: set.amount ?? current.amount, saleAmount: set.saleAmount ?? current.saleAmount,
      note: [note, set.paymentReference && `Reference ${set.paymentReference}`].filter(Boolean).join(" · ") } },
  }, { new: true });
  if (!fee) throw refuse("This fee was just updated. Refresh and try again.", 409);
  return fee;
}
