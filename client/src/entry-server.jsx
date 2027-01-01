import React from "react";
import { renderToPipeableStream } from "react-dom/server";
import { Writable } from "node:stream";
import { StaticRouter, matchPath } from "react-router-dom";
import { Provider } from "react-redux";
import { makeStore } from "./redux/store.js";
import { api } from "./redux/services/api.js";
import { extractCarIdFromSlug, unslugify } from "./utils/urlBuilders.js";
import { listingQuery } from "./utils/listingUrl.js";
import { getRouteSeo } from "./utils/routeSeo.js";
import App from "./App.jsx";
import ErrorBoundary from "./components/common/ErrorBoundary.jsx";
import AppRoot from "./AppRoot.jsx";
import AuthSessionBoundary from "./components/shared/AuthSessionBoundary.jsx";
import { SocketProvider } from "./contexts/SocketContext.jsx";
import { SupportChatProvider } from "./contexts/SupportChatContext.jsx";

const SITE = "https://sello.pk";
const esc = (s) => String(s == null ? "" : s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");

// Privacy: seller contact is reachable only through the secure reveal endpoint, so it must
// never be serialized into the dehydrated state that ships in page source. Deep-scrub these
// keys wherever they appear in the preloaded state (public SSR state holds listing data only,
// never an owner's edit draft, so a blunt key-strip is safe and regression-proof).
const CONTACT_KEYS = new Set(["contactNumber", "whatsappNumber", "businessPhone"]);
function scrubContacts(value) {
  if (Array.isArray(value)) return value.map(scrubContacts);
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (CONTACT_KEYS.has(k)) continue;        // drop the private field entirely
      out[k] = scrubContacts(v);
    }
    return out;
  }
  return value;
}
const detailMatch = (p) => matchPath("/cars/:id", p) || matchPath("/car-details/:id", p);

// categorySlug -> vehicleType name (mirrors CategoryPage.allCategories)
const CATEGORY_NAME = { cars:"Car", buses:"Bus", trucks:"Truck", vans:"Van", bikes:"Bike", "e-bikes":"E-bike", farm:"Farm" };

async function prefetch(store, pathname) {
  const d = detailMatch(pathname);
  const city = matchPath("/used-cars/:citySlug", pathname);
  const cat = matchPath("/listings/:categoryType", pathname);
  try {
    if (d) {
      const carId = extractCarIdFromSlug(d.params.id);
      if (carId) store.dispatch(api.endpoints.getSingleCar.initiate(carId));
    } else if (city && city.params.citySlug !== "categories") {
      // FilteredResults: listingQuery({ filters:{ city } }) — exact cache-key match
      store.dispatch(api.endpoints.getFilteredCars.initiate(listingQuery({ filters: { city: unslugify(city.params.citySlug) } })));
    } else if (cat && cat.params.categoryType !== "categories") {
      // CategoryPage: { page, limit:12, vehicleType }
      const name = CATEGORY_NAME[cat.params.categoryType];
      store.dispatch(api.endpoints.getFilteredCars.initiate(name ? { page:1, limit:12, vehicleType:name } : { page:1, limit:12 }));
    } else if (pathname === "/listings" || pathname === "/used-cars") {
      store.dispatch(api.endpoints.getFilteredCars.initiate(listingQuery({})));
    }
  } catch { /* prefetch is best-effort; render still proceeds */ }
  await Promise.all(store.dispatch(api.util.getRunningQueriesThunk()));
}

function computeHead(pathname, search, store) {
  const base = getRouteSeo(pathname, search) || {};
  let title = base.title, description = base.description;
  let canonical = SITE + pathname, robots = "index, follow, max-image-preview:large", jsonld = null;
  const d = detailMatch(pathname);
  if (d) {
    const carId = extractCarIdFromSlug(d.params.id);
    const raw = api.endpoints.getSingleCar.select(carId)(store.getState())?.data;
    // getSingleCar.transformResponse returns the envelope when data is null, so a
    // real record is one that actually has an _id; anything else is a not-found.
    const car = raw && raw._id ? raw : null;
    if (car) {
      const name = car.title || [car.make, car.model, car.year].filter(Boolean).join(" ");
      title = `${name} for sale in ${car.city || "Pakistan"} | Sello.pk`;
      description = String(car.description || `${name} available on SELLO.`).slice(0, 160);
      canonical = `${SITE}/cars/${d.params.id}`;
      if (car.isSold || car.status === "sold") robots = "noindex, follow";
      jsonld = { "@context": "https://schema.org", "@type": "Vehicle", name, brand: car.make, model: car.model, vehicleModelDate: car.year,
        offers: { "@type": "Offer", price: car.price, priceCurrency: "PKR", availability: (car.isSold ? "https://schema.org/SoldOut" : "https://schema.org/InStock") },
        ...(car.images?.[0] ? { image: car.images[0] } : {}) };
    } else { robots = "noindex, follow"; }
  }
  return { title: title || "Sello.pk", description: description || "", canonical, robots, jsonld };
}

function computeStatus(pathname, store) {
  const d = detailMatch(pathname);
  if (d) {
    const carId = extractCarIdFromSlug(d.params.id);
    const raw = api.endpoints.getSingleCar.select(carId)(store.getState())?.data;
    const car = raw && raw._id ? raw : null;   // envelope w/o _id == not found
    if (!car) return 404;                        // missing / expired / deleted / unapproved (public API returns no record)
    if (["deleted", "expired"].includes(car.status)) return 410;
  }
  return 200;
}

export async function render(url) {
  const [pathname] = url.split("?");
  const search = url.includes("?") ? "?" + url.split("?")[1] : "";
  const store = makeStore();
  await prefetch(store, pathname);
  const tree = (
    <AppRoot><Provider store={store}><StaticRouter location={url}>
      <ErrorBoundary>
        <AuthSessionBoundary><SocketProvider><SupportChatProvider>
          <App />
        </SupportChatProvider></SocketProvider></AuthSessionBoundary>
      </ErrorBoundary>
    </StaticRouter></Provider></AppRoot>
  );
  const bodyHtml = await new Promise((resolve, reject) => {
    let html = ""; let err = null;
    const { pipe } = renderToPipeableStream(tree, {
      onAllReady() { const w = new Writable({ write(c, e, cb) { html += c.toString(); cb(); } }); w.on("finish", () => resolve(html)); pipe(w); },
      onShellError: reject, onError(e) { err = e; },
    });
  });
  return { bodyHtml, head: computeHead(pathname, search, store), status: computeStatus(pathname, store), preloadedState: scrubContacts(store.getState()) };
}

export function renderDocument({ bodyHtml, head, preloadedState }) {
  const ld = head.jsonld ? `<script type="application/ld+json">${JSON.stringify(head.jsonld)}</script>` : "";
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/>` +
    `<meta name="viewport" content="width=device-width, initial-scale=1"/>` +
    `<title>${esc(head.title)}</title>` +
    `<meta name="description" content="${esc(head.description)}"/>` +
    `<link rel="canonical" href="${esc(head.canonical)}"/>` +
    `<meta name="robots" content="${esc(head.robots)}"/>` +
    `<meta property="og:title" content="${esc(head.title)}"/>` +
    `<meta property="og:description" content="${esc(head.description)}"/>` +
    `<meta property="og:url" content="${esc(head.canonical)}"/>${ld}` +
    `</head><body><div id="root">${bodyHtml}</div>` +
    `<script>window.__PRELOADED_STATE__=${JSON.stringify(preloadedState).replace(/</g, "\\u003c")}</script>` +
    `</body></html>`;
}
