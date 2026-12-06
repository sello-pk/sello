import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import brandsHeroImage from "../assets/images/listingHero.webp";
import { useGetAllCategoriesQuery } from "../redux/services/adminApi";
import { useGetCarCountsByMakeQuery } from "../redux/services/api";
import BrandTile from "../components/common/BrandTile";
import { Spinner } from "../components/ui/Loading";

const VEHICLE_TYPE_TABS = [
  { value: null, label: "All Brands" },
  { value: "Car", label: "Car" },
  { value: "Bus", label: "Bus" },
  { value: "Truck", label: "Truck" },
  { value: "Van", label: "Van" },
  { value: "Bike", label: "Bike" },
  { value: "E-bike", label: "E-bike" },
  { value: "Farm", label: "Farm" },
];

const AllBrands = () => {
  const navigate = useNavigate();
  const [selectedVehicleType, setSelectedVehicleType] = useState(null); // null = All Brands

  // Fetch raw "make" categories and resolve by vehicleType in this page.
  // This avoids same-name make collisions across types (e.g., Honda car vs bike).
  const { data: allMakesRaw = [], isLoading: categoriesLoading } =
    useGetAllCategoriesQuery(
      { type: "car", subType: "make", isActive: "true" },
      { refetchOnMountOrArgChange: true },
    );

  const makes = React.useMemo(
    () => (Array.isArray(allMakesRaw) ? allMakesRaw : []),
    [allMakesRaw],
  );

  const { data: countsByMake = [], isLoading: countsLoading, isSuccess: countsReady } =
    useGetCarCountsByMakeQuery({ groupBy: "vehicleType" }, { refetchOnMountOrArgChange: true });

  // Filter active brands with images and sort by order; when a vehicle type tab is selected, show only that type
  const activeBrands = React.useMemo(() => {
    if (!makes || makes.length === 0) return [];

    const countsByTypeAndMake = new Map();
    for (const { _id, count } of countsByMake) {
      if (!_id?.make || !_id.vehicleType) continue;
      countsByTypeAndMake.set(`${_id.vehicleType}:${_id.make}`, count);
    }

    const filtered = makes.filter(
      (brand) =>
        brand?.isActive &&
        brand?.image &&
        (selectedVehicleType == null ||
          brand?.vehicleType === selectedVehicleType),
    );

    // Keep every make entry separate by vehicle type (no cross-type merge).
    return filtered
      .map((brand) => {
        const brandNameNormalized = (brand?.name || "").trim().toLowerCase();
        const vehicleType = selectedVehicleType || brand.vehicleType;
        const postCount = countsReady && vehicleType
          ? countsByTypeAndMake.get(`${vehicleType}:${brandNameNormalized}`) ?? 0
          : undefined;
        return { ...brand, postCount };
      })
      .sort((a, b) => {
        const orderA = a.order || 0;
        const orderB = b.order || 0;
        if (orderA !== orderB) return orderA - orderB;
        return (a.name || "").localeCompare(b.name || "");
      });
  }, [makes, countsByMake, countsReady, selectedVehicleType]);

  const isLoading = categoriesLoading || countsLoading;

  const handleBrandClick = (brand) => {
    const params = new URLSearchParams({ make: brand.name || "" });
    // Always include vehicleType to avoid cross-type make collisions in results.
    const vehicleType = selectedVehicleType || brand?.vehicleType;
    if (vehicleType) params.set("vehicleType", vehicleType);
    navigate(`/search-results?${params.toString()}`);
  };

  const heading =
    selectedVehicleType == null
      ? "All Vehicle Brands"
      : `All ${selectedVehicleType} Brands`;
  const subtitle =
    selectedVehicleType == null
      ? "Explore our wide selection of vehicle brands — cars, bikes, trucks, and more."
      : `Explore our wide selection of ${selectedVehicleType.toLowerCase()} brands.`;

  return (
    <div className="min-h-screen bg-slate-50">
      <section className="relative isolate min-h-[48vh] overflow-hidden bg-[#050B20] text-white">
        <img
          src={brandsHeroImage}
          alt=""
          className="absolute inset-0 -z-20 h-full w-full object-cover object-center"
          decoding="async"
          fetchpriority="high"
        />
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-[#050B20]/80 via-[#050B20]/60 to-[#050B20]/30" />
        <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6 sm:py-7 lg:px-8">
          <nav aria-label="Breadcrumb" className="mb-4 flex flex-wrap items-center justify-center gap-2 text-center text-sm text-slate-300">
            <Link to="/" className="hover:text-white hover:underline">Home</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page" className="text-white">Vehicle Brands</span>
          </nav>
          <h1 className="mx-auto mb-2 max-w-3xl text-center text-balance text-xl font-bold leading-tight tracking-tight sm:mb-3 sm:text-2xl lg:text-3xl">{heading}</h1>
          <p className="mx-auto mb-5 max-w-3xl text-center text-sm leading-relaxed text-slate-200 sm:mb-8 sm:text-sm lg:text-base">{subtitle}</p>
        </div>
      </section>

      <div className="mx-auto max-w-8xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
        {/* Vehicle type tabs */}
        <div className="mb-6 flex flex-wrap gap-2" role="group" aria-label="Filter brands by vehicle type">
          {VEHICLE_TYPE_TABS.map((tab) => (
            <button
              key={tab.label}
              type="button"
              aria-pressed={selectedVehicleType === tab.value}
              onClick={() => setSelectedVehicleType(tab.value)}
              className={`min-h-11 rounded-lg border px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 ${
                selectedVehicleType === tab.value
                  ? "border-primary-500 bg-primary-500 text-slate-950"
                  : "border-slate-200 bg-white text-slate-700 hover:border-primary-500"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {isLoading ? (
          <div className="flex justify-center items-center py-20">
            <Spinner fullScreen={false} />
          </div>
        ) : activeBrands.length === 0 ? (
          <div className="text-center py-20">
            <p className="text-gray-500 text-lg">
              No brands available for this category.
            </p>
            <p className="text-gray-400 text-sm mt-2">
              Brands will appear here once uploaded by admin.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 min-[400px]:grid-cols-3 sm:grid-cols-4 sm:gap-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-8">
            {activeBrands.map((brand) => (
              <BrandTile
                key={brand._id || brand.slug}
                brand={brand}
                className="w-full min-w-0"
                count={brand.postCount}
                vehicleType={selectedVehicleType == null ? brand.vehicleType : undefined}
                onSelect={() => handleBrandClick(brand)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default AllBrands;
