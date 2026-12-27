import Settings from "../models/settingsModel.js";
import User from "../models/userModel.js";
import { userHasPermission } from "../middlewares/permissionMiddleware.js";
import { refuse } from "./auctionHolds.js";

/** Settings that protect staff accounts and money. Only the Super Admin changes them. */
export const MONEY_LIMIT_KEY = "moneyApprovalLimit";
export const STAFF_CODE_KEY = "staffLoginCode";

/** Approved by the CEO on 27 December 2026. The Owner can change it in General Settings. */
export const DEFAULT_MONEY_LIMIT = 100000;

/** A refund, sale payment or payout above this amount in PKR needs a second staff member. Exactly this amount does not. */
export async function moneyApprovalLimit() {
  const value = (await Settings.findOne({ key: MONEY_LIMIT_KEY }).lean())?.value;
  return typeof value === "number" && value >= 0 ? value : DEFAULT_MONEY_LIMIT;
}

export const needsSecondPerson = async (amount) => Number(amount) > await moneyApprovalLimit();

export const sameAccount = (a, b) => Boolean(a && b) && String(a._id || a) === String(b._id || b);

/** Staff never decide on their own money. */
export const refuseOwnMoney = (staff, owner) => {
  if (sameAccount(staff, owner)) throw refuse("This is your own account. Another staff member must do this.", 403);
};

/** Signs a suspended or changed account out of chat and live updates at once. A new connection reads the new rights. */
export const endLiveConnections = (req, userId) => req.app?.get("io")?.in(`user:${userId}`).disconnectSockets(true);

/** The first person's confirmation counts only while that person still works here and may still handle money. */
export async function stillHandlesMoney(id) {
  const person = id && await User.findOne({ _id: id, role: "admin", status: "active" }).select("role adminRole roleId permissions status").lean();
  return Boolean(person) && (await userHasPermission(person, "managePayments") || await userHasPermission(person, "manageCommission"));
}

/**
 * Money that staff add to a customer's wallet after checking a payment. Two people are always needed, whatever the amount,
 * so the approval limit can never be used to add money alone.
 * Returns the first person's confirmation to save, or null when the money may move now.
 */
export async function firstConfirmation(staff, { firstApproval }) {
  if (!firstApproval?.by || !await stillHandlesMoney(firstApproval.by)) return { by: staff._id, name: staff.name, at: new Date() };
  if (sameAccount(staff, firstApproval.by)) throw refuse("You confirmed this payment, so another staff member must confirm it too.", 403);
  return null;
}

/** The auction and the membership pages read different error fields. */
const stop = (message, status) => Object.assign(refuse(message, status), { status });

/**
 * A refund above the approval limit. The first person's confirmation is saved on the record and the answer is true: stop, no money moves.
 * False means that the refund may go on.
 */
export async function waitsForSecondRefundPerson(Model, record, staff, amount) {
  if (!await needsSecondPerson(amount)) return false;
  const first = (await Model.findById(record._id).select("refundConfirmation").lean())?.refundConfirmation;
  if (first?.by && await stillHandlesMoney(first.by)) {
    if (sameAccount(staff, first.by)) throw stop("You asked for this refund, so another staff member must confirm it.", 403);
    return false;
  }
  const saved = await Model.updateOne({ _id: record._id, "refundConfirmation.by": first?.by || null }, { $set: { refundConfirmation: { by: staff._id, name: staff.name, at: new Date() } } });
  if (!saved.modifiedCount) throw stop("Another staff member just confirmed this refund. Refresh and look again.", 409);
  return true;
}
export const SECOND_PERSON_MESSAGE = "Saved. No money has moved yet: a second staff member must confirm it.";

/** Who did it, as shown in the wallet history even after the person's name or role changes. */
export const staffStamp = (staff) => ({ actor: staff._id, actorName: staff.name, actorRole: staff.adminRole || "Admin" });

export const staffEmailReady = () => process.env.ENABLE_EMAIL_NOTIFICATIONS !== "false" && Boolean(process.env.SMTP_MAIL && process.env.SMTP_PASSWORD);

/**
 * The emailed code is mandatory for every Admin and staff account (CEO, 27 December 2026). On the live server it never depends on a setting.
 * Only a development computer without email signs in without it. STAFF_LOGIN_CODE=off on the server is the way back in when email fails.
 */
export async function staffLoginCodeOn() {
  if (process.env.STAFF_LOGIN_CODE === "off") return false;
  if (process.env.NODE_ENV === "production" || staffEmailReady()) return true;
  return (await Settings.findOne({ key: STAFF_CODE_KEY }).lean())?.value === true;
}
