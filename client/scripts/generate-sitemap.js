import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { CLIENT_ROOT, SITE_URL, iteratePublishedBlogPages } from "./lib/api.js";
import { createSitemapWriter } from "./lib/sitemapWriter.js";
import { getRobotsForPath, isNoindexRobots } from "../src/utils/seoPolicy.js";
import { cityGuides } from "../src/utils/listingsSeo.js";
import { cleanPath } from "../src/utils/listingUrl.js";
import { brandName, buildListingsSearchUrl, slugify } from "../src/utils/urlBuilders.js";
import { loadVehicles } from "./render-static-html.js";

const { makeSeo, modelSeo } = await import(
  pathToFileURL(path.join(CLIENT_ROOT, "src/utils/listingsSeo.js")).href
);

const PUBLIC_SITEMAP = path.join(CLIENT_ROOT, "public", "sitemap.xml");
const OUTPUT_DIR = process.env.SELLO_SITEMAP_OUTPUT_DIR || path.join(CLIENT_ROOT, "dist");

function now() {
  console.log(`[sitemap] ${new Date().toISOString()}`);
}

function escapeXml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function sitemapLocation(value) {
  try {
    const url = new URL(value.trim().replaceAll("&amp;", "&"));
    url.pathname = cleanPath(url.pathname);
    if (url.origin !== SITE_URL || url.username || url.password || url.hash ||
        isNoindexRobots(getRobotsForPath(url.pathname.toLowerCase(), url.search))) return null;
    return url;
  } catch {
    return null;
  }
}

function toTitleCase(value) {
  return String(value || "")
    .trim()
    .replace(/\w\S*/g, (w) => w.charAt(0).toUpperCase() + w.slice(1));
}

function urlBlock(loc, { lastmod, changefreq = "weekly", priority = "0.7" }) {
  return `  <url>
    <loc>${escapeXml(loc)}</loc>${lastmod ? `\n    <lastmod>${escapeXml(lastmod)}</lastmod>` : ""}
    <changefreq>${changefreq}</changefreq>
    <priority>${priority}</priority>
  </url>`;
}

/** makeSeo / modelSeo keys → canonical /search-results?make=&model= URLs */
function buildMakeModelUrls(hasVehicle) {
  const blocks = [];
  const seen = new Set();

  for (const key of Object.keys(makeSeo || {})) {
    const make = brandName(key);
    if (!hasVehicle(make)) continue;
    const loc = `${SITE_URL}${buildListingsSearchUrl({ make })}`;
    if (seen.has(loc)) continue;
    seen.add(loc);
    blocks.push(
      urlBlock(loc, { changefreq: "daily", priority: "0.8" }),
    );
  }

  for (const key of Object.keys(modelSeo || {})) {
    const parts = String(key).trim().split(/\s+/).filter(Boolean);
    if (parts.length < 2) continue;
    // Multi-word makes that appear in makeSeo
    let make;
    let model;
    if (parts[0] === "mercedes" && parts[1] === "benz") {
      make = "Mercedes Benz";
      model = toTitleCase(parts.slice(2).join(" "));
    } else {
      make = brandName(parts[0]);
      model = toTitleCase(parts.slice(1).join(" "));
    }
    if (!model || !hasVehicle(make, model)) continue;
    const loc = `${SITE_URL}${buildListingsSearchUrl({ make, model })}`;
    if (seen.has(loc)) continue;
    seen.add(loc);
    blocks.push(
      urlBlock(loc, { changefreq: "daily", priority: "0.8" }),
    );
  }

  return blocks;
}

async function main() {
  if (!fs.existsSync(PUBLIC_SITEMAP)) throw new Error(`source sitemap not found: ${PUBLIC_SITEMAP}`);
  const writer = await createSitemapWriter(OUTPUT_DIR, { siteUrl: SITE_URL });
  // Only the bounded static source URLs are retained for duplicate checks.
  // Published articles arrive in pages of at most 100, independent of SSR manifests.
  const staticLocations = new Set();
  try {
    const base = fs.readFileSync(PUBLIC_SITEMAP, "utf8");
    for (const block of base.matchAll(/<url>[^]*?<\/url>/g)) {
      const url = sitemapLocation(block[0].match(/<loc>([^<]+)<\/loc>/)?.[1] || "");
      if (!url || staticLocations.has(url.href) || url.pathname.startsWith("/used-cars/")) continue;
      staticLocations.add(url.href); await writer.add(block[0].replace(/<loc>[^<]*<\/loc>/, `<loc>${escapeXml(url.href)}</loc>`));
    }
    const addStatic = async block => {
      const url = sitemapLocation(block.match(/<loc>([^<]+)<\/loc>/)?.[1] || "");
      if (url && !staticLocations.has(url.href)) { staticLocations.add(url.href); await writer.add(block); }
    };
    await addStatic(urlBlock(`${SITE_URL}/car-inspection`, { changefreq: "weekly", priority: "0.8" }));
    // Google gets a city, a brand and a model only while SELLO has a vehicle for sale there. An empty page is left out until the next one is listed.
    const forSale = (await loadVehicles()).filter((car) => !car.isSold && car.status !== "sold"), same = (one, two) => slugify(one) === slugify(two);
    for (const [slug, { name }] of Object.entries(cityGuides)) if (forSale.some((car) => same(car.city, name))) await addStatic(urlBlock(`${SITE_URL}/used-cars/${slug}`, { changefreq: "daily", priority: "0.9" }));
    // The same rule as the page: the model name has to be part of the vehicle's model.
    const hasVehicle = (make, model) => forSale.some((car) => same(car.make, make) && (!model || String(car.model || "").toLowerCase().includes(model.toLowerCase())));
    for (const block of buildMakeModelUrls(hasVehicle)) await addStatic(block);
    let published = 0;
    for await (const { blogs } of iteratePublishedBlogPages()) {
      for (const blog of blogs) {
        const url = sitemapLocation(`${SITE_URL}/blog/${encodeURIComponent(blog.slug || blog._id)}`);
        if (!url || staticLocations.has(url.href)) continue;
        const rawDate = blog.updatedAt || blog.publishedAt || blog.createdAt;
        const lastmod = rawDate && Number.isFinite(+new Date(rawDate)) ? new Date(rawDate).toISOString() : undefined;
        await writer.add(urlBlock(url.href, { lastmod })); published++;
      }
    }
    const result = await writer.finish();
    now(); console.log(`sitemap: ${result.total} URLs (${published} published blogs), ${result.files} URL files`);
  } catch (error) { await writer.abort(); throw error; }
}

await main();
