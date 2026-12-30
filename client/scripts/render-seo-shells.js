import { corePageSeo, categorySeoKeys, getCategoryPageSeo, inspectionFaqs, inspectionPageSeo, inspectionSteps } from "../src/utils/corePageSeo.js";
import { categorySlug, cleanPath } from "../src/utils/listingUrl.js";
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
 * Covered: tools, hubs and account pages. Lists, cities and vehicles are made by render-static-html.js.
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
} from "./lib/api.js";
import {
  applyPageHead,
  escapeHtml,
  injectNoscriptBlock,
  injectScript,
  safeJson,
  stripHeroPreloads,
} from "./lib/htmlHead.js";

const DIST_ROOT = path.join(CLIENT_ROOT, "dist");
const SKIP = process.env.SKIP_SEO_SHELLS === "1";
const VERBOSE = process.env.SELLO_VERBOSE === "1";
const CONCURRENCY = Math.max(1, Number(process.env.SELLO_CONCURRENCY || 6));

function log(...args) {
  console.log(`[seo-shells] ${new Date().toISOString().slice(11, 19)}`, ...args);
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
  // A page that render-static-html.js already made with its real content and its own head stays as it is.
  const madePath = outputPathFor(routePath);
  const made = routePath !== "/" && fs.existsSync(madePath) ? fs.readFileSync(madePath, "utf8") : "";
  if (made.includes("sello-prepared-lists")) return madePath;
  // The homepage words belong to the homepage only.
  const plain = path.join(DIST_ROOT, "app-shell.html");
  let html = fs.readFileSync(routePath !== "/" && fs.existsSync(plain) ? plain : shellPath, "utf8");
  // Non-home shells must not inherit homepage LCP preloads (wastes bandwidth).
  if (!keepHeroPreloads) html = stripHeroPreloads(html);
  html = transform(html);
  const outPath = outputPathFor(routePath);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, html, "utf8");
  if (VERBOSE) log(`OK ${routePath}`);
  return outPath;
}

const LISTING_HUBS = [
  { path: "/listings", ...corePageSeo.listings },
  ...Object.keys(categorySeoKeys).filter((slug) => categorySlug(slug) === slug).map(slug => ({
    path: `/listings/${slug}`,
    canonical: `${SITE_URL}/listings/${categorySlug(slug)}`,
    ...getCategoryPageSeo(slug),
  })),
  {
    path: "/view-all-brands",
    title: "All Car Brands in Pakistan | Browse Makes – Sello.pk",
    description:
      "Explore car brands available on Sello.pk and jump to make and model listings across Pakistan.",
  },
  { path: "/car-estimator", ...corePageSeo.estimator },
  { path: "/car-insurance", ...corePageSeo.insurance },
  {
    path: "/car-inspection",
    ...inspectionPageSeo,
    heading: "Get your vehicle checked by an expert",
    noscriptExtra: `<h2>How it works</h2><ol>${inspectionSteps.map(([name, text]) => `<li>${escapeHtml(name)}. ${escapeHtml(text)}</li>`).join("")}</ol>${inspectionFaqs.map(({ q, a }) => `<h2>${escapeHtml(q)}</h2><p>${escapeHtml(a)}</p>`).join("")}`,
  },
  {
    path: "/car-compare",
    ...corePageSeo.compare,
    heading: carCompareHeading,
    introduction: carCompareIntroduction,
    noscriptExtra: carCompareTopics.map(({ title, fullContent }) => `<h2>${escapeHtml(title)}</h2><p>${escapeHtml(fullContent)}</p>`).join(""),
  },
  {
    path: "/auctions",
    title: "Online Auctions in Pakistan | Bid & Win Deals – Sello.pk",
    description:
      "Join Sello.pk live car auctions. Browse upcoming lots, learn how bidding works, and win vehicles at competitive prices in Pakistan.",
  },
  { path: "/auctions/live", ...corePageSeo.liveAuction },
  {
    path: "/auctions/schedule",
    title: "Auction Schedule | Upcoming Car Auctions in Pakistan - Sello.pk",
    description:
      "See upcoming Sello.pk car auction dates and lots. Plan your bids and inspect vehicles before the live sale.",
  },
  {
    path: "/help-center",
    title: "Help Center | Support for Buying & Selling Cars – Sello.pk",
    description:
      "Get help buying or selling cars on Sello.pk. Find answers about listings, auctions, payments, and account support.",
  },
  {
    path: "/help/faqs",
    title: "FAQs - Common Questions About Buying & Selling Cars | Sello.pk",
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
    // An old address only sends visitors on, so it has no page of its own.
    if (routePath === "/search-results" || cleanPath(routePath) !== routePath || fs.existsSync(outputPathFor(routePath))) continue;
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
  log(`wrote ${LISTING_HUBS.length} hubs`);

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
