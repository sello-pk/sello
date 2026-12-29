import { corePageSeo, categorySeoKeys, getCategoryPageSeo } from "../src/utils/corePageSeo.js";
import { cityGuides } from "../src/utils/listingsSeo.js";
import { categorySlug } from "../src/utils/listingUrl.js";
import { getListingsPageCopy, unslugify } from "../src/utils/urlBuilders.js";
import { carCompareHeading, carCompareIntroduction, carCompareTopics } from "../src/utils/carCompareContent.js";
import {
  fuelPricesSeo,
  fuelPricesHeading,
  fuelPricesIntroduction,
  fuelPricesRatesHeading,
  fuelPriceSource,
  fuelPriceGuidesHeading,
  fuelPriceGuidesIntroduction,
  fuelPriceHighlightsHeading,
  fuelPriceGuides,
  highOctaneHeading,
  highOctaneParagraphs,
  fuelPriceFaqHeading,
  fuelPriceFaqs,
  fuelPricesClosing,
} from "../src/utils/fuelPricesContent.js";
/**
 * Build-time SEO shells for money pages that stay SPA at runtime.
 *
 * Writes static HTML with crawlable <title>, meta, canonical, Product/Collection
 * JSON-LD, and a noscript content block — without React SSR (avoids hydration risk).
 *
 * Covered: car detail pages, city landings, listing hubs.
 * Blog/about/contact continue to use render-static-html.js (full prerender).
 *
 * SKIP_SEO_SHELLS=1  — skip entirely (never fails the build)
 * SELLO_VERBOSE=1    — log each written path
 */

import fs from "node:fs";
import path from "node:path";
import { getRouteSeo, staticSeoPaths } from "../src/utils/routeSeo.js";
import { getRobotsForPath } from "../src/utils/seoPolicy.js";
import {
  CLIENT_ROOT,
  API_BASE_URL,
  SITE_URL,
  fetchJson,
} from "./lib/api.js";
import {
  applyPageHead,
  escapeHtml,
  injectNoscriptBlock,
  injectScript,
  safeJson,
  stripHeroPreloads,
  toAbsolute,
} from "./lib/htmlHead.js";

const DIST_ROOT = path.join(CLIENT_ROOT, "dist");
const SKIP = process.env.SKIP_SEO_SHELLS === "1";
const VERBOSE = process.env.SELLO_VERBOSE === "1";
const CONCURRENCY = Math.max(1, Number(process.env.SELLO_CONCURRENCY || 6));

function log(...args) {
  console.log(`[seo-shells] ${new Date().toISOString().slice(11, 19)}`, ...args);
}

function slugify(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function buildCarPath(car) {
  if (!car?._id) return "/listings";
  const id = String(car._id);
  const make = slugify(car.make);
  const model = slugify(car.model);
  const year = car.year || "";
  const city = slugify(car.city || car.location || "");
  if (!make && !model && !year) return `/cars/${id}`;
  const slugParts = [make, model, year, "for-sale-in", city].filter(Boolean);
  return `/cars/${slugParts.join("-")}-${id}`;
}

function carTitle(car) {
  if (car.title) return String(car.title).trim();
  const parts = [car.year, car.make, car.model].filter(Boolean);
  parts.push("for sale");
  if (car.city) parts.push("in", car.city);
  return parts.join(" ");
}

function carDescription(car) {
  if (car.description && String(car.description).trim().length > 40) {
    return String(car.description).replace(/\s+/g, " ").trim().slice(0, 300);
  }
  const price =
    car.price != null ? `PKR ${Number(car.price).toLocaleString()}` : "";
  const parts = [carTitle(car)];
  if (price) parts.push(price);
  if (car.mileage != null) {
    parts.push(`${Number(car.mileage).toLocaleString()} KM`);
  }
  if (car.transmission) parts.push(String(car.transmission));
  if (car.fuelType) parts.push(String(car.fuelType));
  return `${parts.join(" · ")}. Buy or contact the seller on Sello.pk.`.slice(
    0,
    320,
  );
}

function vehicleJsonLd(car, canonical) {
  const availability =
    car.isSold || car.status === "sold"
      ? "https://schema.org/SoldOut"
      : "https://schema.org/InStock";
  const itemCondition =
    car.condition === "New"
      ? "https://schema.org/NewCondition"
      : "https://schema.org/UsedCondition";
  const images = (car.images || [])
    .map((img) => toAbsolute(SITE_URL, img))
    .filter(Boolean);

  const product = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: carTitle(car),
    description: carDescription(car),
    image: images.length ? images : undefined,
    sku: String(car._id),
    brand: { "@type": "Brand", name: car.make || "Unknown" },
    category: car.bodyType || car.vehicleType || "Car",
    itemCondition,
    offers: {
      "@type": "Offer",
      priceCurrency: "PKR",
      price: car.price,
      availability,
      url: canonical,
      seller: { "@type": "Organization", name: "Sello.pk" },
    },
  };

  const breadcrumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
      {
        "@type": "ListItem",
        position: 2,
        name: "Listings",
        item: `${SITE_URL}/listings`,
      },
      {
        "@type": "ListItem",
        position: 3,
        name: carTitle(car),
        item: canonical,
      },
    ],
  };

  return { "@graph": [product, breadcrumb] };
}

