/**
 * Emails about new adverts that match a saved search.
 * Off until the Owner turns on "savedSearchEmails" after the CEO's approval. Outside production, emails go only to
 * SAVED_SEARCH_TEST_MAILBOX, so a test can never reach a customer.
 */
import crypto from "node:crypto";
import { commercialFilter } from "../../client/src/utils/commercialFields.js";
import Car from "../models/carModel.js";
import SavedSearch from "../models/savedSearchModel.js";
import Settings from "../models/settingsModel.js";
import User from "../models/userModel.js";
import { getEmailStyles } from "../utils/emailTemplates.js";
import { buildCarAbsoluteUrl, getPublicSiteOrigin } from "../utils/carUrls.js";
import { escapeRegex, sendEmail } from "../utils/helpers.js";
import Logger from "../utils/logger.js";
import { publicRecordFilter } from "./publicRecordVisibility.js";

export const SAVED_SEARCH_KEY = "savedSearchEmails";
export const savedSearchEmailsOn = async () => (await Settings.findOne({ key: SAVED_SEARCH_KEY }).lean())?.value === true;

const HOUR = 60 * 60 * 1000, DAY = 24 * HOUR, LISTED = 10, MAX_TRIES = 5;
const period = (frequency) => frequency === "weekly" ? 7 * DAY : DAY;

// ─── Links in emails ────────────────────────────────────────────────────────
const linkToken = (id, action) => crypto.createHmac("sha256", process.env.JWT_SECRET).update(`saved-search:${action}:${id}`).digest("hex");
const link = (id, action) => `${getPublicSiteOrigin()}/search-results?searchEmail=${action}&id=${id}&key=${linkToken(id, action)}`;

/** Confirm or stop the emails of one search from a link, without signing in. A wrong key changes nothing. */
export async function useEmailLink({ id, action, key }) {
  if (!/^[a-f0-9]{24}$/i.test(String(id)) || !["confirm", "stop"].includes(action) || typeof key !== "string") return null;
  const expected = Buffer.from(linkToken(id, action)), given = Buffer.from(key);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  return SavedSearch.findOneAndUpdate({ _id: id, isActive: true, ...(action === "confirm" && { emailAlerts: true }) },
    { $set: action === "stop" ? { emailAlerts: false } : { alertsConfirmedAt: new Date() } }, { new: true });
}

// ─── Matching ───────────────────────────────────────────────────────────────
const TEXT = ["make", "variant", "condition", "transmission", "fuelType", "city", "vehicleType", "bodyType", "ownerType", "warranty", "country", "regionalSpec"];
const RANGES = [["price", "priceMin", "priceMax"], ["year", "yearMin", "yearMax"], ["mileage", "mileageMin", "mileageMax"]];

/** The same rules as the search page. A list means one of its values. */
export function searchFilter(criteria = {}) {
  const and = [], exact = (value) => new RegExp(`^${escapeRegex(value)}$`, "i");
  for (const field of TEXT) {
    const values = [].concat(criteria[field] ?? []).filter(Boolean);
    if (values.length) and.push({ $or: values.map((value) => ({ [field]: exact(value) })) });
  }
  if (criteria.model) and.push({ model: new RegExp(escapeRegex(criteria.model), "i") });
  if (criteria.search) and.push({ $or: ["title", "make", "model", "description"].map((field) => ({ [field]: new RegExp(escapeRegex(criteria.search), "i") })) });
  for (const [field, min, max] of RANGES) {
    const range = { ...(criteria[min] != null && { $gte: Number(criteria[min]) }), ...(criteria[max] != null && { $lte: Number(criteria[max]) }) };
    if (Object.keys(range).length) and.push({ [field]: range });
  }
  const extra = commercialFilter(criteria);
  if (Object.keys(extra).length) and.push(extra);
  return and;
}

const newMatches = (search) => Car.find({ $and: [
  publicRecordFilter(), ...searchFilter(search.searchCriteria?.toObject?.() ?? search.searchCriteria),
  { status: "active", isApproved: { $ne: false }, isSold: { $ne: true }, saleInProgress: { $ne: true }, postedBy: { $ne: search.user } },
  { createdAt: { $gt: search.alertsFrom || search.createdAt }, _id: { $nin: search.sentCars || [] } },
] }).select("title make model year price city").sort({ createdAt: -1 }).limit(200).lean();

