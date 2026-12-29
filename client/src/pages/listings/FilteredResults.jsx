import React, { useMemo, useEffect, useRef } from "react";
import { useNavigate, useSearchParams, useParams } from "react-router-dom";
import FilterResultsSection from "../../components/sections/filter/FilterResultsSection";
import SortAndViewOptions from "../../components/listings/SortAndViewOptions";
import ListingPagination from "../../components/listings/ListingPagination";
import useListingUrl from "../../hooks/useListingUrl";
import { LISTING_PAGE_SIZE, listingHref, listingQuery } from "../../utils/listingUrl";
import FilterForm from "../../components/sections/filter/FilterForm";
import { FiX, FiFilter } from "react-icons/fi";
import Breadcrumb from "../../components/common/Breadcrumb";
import StructuredData from "../../components/common/StructuredData";
import SEO from "../../components/common/SEO";
import NotFound from "../NotFound";
import { useGetFilteredCarsQuery } from "../../redux/services/api";
import { trackSearch } from "../../utils/metaPixel.js";
import { trackEvent } from "../../utils/analyticsEvents.js";
import {
  getListingsSeoForParams,
  cityGuides,
} from "../../utils/listingsSeo";
import SavedSearches from "../../components/features/listings/SavedSearches";
import CityLandingContent from "../../components/common/CityLandingContent";
import {
  unslugify,
  brandName,
  buildListingsSearchUrl,
  getListingsPageCopy,
} from "../../utils/urlBuilders";

