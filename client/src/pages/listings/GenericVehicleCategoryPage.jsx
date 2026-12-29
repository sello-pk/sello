import React, { useEffect } from "react";
import {
  Link,
  Navigate,
  useLocation,
  useParams,
  useNavigate,
} from "react-router-dom";
import { useGetFilteredCarsQuery } from "../../redux/services/api";
import { HiOutlineArrowLeft } from "react-icons/hi2";
import CarCard from "../../components/common/CarCard";
import CategoryFilterForm from "../../components/sections/filter/CategoryFilterForm";
import ListingsCategoryBlogsSection from "../../components/sections/listings/ListingsCategoryBlogsSection";
import SortAndViewOptions from "../../components/listings/SortAndViewOptions";
import ListingPagination from "../../components/listings/ListingPagination";
import useListingUrl from "../../hooks/useListingUrl";
import { categorySlug, listingQuery } from "../../utils/listingUrl";
import { vehicleCategoryConfig } from "../../config/vehicleCategoryConfig";
import StructuredData from "../../components/common/StructuredData";

const GenericVehicleCategoryPage = () => {
  const { categoryType } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const config = vehicleCategoryConfig[categoryType?.toLowerCase()];

  const slug = categorySlug(categoryType);
  const { page, sort: sortBy, setSort: setSortBy, viewMode, setViewMode, filters, pageHref } = useListingUrl("category-results");

  // Redirect if invalid category
  useEffect(() => {
    if (!config) {
      navigate("/listings", { replace: true });
    }
  }, [config, navigate]);

  const vehicleType = config?.label;

  const { data, isLoading, error } = useGetFilteredCarsQuery(
    listingQuery({ page, sort: sortBy, filters: { ...filters, vehicleType } }), { skip: !config, refetchOnMountOrArgChange: true });

  const cars = data?.cars || [];
  const total = data?.total || 0;
  const pages = data?.pages || 0;

  if (!config) return null;
  // One address per category: /listings/car opens /listings/cars with the same filters.
  if (slug !== categoryType) return <Navigate to={`/listings/${slug}${location.search}`} replace />;

  const handleFilterChange = (newFilters) => {
    const newParams = new URLSearchParams();
    if (newFilters) {
      Object.entries(newFilters).forEach(([key, value]) => {
        if (value) {
          newParams.set(key, value);
        }
      });
    }
    navigate(
      `/listings/${slug}${newParams.toString() ? "?" + newParams.toString() : ""}`,
      { replace: true },
    );
  };

  const Icon = config.icon;

  return (
    <div className="min-h-screen bg-gray-50 overflow-x-hidden">
      <StructuredData.CollectionPageSchema
        name={config?.title || `${vehicleType} for Sale`}
        description={config?.description || `Browse ${vehicleType} for sale in Pakistan`}
      />
      <StructuredData.ItemListSchema cars={cars} />
      {/* Content-driven height keeps every category readable on short and narrow screens. */}
      <header aria-labelledby="category-hero-title" className="flex min-h-[48vh] w-full items-center bg-primary-500 text-white">
        <div className="mx-auto w-full max-w-7xl px-4 py-5 sm:px-6 sm:py-7 lg:px-8">
          <Link
            to="/listings"
            className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-md text-sm font-medium text-white transition hover:text-white/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white sm:text-base"
          >
            <HiOutlineArrowLeft className="h-5 w-5 shrink-0" aria-hidden="true" />
            Back to Vehicles
          </Link>
          <div className="mx-auto flex w-full max-w-3xl flex-col items-center px-1 pb-3 pt-1 text-center sm:pb-4 sm:pt-1">
            <div className="mb-2 inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/15 sm:h-14 sm:w-14">
              <Icon className="text-2xl text-white drop-shadow-md sm:text-3xl" aria-hidden="true" />
            </div>
            <h1 id="category-hero-title" className="mb-2 max-w-full break-words text-balance text-xl font-bold leading-tight tracking-tight text-white sm:mb-3 sm:text-2xl lg:text-3xl">
              {config.title}
            </h1>
            <p className="max-w-full break-words text-sm leading-relaxed text-white/90 sm:text-sm lg:text-base">
              {config.description}
            </p>
          </div>
        </div>
      </header>

      {/* Results Section */}
      <div className="max-w-8xl mx-auto px-3 sm:px-4 md:px-6 xl:px-8 py-4 sm:py-6 lg:py-8">
        <div id="category-results" className="mb-4 scroll-mt-24">
          <h2 className="text-xl sm:text-2xl font-bold text-gray-800 mb-4">
            {config.title} Listings ({total})
          </h2>
          <SortAndViewOptions
            sortBy={sortBy}
            onSortChange={setSortBy}
            viewMode={viewMode}
            onViewChange={setViewMode}
            totalResults={total}
            resultLabel="vehicles"
            activeFilterCount={Object.values(filters).filter(Boolean).length}
            filterContent={({ closeDrawer }) => (
              <CategoryFilterForm
                compact
                vehicleType={vehicleType}
                onFilter={(next) => {
                  handleFilterChange(next);
                  closeDrawer?.();
                }}
              />
            )}
          />
        </div>

        <div className="min-w-0">
            {isLoading ? (
              <div className="text-center py-12">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-500 mx-auto"></div>
                <p className="mt-4 text-gray-600">
                  Loading {categoryType} listings...
                </p>
              </div>
            ) : error ? (
              <div className="text-center py-12">
                <p className="text-red-600">
                  Error loading listings. Please try again.
                </p>
              </div>
            ) : cars.length === 0 ? (
              <div className="text-center py-12 bg-white rounded-lg shadow-sm">
                <Icon className="text-6xl text-gray-300 mx-auto mb-4" />
                <h3 className="text-xl font-semibold text-gray-800 mb-2">
                  No Listings Found
                </h3>
                <p className="text-gray-600 mb-6">
                  No {categoryType} listings match your filters.
                </p>
                <Link
                  to="/create-post"
                  className="inline-block px-6 py-3 bg-primary-500 text-white rounded-lg hover:bg-primary-600 transition"
                >
                  Post a Listing
                </Link>
                <ListingPagination page={page} pages={pages} hrefFor={pageHref} />
              </div>
            ) : (
              <>
                <div
                  className={`mb-6 sm:mb-8 ${
                    viewMode === "list"
                      ? "grid grid-cols-1 gap-3 sm:gap-4"
                      : "grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3 gap-2 sm:gap-4"
                  }`}
                >
                  {cars.map((car) => (
                    <CarCard
                      key={car._id}
                      car={car}
                      variant={viewMode === "list" ? "list" : "grid"}
                    />
                  ))}
                </div>

                <ListingPagination page={page} pages={pages} hrefFor={pageHref} />
              </>
            )}
        </div>

        <ListingsCategoryBlogsSection
          categorySlug={vehicleType.toLowerCase()}
        />
      </div>
    </div>
  );
};

export default GenericVehicleCategoryPage;
