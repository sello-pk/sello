import { loadPublishedBlogArchive } from "./lib/blogArchive.js";
import { corePageSeo } from "../src/utils/corePageSeo.js";
import { getCategoryPageSeo } from "../src/utils/corePageSeo.js";
import { cityGuides } from "../src/utils/listingsSeo.js";
import { CATEGORY_TYPES, LISTING_PAGE_SIZE, cleanPath, listingQuery } from "../src/utils/listingUrl.js";
import { getListingsPageCopy, slugify, unslugify } from "../src/utils/urlBuilders.js";
import { vehicleGraph, vehicleSeo } from "../src/utils/vehicleSeo.js";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { getRouteSeo, staticSeoPaths } from "../src/utils/routeSeo.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  CLIENT_ROOT,
  API_BASE_URL,
  SITE_URL,
  articlePlainText,
  fetchJson,
} from "./lib/api.js";
import { applyPageHead, injectScript, injectPrerenderIntoRoot, landingGraph, stripHeroPreloads, toAppShell } from "./lib/htmlHead.js";

// site-release.js sets another folder when it refreshes the pages of the live release.
let DIST_ROOT = process.env.SELLO_STATIC_OUTPUT_DIR || path.join(CLIENT_ROOT, "dist");
/** The pages of this folder and a short code of the data in each. A page whose data did not change is not made again. */
export const PAGES_FILE = "prepared-pages.json";

const SKIP_BLOG_PAGES = process.env.SKIP_BLOG_PAGES === "1";
const ONLY = process.env.ONLY_ROUTE ? String(process.env.ONLY_ROUTE) : null;
const CONCURRENCY = Math.max(1, Number(process.env.SELLO_CONCURRENCY || 4));
const VERBOSE = process.env.SELLO_VERBOSE === "1";

function log(...args) {
  
  console.log(
    `[render-static] ${new Date().toISOString().slice(11, 19)}`,
    ...args,
  );
}

// ---------------------------------------------------------------- head utils

