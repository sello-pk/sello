import { Router } from "express";
import { getPublicSiteStats } from "../services/publicSiteStats.js";

const router = Router();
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
