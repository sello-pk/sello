import { Router } from "express";
import { getPublicSiteStats } from "../services/publicSiteStats.js";
import Settings from "../models/settingsModel.js";
import { publicContactSettings } from "../services/publicSiteSettings.js";
import Logger from "../utils/logger.js";

const router = Router();
let lastWarning = 0;
router.get("/public/site-settings", async (_req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const setting = await Settings.findOne({ key: "officialContactPhone" })
      .select("value _localSeedSource _qaRunPrefix").lean();
    const data = publicContactSettings(setting, { database: Settings.db.name, environment: process.env.NODE_ENV });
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
    res.set("Cache-Control", "public, max-age=60");
    res.json({ success: true, data: await getPublicSiteStats() });
  } catch {
    res.set("Cache-Control", "no-store");
    res.status(503).json({ success: false, message: "Public statistics are temporarily unavailable." });
  }
});
export default router;
