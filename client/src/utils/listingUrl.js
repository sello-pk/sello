/**
 * The address and the API request of every page that lists vehicles. The website, the build and the server all read this file,
 * so a link to page 2 always opens the same vehicles.
 */
export const LISTING_PAGE_SIZE = 36;

/** One address per category. The other spellings are sent there. */
const CATEGORY_ALIASES = { car: "cars", bike: "bikes", "e-bike": "e-bikes", bus: "buses", truck: "trucks", van: "vans", tractors: "farm" };
export const CATEGORY_TYPES = { cars: "Car", bikes: "Bike", "e-bikes": "E-bike", buses: "Bus", trucks: "Truck", vans: "Van", farm: "Farm" };
export const categorySlug = (slug = "") => { const name = String(slug).toLowerCase(); return Object.hasOwn(CATEGORY_ALIASES, name) ? CATEGORY_ALIASES[name] : name; };

/** False for an address below /listings that SELLO does not have, for example /listings/boats. The website and the server both answer "not found" there. */
export const isListingPath = (pathname = "") => {
  const [, first, slug, part, id, more] = String(pathname).replace(/\/+$/, "").split("/");
  if (first !== "listings" || !slug || (slug === "categories" && !part)) return true;
  return Object.hasOwn(CATEGORY_TYPES, categorySlug(slug)) && (!part || (part === "guide" && Boolean(id) && !more));
};

/** Old and misspelled addresses, each with its one right address. A city whose name is corrected keeps its visitors this way. */
export const OLD_ADDRESSES = {
  "/home": "/", "/cars": "/listings", "/used-cars": "/listings", "/cars/compare": "/car-compare", "/petrol-prices": "/fuel-prices",
  "/terms-condition": "/terms-conditions", "/terms-and-conditions": "/terms-conditions", "/auctions/betting": "/auctions/live",
  "/used-cars/new-satlitite-town-sargodha": "/used-cars/sargodha",
  "/blog/ev-cars-in-pakistan-2026-complete-price-list-and-buying-guide-7005": "/blog/ev-cars-in-pakistan-2026-complete-price-list-and-buying-guide",
  "/blog/buy-cars-in-pakistan-why-used-car-inspection-matters-0203": "/blog/buy-cars-in-pakistan-why-used-car-inspection-matters",
};
/** The one right address of a page, found in one step: no slash at the end, plural categories, no old address. */
export const cleanPath = (pathname = "/") => {
  const path = `/${String(pathname).replace(/^\/+|\/+$/g, "")}`, category = path.match(/^\/listings\/([^/]+)$/)?.[1];
  const found = path.toLowerCase();
  if (Object.hasOwn(OLD_ADDRESSES, found)) return OLD_ADDRESSES[found];
  return category ? `/listings/${categorySlug(category)}` : path;
};

const PAGE_KEYS = ["page", "sort", "guide"];
export const readListingUrl = (searchParams) => {
  const filters = {};
  searchParams.forEach((value, key) => { if (value.trim() && !PAGE_KEYS.includes(key)) filters[key] = value; });
  return { page: Math.max(1, Number.parseInt(searchParams.get("page"), 10) || 1), sort: searchParams.get("sort") || "newest", filters };
};

/** What is asked from the API. The build prepares page 1 with the same function, so both use one saved answer. */
export const listingQuery = ({ page = 1, sort = "newest", filters = {} } = {}) =>
  ({ ...filters, page, limit: LISTING_PAGE_SIZE, ...(sort !== "newest" && { sort }) });

/** The same page with another page number or order. Page 1 and the normal order have no extra words in the address. */
export const listingHref = (pathname, searchParams, { page = 1, sort } = {}) => {
  const next = new URLSearchParams(searchParams);
  if (page > 1) next.set("page", String(page)); else next.delete("page");
  if (sort === "newest") next.delete("sort"); else if (sort) next.set("sort", sort);
  const query = next.toString();
  return `${pathname.replace(/\/+$/, "") || "/"}${query ? `?${query}` : ""}`;
};
