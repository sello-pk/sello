import { asyncHandler } from "../middlewares/errorHandler.js";
import { sendBlogSitemap, sendBlogSitemapPage, sendBlogRss } from "../controllers/blogFeedController.js";
import express from "express";
import { sendMetaCarsCsvFeed, sendCarsSitemap } from "../controllers/metaCatalogFeedController.js";

const router = express.Router();

router.get("/feed/cars.csv", sendMetaCarsCsvFeed);
// SEO: XML sitemap of live car detail pages (listed in client/public/robots.txt)
router.get("/sitemap-cars.xml", sendCarsSitemap);

router.get("/sitemap-blogs.xml", asyncHandler(sendBlogSitemap));
router.get("/sitemap-blogs-:page.xml", asyncHandler(sendBlogSitemapPage));
router.get(["/rss.xml", "/blogs/rss.xml"], asyncHandler(sendBlogRss));

export default router;