function outputPathFor(routePath) {
  const clean = routePath.replace(/^\/+|\/+$/g, "");
  return path.join(DIST_ROOT, clean, "index.html");
}

function writeShell(routePath, transform, { keepHeroPreloads = false } = {}) {
  const shellPath = path.join(DIST_ROOT, "index.html");
  if (!fs.existsSync(shellPath)) {
    throw new Error("dist/index.html missing — run vite build first");
  }
  // A page that render-static-html.js already filled with real content keeps it and only gets its head here.
  const madePath = outputPathFor(routePath);
  const made = routePath !== "/" && fs.existsSync(madePath) ? fs.readFileSync(madePath, "utf8") : "";
  let html = made.includes("sello-prepared-lists") ? made : fs.readFileSync(shellPath, "utf8");
  // Non-home shells must not inherit homepage LCP preloads (wastes bandwidth).
  if (!keepHeroPreloads) html = stripHeroPreloads(html);
  html = transform(html);
  const outPath = outputPathFor(routePath);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, html, "utf8");
  if (VERBOSE) log(`OK ${routePath}`);
  return outPath;
}

async function fetchAllPublicCars() {
  const cars = [];
  let page = 1;
  let pages = 1;
  const limit = 100;
  while (page <= pages && page <= 500) {
    const res = await fetchJson(
      `${API_BASE_URL}/cars?page=${page}&limit=${limit}&includeSold=false`,
    );
    const data = res?.data || {};
    const batch = data.cars || [];
    pages = data.pages || 1;
    for (const car of batch) {
      if (!car?._id) continue;
      if (car.isSold || car.status === "sold" || car.status === "deleted") continue;
      cars.push(car);
    }
    if (!batch.length) break;
    page += 1;
  }
  return cars;
}

async function mapLimit(items, limit, worker) {
  const results = [];
  let index = 0;
  async function run() {
    while (index < items.length) {
      const current = items[index++];
      try {
        results.push({ ok: true, value: await worker(current) });
      } catch (error) {
        results.push({ ok: false, error, item: current });
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length || 1) }, () => run()),
  );
  return results;
}

const LISTING_HUBS = [
  { path: "/listings", ...corePageSeo.listings },
  ...Object.keys(categorySeoKeys).map(slug => ({
    path: `/listings/${slug}`,
    canonical: `${SITE_URL}/listings/${categorySlug(slug)}`,
    ...getCategoryPageSeo(slug),
  })),
  {
    path: "/view-all-brands",
    title: "Car Brands in Pakistan | Browse by Make - Sello.pk",
    description:
      "Explore car brands available on Sello.pk and jump to make and model listings across Pakistan.",
  },
  { path: "/car-estimator", ...corePageSeo.estimator },
  { path: "/car-insurance", ...corePageSeo.insurance },
  {
    path: "/car-compare",
    ...corePageSeo.compare,
    heading: carCompareHeading,
    introduction: carCompareIntroduction,
    noscriptExtra: carCompareTopics.map(({ title, fullContent }) => `<h2>${escapeHtml(title)}</h2><p>${escapeHtml(fullContent)}</p>`).join(""),
  },
  {
    path: "/auctions",
    title: "Bid & Win Deals – Live Car Auctions | Sello.pk",
    description:
      "Join Sello.pk live car auctions. Browse upcoming lots, learn how bidding works, and win vehicles at competitive prices in Pakistan.",
  },
  { path: "/auctions/live", ...corePageSeo.liveAuction },
  {
    path: "/auctions/schedule",
    title: "Auction Schedule | Upcoming Car Auctions - Sello.pk",
    description:
      "See upcoming Sello.pk car auction dates and lots. Plan your bids and inspect vehicles before the live sale.",
  },
  {
    path: "/help-center",
    title: "Help Center | Sello.pk Support",
    description:
      "Get help buying or selling cars on Sello.pk. Find answers about listings, auctions, payments, and account support.",
  },
  {
    path: "/help/faqs",
    title: "FAQs | Buy & Sell Cars on Sello.pk",
    description:
      "Frequently asked questions about buying, selling, and auctioning cars on Sello.pk in Pakistan.",
  },
];

