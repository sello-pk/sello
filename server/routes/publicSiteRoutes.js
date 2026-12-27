import { Router } from "express";
import { getPublicSiteStats } from "../services/publicSiteStats.js";
import Settings from "../models/settingsModel.js";
import { publicContactEmail, publicContactSettings } from "../services/publicSiteSettings.js";
import { SAVED_SEARCH_KEY } from "../services/savedSearchAlerts.js";
import Logger from "../utils/logger.js";

const router = Router();
let lastWarning = 0;
router.get("/public/site-settings", async (_req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const rows = await Settings.find({ key: { $in: ["officialContactPhone", "contactEmail", SAVED_SEARCH_KEY] } })
      .select("key value _localSeedSource _qaRunPrefix").lean();
    const byKey = (key) => rows.find((row) => row.key === key);
    const data = { ...publicContactSettings(byKey("officialContactPhone"), { database: Settings.db.name, environment: process.env.NODE_ENV }),
      contactEmail: publicContactEmail(byKey("contactEmail")), savedSearchEmails: byKey(SAVED_SEARCH_KEY)?.value === true };
    if (!data.officialContactPhone && Date.now() - lastWarning > 60000) {
      lastWarning = Date.now();
      Logger.warn("Official contact number is empty or invalid. Set officialContactPhone in Admin Settings; public phone and WhatsApp controls are hidden.");
    }
    res.json({ success: true, data });
  } catch {
    res.status(503).json({ success: false, message: "Site contact settings are temporarily unavailable." });
  }
});
router.get("/public/stats", async (_req, res) => {
  try {
    // The service keeps the counts for up to 60 seconds. A second cache in the browser would only make them older.
    res.set("Cache-Control", "no-cache");
    res.json({ success: true, data: await getPublicSiteStats() });
  } catch {
    res.set("Cache-Control", "no-store");
    res.status(503).json({ success: false, message: "Public statistics are temporarily unavailable." });
  }
});
export default router;
