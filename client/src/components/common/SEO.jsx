import { createContext, useContext, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { FRONTEND_CONFIG } from "../../config";
import {
  DEFAULT_ROBOTS,
  NOINDEX_ROBOTS,
  getRobotsForPath,
  isNoindexRobots,
  cleanCanonicalSearch,
  blockAdsForPage,
} from "../../utils/seoPolicy";

const PageSeoContext = createContext(null);

export function RouteSeo({ fallback, children }) {
  const [pageCount, setPageCount] = useState(0);

  return (
    <>
      {pageCount === 0 && <SEO {...fallback} />}
      <PageSeoContext.Provider value={setPageCount}>
        {children}
      </PageSeoContext.Provider>
    </>
  );
}

/**
 * SEO Component for dynamic meta tags
 * Usage: <SEO title="Page Title" description="Page description" image="image-url" canonical="canonical-url" />
 *
 * Robots: private/utility routes (see utils/seoPolicy.js) are always
 * `noindex, follow`, whatever the page passes. Pages can also opt in to
 * noindex explicitly (404, "listing not found"). Noindex pages never show ads.
 */
const SEO = ({
  title = "Sello - Buy and Sell Cars in Pakistan",
  description = "Find your perfect car on Sello Pakistan. Browse new and used cars from trusted sellers across Pakistan. Buy or sell your car today!",
  image = "/logo.png",
  type = "website",
  keywords = "cars, buy cars, sell cars, used cars, new cars, Pakistan, Lahore, Karachi, Islamabad, car marketplace,online vehicle verification,vehicle verification Pakistan,vehicle verification,MTMIS Pakistan,MTMIS online,car verification online Pakistan,vehicle registration check,check vehicle details online,car registration check Pakistan,bike verification online,bike registration check,vehicle owner details check vehicle verification by registration number,driving licence verification Pakistan,online driving licence verification,driving license check online,driving licence check Pakistan,verify driving licence online,driving licence status check,DLIMS Punjab,driving licence verification by CNIC,driving licence information Pakistan,online licence verification Pakistan",
  author = "Sello",
  url,
  canonical,
  robots,
  exactTitle = false,
}) => {
  const location = useLocation();
  const setPageCount = useContext(PageSeoContext);

  useEffect(() => {
    if (!setPageCount) return undefined;
    setPageCount((count) => count + 1);
    return () => setPageCount((count) => count - 1);
  }, [setPageCount]);
  const siteUrl = (FRONTEND_CONFIG.SITE_URL || "https://sello.pk").replace(
    /\/+$/,
    "",
  );

  const normalizeText = (value, fallback = "") => {
    if (typeof value === "string") {
      const trimmed = value.trim();
      return trimmed || fallback;
    }
    if (value === null || value === undefined) return fallback;
    try {
      const converted = String(value).trim();
      return converted || fallback;
    } catch {
      return fallback;
    }
  };

  const TRACKING_PARAMS = new Set([
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "fbclid",
    "gclid",
    "gclsrc",
    "dclid",
    "gbraid",
    "wbraid",
    "msclkid",
    "twclid",
    "li_fat_id",
    "mc_cid",
    "mc_eid",
    "ref",
    "sessionid",
    "_ga",
    "_gl",
  ]);

  const stripTrackingParams = (search) => {
    if (!search) return "";
    const params = new URLSearchParams(search);
    for (const key of TRACKING_PARAMS) {
      params.delete(key);
    }
    const cleaned = params.toString();
    return cleaned ? `?${cleaned}` : "";
  };

  const toAbsoluteUrl = (value) => {
    const normalizedValue = normalizeText(value, "");
    if (!normalizedValue) return "";
    if (/^https?:\/\//i.test(normalizedValue)) return normalizedValue;
    const normalizedPath = normalizedValue.startsWith("/")
      ? normalizedValue
      : `/${normalizedValue}`;
    return `${siteUrl}${normalizedPath}`;
  };

  // Canonical defaults to the path plus whitelisted landing params only
  // (make/model/city/page); sort, view, search and tracking params are dropped.
  // One form for every address: no slash at the end, the same as in the links and the sitemap.
  const derivedPath =
    (location.pathname.replace(/\/+$/, "") || "/") +
    cleanCanonicalSearch(stripTrackingParams(location.search || ""));
  const canonicalUrl = toAbsoluteUrl(canonical || url || derivedPath || "/");

  if (import.meta.env.DEV && !canonical && !url && !derivedPath) {
    console.warn(
      "[SEO] Could not derive canonical URL — no canonical, url prop, or location available.",
    );
  }
  const siteName = "Sello";
  const safeTitle = normalizeText(
    title,
    "Sello - Buy and Sell Cars in Pakistan",
  );
  const safeDescription = normalizeText(
    description,
    "Find your perfect car on Sello Pakistan.",
  );
  const safeKeywords = normalizeText(keywords, "");
  const safeAuthor = normalizeText(author, "Sello");
  const safeType = normalizeText(type, "website");
  const pathRobots = getRobotsForPath(location.pathname, location.search);
  const explicitRobots = normalizeText(robots, "");
  const safeRobots =
    isNoindexRobots(explicitRobots) || isNoindexRobots(pathRobots)
      ? isNoindexRobots(explicitRobots)
        ? explicitRobots
        : NOINDEX_ROBOTS
      : explicitRobots || DEFAULT_ROBOTS;
  const isNoindex = isNoindexRobots(safeRobots);
  const fullTitle =
    exactTitle || safeTitle.includes("Sello")
      ? safeTitle
      : `${safeTitle} | Sello`;
  const imageUrl = toAbsoluteUrl(image);

  useEffect(() => {
    // Update document title
    document.title = fullTitle;

    // Update or create meta tags
    const updateMetaTag = (name, content, attribute = "name") => {
      let element = document.querySelector(`meta[${attribute}="${name}"]`);
      if (!element) {
        element = document.createElement("meta");
        element.setAttribute(attribute, name);
        document.head.appendChild(element);
      }
      element.setAttribute("content", content);
    };

    // Basic meta tags
    updateMetaTag("description", safeDescription);
    updateMetaTag("keywords", safeKeywords);
    updateMetaTag("author", safeAuthor);
    updateMetaTag("viewport", "width=device-width, initial-scale=1.0");

    // Open Graph tags
    updateMetaTag("og:title", fullTitle, "property");
    updateMetaTag("og:description", safeDescription, "property");
    updateMetaTag("og:image", imageUrl, "property");
    updateMetaTag("og:url", canonicalUrl, "property");
    updateMetaTag("og:type", safeType, "property");
    updateMetaTag("og:site_name", siteName, "property");

    // Twitter Card tags
    updateMetaTag("twitter:card", "summary_large_image");
    updateMetaTag("twitter:title", fullTitle);
    updateMetaTag("twitter:description", safeDescription);
    updateMetaTag("twitter:image", imageUrl);
    updateMetaTag("twitter:url", canonicalUrl);

    // Additional tags
    updateMetaTag("theme-color", "#3B82F6"); // Primary color
    updateMetaTag("robots", safeRobots);

    // Canonical URL
    let canonicalLink = document.querySelector('link[rel="canonical"]');
    if (!canonicalLink) {
      canonicalLink = document.createElement("link");
      canonicalLink.setAttribute("rel", "canonical");
      document.head.appendChild(canonicalLink);
    }
    canonicalLink.setAttribute("href", canonicalUrl);
  }, [
    location.key,
    safeDescription,
    imageUrl,
    safeType,
    safeKeywords,
    safeAuthor,
    canonicalUrl,
    fullTitle,
    safeRobots,
  ]);

  // Pages that are not indexable do not carry ads either (AdSense policy:
  // no ads on screens without publisher content).
  useEffect(() => {
    if (!isNoindex) return undefined;
    return blockAdsForPage();
  }, [isNoindex]);

  return null; // This component doesn't render anything
};

export default SEO;