function writeLandingShell({ path: routePath, title, description, keywords, canonical = `${SITE_URL}${routePath}`, heading = title, introduction = description, noscriptExtra = "" }) {
  const collection = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: title,
    description,
    url: canonical,
    isPartOf: { "@type": "WebSite", name: "Sello.pk", url: SITE_URL },
  };
  const breadcrumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
      { "@type": "ListItem", position: 2, name: title, item: canonical },
    ],
  };

  writeShell(routePath, (html) => {
    let out = applyPageHead(html, { title, description, canonical, keywords });
    out = injectScript(
      out,
      "application/ld+json",
      "structured-data",
      safeJson({ "@graph": [collection, breadcrumb] }),
    );
    out = injectNoscriptBlock(
      out,
      `      <article>
        <h1>${escapeHtml(heading)}</h1>
        <p>${escapeHtml(introduction)}</p>
        <p><a href="${SITE_URL}/listings">Browse all listings</a> · <a href="${SITE_URL}/blog">Car blog</a></p>
        ${noscriptExtra}
      </article>`,
    );
    return out.replace(
      "</body>",
      `<!-- seo-shell:${routePath} -->\n  </body>`,
    );
  });
}

function writeCarShell(car) {
  const routePath = buildCarPath(car);
  const canonical = `${SITE_URL}${routePath}`;
  const title = `${carTitle(car)} | Sello.pk`;
  const description = carDescription(car);
  const image = toAbsolute(SITE_URL, car.images?.[0]);
  const price =
    car.price != null ? `PKR ${Number(car.price).toLocaleString()}` : "";

  writeShell(routePath, (html) => {
    let out = applyPageHead(html, {
      title,
      description,
      canonical,
      image,
    });
    out = injectScript(
      out,
      "application/ld+json",
      "structured-data",
      safeJson(vehicleJsonLd(car, canonical)),
    );
    out = injectNoscriptBlock(
      out,
      `      <article>
        <h1>${escapeHtml(carTitle(car))}</h1>
        ${price ? `<p><strong>Price:</strong> ${escapeHtml(price)}</p>` : ""}
        ${car.city ? `<p><strong>Location:</strong> ${escapeHtml(car.city)}</p>` : ""}
        ${car.year ? `<p><strong>Year:</strong> ${escapeHtml(car.year)}</p>` : ""}
        ${car.mileage != null ? `<p><strong>Mileage:</strong> ${escapeHtml(Number(car.mileage).toLocaleString())} KM</p>` : ""}
        ${car.condition ? `<p><strong>Condition:</strong> ${escapeHtml(car.condition)}</p>` : ""}
        <p>${escapeHtml(description)}</p>
        ${image ? `<p><img src="${escapeHtml(image)}" alt="${escapeHtml(carTitle(car))}" width="800" height="600" /></p>` : ""}
        <p><a href="${SITE_URL}/listings">More cars for sale</a> · <a href="${SITE_URL}/contact">Contact Sello</a></p>
      </article>`,
    );
    return out.replace(
      "</body>",
      `<!-- seo-shell:${routePath} -->\n  </body>`,
    );
  });
}

/** Auth / account paths: first HTML must be noindex (SPA meta alone is too late). */
const NOINDEX_SHELLS = [
  {
    path: "/login",
    title: "Login | Sello.pk",
    description: "Sign in to your Sello.pk account.",
  },
  {
    path: "/sign-up",
    title: "Sign Up | Sello.pk",
    description: "Create a Sello.pk account to buy or sell cars.",
  },
  {
    path: "/forgot-password",
    title: "Forgot Password | Sello.pk",
    description: "Reset your Sello.pk account password.",
  },
  {
    path: "/reset-password",
    title: "Reset Password | Sello.pk",
    description: "Choose a new password for your Sello.pk account.",
  },
  {
    path: "/reset-success",
    title: "Password Updated | Sello.pk",
    description: "Your Sello.pk password was updated.",
  },
  {
    path: "/verify-otp",
    title: "Verify OTP | Sello.pk",
    description: "Verify your Sello.pk account with a one-time code.",
  },
  {
    path: "/profile",
    title: "My Profile | Sello.pk",
    description: "Manage your Sello.pk profile.",
  },
  {
    path: "/my-listings",
    title: "My Listings | Sello.pk",
    description: "Manage your vehicle listings on Sello.pk.",
  },
  {
    path: "/saved-cars",
    title: "Saved Cars | Sello.pk",
    description: "View cars you saved on Sello.pk.",
  },
  {
    path: "/my-requests",
    title: "Help Requests | Sello.pk",
    description: "Your help requests to SELLO.",
  },
  {
    path: "/my-chats",
    title: "My Chats | Sello.pk",
    description: "Your Sello.pk conversations.",
  },
  {
    path: "/create-post",
    title: "Create Listing | Sello.pk",
    description: "Create a vehicle listing on Sello.pk.",
  },
  {
    path: "/dealer/dashboard",
    title: "Dealer Dashboard | Sello.pk",
    description: "Dealer tools on Sello.pk.",
  },
];

