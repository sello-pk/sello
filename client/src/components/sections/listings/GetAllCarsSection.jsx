import React, { useState, useEffect, useMemo, useCallback, memo } from "react";
import { IoIosArrowRoundUp } from "react-icons/io";
import { Link, useNavigate, useLocation, useSearchParams } from "react-router-dom";
import { useGetCarsQuery } from "../../../redux/services/api";
import CarCard from "../../common/CarCard";
import SortAndViewOptions from "../../listings/SortAndViewOptions";
import ListingPagination from "../../listings/ListingPagination";
import useListingUrl from "../../../hooks/useListingUrl";
import { LISTING_PAGE_SIZE } from "../../../utils/listingUrl";
import FilterForm from "../filter/FilterForm";
import StructuredData from "../../common/StructuredData";
import { blockAdsForPage } from "../../../utils/seoPolicy";
import { buildListingsSearchUrl } from "../../../utils/urlBuilders";

// Skeleton matching CarCard layout (rounded-xl, 3:2 image, content block)
const CarCardSkeleton = () => (
  <div className="bg-white rounded-xl overflow-hidden border border-[#e5e7eb] shadow-md animate-pulse flex flex-col">
    <div className="w-full aspect-[4/3] sm:aspect-[3/2] bg-gray-200" />
    <div className="p-4 flex flex-col flex-1">
      <div className="h-4 bg-gray-200 rounded w-3/4" />
      <div className="h-3 bg-gray-100 rounded w-1/2 mt-1.5" />
      <div className="border-t border-gray-100 my-3" />
      <div className="flex justify-between gap-2">
        <div className="h-3 bg-gray-100 rounded w-14" />
        <div className="h-3 bg-gray-100 rounded w-12" />
        <div className="h-3 bg-gray-100 rounded w-14" />
      </div>
      <div className="border-t border-gray-100 mt-3 pt-3 flex justify-end">
        <div className="h-5 bg-gray-200 rounded w-24" />
      </div>
    </div>
  </div>
);

// Safe capitalize function
// const capitalize = (str) => {
//   if (!str || typeof str !== "string") return "";
//   return str.charAt(0).toUpperCase() + str.slice(1);
// };

// capitalize();

