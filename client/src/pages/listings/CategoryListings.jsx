import React from "react";
import { useNavigate, useParams, Link } from "react-router-dom";
import { useGetFilteredCarsQuery } from "../../redux/services/api";
import {
  FaCar,
  FaBus,
  FaTruck,
  FaMotorcycle,
  FaBolt,
  FaTractor,
} from "react-icons/fa6";
import { FaShuttleVan } from "react-icons/fa";
import { HiOutlineArrowLeft } from "react-icons/hi2";
import CarCard from "../../components/common/CarCard";
import CategoryFilterForm from "../../components/sections/filter/CategoryFilterForm";
import SortAndViewOptions from "../../components/listings/SortAndViewOptions";
import ListingPagination from "../../components/listings/ListingPagination";
import useListingUrl from "../../hooks/useListingUrl";
import { CATEGORY_TYPES, listingHref, listingQuery } from "../../utils/listingUrl";
import StructuredData from "../../components/common/StructuredData";

const categoryIcons = {
  cars: FaCar,
  car: FaCar,
  buses: FaBus,
  bus: FaBus,
  trucks: FaTruck,
  truck: FaTruck,
  vans: FaShuttleVan,
  van: FaShuttleVan,
  bikes: FaMotorcycle,
  bike: FaMotorcycle,
  "e-bikes": FaBolt,
  "e-bike": FaBolt,
  farm: FaTractor,
};

const categoryTitles = {
  cars: "Cars",
  car: "Cars",
  buses: "Buses",
  bus: "Buses",
  trucks: "Trucks",
  truck: "Trucks",
  vans: "Vans",
  van: "Vans",
  bikes: "Bikes",
  bike: "Bikes",
  "e-bikes": "E-Bikes",
  "e-bike": "E-Bikes",
  farm: "Farm",
};

const categoryDescriptions = {
  cars: "Cars, sedans, SUVs, and other passenger vehicles",
  car: "Cars, sedans, SUVs, and other passenger vehicles",
  buses: "Buses and commercial passenger vehicles",
  bus: "Buses and commercial passenger vehicles",
  trucks: "Trucks and heavy-duty vehicles",
  truck: "Trucks and heavy-duty vehicles",
  vans: "Vans and utility vehicles",
  van: "Vans and utility vehicles",
  bikes: "Motorcycles and bikes",
  bike: "Motorcycles and bikes",
  "e-bikes": "Electric bikes and scooters",
  "e-bike": "Electric bikes and scooters",
  farm: "Farm vehicles and agricultural equipment",
};

const categoryVehicleTypes = {
  cars: "Car",
  car: "Car",
  buses: "Bus",
  bus: "Bus",
  trucks: "Truck",
  truck: "Truck",
  vans: "Van",
  van: "Van",
  bikes: "Bike",
  bike: "Bike",
  "e-bikes": "E-bike",
  "e-bike": "E-bike",
  farm: "Farm",
};

const categoryBackgrounds = {
  cars: "/assets/categories/carCat.webp",
  car: "/assets/categories/carCat.webp",
  buses: "/assets/categories/busCat.webp",
  bus: "/assets/categories/busCat.webp",
  trucks: "/assets/categories/truckCat.webp",
  truck: "/assets/categories/truckCat.webp",
  vans: "/assets/categories/vanCat.webp",
  van: "/assets/categories/vanCat.webp",
  bikes: "/assets/categories/bikeCat.webp",
  bike: "/assets/categories/bikeCat.webp",
  "e-bikes": "/assets/categories/ebikeCat.webp",
  "e-bike": "/assets/categories/ebikeCat.webp",
  farm: "/assets/categories/farmCat.webp",
};