function writeNoindexShell({ path: routePath, title, description }) {
  const canonical = `${SITE_URL}${routePath}`;
  writeShell(routePath, (html) => {
    let out = applyPageHead(html, {
      title,
      description,
      canonical,
      robots: "noindex, follow",
    });
    out = injectNoscriptBlock(
      out,
      `      <p>${escapeHtml(title)}</p>
      <p><a href="${SITE_URL}/">Back to Sello.pk</a></p>`,
    );
    return out.replace(
      "</body>",
      `<!-- seo-shell-noindex:${routePath} -->\n  </body>`,
    );
  });
}

function writeMissingRouteShells() {
  for (const routePath of staticSeoPaths) {
    // Query parameters determine whether search results are indexable.
    if (routePath === "/search-results" || fs.existsSync(outputPathFor(routePath))) continue;
    const seo = getRouteSeo(routePath);
    const canonical = seo.canonical || `${SITE_URL}${routePath}`;
    if (routePath === "/fuel-prices") {
      writeShell(routePath, (html) => {
        let out = applyPageHead(html, { ...fuelPricesSeo, robots: getRobotsForPath(routePath) });
        const guides = fuelPriceGuides.map(({ title, items, fullContent }) => `
          <section>
            <h3>${escapeHtml(title)}</h3>
            <h4>${escapeHtml(fuelPriceHighlightsHeading)}</h4>
            <ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
            <p>${escapeHtml(fullContent)}</p>
          </section>`).join("");
        const faqs = fuelPriceFaqs.map(({ question, answer }) =>
          `<h3>${escapeHtml(question)}</h3><p>${escapeHtml(answer)}</p>`
        ).join("");
        out = injectNoscriptBlock(out, `<article>
          <h1>${escapeHtml(fuelPricesHeading)}</h1>
          <p>${escapeHtml(fuelPricesIntroduction)}</p>
          <h2>${escapeHtml(fuelPricesRatesHeading)}</h2>
          <p>${escapeHtml(fuelPriceSource)}</p>
          <h2>${escapeHtml(fuelPriceGuidesHeading)}</h2>
          <p>${escapeHtml(fuelPriceGuidesIntroduction)}</p>
          ${guides}
          <h2>${escapeHtml(highOctaneHeading)}</h2>
          ${highOctaneParagraphs.map((text) => `<p>${escapeHtml(text)}</p>`).join("")}
          <h2>${escapeHtml(fuelPriceFaqHeading)}</h2>
          ${faqs}
          <p>${escapeHtml(fuelPricesClosing)}</p>
        </article>`);
        return injectScript(out, "application/ld+json", "structured-data", safeJson({
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: fuelPriceFaqs.map(({ question, answer }) => ({
            "@type": "Question",
            name: question,
            acceptedAnswer: { "@type": "Answer", text: answer },
          })),
        }));
      });
      continue;
    }
    writeShell(routePath, (html) => applyPageHead(html, {
      ...seo,
      canonical,
      robots: seo.robots || getRobotsForPath(routePath),
    }));
  }
}