const GetAllCarsSection = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [activeTab, setActiveTab] = useState("all");
  const { page: urlPage, sort: sortBy, setSort: setSortBy, viewMode, setViewMode, pageHref } = useListingUrl("explore-vehicles");

  // Check if we're on home page or listing page
  const isHomePage = location.pathname === "/" || location.pathname === "/home";
  const limit = isHomePage ? 6 : LISTING_PAGE_SIZE; // Show 6 on home, 36 on listing page
  const page = isHomePage ? 1 : urlPage;

  // Get URL parameters
  const [searchParams] = useSearchParams();
  const urlSearch = searchParams.get("search") || "";
  const urlCondition = (searchParams.get("condition") || "").toLowerCase();
  const urlTransmission = searchParams.get("transmission") || "";
  const urlFuelType = searchParams.get("fuelType") || "";
  const urlBodyType = searchParams.get("bodyType") || "";
  const urlVehicleType = searchParams.get("vehicleType") || "";

  // Keep the "New / Used" tab in sync with URL query param.
  // This ensures the "Or Browse By Types" buttons filter correctly on arrival.
  useEffect(() => {
    if (urlCondition === "new" || urlCondition === "used") setActiveTab(urlCondition);
    else setActiveTab("all");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlCondition]);

  // Memoize query params to prevent unnecessary refetches
  const queryParams = useMemo(
    () => ({
      page,
      limit,
      ...(!isHomePage && sortBy !== "newest" && { sort: sortBy }),
      // Only apply condition filter if not 'all cars'
      ...(activeTab !== "all" && { condition: activeTab }),
      // Apply search term if present in URL
      ...(urlSearch && { search: urlSearch }),
      // Additional "Or Browse By Types" filters (passed from URL)
      ...(urlTransmission && { transmission: urlTransmission }),
      ...(urlFuelType && { fuelType: urlFuelType }),
      ...(urlBodyType && { bodyType: urlBodyType }),
      ...(urlVehicleType && { vehicleType: urlVehicleType }),
    }),
    [
      page,
      isHomePage,
      sortBy,
      activeTab,
      limit,
      urlSearch,
      urlTransmission,
      urlFuelType,
      urlBodyType,
      urlVehicleType,
    ],
  );

  // Call backend with pagination and filtering
  const {
    data: carsData,
    isLoading,
    error,
    refetch,
  } = useGetCarsQuery(queryParams, { refetchOnMountOrArgChange: true });

  // Cars data from API with fallback to empty array
  const cars = useMemo(
    () => (Array.isArray(carsData?.cars) ? carsData.cars : []),
    [carsData?.cars],
  );

  // AdSense: never show ads beside an empty or failed inventory block.
  useEffect(() => {
    if (isLoading) return undefined;
    if (error || (activeTab === "all" && cars.length === 0)) {
      return blockAdsForPage();
    }
    return undefined;
  }, [isLoading, error, activeTab, cars.length]);

  // Handle tab change with useCallback
  const handleTabChange = useCallback(
    (tab) => {
      setActiveTab(tab);
      // Sync condition back to URL so backend filters match.
      const params = new URLSearchParams(searchParams);
      params.delete("page");
      if (tab === "all") params.delete("condition");
      else params.set("condition", tab);

      const basePath = "/listings";
      navigate(`${basePath}${params.toString() ? `?${params.toString()}` : ""}`);
    },
    [navigate, searchParams],
  );

  // Define the available tabs - memoized
  const tabs = useMemo(
    () => [
      { id: "all", label: "All Vehicles", compact: "All" },
      { id: "new", label: "New Vehicles", compact: "New" },
      { id: "used", label: "Used Vehicles", compact: "Used" },
    ],
    [],
  );

  // Filter cars based on active tab (client-side fallback) - memoized
  const filteredCars = useMemo(() => {
    if (activeTab === "all") return cars;
    return cars.filter(
      (car) => car.condition?.toLowerCase() === activeTab.toLowerCase(),
    );
  }, [cars, activeTab]);

  const handleDrawerFilter = useCallback(
    (filters) => {
      if (filters && Object.keys(filters).length > 0) {
        navigate(buildListingsSearchUrl(filters));
      }
    },
    [navigate],
  );

  const activeFilterCount = [
    urlSearch,
    urlCondition,
    urlTransmission,
    urlFuelType,
    urlBodyType,
    urlVehicleType,
  ].filter(Boolean).length;

  // Prevent rendering on search-results page to avoid conflicts
  if (
    location.pathname === "/search-results" ||
    location.pathname.startsWith("/used-cars/") ||
    location.pathname.startsWith("/admin")
  ) {
    return null;
  }

  // Listings-page JSON-LD (WebSite + BreadcrumbList + SearchResultsPage + ItemList)
  // is emitted from here so it reflects the exact cars rendered below.
  const listingsStructuredData = isHomePage ? null : (
    <StructuredData.ListingsPageSchema cars={filteredCars} />
  );

  // Show skeleton loaders while loading
  if (isLoading) {
    return (
      <section id="explore-vehicles" className={isHomePage ? "px-3 sm:px-4 md:px-6 lg:px-8 py-10 md:py-12" : "py-5 sm:py-7"}>
        {listingsStructuredData}
        <div className="max-w-8xl mx-auto w-full">
          <h2 className="text-2xl md:text-3xl font-bold text-[#0B0C1E] mb-2">
            Explore All Vehicles
          </h2>
          <p className="text-gray-500 text-sm mb-6">
            Browse new and used vehicles
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {[...Array(8)].map((_, index) => (
              <CarCardSkeleton key={index} />
            ))}
          </div>
        </div>
      </section>
    );
  }

  // API failure with empty data must NOT look like “no inventory” — Google
  // previously indexed that empty-state copy when the listings request failed.
  if (error && cars.length === 0) {
    return (
      <section id="explore-vehicles" className={isHomePage ? "px-3 sm:px-4 md:px-6 lg:px-8 py-10 md:py-12" : "py-5 sm:py-7"}>
        {listingsStructuredData}
        <div className="max-w-8xl mx-auto w-full">
          <div className="rounded-xl border border-[#e5e7eb] bg-white py-12 px-6 text-center">
            <h2 className="text-xl font-semibold text-[#0B0C1E] mb-2">
              Vehicles temporarily unavailable
            </h2>
            <p className="text-gray-600 mb-6">
              We could not load listings right now. Please try again — inventory
              is updated throughout the day on Sello.pk.
            </p>
            <button
              type="button"
              onClick={() => {
                refetch();
              }}
              className="px-6 py-2.5 bg-[#ff8a00] text-white rounded-xl font-semibold hover:brightness-110 transition-colors"
            >
              Retry
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      id="explore-vehicles"
      className={`scroll-mt-24 min-w-0 overflow-x-hidden ${
        isHomePage
          ? "px-3 max-w-8xl mx-auto sm:px-4 md:px-6 lg:px-8 py-10 md:py-12"
          : "py-5 sm:py-7"
      }`}
    >
      {listingsStructuredData}
      <div className="min-w-0 max-w-full">
        {isHomePage ? (
          <>
            <h2 className="text-2xl md:text-3xl font-bold text-[#0B0C1E]">
              Explore All Vehicles
            </h2>
            <p className="text-gray-500 text-sm mt-1">
              Browse new and used vehicles
            </p>
          </>
        ) : null}

        {/* Tabs: compact row on mobile (short labels), full labels from sm — no horizontal scroll */}
        <div
          className={`${isHomePage ? "mt-6" : "mt-5"} flex w-full min-w-0 max-w-full flex-wrap gap-1 p-1 bg-gray-100 rounded-xl sm:flex-nowrap sm:justify-start`}
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              aria-label={tab.label}
              title={tab.label}
              onClick={() => handleTabChange(tab.id)}
              className={`min-w-0 flex-1 basis-0 sm:flex-none sm:basis-auto rounded-lg font-semibold transition-[color,background-color] duration-200 px-2 py-2 text-xs sm:px-4 sm:py-2.5 sm:text-sm whitespace-nowrap ${
                activeTab === tab.id
                  ? "bg-white text-[#0B0C1E] shadow-sm"
                  : "text-gray-600 hover:text-[#0B0C1E] hover:bg-white/50"
              }`}
            >
              <span className="sm:hidden">{tab.compact}</span>
              <span className="hidden sm:inline">{tab.label}</span>
            </button>
          ))}
        </div>

        {/* Filter drawer trigger (listings page only) */}
        {!isHomePage && (
          <div className="mt-5">
            <SortAndViewOptions
              sortBy={sortBy}
              onSortChange={setSortBy}
              viewMode={viewMode}
              onViewChange={setViewMode}
              totalResults={carsData?.total || 0}
              resultLabel="vehicles"
              activeFilterCount={activeFilterCount}
              filterContent={({ closeDrawer }) => (
                <FilterForm
                  compact
                  onFilter={(filters) => {
                    handleDrawerFilter(filters);
                    closeDrawer?.();
                  }}
                />
              )}
            />
          </div>
        )}

        {/* Cars Grid */}
        <div
          className={`mt-6 min-w-0 ${
            !isHomePage && viewMode === "list"
              ? "grid grid-cols-1 gap-4 sm:gap-6"
              : "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-6"
          }`}
        >
          {filteredCars.length === 0 ? (
            <div className="col-span-full rounded-xl border border-[#e5e7eb] bg-white py-16 px-6 text-center">
              <p className="text-gray-500 text-lg">
                {activeTab === "all"
                  ? "No vehicles match this view right now."
                  : `No ${activeTab} vehicles found for this filter.`}
              </p>
              <p className="text-gray-400 text-sm mt-2">
                Try another tab, browse{" "}
                <button
                  type="button"
                  className="text-[#ff8a00] font-medium underline-offset-2 hover:underline"
                  onClick={() => navigate("/listings")}
                >
                  all listings
                </button>
                , or check city pages like{" "}
                <Link to="/used-cars/lahore" className="text-[#ff8a00] font-medium underline-offset-2 hover:underline">
                  Lahore
                </Link>
                .
              </p>
            </div>
          ) : (
            (isHomePage ? filteredCars.slice(0, 6) : filteredCars).map(
              (car) => (
                <CarCard
                  key={car._id}
                  car={car}
                  variant={
                    !isHomePage && viewMode === "list" ? "list" : "grid"
                  }
                />
              ),
            )
          )}
        </div>

        {/* View All Link - Show on home page when there are cars */}
        {isHomePage && filteredCars.length > 0 && (
          <div className="flex justify-center mt-10">
            <button
              onClick={() => {
                const params = new URLSearchParams();
                if (activeTab !== "all") {
                  params.append("condition", activeTab);
                }
                navigate(
                  `/listings${params.toString() ? "?" + params.toString() : ""}`,
                );
              }}
              className="px-6 py-3 bg-[#ff8a00] text-white rounded-xl font-semibold hover:brightness-110 transition-colors shadow-md flex items-center gap-2"
            >
              View All Vehicles
              <IoIosArrowRoundUp className="text-xl rotate-[40deg]" />
            </button>
          </div>
        )}

        {!isHomePage && <ListingPagination page={page} pages={carsData?.pages || 1} hrefFor={pageHref} />}
      </div>
    </section>
  );
};

// Memoize the component to prevent unnecessary rerenders
export default memo(GetAllCarsSection);
