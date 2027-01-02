import { cityGuides, getListingsSeoForParams, makeSeo } from "../../client/src/utils/listingsSeo.js";
import { vehicleArticle, vehicleGraph, vehicleSeo } from "../../client/src/utils/vehicleSeo.js";
import { brandName, buildListingsSearchUrl, getListingsPageCopy, unslugify } from "../../client/src/utils/urlBuilders.js";
import { PUBLIC_SELLER_SELECT, publicListing, publicRecordFilter } from "../services/publicRecordVisibility.js";
import { cityPattern, escapeRegex } from "./helpers.js";
import { corePageSeo, getCategoryPageSeo } from "../../client/src/utils/corePageSeo.js";
import { CATEGORY_TYPES, categorySlug } from "../../client/src/utils/listingUrl.js";
/**
 * Inject crawlable meta + Product JSON-LD into the SPA shell for a car.
 * Used when Express serves the client and a build-time shell is missing.
 */

import fs from "node:fs";
import Car from "../models/carModel.js";
import {
  buildCarPath,
  extractCarIdFromSlug,
  getPublicSiteOrigin,
} from "./carUrls.js";

/**
 * Minimal HTML for unknown /cars/:slug when no shell and DB miss.
 * Must be noindex and HTTP 404 at the Express layer (see app.js).
 */