function writeHomeShell() {
  const { title, description, canonical, keywords } = corePageSeo.home;
  // Patch dist/index.html in place (path "/" → dist/index.html).
  // keepHeroPreloads: homepage owns the LCP image preloads from render-static.
  writeShell(
    "/",
    (html) => {
      let out = applyPageHead(html, { title, description, canonical, keywords });
      out = injectNoscriptBlock(
        out,
        `      <h1>Buy and Sell Used Cars in Pakistan – Sello.pk</h1>
      <p>${escapeHtml(description)}</p>
      <h2>Pakistan's Trusted Automotive Marketplace &amp; Live Auctions</h2>
      <p>Sello is a verified digital car marketplace connecting buyers and sellers across Pakistan with authentic listings, algorithmic car valuation, live auctions, and vehicle verification guides. Browse verified inventory from private sellers and registered dealerships in major cities:</p>
      <ul>
        <li><a href="${SITE_URL}/used-cars/karachi">Used cars in Karachi</a></li>
        <li><a href="${SITE_URL}/used-cars/lahore">Used cars in Lahore</a></li>
        <li><a href="${SITE_URL}/used-cars/islamabad">Used cars in Islamabad</a></li>
        <li><a href="${SITE_URL}/used-cars/rawalpindi">Used cars in Rawalpindi</a></li>
        <li><a href="${SITE_URL}/used-cars/faisalabad">Used cars in Faisalabad</a></li>
      </ul>
      <h2>Automotive Tools &amp; Guides</h2>
      <p>Explore our automotive tools and editorial guides to make smart, informed decisions:</p>
      <p><a href="${SITE_URL}/listings">Browse all car listings</a> · <a href="${SITE_URL}/blog">Automotive Blog &amp; Guides</a> · <a href="${SITE_URL}/vehicle-verification">Online Vehicle Verification Guide</a> · <a href="${SITE_URL}/car-estimator">AI Car Price Estimator</a> · <a href="${SITE_URL}/auctions">Live Auctions</a> · <a href="${SITE_URL}/about">About Sello</a> · <a href="${SITE_URL}/contact">Contact Support</a></p>`,
      );
      return out.replace("</body>", `<!-- seo-shell:/ -->\n  </body>`);
    },
    { keepHeroPreloads: true },
  );
}

function writeNotFoundPage() {
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="robots" content="noindex, follow" />
  <title>Page not found | Sello.pk</title>
  <link rel="canonical" href="${SITE_URL}/" />
  <meta name="description" content="This page is not available on Sello.pk." />
</head>
<body>
  <main>
    <h1>Page not found</h1>
    <p>The page you requested does not exist.</p>
    <p><a href="${SITE_URL}/listings">Browse cars for sale</a> · <a href="${SITE_URL}/">Home</a></p>
  </main>
</body>
</html>`;
  fs.writeFileSync(path.join(DIST_ROOT, "404.html"), html, "utf8");
}

async function main() {
  if (SKIP) {
    log("SKIP_SEO_SHELLS=1 — skipping");
    return;
  }
  if (!fs.existsSync(path.join(DIST_ROOT, "index.html"))) {
    log("dist/index.html missing — skip (run after vite build)");
    return;
  }

  log(`api: ${API_BASE_URL}`);

  // Listing hubs + cities — local data only, always safe
  for (const hub of LISTING_HUBS) {
    writeLandingShell(hub);
  }
  // The prepared cities, and the result pages of other cities that render-static-html.js just made.
  const cityFolder = path.join(DIST_ROOT, "used-cars");
  const citySlugs = new Set([...Object.keys(cityGuides), ...(fs.existsSync(cityFolder) ? fs.readdirSync(cityFolder) : [])]);
  for (const citySlug of citySlugs) {
    // The same title and text as the page itself shows after it has loaded.
    const copy = getListingsPageCopy({ city: cityGuides[citySlug]?.name || unslugify(citySlug) });
    writeLandingShell({
      path: `/used-cars/${citySlug}`,
      title: copy.title.includes("Sello") ? copy.title : `${copy.title} | Sello`,
      description: copy.description,
      heading: copy.title,
    });
  }
  log(`wrote ${LISTING_HUBS.length} hubs + ${citySlugs.size} city shells`);

  // Cars — best-effort; never fail the production build if API is flaky
  try {
    log("fetching public cars for detail shells…");
    const cars = await fetchAllPublicCars();
    log(`public cars: ${cars.length}`);
    const results = await mapLimit(cars, CONCURRENCY, async (car) => {
      writeCarShell(car);
      return car._id;
    });
    const errors = results.filter((r) => !r.ok);
    if (errors.length) {
      for (const e of errors.slice(0, 5)) {
        console.warn(
          `[seo-shells] car shell failed: ${e.error?.message || e.error}`,
        );
      }
    }
    log(
      `✓ car shells: ${results.length - errors.length} ok, ${errors.length} errors`,
    );
  } catch (error) {
    console.warn(
      `[seo-shells] WARN: car shells skipped (${error.message}). Hubs/cities still written.`,
    );
  }

  for (const shell of NOINDEX_SHELLS) {
    writeNoindexShell(shell);
  }
  writeMissingRouteShells();
  // Write the homepage last so its metadata and noscript content stay local.
  writeHomeShell();
  writeNotFoundPage();
  log(
    `✓ home + ${NOINDEX_SHELLS.length} noindex shells + 404.html`,
  );
}

main().catch((error) => {
  console.warn(`[seo-shells] WARN: ${error.message}`);
  process.exit(0);
});