function toAbsolute(maybeRelative) {
  if (!maybeRelative) return "";
  if (/^https?:\/\//i.test(maybeRelative)) return maybeRelative;
  if (maybeRelative.startsWith("//")) return `https:${maybeRelative}`;
  return `${SITE_URL}${maybeRelative.startsWith("/") ? "" : "/"}${maybeRelative}`;
}

function safeJson(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

function fullTitle(title) {
  const t = String(title || "").trim();
  if (!t) return "Blog | Sello";
  return t.includes("Sello") ? t : `${t} | Sello`;
}

// ------------------------------------------------------------- index.html hero preloads

const INDEX_HERO_PRELOADS = [
  {
    id: "sello-preload-hero-lcp-mobile",
    href: "/lcp/heroMobile.webp",
    media: "(max-width: 767px)",
  },
  {
    id: "sello-preload-hero-lcp-desktop",
    href: "/lcp/hero.webp",
    media: "(min-width: 768px)",
  },
];

function injectIndexHtmlHeroPreloads(distRoot) {
  const indexPath = path.join(distRoot, "index.html");
  if (!fs.existsSync(indexPath)) return;
  let html = fs.readFileSync(indexPath, "utf8");
  if (INDEX_HERO_PRELOADS.every((p) => html.includes(`id="${p.id}"`))) return;
  const headTag = /<head[^>]*>/i.exec(html);
  if (!headTag) return;
  const tags = INDEX_HERO_PRELOADS.map(
    (p) =>
      `    <link id="${p.id}" rel="preload" as="image" fetchpriority="high" media="${p.media}" href="${p.href}" />`,
  ).join("\n");
  html = html.replace(headTag[0], `${headTag[0]}\n${tags}`);
  fs.writeFileSync(indexPath, html, "utf8");
}

// ------------------------------------------------------------- head builders

const PRIVACY_TERMS_COMMON = {
  title: "Privacy Policy - Your Data Protection Rights | Sello.pk",
  description:
    "Sello.pk privacy policy explains how we collect, use, and protect your personal information when you buy or sell cars on our platform.",
  keywords:
    "privacy policy, data protection, personal information, user privacy, car marketplace",
  canonical: `${SITE_URL}/privacy-policy`,
};

const TERMS_COMMON = {
  title: "Terms & Conditions - Sello.pk Marketplace Rules",
  description:
    "Read Sello.pk's terms and conditions for buying and selling cars. Understand your rights, responsibilities, and platform rules.",
  keywords:
    "terms and conditions, marketplace rules, car buying terms, selling conditions, user agreement",
  // Existing client behavior (TermsCondition.jsx): canonical is always plural.
  canonical: `${SITE_URL}/terms-conditions`,
};

const STATIC_META = {
  "/about": corePageSeo.about,
  "/contact": corePageSeo.contact,
  "/privacy-policy": PRIVACY_TERMS_COMMON,
  "/refund-policy": getRouteSeo("/refund-policy"),
  "/service-policy": getRouteSeo("/service-policy"),
  "/terms-conditions": TERMS_COMMON,
  "/blog": {
    title: "Car Blog in Pakistan | News, Guides & Insights - Sello.pk",
    description:
      "Read the latest automotive news, buying guides, selling tips, and market insights on the Sello.pk car blog.",
    keywords:
      "blog, car blog, automotive news, buy cars Pakistan, sell cars, car tips, car guides, Sello blog",
    canonical: `${SITE_URL}/blog`,
  },
  "/blog/all": {
    title: "All Blog Posts | Car News & Buying Guides – Sello.pk",
    description:
      "Browse all blog articles on Sello.pk covering car buying, selling, auctions, maintenance, and automotive trends in Pakistan.",
    keywords:
      "blog posts, car articles, automotive news Pakistan, buy sell cars, car guides, Sello",
    canonical: `${SITE_URL}/blog/all`,
  },
};

function buildStaticHead(meta) {
  return (html) => applyPageHead(html, { ...meta, title: fullTitle(meta.title) });
}
function buildBlogHead(blog) {
  const slug = blog?.slug || blog?._id;
  const canonical = `${SITE_URL}/blog/${encodeURIComponent(slug)}`;
  const safeTitle = String(blog?.title || "").trim();
  const safeMetaTitle = String(blog?.metaTitle || "").trim();
  const safeMetaDescription = String(blog?.metaDescription || "").trim();
  const safeExcerpt = String(blog?.excerpt || "").trim();
  const plainPreview = articlePlainText(blog).slice(0, 160);
  const image = toAbsolute(blog?.featuredImage);
  const tags =
    Array.isArray(blog?.tags) && blog.tags.length
      ? blog.tags.filter(Boolean).join(", ")
      : "";
  const keywords = blog?.metaKeywords || tags || "";

  const blogPosting = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: safeTitle,
    description: safeMetaDescription || safeExcerpt || "",
    image: image ? [image] : undefined,
    author: { "@type": "Organization", name: "Sello.pk" },
    publisher: {
      "@type": "Organization",
      name: "Sello.pk",
      logo: { "@type": "ImageObject", url: "https://sello.pk/logo.png" },
    },
    datePublished: blog?.publishedAt || blog?.createdAt || undefined,
    dateModified:
      blog?.updatedAt || blog?.publishedAt || blog?.createdAt || undefined,
    mainEntityOfPage: { "@type": "WebPage", "@id": canonical },
    articleSection: blog?.category?.name || undefined,
    articleBody: articlePlainText(blog).slice(0, 20_000),
  };

  const breadcrumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
      {
        "@type": "ListItem",
        position: 2,
        name: "Blog",
        item: `${SITE_URL}/blog`,
      },
      { "@type": "ListItem", position: 3, name: safeTitle, item: canonical },
    ],
  };

  const title = fullTitle(safeMetaTitle || safeTitle);
  const description = safeMetaDescription || safeExcerpt || plainPreview;
  const jsonLd = safeJson({ "@graph": [blogPosting, breadcrumb] });
  const payload = safeJson({
    slug: blog?.slug,
    id: blog?._id,
    blog,
  });

  return (html) => {
    let out = applyPageHead(html, { title, description, canonical, keywords, image });
    out = injectScript(out, "application/ld+json", "structured-data", jsonLd);
    out = injectScript(
      out,
      "application/json",
      "sello-prerendered-blog",
      payload,
    );
    return out;
  };
}

