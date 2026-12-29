/**
 * The address and the API request of every page that lists vehicles. The website, the build and the server all read this file,
 * so a link to page 2 always opens the same vehicles.
 */
export const LISTING_PAGE_SIZE = 36;

/** One address per category. The other spellings are sent there. */
const CATEGORY_ALIASES = { car: "cars", bike: "bikes", "e-bike": "e-bikes", bus: "buses", truck: "trucks", van: "vans", tractors: "farm" };
export const CATEGORY_TYPES = { cars: "Car", bikes: "Bike", "e-bikes": "E-bike", buses: "Bus", trucks: "Truck", vans: "Van", farm: "Farm" };
export const categorySlug = (slug = "") => { const name = String(slug).toLowerCase(); return Object.hasOwn(CATEGORY_ALIASES, name) ? CATEGORY_ALIASES[name] : name; };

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
