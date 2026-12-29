import { usageLabel } from "../../client/src/utils/commercialFields.js";
import { cityGuides } from "../../client/src/utils/listingsSeo.js";
import { getListingsPageCopy, unslugify } from "../../client/src/utils/urlBuilders.js";
import { publicRecordFilter } from "../services/publicRecordVisibility.js";
import { cityPattern } from "./helpers.js";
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

function carDescription(car) {
  if (car.description && String(car.description).trim().length > 40) {
    return String(car.description).replace(/\s+/g, " ").trim().slice(0, 300);
  }
  const price =
    car.price != null ? `PKR ${Number(car.price).toLocaleString()}` : "";
  const parts = [carTitle(car)];
  if (price) parts.push(price);
  if (usageLabel(car)) parts.push(usageLabel(car).replace(/ km$/, " KM"));
  if (car.transmission) parts.push(String(car.transmission));
  if (car.fuelType) parts.push(String(car.fuelType));
  return `${parts.join(" · ")}. Buy or contact the seller on Sello.pk.`.slice(
    0,
    320,
  );
}

/** A city page with its own title and vehicles when the build made no file for it. null: no such page. */
export async function buildCityHtml(shellPath, slug) {
  if (!/^[a-z0-9-]{2,60}$/i.test(slug)) return null;
  const name = cityGuides[slug]?.name || unslugify(slug);
  const cars = await Car.find({ $and: [publicRecordFilter(), { city: cityPattern(name), isApproved: { $ne: false }, status: { $nin: ["deleted", "expired"] } }] })
    .select("title make model year price city location status").sort({ status: 1, createdAt: -1 }).limit(36).maxTimeMS(2000).lean();
  if (!cars.length && !cityGuides[slug]) return null;
  const { title, description } = getListingsPageCopy({ city: name });
  const origin = getPublicSiteOrigin(), canonical = `${origin}/used-cars/${slug.toLowerCase()}`;
  let html = updateCanonical(updateTitle(fs.readFileSync(shellPath, "utf8"), title), canonical);
  for (const [key, id, text] of [["name", "description", description], ["property", "og:title", title], ["property", "og:description", description],
    ["name", "twitter:title", title], ["name", "twitter:description", description], ["property", "og:url", canonical], ["name", "twitter:url", canonical]]) html = updateMeta(html, key, id, text);
  const rows = cars.map((car) => `<li><a href="${escapeAttr(buildCarPath(car))}">${escapeHtml(carTitle(car))}</a>${car.price ? `, PKR ${Number(car.price).toLocaleString("en-US")}` : ""}${car.status === "sold" ? ", sold" : ""}</li>`).join("");
  return html.replace(/<div id="root"><\/div>/, () => `<div id="root"><main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p><ul>${rows}</ul></main></div>`);
}

/**
 * @returns {Promise<string|null>} HTML or null to fall back to plain shell
 */
export async function buildCarDetailHtml(shellPath, slugSegment) {
  const id = extractCarIdFromSlug(slugSegment);
  if (!id || !/^[a-f0-9]{24}$/i.test(id)) return null;
  if (!fs.existsSync(shellPath)) return null;

  const car = await Car.findById(id)
    .select(
      "title make model year price images city location status condition fuelType transmission mileage hoursUsed isSold saleInProgress vehicleType bodyType description isApproved",
    )
    .maxTimeMS(2000)
    .lean();
  if (!car) return null;
  if (car.isApproved === false) return null;
  // Sold/deleted cars still get a shell so crawlers see SoldOut, not a soft 200 SPA
  // with wrong generic title — Product availability reflects status below.

  const origin = getPublicSiteOrigin();
  const path = buildCarPath(car);
  const canonical = `${origin}${path}`;
  const title = `${carTitle(car)} | Sello.pk`;
  const description = carDescription(car);
  const image = Array.isArray(car.images) && car.images[0] ? car.images[0] : "";
  const availability =
    car.isSold || car.status === "sold"
      ? "https://schema.org/SoldOut"
      : car.saleInProgress ? "https://schema.org/Reserved" : "https://schema.org/InStock";

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Product",
        name: carTitle(car),
        description,
        image: image || undefined,
        sku: String(car._id),
        brand: { "@type": "Brand", name: car.make || "Unknown" },
        offers: {
          "@type": "Offer",
          priceCurrency: "PKR",
          price: car.price,
          availability,
          url: canonical,
          seller: { "@type": "Organization", name: "Sello.pk" },
        },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: origin },
          {
            "@type": "ListItem",
            position: 2,
            name: "Listings",
            item: `${origin}/listings`,
          },
          {
            "@type": "ListItem",
            position: 3,
            name: carTitle(car),
            item: canonical,
          },
        ],
      },
    ],
  };

  let html = fs.readFileSync(shellPath, "utf8");
  html = updateTitle(html, title);
  html = updateMeta(html, "name", "description", description);
  html = updateMeta(html, "property", "og:title", title);
  html = updateMeta(html, "property", "og:description", description);
  html = updateMeta(html, "name", "twitter:title", title);
  html = updateMeta(html, "name", "twitter:description", description);
  html = updateMeta(html, "name", "twitter:url", canonical);
  html = updateMeta(html, "property", "og:url", canonical);
  if (image) html = updateMeta(html, "property", "og:image", image);
  html = updateCanonical(html, canonical);
  html = html.replace(
    "</head>",
    `<script type="application/ld+json" id="structured-data">${safeJson(jsonLd)}</script>\n</head>`,
  );

  const price =
    car.price != null ? `PKR ${Number(car.price).toLocaleString()}` : "";
  const noscript = `
    <noscript>
      <article>
        <h1>${escapeHtml(carTitle(car))}</h1>
        ${price ? `<p><strong>Price:</strong> ${escapeHtml(price)}</p>` : ""}
        ${car.city ? `<p><strong>Location:</strong> ${escapeHtml(car.city)}</p>` : ""}
        <p>${escapeHtml(description)}</p>
      </article>
    </noscript>`;
  if (html.includes('id="root"')) {
    html = html.replace(/<div id="root"><\/div>/, `${noscript}\n<div id="root"></div>`);
  }

  return html;
}