// ─── Emails ─────────────────────────────────────────────────────────────────
const safe = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const page = (title, body) => `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>${title}</title>${getEmailStyles()}</head><body><div class="email-container">
<div class="header"><div class="logo">SELLO</div></div><div class="content">${body}</div></div></body></html>`;
const confirmEmail = (search, user) => page("Confirm your saved search", `<p>Hello ${safe(user.name)},</p><p>You asked for emails about new adverts for "${safe(search.name)}".</p>
<p><a href="${link(search._id, "confirm")}">Confirm these emails</a></p><p>If this was not you, do nothing. You will get no more emails.</p>`);
const matchesEmail = (search, user, cars) => page("New adverts for your search", `<p>Hello ${safe(user.name)},</p><p>${cars.length} new ${cars.length === 1 ? "advert matches" : "adverts match"} "${safe(search.name)}":</p>
<ul>${cars.slice(0, LISTED).map((car) => `<li><a href="${buildCarAbsoluteUrl(car)}">${safe(car.title || `${car.make} ${car.model} ${car.year}`)}</a>, PKR ${Number(car.price || 0).toLocaleString("en-PK")}, ${safe(car.city)}</li>`).join("")}</ul>
${cars.length > LISTED ? `<p>And ${cars.length - LISTED} more on SELLO.</p>` : ""}<p><a href="${link(search._id, "stop")}">Stop these emails</a></p>`);

/** Real customers are written to only on the live server. Anywhere else the test mailbox gets the email, or nobody. */
const recipient = (user) => process.env.NODE_ENV === "production" ? user.email : process.env.SAVED_SEARCH_TEST_MAILBOX || null;
const deliver = async (user, subject, html) => {
  const to = recipient(user);
  if (!to) throw new Error("No test mailbox is set, so nothing was sent");
  const sent = await sendEmail(to, subject, html);
  if (!sent?.actuallySent) throw new Error("The email was not sent");
};

/** One round. Each search is claimed first, so two servers or an overlapping run never send the same email twice. */
export async function sendSavedSearchAlerts(now = new Date()) {
  const result = { checked: 0, sent: 0, failed: 0 };
  if (!await savedSearchEmailsOn()) return { ...result, off: true };
  const due = { isActive: true, emailAlerts: true, $or: [{ nextAlertAt: null }, { nextAlertAt: { $lte: now } }] };
  for (const { _id } of await SavedSearch.find(due).select("_id").limit(5000).lean()) {
    // If the server stops now, the search is tried again in an hour.
    const search = await SavedSearch.findOneAndUpdate({ _id, ...due }, { $set: { nextAlertAt: new Date(+now + HOUR) } }, { new: true });
    if (!search) continue;
    result.checked++;
    const done = (changes = {}) => SavedSearch.updateOne({ _id }, { $set: { nextAlertAt: new Date(+now + period(search.alertFrequency)), alertFailures: 0, ...changes } });
    try {
      const user = await User.findOne({ _id: search.user, status: "active", deletedAt: null }).select("name email isEmailVerified").lean();
      if (!user) { await SavedSearch.updateOne({ _id }, { $set: { emailAlerts: false } }); continue; }
      if (!user.isEmailVerified && !search.alertsConfirmedAt) {
        // The address was never confirmed, so the owner of the mailbox must agree first. This is asked once.
        if (!search.confirmationSentAt) { await deliver(user, "Confirm your SELLO saved search", confirmEmail(search, user)); await done({ confirmationSentAt: now }); result.sent++; } else await done();
        continue;
      }
      const cars = await newMatches(search);
      if (!cars.length) { await done(); continue; }
      await deliver(user, `${cars.length} new on SELLO: ${String(search.name).replace(/[\r\n]+/g, " ")}`, matchesEmail(search, user, cars));
      await SavedSearch.updateOne({ _id }, { $push: { sentCars: { $each: cars.map((car) => car._id), $slice: -2000 } } });
      await done({ lastAlertSent: now });
      result.sent++;
    } catch (error) {
      result.failed++;
      const failures = (search.alertFailures || 0) + 1;
      Logger.error("Saved search email failed", { search: String(_id), attempt: failures, message: error.message });
      // Hourly tries first, then once in each period.
      await SavedSearch.updateOne({ _id }, { $set: { alertFailures: failures, ...(failures >= MAX_TRIES && { nextAlertAt: new Date(+now + period(search.alertFrequency)) }) } });
    }
  }
  return result;
}