const CategoryListings = () => {
  const { category } = useParams();
  const navigate = useNavigate();
  const { page, sort: sortBy, setSort: setSortBy, viewMode, setViewMode, filters, pageHref } = useListingUrl("category-results");

  // Get vehicle type from category
  const vehicleType = categoryVehicleTypes[category];

  const { data, isLoading, error } = useGetFilteredCarsQuery(listingQuery({ page, sort: sortBy, filters: { ...filters, vehicleType } }), { skip: !vehicleType });

  const cars = data?.cars || [];
  const total = data?.total || 0;
  const pages = data?.pages || 0;

  const handleFilterChange = (next) => navigate(listingHref(`/listings/${category}`, new URLSearchParams(Object.entries(next || {}).filter(([, value]) => value))));

  // /listings/categories: every category as a link.
  if (!vehicleType) {
    return (
      <div className="min-h-screen bg-gray-50 px-4 py-10 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-5xl">
          <h1 className="mb-6 text-2xl font-bold text-gray-900 sm:text-3xl">Browse vehicles by category</h1>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Object.keys(CATEGORY_TYPES).map((slug) => {
              const Icon = categoryIcons[slug];
              return <li key={slug}><Link to={`/listings/${slug}`} className="flex min-h-20 items-center gap-4 rounded-xl border border-gray-200 bg-white p-4 shadow-sm transition hover:border-primary-500">
                <Icon className="h-8 w-8 shrink-0 text-primary-500" aria-hidden="true" />
                <span><span className="block font-semibold text-gray-900">{categoryTitles[slug]}</span><span className="block text-sm text-gray-600">{categoryDescriptions[slug]}</span></span>
              </Link></li>;
            })}
          </ul>
          <p className="mt-8"><Link to="/listings" className="font-semibold text-primary-600 underline underline-offset-2">See all vehicles</Link></p>
        </div>
      </div>
    );
  }

  const Icon = categoryIcons[category];
  const title = categoryTitles[category];
  const description = categoryDescriptions[category];

  return (
    <div className="min-h-screen bg-gray-50">
      <StructuredData.CollectionPageSchema
        name={title || `${category} for Sale in Pakistan`}
        description={description || `Browse ${category} for sale in Pakistan`}
      />
      <StructuredData.ItemListSchema cars={cars} />
      {/* Hero Section */}
      <div
        className="relative min-h-[48vh] bg-gradient-to-br from-primary-500 to-primary-500 text-white overflow-hidden"
        style={{
          backgroundImage: `url(${categoryBackgrounds[category] || "/assets/categories/carCat.webp"})`,
          backgroundSize: "cover",
          backgroundPosition: "center",
          backgroundRepeat: "no-repeat",
        }}
      >
        {/* Content */}
        <div className="relative z-10 flex min-h-[48vh] w-full flex-col justify-center items-center px-4 sm:px-6 py-6 sm:py-8 md:py-10 bg-black/50 backdrop-blur-[2px]">
          <Link
            to="/listings"
            className="absolute left-4 sm:left-6 top-6 sm:top-8 z-20 inline-flex flex-wrap items-center gap-2 text-white/80 hover:text-white transition max-w-full"
          >
            <HiOutlineArrowLeft className="flex-shrink-0" />
            <span className="break-words">Back to All Vehicles</span>
          </Link>

          {/* Main Content - glassmorphism card centered */}
          <div className="flex justify-center items-center w-full max-w-full">
            <div className="text-center w-full max-w-3xl mx-auto px-4 sm:px-6 py-5 sm:py-7 shrink-0">
              <div className="mb-4">
                <div className="inline-flex items-center justify-center w-20 h-20 rounded-2xl">
                  <Icon className="text-4xl text-white drop-shadow-md" />
                </div>
              </div>

              <h1 className="mb-2 text-balance text-xl font-bold leading-tight text-white drop-shadow-lg sm:mb-3 sm:text-2xl lg:text-3xl">
                {title}
              </h1>

              <p className="mb-5 max-w-3xl text-sm leading-relaxed text-white/90 drop-shadow-lg sm:mb-8 sm:text-sm lg:text-base">
                {description}
              </p>

              {total > 0 && (
                <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 shadow-sm backdrop-blur-md">
                  <span className="text-white font-semibold text-sm md:text-base">
                    {total} {total === 1 ? "Listing" : "Listings"} Available
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Results Section */}
      <div className="max-w-8xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="mb-4">
          <h2 className="text-2xl font-bold text-gray-800 mb-4">
            {title} Listings ({total})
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

        <div>
            {isLoading ? (
              <div className="text-center py-12">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-500 mx-auto"></div>
                <p className="mt-4 text-gray-600">
                  Loading {title.toLowerCase()} listings...
                </p>
              </div>
            ) : error ? (
              <div className="text-center py-12">
                <p className="text-red-600">
                  Error loading listings. Please try again.
                </p>
              </div>
            ) : cars.length === 0 ? (
              <div className="text-center py-12 bg-white rounded-lg shadow-md">
                <Icon className="text-6xl text-gray-300 mx-auto mb-4" />
                <h3 className="text-xl font-semibold text-gray-800 mb-2">
                  No {title} Listings Found
                </h3>
                <p className="text-gray-600 mb-6">
                  No {title.toLowerCase()} listings match your filters.
                </p>
                <Link
                  to="/create-post"
                  className="inline-block px-6 py-3 bg-primary-500 text-white rounded-lg hover:bg-primary-600 transition"
                >
                  Post a {title} Listing
                </Link>
              </div>
            ) : (
              <>
                <div
                  className={`mb-8 ${
                    viewMode === "list"
                      ? "grid grid-cols-1 gap-4"
                      : "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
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
      </div>
    </div>
  );
};

export default CategoryListings;