export function listingNotFoundHtml(slugSegment = "") {
  const origin = getPublicSiteOrigin();
  const safeSlug = escapeAttr(String(slugSegment || "").slice(0, 120));
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="robots" content="noindex, follow" />
  <title>Listing not found | Sello.pk</title>
  <link rel="canonical" href="${escapeAttr(origin)}/listings" />
  <meta name="description" content="This vehicle listing is unavailable on Sello.pk." />
</head>
<body>
  <main>
    <h1>Listing not found</h1>
    <p>This vehicle is not available. It may have been removed or the link is incorrect.</p>
    <p><a href="${escapeAttr(origin)}/listings">Browse cars for sale</a></p>
    <!-- slug=${safeSlug} -->
  </main>
</body>
</html>`;
}

function escapeAttr(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeHtml(value) {
  return escapeAttr(value);
}

function safeJson(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

function updateTitle(html, title) {
  const tag = `<title>${escapeAttr(title)}</title>`;
  if (/<title>[\s\S]*?<\/title>/.test(html)) {
    return html.replace(/<title>[\s\S]*?<\/title>/, () => tag);
  }
  return html.replace("</head>", `${tag}\n</head>`);
}

function updateMeta(html, attrKey, attrValue, content) {
  if (!content) return html;
  const re = new RegExp(`(<meta[^>]*${attrKey}="${attrValue}"[^>]*)`);
  if (re.test(html)) {
    return html.replace(re, (match) =>
      match.replace(/content="[^"]*"/, () => `content="${escapeAttr(content)}"`),
    );
  }
  return html.replace(
    "</head>",
    () => `<meta ${attrKey}="${attrValue}" content="${escapeAttr(content)}" />\n</head>`,
  );
}

function updateCanonical(html, href) {
  const re = /(<link[^>]*rel="canonical"[^>]*)(\s*)\/?>/;
  if (re.test(html)) {
    return html.replace(re, (m, prefix) =>
      prefix.includes("href=")
        ? `${prefix.replace(/(href=")[^"]*(")/, `$1${escapeAttr(href)}$2`)} />`
        : `${prefix} href="${escapeAttr(href)}" />`,
    );
  }
  return html.replace(
    "</head>",
    `<link rel="canonical" href="${escapeAttr(href)}" />\n</head>`,
  );
}

function carTitle(car) {
  if (car.title) return String(car.title).trim();
  return [car.year, car.make, car.model, "for sale", car.city && `in ${car.city}`]
    .filter(Boolean)
    .join(" ");
}

/** A list page as plain HTML with its own title and its first vehicles. The app takes its place as soon as it has loaded. */
async function buildLandingHtml(shellPath, { where, title, description, heading, address, needsVehicle }) {
  const cars = await Car.find({ $and: [publicRecordFilter(), where, { isApproved: { $ne: false }, status: { $nin: ["deleted", "expired"] } }] })
    .select("title make model year price city location status isSold").sort({ status: 1, createdAt: -1 }).limit(36).maxTimeMS(2000).lean();
  if (!cars.length && needsVehicle) return null;
  const canonical = `https://sello.pk${address}`, isSold = (car) => car.isSold || car.status === "sold";
  let html = updateCanonical(updateTitle(fs.readFileSync(shellPath, "utf8"), title.includes("Sello") ? title : `${title} | Sello`), canonical);
  for (const [key, id, text] of [["name", "description", description], ["property", "og:title", title], ["property", "og:description", description],
    ["name", "twitter:title", title], ["name", "twitter:description", description], ["property", "og:url", canonical], ["name", "twitter:url", canonical],
    ["name", "robots", cars.some((car) => !isSold(car)) ? "" : "noindex, follow"]]) html = updateMeta(html, key, id, text);
  const rows = cars.map((car) => `<li><a href="${escapeAttr(buildCarPath(car))}">${escapeHtml(carTitle(car))}</a>${car.price ? `, PKR ${Number(car.price).toLocaleString("en-US")}` : ""}${isSold(car) ? ", sold" : ""}</li>`).join("");
  return html.replace(/<div id="root"><\/div>/, () => `<div id="root"><main class="mx-auto max-w-5xl px-4 py-6"><h1 class="text-2xl font-bold text-gray-900">${escapeHtml(heading)}</h1><p class="mt-2">${escapeHtml(description)}</p><ul class="mt-4 space-y-2">${rows}</ul></main></div>`);
}

/** A city without a prepared file. null: SELLO has no page for it. */
export async function buildCityHtml(shellPath, slug) {
  if (!/^[a-z0-9-]{2,60}$/i.test(slug)) return null;
  const name = cityGuides[slug]?.name || unslugify(slug);
  return buildLandingHtml(shellPath, { where: { city: cityPattern(name) }, ...getListingsPageCopy({ city: name }), heading: `Used cars for sale in ${name}`,
    address: `/used-cars/${slug.toLowerCase()}`, needsVehicle: !cityGuides[slug] });
}

/** /search-results?make=Suzuki, with or without a model. Any other search gives null, and the app shows it as before. */
export async function buildBrandHtml(shellPath, query = {}) {
  const keys = Object.keys(query).filter((key) => query[key]), { make, model } = query;
  if (!make || keys.some((key) => !["make", "model"].includes(key)) || [make, model].some((value) => value && (typeof value !== "string" || value.length > 60))) return null;
  const brand = brandName(make), name = [brand, model].filter(Boolean).join(" "), copy = getListingsPageCopy({ make: brand, model }), seo = getListingsSeoForParams({ make, model });
  return buildLandingHtml(shellPath, { where: { make: new RegExp(`^${escapeRegex(brand)}$`, "i"), ...(model && { model: new RegExp(escapeRegex(model), "i") }) },
    title: seo?.seoTitle || copy.title, description: seo?.seoDescription || copy.description, heading: `Used ${name} for sale in Pakistan`, address: buildListingsSearchUrl({ make, model }) });
}

/**
 * One vehicle as complete HTML, for a vehicle that has no prepared file yet.
 * @returns {Promise<string|{redirect:string}|null>} the page, the right address for an old link, or null when there is no such vehicle
 */
export async function buildCarDetailHtml(shellPath, slugSegment) {
  const id = extractCarIdFromSlug(slugSegment);
  if (!/^[a-f0-9]{24}$/i.test(id)) {
    // /cars/bmw is an old brand address. The brand page has another one.
    const make = String(slugSegment).toLowerCase().replace(/-/g, " ");
    return Object.hasOwn(makeSeo, make) ? { redirect: buildListingsSearchUrl({ make: brandName(make) }) } : null;
  }
  const found = await Car.findOne({ $and: [{ _id: id, status: { $ne: "deleted" }, isApproved: { $ne: false } }, publicRecordFilter()] })
    .populate("postedBy", PUBLIC_SELLER_SELECT).maxTimeMS(2000).lean();
  if (!found) return null;
  const car = publicListing(found), path = buildCarPath(car);
  if (path !== `/cars/${slugSegment}`) return { redirect: path };
  const { title, description, canonical, image } = vehicleSeo(car);
  let html = updateCanonical(updateTitle(fs.readFileSync(shellPath, "utf8"), title), canonical);
  for (const [key, name, content] of [["name", "description", description], ["property", "og:title", title], ["property", "og:description", description],
    ["property", "og:url", canonical], ["property", "og:image", image], ["name", "twitter:title", title], ["name", "twitter:description", description],
    ["name", "twitter:url", canonical], ["name", "twitter:image", image], ["name", "robots", car.status === "expired" ? "noindex, follow" : ""]]) html = updateMeta(html, key, name, content);
  html = html.replace("</head>", () => `<script type="application/ld+json" id="structured-data">${safeJson(vehicleGraph(car))}</script>\n</head>`);
  return html.replace(/<div id="root"><\/div>/, () => `<div id="root">${vehicleArticle(car)}</div>`);
}

/**
 * A /listings or /listings/<category> page (incl. ?page=N) as crawlable HTML.
 * Self-contained (does not touch buildLandingHtml). null -> app.js sends 404 (no soft-404).
 * Only runs when nginx routes the request to Express (see deploy note).
 */
export async function buildListingsPageHtml(shellPath, { category = "", page = 1 } = {}) {
  const slug = category ? categorySlug(category) : "";
  if (category && !Object.hasOwn(CATEGORY_TYPES, slug)) return null;
  const PAGE = 36, current = Math.max(1, parseInt(page, 10) || 1), skip = (current - 1) * PAGE;
  const where = slug ? { vehicleType: CATEGORY_TYPES[slug] } : {};
  const filter = { $and: [publicRecordFilter(), where, { isApproved: { $ne: false }, status: { $nin: ["deleted", "expired"] } }] };
  const cars = await Car.find(filter)
    .select("title make model year price city location status isSold")
    .sort({ status: 1, createdAt: -1 }).skip(skip).limit(PAGE).maxTimeMS(2000).lean();
  if (!cars.length && current > 1) return null;
  const total = await Car.countDocuments(filter).maxTimeMS(2000);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  if (current > pages) return null;
  const seo = (slug ? getCategoryPageSeo(slug) : corePageSeo.listings) || corePageSeo.listings;
  const address = slug ? `/listings/${slug}` : "/listings";
  const withPage = (n) => (n > 1 ? `${address}?page=${n}` : address);
  const canonical = `https://sello.pk${withPage(current)}`;
  const isSold = (car) => car.isSold || car.status === "sold";
  const title = `${seo.title}${current > 1 ? ` \u2013 Page ${current}` : ""}`;
  let html = updateCanonical(updateTitle(fs.readFileSync(shellPath, "utf8"), title.includes("Sello") ? title : `${title} | Sello`), canonical);
  for (const [k, id, t] of [["name", "description", seo.description], ["property", "og:title", title], ["property", "og:description", seo.description], ["name", "twitter:title", title], ["name", "twitter:description", seo.description], ["property", "og:url", canonical], ["name", "twitter:url", canonical], ["name", "robots", cars.some((c) => !isSold(c)) ? "" : "noindex, follow"]]) html = updateMeta(html, k, id, t);
  const rows = cars.map((car) => `<li><a href="${escapeAttr(buildCarPath(car))}">${escapeHtml(carTitle(car))}</a>${car.price ? `, PKR ${Number(car.price).toLocaleString("en-US")}` : ""}${isSold(car) ? ", sold" : ""}</li>`).join("");
  const nav = `<nav class="mt-6 flex gap-4">${current > 1 ? `<a rel="prev" href="${escapeAttr(withPage(current - 1))}">Previous</a>` : ""}${current < pages ? `<a rel="next" href="${escapeAttr(withPage(current + 1))}">Next</a>` : ""}</nav>`;
  return html.replace(/<div id="root"><\/div>/, () => `<div id="root"><main class="mx-auto max-w-5xl px-4 py-6"><h1 class="text-2xl font-bold text-gray-900">${escapeHtml(seo.title)}${current > 1 ? ` \u2014 Page ${current}` : ""}</h1><p class="mt-2">${escapeHtml(seo.description)}</p><ul class="mt-4 space-y-2">${rows}</ul>${nav}</main></div>`);
}
