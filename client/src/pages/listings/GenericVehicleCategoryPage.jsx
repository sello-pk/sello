import { compareUsage } from "../../utils/commercialFields";
import React, { useState, useEffect, useMemo } from "react";
import {
  useSearchParams,
  Link,
  useParams,
  useNavigate,
} from "react-router-dom";
import { useGetFilteredCarsQuery } from "../../redux/services/api";
import { HiOutlineArrowLeft } from "react-icons/hi2";
import CarCard from "../../components/common/CarCard";
import CategoryFilterForm from "../../components/sections/filter/CategoryFilterForm";
import ListingsCategoryBlogsSection from "../../components/sections/listings/ListingsCategoryBlogsSection";
import SortAndViewOptions from "../../components/listings/SortAndViewOptions";
import { vehicleCategoryConfig } from "../../config/vehicleCategoryConfig";
import StructuredData from "../../components/common/StructuredData";

const sortCars = (cars, sortBy) => {
  if (!cars?.length) return cars;
  const list = [...cars];
  switch (sortBy) {
    case "price-low":
      return list.sort((a, b) => (a.price || 0) - (b.price || 0));
    case "price-high":
      return list.sort((a, b) => (b.price || 0) - (a.price || 0));
    case "year-new":
      return list.sort((a, b) => (b.year || 0) - (a.year || 0));
    case "year-old":
      return list.sort((a, b) => (a.year || 0) - (b.year || 0));
    case "mileage-low":
      return list.sort(compareUsage);
    case "mileage-high":
      return list.sort((a, b) => compareUsage(b, a));
    case "oldest":
      return list.sort(
        (a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0),
      );
    case "newest":
    default:
      return list.sort(
        (a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0),
      );
  }
};

const GenericVehicleCategoryPage = () => {
  const { categoryType } = useParams();
  const navigate = useNavigate();
  const config = vehicleCategoryConfig[categoryType?.toLowerCase()];

  const [searchParams] = useSearchParams();
  const [page, setPage] = useState(parseInt(searchParams.get("page")) || 1);
  const [sortBy, setSortBy] = useState("newest");
  const [viewMode, setViewMode] = useState("grid");
  const [filters, setFilters] = useState(() => {
    const params = {};
    searchParams.forEach((value, key) => {
      if (key !== "guide") params[key] = value;
    });
    return params;
  });

  // Redirect if invalid category
  useEffect(() => {
    if (!config) {
      navigate("/listings", { replace: true });
    }
  }, [config, navigate]);

  const vehicleType = config?.label;

  const queryParams = {
    page,
    limit: 36,
    vehicleType,
    ...filters,
  };

  const { data, isLoading, error } = useGetFilteredCarsQuery(queryParams, { skip: !config });

  const rawCars = data?.cars;
  const cars = useMemo(() => rawCars || [], [rawCars]);
  const sortedCars = useMemo(() => sortCars(cars, sortBy), [cars, sortBy]);
  const total = data?.total || 0;
  const pages = data?.pages || 0;

  if (!config) return null;

  const handleFilterChange = (newFilters) => {
    setFilters(newFilters || {});
    setPage(1);
    const newParams = new URLSearchParams();
    if (newFilters) {
      Object.entries(newFilters).forEach(([key, value]) => {
        if (value) {
          newParams.set(key, value);
        }
      });
    }
    navigate(
      `/listings/${categoryType?.toLowerCase()}${newParams.toString() ? "?" + newParams.toString() : ""}`,
      { replace: true },
    );
  };

  const handlePageChange = (newPage) => {
    setPage(newPage);
    const newParams = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value) {
        newParams.set(key, value);
      }
    });
    if (newPage > 1) {
      newParams.set("page", newPage.toString());
    }
    navigate(
      `/listings/${categoryType?.toLowerCase()}?${newParams.toString()}`,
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
        <div className="mb-4">
          <h2 className="text-xl sm:text-2xl font-bold text-gray-800 mb-4">
            {config.title} Listings ({total})
          </h2>
          <SortAndViewOptions
            sortBy={sortBy}
            onSortChange={setSortBy}
            viewMode={viewMode}
            onViewChange={setViewMode}
            totalResults={sortedCars.length}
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
                  {sortedCars.map((car) => (
                    <CarCard
                      key={car._id}
                      car={car}
                      variant={viewMode === "list" ? "list" : "grid"}
                    />
                  ))}
                </div>

                {pages > 1 && (
                  <div className="flex flex-col sm:flex-row justify-center items-center gap-2.5 sm:gap-3 mt-6 sm:mt-8">
                    <button
                      onClick={() => handlePageChange(page - 1)}
                      disabled={page === 1}
                      className="inline-flex items-center justify-center min-w-[120px] px-4 py-2.5 bg-white border border-gray-300 rounded-xl disabled:opacity-50 disabled:cursor-not-allowed text-sm font-medium hover:bg-gray-50 transition-colors"
                    >
                      Previous
                    </button>
                    <div className="flex flex-wrap justify-center gap-1 sm:gap-2 max-w-full overflow-x-auto">
                      {Array.from({ length: Math.min(pages, 7) }, (_, i) => {
                        let pageNum;
                        if (pages <= 7) {
                          pageNum = i + 1;
                        } else if (page <= 4) {
                          pageNum = i < 5 ? i + 1 : i === 5 ? "..." : pages;
                        } else if (page >= pages - 3) {
                          pageNum =
                            i < 2 ? (i === 0 ? 1 : "...") : pages - 6 + i;
                        } else {
                          pageNum =
                            i === 0
                              ? 1
                              : i === 1
                                ? "..."
                                : i === 5
                                  ? "..."
                                  : i === 6
                                    ? pages
                                    : page - 2 + i - 2;
                        }

                        if (pageNum === "...") {
                          return (
                            <span
                              key={i}
                              className="px-2 sm:px-3 py-2 text-gray-500"
                            >
                              ...
                            </span>
                          );
                        }

                        return (
                          <button
                            key={pageNum}
                            onClick={() => handlePageChange(pageNum)}
                            className={`min-w-10 px-3 py-2 rounded-xl text-sm font-medium transition-colors ${
                              page === pageNum
                                ? "bg-primary-500 text-white"
                                : "bg-white border border-gray-300 hover:bg-gray-50"
                            }`}
                          >
                            {pageNum}
                          </button>
                        );
                      })}
                    </div>
                    <button
                      onClick={() => handlePageChange(page + 1)}
                      disabled={page === pages}
                      className="inline-flex items-center justify-center min-w-[120px] px-4 py-2.5 bg-primary-500 text-white rounded-xl disabled:opacity-50 disabled:cursor-not-allowed text-sm font-semibold hover:bg-primary-600 transition-colors"
                    >
                      Next
                    </button>
                  </div>
                )}
              </>
            )}
        </div>

        <ListingsCategoryBlogsSection
          categorySlug={categoryType?.toLowerCase()}
        />
      </div>
    </div>
  );
};

export default GenericVehicleCategoryPage;