// ------------------------------------------------------------------- writing

/** The new file takes the place of the old one in one step, so a visitor never gets half a page. */
function writeFile(file, content) {
  const next = `${file}.${process.pid}.new`;
  fs.writeFileSync(next, content, "utf8");
  fs.renameSync(next, file);
}

function outputPathFor(routePath) {
  const clean = routePath.replace(/^\/+|\/+$/g, "");
  return clean
    ? path.join(DIST_ROOT, clean, "index.html")
    : path.join(DIST_ROOT, "index.html");
}

/** While a page is made, a picture has its source address. Here it gets the address that the visitor's browser can open. */
function publicPictures(html) {
  const folder = path.join(DIST_ROOT, "assets"), built = fs.existsSync(folder) ? fs.readdirSync(folder) : [];
  return html.replace(/(["'(])\/src\/(assets\/[^"')?]+)/g, (found, open, source) => {
    const { name, ext } = path.parse(source), file = built.find((row) => row.startsWith(`${name}-`) && row.endsWith(ext) && row.length === name.length + ext.length + 9);
    if (file) return `${open}/assets/${file}`;
    const small = path.join(CLIENT_ROOT, "src", source);
    // The build puts very small pictures into the code itself, so they have no file.
    return fs.existsSync(small) && fs.statSync(small).size < 8192 ? `${open}data:image/${ext === ".svg" ? "svg+xml" : ext.slice(1)};base64,${fs.readFileSync(small).toString("base64")}` : found;
  });
}

async function renderOne(renderer, entry, route) {
  const start = Date.now();
  const store = entry.createAppStore();
  if (route.seed) {
    route.seed(store);
  }
  const body = publicPictures(await renderer.renderRoute(route.path, store));

  const shellPath = path.join(DIST_ROOT, "app-shell.html");
  if (!fs.existsSync(shellPath)) {
    throw new Error(
      `${shellPath} not found - run "vite build" before render-static-html`,
    );
  }
  const shell = stripHeroPreloads(fs.readFileSync(shellPath, "utf8"));
  // CRITICAL: SSR markup must live INSIDE #root.
  // Older builds appended the full App HTML as a <body> sibling of #root.
  // React then mounted another full App into #root → double navbar/footer/page.
  const headed = route.head(shell);
  const { html: finalHtml, injected } = injectPrerenderIntoRoot(
    headed,
    body,
    route.path,
  );
  if (!injected) {
    console.warn(
      `[render-static] #root placeholder missing for ${route.path}; skipped body inject to avoid double layout`,
    );
  }
  const outPath = outputPathFor(route.path);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  writeFile(outPath, finalHtml);

  const bodyWords = (body.replace(/<[^>]+>/g, " ") || "")
    .split(/\s+/)
    .filter(Boolean)
    .length;
  // One line per page only when SELLO_VERBOSE=1; otherwise the summary
  // ("wrote N static pages, 0 errors") is enough and the log stays short.
  if (VERBOSE) {
    log(
      `OK ${route.path} -> ${path.relative(DIST_ROOT, outPath)} body=${bodyWords}w ${Date.now() - start}ms`,
    );
  }
  return { route, outPath };
}

async function mapLimit(items, limit, worker) {
  const results = [];
  let index = 0;
  async function run() {
    while (index < items.length) {
      const current = items[index++];
      try {
        results.push(await worker(current));
      } catch (error) {
        results.push({ route: current, error });
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => run()),
  );
  return results;
}

// -------------------------------------------------------------------- routes

function buildRoutes({ entry, categories, listData, blogsBySlug, relatedDataBySlug }) {
  const routes = [];
  for (const routePath of [
    "/about",
    "/contact",
    "/privacy-policy",
    "/refund-policy",
    "/service-policy",
    "/terms-conditions",
  ]) {
    routes.push({
      path: routePath,
      head: buildStaticHead(STATIC_META[routePath]),
      seed: null,
    });
  }
  // The guides bring most visitors from Google, so their text is in the first HTML too.
  for (const guide of staticSeoPaths.filter((address) => /^\/(vehicle-verification|driving-licence)(\/|$)/.test(address))) {
    routes.push({ path: guide, head: (html) => applyPageHead(html, { ...getRouteSeo(guide), title: guide.startsWith("/driving") ? getRouteSeo(guide).title : fullTitle(getRouteSeo(guide).title), canonical: `${SITE_URL}${guide}` }), seed: null });
  }

  const seedBlogListing = (store) => {
    entry.seedBlogList(store, listData);
    entry.seedCategories(store, categories);
  };

  routes.push({
    path: "/blog",
    data: listData,
    head: buildStaticHead(STATIC_META["/blog"]),
    seed: seedBlogListing,
  });
  routes.push({
    path: "/blog/all",
    data: listData,
    head: buildStaticHead(STATIC_META["/blog/all"]),
    seed: seedBlogListing,
  });

  for (const blog of blogsBySlug.values()) {
    const slug = String(blog.slug || blog._id);
    routes.push({
      path: `/blog/${slug}`,
      data: blog,
      head: buildBlogHead(blog),
      seed: (store) => {
        entry.seedArticle(store, blog);
        if (blog.category?._id && blog._id) {
          entry.seedRelatedBlogs(
            store,
            {
              limit: 3,
              status: "published",
              category: blog.category._id,
              exclude: blog._id,
            },
            relatedDataBySlug.get(slug) || { blogs: [], pagination: {} },
          );
        }
      },
    });
  }
  return routes;
}

const readApi = async (route, args) => (await fetchJson(`${API_BASE_URL}${route}?${new URLSearchParams(args)}`, { retries: 2, timeoutMs: 30_000 })).data;
const forSale = (car) => !car.isSold && car.status !== "sold";

/** Every public vehicle, with all its details. Sold vehicles are included. */
export async function loadVehicles() {
  const cars = [];
  for (let page = 1, pages = 1; page <= pages && page <= 1000; page += 1) {
    const data = await readApi("/cars/pages", { page, limit: 100 });
    if (!Array.isArray(data?.cars) || !Number.isInteger(data.total)) throw new Error("The API gave no vehicle list");
    cars.push(...data.cars); pages = data.pages;
    if (page === pages && cars.length < data.total) throw new Error(`The API gave ${cars.length} of ${data.total} vehicles`);
  }
  return cars;
}

/**
 * The main list, each category, each city and each vehicle, with its real content in the first HTML.
 * The browser starts from the same data and then asks the API again, so visitors always see today's vehicles.
 * An API problem stops the build. An empty page must never take the place of a good one.
 */
export async function buildListingRoutes(entry) {
  const vehicles = await loadVehicles();
  const read = async (route, args) => {
    const { cars, total, page = 1, pages = 1 } = await readApi(route, args);
    if (!Array.isArray(cars)) throw new Error(`No list for ${route}`);
    // Phone numbers stay out of the saved page. The browser asks the API for them, as before. Views change all the time and are not shown.
    return { cars: cars.map(({ contactNumber: _phone, whatsappNumber: _whatsapp, views: _views, ...car }) => car), total, page, pages };
  };
  const withData = (lists) => (html) => injectScript(html, "application/json", "sello-prepared-lists", safeJson(lists));
  const listPage = (address, lists, seo, heading) => ({ path: address, data: [lists, seo], seed: (store) => entry.seedLists(store, lists), head: (html) => {
    const canonical = `${SITE_URL}${address}`;
    const out = applyPageHead(html, { ...seo, title: fullTitle(seo.title), canonical });
    return withData(lists)(injectScript(out, "application/ld+json", "structured-data", safeJson(landingGraph(SITE_URL, { ...seo, canonical, heading }))));
  } });
  const routes = [];
  const all = { page: 1, limit: LISTING_PAGE_SIZE };
  routes.push(listPage("/listings", [["getCars", all, await read("/cars", all)]], corePageSeo.listings, "Cars for sale in Pakistan"));
  routes.push(listPage("/listings/categories", [], getRouteSeo("/listings/categories"), "Browse vehicles by category"));
  for (const [slug, vehicleType] of Object.entries(CATEGORY_TYPES)) {
    const args = listingQuery({ filters: { vehicleType } });
    routes.push(listPage(`/listings/${slug}`, [["getFilteredCars", args, await read("/cars/filter", args)]], getCategoryPageSeo(slug), `${unslugify(slug)} for sale in Pakistan`));
  }
  // The prepared cities, and the plain result page of every other city that has a vehicle.
  const slugs = new Set([...Object.keys(cityGuides), ...vehicles.map((car) => slugify(car.city)).filter(Boolean)]);
  for (const slug of slugs) {
    if (cleanPath(`/used-cars/${slug}`) !== `/used-cars/${slug}`) continue;
    const name = cityGuides[slug]?.name || unslugify(slug), args = listingQuery({ filters: { city: unslugify(slug) } });
    const found = await read("/cars/filter", args), lists = [["getFilteredCars", args, found]];
    if (cityGuides[slug]) lists.push(["getCitySummary", name, await readApi("/cars/stats/city", { city: name })]);
    // A city without a vehicle for sale stays open for visitors. Google gets it back with the next vehicle.
    routes.push(listPage(`/used-cars/${slug}`, lists, { ...getListingsPageCopy({ city: name }), ...(!found.cars.some(forSale) && { robots: "noindex, follow" }) }, `Used cars for sale in ${name}`));
  }
  for (const car of vehicles) {
    const seo = vehicleSeo(car), lists = [["getSingleCar", String(car._id), { ...car, prepared: true }]];
    routes.push({ path: seo.canonical.slice(SITE_URL.length), vehicle: true, data: car, seed: (store) => entry.seedLists(store, lists),
      head: (html) => withData(lists)(injectScript(applyPageHead(html, seo), "application/ld+json", "structured-data", safeJson(vehicleGraph(car)))) });
  }
  return routes;
}

const dataCode = (route) => createHash("sha1").update(JSON.stringify(route.data ?? "")).digest("hex").slice(0, 16);
const readPages = (root) => { try { return JSON.parse(fs.readFileSync(path.join(root, PAGES_FILE), "utf8")); } catch { return {}; } };

async function renderAll(renderer, routes) {
  const results = await mapLimit(routes, CONCURRENCY, (route) => renderOne(renderer, renderer.entry, route));
  const errors = results.filter((row) => row.error);
  for (const { route, error } of errors) console.error(`[render-static] ERROR ${route?.path}: ${process.env.SELLO_DEBUG ? error?.stack : error?.message}`);
  if (errors.length) throw new Error(`${errors.length} page(s) failed`);
  return results.length;
}

/**
 * Makes only the pages whose data changed since the last time, in the folder of the live release.
 * Every page is prepared from the API answer first. When the API fails or gives far fewer vehicles than before, nothing is written.
 */
export async function refreshPages(root) {
  DIST_ROOT = root;
  const { createRenderer } = await import("./ssr-render.js");
  const renderer = await createRenderer();
  try {
    const before = readPages(root), routes = await buildListingRoutes(renderer.entry);
    const isVehicle = (address) => /^\/cars\/.+-[a-f0-9]{24}$/i.test(address), count = (list) => list.filter(isVehicle).length;
    const had = count(Object.keys(before)), has = routes.filter((route) => route.vehicle).length;
    if (had >= 10 && has < had * 0.7) throw new Error(`Only ${has} of ${had} vehicles came back. Nothing was changed.`);
    const archive = await loadPublishedBlogArchive(), articles = Object.keys(before).filter((address) => address.startsWith("/blog/")).length;
    if (articles >= 10 && archive.blogsBySlug.size < articles * 0.7) throw new Error("Far fewer articles came back. Nothing was changed.");
    routes.push(...buildRoutes({ entry: renderer.entry, ...archive }).filter((route) => route.path.startsWith("/blog")));
    const changed = routes.filter((route) => before[route.path] !== dataCode(route) || !fs.existsSync(outputPathFor(route.path)));
    if (changed.length) await renderAll(renderer, changed);
    const now = Object.fromEntries(routes.map((route) => [route.path, dataCode(route)]));
    // A deleted vehicle, a corrected city or an unpublished article: its old file goes, so the server can give the right answer.
    const removed = Object.keys(before).filter((address) => !now[address] && /^\/(cars|used-cars|blog)\//.test(address));
    for (const address of removed) fs.rmSync(path.dirname(outputPathFor(address)), { recursive: true, force: true });
    const kept = Object.fromEntries(Object.entries(before).filter(([address]) => !removed.includes(address)));
    if (changed.length || removed.length) writeFile(path.join(root, PAGES_FILE), JSON.stringify({ ...kept, ...now }));
    return { changed: changed.map((route) => route.path), removed, vehicles: has };
  } finally { await renderer.close(); }
}

// -------------------------------------------------------------------- run

async function main() {
  log(`client root: ${CLIENT_ROOT}`);
  log(`api: ${API_BASE_URL}`);
  log(`concurrency: ${CONCURRENCY}`);

  let categories = [];
  let listData = { blogs: [], pagination: {} };
  let blogsBySlug = new Map();
  let relatedDataBySlug = new Map();

  if (!SKIP_BLOG_PAGES) {
    log("fetching all published articles and count-backed category metadata…");
    ({ categories, listData, blogsBySlug, relatedDataBySlug } = await loadPublishedBlogArchive());
    log(`published article routes: ${blogsBySlug.size}`);
  }

  const { createRenderer } = await import("./ssr-render.js");
  const renderer = await createRenderer();
  const { entry } = renderer;

  const routes = buildRoutes({
    entry,
    categories,
    listData,
    blogsBySlug,
    relatedDataBySlug,
  });

  fs.writeFileSync(path.join(DIST_ROOT, "app-shell.html"), toAppShell(stripHeroPreloads(fs.readFileSync(path.join(DIST_ROOT, "index.html"), "utf8"))), "utf8");
  if (!ONLY?.startsWith("/blog")) routes.push(...await buildListingRoutes(entry));

  let targets = routes;
  if (ONLY) {
    targets = routes.filter(
      (r) => r.path === ONLY || r.path.startsWith(`${ONLY}/`),
    );
    log(`--only filter: ${targets.length} route(s) match ${ONLY}`);
  }
  const made = await renderAll(renderer, targets);
  fs.writeFileSync(path.join(DIST_ROOT, PAGES_FILE), JSON.stringify(Object.fromEntries(targets.filter((route) => route.data !== undefined).map((route) => [route.path, dataCode(route)]))), "utf8");
  log(`✓ wrote ${made} static pages (set SELLO_VERBOSE=1 to list each page)`);

  // Homepage-only hero LCP preloads, statically present at parse time. The
  // client (src/main.jsx) id-guards the same tags, so no duplicates on hydration.
  injectIndexHtmlHeroPreloads(DIST_ROOT);

  if (!SKIP_BLOG_PAGES) {
    const manifestPath = path.join(
      process.env.SELLO_STATIC_OUTPUT_DIR ? DIST_ROOT : os.tmpdir(),
      `sello-articles-manifest-${Date.now()}.json`,
    );
    const articles = Array.from(blogsBySlug.values()).map((b) => ({
      slug: String(b.slug || b._id),
      loc: `${SITE_URL}/blog/${encodeURIComponent(b.slug || b._id)}`,
      lastmod:
        new Date(b.updatedAt || b.publishedAt || b.createdAt)
          .toISOString()
          .slice(0, 10) ||
        new Date().toISOString().slice(0, 10),
    }));
    fs.writeFileSync(manifestPath, JSON.stringify({ generatedAt: new Date().toISOString(), articles }, null, 2), "utf8");
    process.env.SELLO_ARTICLES_MANIFEST = manifestPath;
    log(`article manifest: ${manifestPath}`);
  }

  await renderer.close();
  log("done");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
  .then(() => {
    // Exit explicitly: open keep-alive sockets / timers from the SSR bundle
    // kept Node alive ~60s after "done", delaying the sitemap step.
    process.exit(0);
  })
  .catch((error) => {
  
  console.error(`[render-static] FATAL: ${error.stack || error}`);
  process.exit(1);
});
