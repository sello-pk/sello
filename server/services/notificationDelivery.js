import Notification from "../models/notificationModel.js";
import Logger from "../utils/logger.js";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/** What customers may see now: nothing before its time, nothing after its end, nothing that staff cancelled. */
export const visibleNow = (now = new Date()) => ({ $and: [
  { $or: [{ scheduledFor: null }, { scheduledFor: { $lte: now } }] },
  { $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] },
  { delivery: { $ne: "cancelled" } },
] });

/** Tell open browsers about a notice at once. */
export const pushNotice = (io, notice) => {
  if (!io) return;
  const rooms = notice.recipient ? [`user:${notice.recipient}`] : (notice.targetRole ? [notice.targetRole] : ["individual", "dealer", "admin"]).map((role) => `role:${role}`);
  io.to(rooms).emit("new-notification", { title: notice.title, message: notice.message, actionUrl: notice.actionUrl });
};

/**
 * Runs every minute. A planned notice is already hidden or shown by its time, so customers get it on time even if this
 * job stops for a while. The job records the delivery and tells open browsers.
 */
export async function deliverScheduledNotices(io) {
  for (;;) {
    const now = new Date();
    // Claim first, so two servers never deliver the same notice twice.
    const notice = await Notification.findOneAndUpdate({ delivery: "scheduled", scheduledFor: { $lte: now } },
      { $set: { delivery: "sent", deliveredAt: now } }, { new: true, sort: { scheduledFor: 1 } }).lean();
    if (!notice) return;
    try { pushNotice(io, notice); } catch (error) { Logger.warn("A scheduled notice was shown but not pushed", { notice: String(notice._id), message: error.message }); }
  }
}

/** The folder of the live website. client/scripts/site-release.js writes refresh-status.json there. */
export const SITE_FOLDER = path.resolve(process.env.SELLO_SITE_DIR || "/var/www/sello");
const LATE = 30 * 60_000, DAY = 86_400_000;

/** How the refresh of the website is doing: "not set up", "OK", "late" or "nightly build failed". */
export function websiteState(now = Date.now()) {
  let status;
  try { status = JSON.parse(fs.readFileSync(path.join(SITE_FOLDER, "refresh-status.json"), "utf8")); } catch { return { state: "not set up" }; }
  const since = status.lastGood || status.published;
  if (!since) return { state: "not set up" };
  if (now - Date.parse(since) > LATE) return { state: "late", since, error: status.error || "The refresh job does not run." };
  if (status.nightlyFailed) return { state: "nightly build failed", since: status.nightlyFailed, error: status.nightlyError };
  return { state: "OK", outage: status.outage, ended: status.outageEnded };
}

/**
 * Tells the Admin team, in Admin and by email, when the live website is no longer refreshed or the nightly build failed.
 * Once per problem, again every day that it goes on, and once when it is solved. The API does this, so it also works when the refresh job is dead.
 */
export async function watchWebsite(io, now = Date.now()) {
  const { state, since, error, outage, ended } = websiteState(now);
  // The same problem always gets the same ID, so two servers never tell it twice.
  const id = (key) => createHash("sha1").update(`website:${key}`).digest("hex").slice(0, 24);
  const time = (value) => new Date(value).toLocaleString("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" });
  const tell = async (key, type, title, message) => {
    if (await Notification.exists({ _id: id(key) })) return null;
    try {
      const [notice] = await Notification.create([{ _id: id(key), targetRole: "admin", type, title, message, actionUrl: "/admin/notifications", actionText: "Notifications",
        metadata: { website: true, emailPending: true, emailPermission: "managePlatformSettings" } }]);
      pushNotice(io, notice);
      return notice;
    } catch (failure) { if (failure.code === 11000) return null; throw failure; }
  };
  if (state === "late") return tell(`late:${since}:${Math.floor((now - Date.parse(since)) / DAY)}`, "error", "The website is not being refreshed",
    `The last good refresh was on ${time(since)}. New prices, new vehicles and sold vehicles may be missing in Google's version of the pages. Reason: ${String(error).slice(0, 300)}`);
  if (state === "nightly build failed") return tell(`nightly:${since.slice(0, 10)}`, "warning", "The nightly website build failed",
    `The live website did not change and still works. Tried on ${time(since)}. Reason: ${String(error).slice(0, 300)}`);
  if (state === "OK" && ended && now - Date.parse(ended) < DAY && await Notification.exists({ _id: id(`late:${outage}:0`) }))
    return tell(`solved:${outage}`, "success", "The website is refreshed again", `The refresh works again since ${time(ended)}.`);
  return null;
}