const FilteredResults = () => {
  const navigate = useNavigate();
  const { citySlug } = useParams();
  const [searchParams] = useSearchParams();
  const { page, sort: sortBy, setSort: setSortBy, viewMode, setViewMode, filters: urlFilters, pageHref } = useListingUrl("search-results");
  const searchTrackedKey = useRef("");

  const cityFromPath = citySlug ? unslugify(citySlug) : "";
  const searchTerm = searchParams.get("search") || "";
  const make = searchParams.get("make") || "";
  const model = searchParams.get("model") || "";
  const city = cityFromPath || searchParams.get("city") || "";

  const cityContent = Object.hasOwn(cityGuides, citySlug || "");

  const pageCopy = getListingsPageCopy({
    city,
    make,
    model,
    searchTerm,
  });

  // Curated SEO title/description for make & model landings (footer links)
  const curatedSeo = getListingsSeoForParams({ make, model, city });
  const seoTitle = curatedSeo?.seoTitle || pageCopy.title;
  const seoDescription = curatedSeo?.seoDescription || pageCopy.description;

  // Build query parameters based on URL params only
  const queryParams = useMemo(() => {
    const filters = { ...urlFilters, ...(cityFromPath && { city: cityFromPath }) };
    return Object.keys(filters).length > 0 ? listingQuery({ page, sort: sortBy, filters }) : null;
  }, [urlFilters, cityFromPath, page, sortBy]);

  // Fetch data using the correct query parameters
  const { data: apiResults, isLoading: apiLoading, isFetching, error: apiError } = useGetFilteredCarsQuery(
    queryParams,
    { skip: !queryParams, refetchOnMountOrArgChange: true },
  );

  useEffect(() => {
    const q = searchTerm.trim();
    if (!q || apiLoading || apiError || !apiResults) return;
    const key = `${q}|${searchParams.toString()}`;
    if (searchTrackedKey.current === key) return;
    searchTrackedKey.current = key;
    trackSearch(q);
    // The typed words stay here: people sometimes type a phone number or a name.
    trackEvent("search_vehicle", { results: apiResults.total ?? apiResults.cars?.length, make: searchParams.get("make"), city: searchParams.get("city") });
  }, [searchTerm, apiLoading, apiError, apiResults, searchParams]);

  const carsData = apiResults;
  const carsLoading = apiLoading || (isFetching && !apiResults);

  const activeFilters = useMemo(() => {
    const filters = [];
    searchParams.forEach((value, key) => {
      if (value && value !== "" && !["city", "page", "sort"].includes(key)) {
        filters.push([key, value]);
      }
    });
    if (city) {
      filters.unshift(["city", city]);
    }
    return filters;
  }, [searchParams, city]);

  const totalResults = carsData?.total || 0;

  // Indexing: only clean make/model/city landings are indexable. Free-text
  // search, extra facet params, and empty result pages are noindex,follow.
  // Canonical never carries search/facet/sort params.
  const LANDING_KEYS = ["make", "model", "city", "page"];
  const isTrackingParam = (key) =>
    /^utm_/i.test(key) || ["fbclid", "gclid", "msclkid", "ttclid"].includes(key);
  const hasNonLandingParams = [...searchParams.keys()].some(
    (key) => !LANDING_KEYS.includes(key) && !isTrackingParam(key),
  );
  const hasLanding = Boolean(cityFromPath || make || model || city);
  const isEmptyResults =
    !carsLoading && !apiError && totalResults === 0 && !cityContent && !curatedSeo;
  // Sold vehicles come last, so the first one tells whether this city, brand or model has a vehicle for sale now.
  // Without one the page stays open for visitors and leaves Google until the next vehicle is listed.
  const first = carsData?.cars?.[0];
  const nothingForSale = hasLanding && page === 1 && !carsLoading && !apiError && (!first || first.isSold || first.status === "sold");
  const seoRobots =
    searchTerm.trim() || hasNonLandingParams || !hasLanding || isEmptyResults || nothingForSale
      ? "noindex, follow"
      : undefined;
  const landing = buildListingsSearchUrl({ city, make, model });
  // Page 2 and later show other vehicles, so each names itself, as the category pages do.
  const canonicalPath = page > 1 ? listingHref(landing.split("?")[0], new URLSearchParams(landing.split("?")[1]), { page }) : landing;
  const cars = carsData?.cars || [];
  const firstShown = (page - 1) * LISTING_PAGE_SIZE + 1;
  const rangeLabel =
    cars.length > 0
      ? `${firstShown} - ${firstShown + cars.length - 1} of ${totalResults} Results`
      : `${totalResults} Results`;

  const breadcrumbItems = city
    ? [
        { label: "Home", path: "/" },
        { label: "Used Cars", path: "/listings" },
        { label: cityGuides[citySlug]?.name || city, path: citySlug ? `/used-cars/${citySlug}` : "/search-results" },
      ]
    : [
        { label: "Home", path: "/" },
        { label: "Used Cars", path: "/listings" },
        { label: pageCopy.title, path: "/search-results" },
      ];

  // An address such as /used-cars/not-a-city: no prepared page and no vehicle, with or without filters.
  if (citySlug && !cityContent && !carsLoading && !apiError && totalResults === 0 && Object.keys(urlFilters).length === 0) return <NotFound />;

  const navigateWithFilters = (nextFilters) => {
    navigate(buildListingsSearchUrl(nextFilters));
  };

  const removeFilter = (keyToRemove) => {
    const next = {};
    searchParams.forEach((value, key) => {
      if (value && key !== keyToRemove && !["city", "page", "sort"].includes(key)) {
        next[key] = value;
      }
    });
    if (city && keyToRemove !== "city") {
      next.city = city;
    }
    navigateWithFilters(next);
  };

  return (
    <div className="min-h-screen bg-gray-50 min-w-0 overflow-x-hidden">
      <SEO
        title={seoTitle}
        description={seoDescription}
        canonical={canonicalPath}
        robots={seoRobots}
      />
      <StructuredData.CollectionPageSchema
        name={pageCopy.title}
        description={pageCopy.description}
      />
      <StructuredData.ItemListSchema cars={carsData?.cars} />
      <div className="max-w-8xl mx-auto px-4 sm:px-6 lg:px-8 min-w-0 pt-4">
        <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 mb-1">
          {!citySlug && make && !city ? `Used ${[brandName(make), model].filter(Boolean).join(" ")} for sale in Pakistan` : citySlug && !make && !model ? `Used cars for sale in ${cityGuides[citySlug]?.name || city}` : pageCopy.title}
        </h1>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
          <Breadcrumb items={breadcrumbItems} hideHome />
          <p className="text-sm text-gray-500 shrink-0 pb-3 sm:pb-0">
            {rangeLabel}
          </p>
        </div>
      </div>

      <div id="search-results" className="max-w-8xl mx-auto scroll-mt-24 px-4 sm:px-6 lg:px-8 py-6 min-w-0">
        <SavedSearches filters={Object.fromEntries(activeFilters)} />
        {carsLoading ? (
          <div className="bg-white rounded-lg border border-gray-200 p-12 text-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-500 mx-auto mb-4" />
            <p className="text-gray-600">Loading search results...</p>
          </div>
        ) : apiError ? (
          <div className="bg-white rounded-lg border border-gray-200 p-8 text-center">
            <h3 className="text-lg font-semibold text-gray-900 mb-2">
              Error Loading Results
            </h3>
            <p className="text-gray-600 mb-4">
              {apiError.message || "Failed to load search results. Please try again."}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="bg-primary-500 text-white px-6 py-2 rounded-lg hover:bg-primary-600 transition-colors"
            >
              Try Again
            </button>
          </div>
        ) : (
          <>

        {/* Active Filters */}
        {activeFilters.length > 0 && (
          <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4 mb-6">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-gray-700 flex items-center gap-2">
                <FiFilter size={16} />
                Active Filters
              </h3>
              <button
                onClick={() => navigate("/listings")}
                className="text-sm text-primary-500 hover:text-primary-500 font-medium"
              >
                Clear All
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {activeFilters.map(([key, value]) => (
                <span
                  key={key}
                  className="inline-flex items-center gap-2 bg-primary-50 text-primary-500 px-3 py-1 rounded-full text-sm font-medium"
                >
                  <span className="capitalize">
                    {key.replace(/([A-Z])/g, " $1").trim()}: {value}
                  </span>
                  <button
                    onClick={() => removeFilter(key)}
                    aria-label="Remove this filter"
                    className="hover:text-primary-500"
                  >
                    <FiX size={14} />
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Filter drawer */}
        <SortAndViewOptions
          sortBy={sortBy}
          onSortChange={setSortBy}
          viewMode={viewMode}
          onViewChange={setViewMode}
          totalResults={totalResults}
          resultLabel="cars"
          activeFilterCount={activeFilters.length}
          filterContent={({ closeDrawer }) => (
            <FilterForm
              compact
              onFilter={(filters) => {
                if (filters && Object.keys(filters).length > 0) {
                  navigate(buildListingsSearchUrl(filters));
                }
                closeDrawer?.();
              }}
            />
          )}
        />

        {/* Results */}
        {totalResults > 0 ? (
          <>
          <FilterResultsSection
            filteredCars={carsData}
            isLoading={carsLoading}
            viewMode={viewMode}
          />
          <ListingPagination page={page} pages={carsData?.pages || 1} hrefFor={pageHref} />
          </>
        ) : (
          <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-8 text-center">
            <div className="text-gray-400 mb-4">
              <svg
                className="w-16 h-16 mx-auto"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                />
              </svg>
            </div>
            <h3 className="text-lg font-semibold text-gray-900 mb-2">
              {activeFilters.length > 0
                ? `No results found for your selected filters`
                : searchTerm
                  ? `No results found for "${searchTerm}"`
                  : "No cars found"}
            </h3>
            <p className="text-gray-600 mb-4">
              {activeFilters.length > 0
                ? "Try clearing some filters or adjusting your search criteria. For example, if you searched for 'Honda City', try just 'Honda' to see all Honda models."
                : searchTerm
                  ? "Try adjusting your search terms or browse all cars"
                  : "Check back later for new listings"}
            </p>
            
            {activeFilters.length > 0 && (
              <div className="flex gap-3 justify-center mb-4">
                <button
                  onClick={() => navigate("/listings")}
                  className="bg-primary-500 text-white px-6 py-2 rounded-lg hover:bg-primary-600 transition-colors"
                >
                  Clear All Filters
                </button>
                {make || model ? (
                  <button
                    onClick={() => removeFilter("model")}
                    className="bg-gray-500 text-white px-6 py-2 rounded-lg hover:bg-gray-600 transition-colors"
                  >
                    Show All Models
                  </button>
                ) : null}
              </div>
            )}
            
            {searchTerm && (
              <button
                onClick={() => navigate("/")}
                className="bg-primary-500 text-white px-6 py-2 rounded-lg hover:bg-primary-600 transition-colors"
              >
                Browse All Cars
              </button>
            )}
          </div>
        )}
          </>
        )}
      </div>

      {cityContent ? (
        <CityLandingContent citySlug={citySlug} />
      ) : null}
    </div>
  );
};

export default FilteredResults;
