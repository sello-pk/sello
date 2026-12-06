import React, { useEffect, useRef } from "react";
import { useParams, useLocation, useNavigate } from "react-router-dom";
import { useGetSingleCarQuery, useGetLiveAuctionByCarIdQuery, useGetMeQuery } from "../../redux/services/api";
import { getAccessToken } from "../../utils/tokenRefresh";
import FeaturedListingOffer, { featuredCheckoutEnabled } from "../../components/features/listings/FeaturedListingOffer";
import { useRecentlyViewedCars } from "../../hooks/useRecentlyViewedCars";
import CarDetailsHeroSection from "../../components/sections/carDetails/CarDetailsHeroSection";
import CarDetailsGallerySection from "../../components/sections/carDetails/CarDetailsGallerySection";
import Btns from "../../components/sections/carDetails/Btns";
import CarDetailsEtc from "../../components/sections/carDetails/CarDetailsEtc";
import BrandMarquee from "../../components/BrandMarquee";
import { Link } from "react-router-dom";
import { AdSenseSlot } from "../../components/ads";
import BlogSection from "../../components/sections/home/BlogSection";
import CustomerReviews from "../../components/sections/carDetails/CustomerReviews";
import Breadcrumb from "../../components/common/Breadcrumb";
import ListingCompareControl from "../../components/common/ListingCompareControl";
import SimilarListings from "../../components/sections/carDetails/SimilarListings";
import RecentlyViewed from "../../components/sections/carDetails/RecentlyViewed";
import ListingReviews from "../../components/reviews/ListingReviews";
import SEO from "../../components/common/SEO";
import StructuredData from "../../components/common/StructuredData";
import { extractCarIdFromSlug, buildCarUrl } from "../../utils/urlBuilders";
import AuctionBidBlock from "../../components/auction/AuctionBidBlock";
import { trackViewContent } from "../../utils/metaPixel.js";

const CarDetails = () => {
  const { id: routeParam } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const extractedCarId = extractCarIdFromSlug(routeParam);
  const { data: viewer } = useGetMeQuery(undefined, {
    skip: !featuredCheckoutEnabled || !getAccessToken(),
  });

  // Call all hooks at the top before any conditional logic
  const {
    data: car,
    isLoading,
    error,
  } = useGetSingleCarQuery(extractedCarId, {
    skip: !extractedCarId,
    refetchOnMountOrArgChange: true,
  });
  const { data: liveAuctionByCar } = useGetLiveAuctionByCarIdQuery(extractedCarId, {
    skip: !extractedCarId,
  });
  const { addRecentlyViewed } = useRecentlyViewedCars();
  const viewContentTrackedId = useRef(null);

  // Track car as recently viewed when it loads
  useEffect(() => {
    if (car && car._id) {
      addRecentlyViewed(car);
    }
  }, [car, addRecentlyViewed]);

  // Canonicalize legacy /car-details/* and short /cars/<id> to the SEO slug URL.
  // replace: true avoids breaking back-button / bookmark history stacks.
  useEffect(() => {
    if (!car?._id) return;
    const canonicalPath = buildCarUrl(car);
    if (!canonicalPath || canonicalPath === "/listings") return;
    if (location.pathname === canonicalPath) return;
    const isLegacyDetails = location.pathname.startsWith("/car-details/");
    const isCarsPath = location.pathname.startsWith("/cars/");
    if (!isLegacyDetails && !isCarsPath) return;
    navigate(`${canonicalPath}${location.search || ""}${location.hash || ""}`, {
      replace: true,
      state: location.state,
    });
  }, [car, location.pathname, location.search, location.hash, location.state, navigate]);

  useEffect(() => {
    if (!car?._id) return;
    if (viewContentTrackedId.current === car._id) return;
    viewContentTrackedId.current = car._id;
    trackViewContent(car);
  }, [car]);

  // Scroll to top when component mounts or route changes
  useEffect(() => {
    // Scroll to top immediately when navigating to car details page
    window.scrollTo({
      top: 0,
      left: 0,
      behavior: "instant",
    });
  }, [routeParam, location.pathname]);

  // Ensure body overflow is restored when leaving this page
  useEffect(() => {
    // Restore body styles on mount and when location changes
    if (document.body) {
      document.body.style.overflow = "";
      document.body.style.paddingRight = "";
    }
  }, [location.pathname]);

  // Cleanup function to restore body styles
  useEffect(() => {
    return () => {
      if (document.body) {
        document.body.style.overflow = "";
        document.body.style.paddingRight = "";
      }
    };
  }, []);

  const breadcrumbItems = [
    { label: "Cars", path: "/listings" },
    {
      label: car
        ? `${car.make || ""} ${car.model || ""}`.trim() || "Car Details"
        : "Car Details",
      path: `/cars/${routeParam}`,
    },
  ];

  if (error) {
    // Car details error
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          {/* Only a real "gone" response is noindexed. Temporary API errors must
              not deindex a live listing. */}
          {(error?.status === 404 || error?.status === 400 || error?.originalStatus === 404) && (
            <SEO
              title="Car Listing Not Available | Sello.pk"
              description="This car listing is no longer available on Sello.pk. Browse other cars for sale in Pakistan."
              robots="noindex, follow"
            />
          )}
          <p className="text-red-500 text-lg mb-2">Error loading car details</p>
          <p className="text-gray-600 text-sm mb-4">
            {error?.data?.message || error?.message || "Please try again later"}
          </p>
          <button
            onClick={() => navigate("/listings")}
            className="px-4 py-2 bg-primary-500 text-white rounded-lg hover:opacity-90 transition-colors"
          >
            Back to Cars
          </button>
        </div>
      </div>
    );
  }

  if (!extractedCarId) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <SEO
            title="Car Listing Not Available | Sello.pk"
            description="This car listing is no longer available on Sello.pk. Browse other cars for sale in Pakistan."
            robots="noindex, follow"
          />
          <p className="text-red-500 text-lg mb-2">Invalid car URL</p>
          <p className="text-gray-600 text-sm mb-4">
            The car ID is missing or invalid.
          </p>
          <button
            onClick={() => navigate("/listings")}
            className="px-4 py-2 bg-primary-500 text-white rounded-lg hover:opacity-90 transition-colors"
          >
            Browse Cars
          </button>
        </div>
      </div>
    );
  }

  if (!car && !isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <SEO
            title="Car Listing Not Available | Sello.pk"
            description="This car listing is no longer available on Sello.pk. Browse other cars for sale in Pakistan."
            robots="noindex, follow"
          />
          <p className="text-red-500 text-lg mb-2">Car not found</p>
          <p className="text-gray-600 text-sm mb-4">
            The car listing you're looking for doesn't exist or has been
            removed.
          </p>
          <button
            onClick={() => navigate("/listings")}
            className="px-4 py-2 bg-primary-500 text-white rounded-lg hover:opacity-90 transition-colors"
          >
            Browse Other Cars
          </button>
        </div>
      </div>
    );
  }

  // Wait for car data before rendering
  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-2 border-gray-200 border-t-primary-500 mx-auto mb-4"></div>
          <div className="text-gray-500 text-sm">Loading car details...</div>
        </div>
      </div>
    );
  }

  const carTitle = car
    ? (() => {
        const make = car.make || "";
        const model = car.model || "";
        const year = car.year || "";
        const city = car.city || "";
        const variant = car.variant && car.variant !== "N/A" ? car.variant : "";
        const condition = car.condition || "";
        const parts = [make, model, year].filter(Boolean);
        if (condition) parts.push(condition);
        parts.push("for sale");
        if (city) parts.push("in", city);
        return parts.join(" ");
      })()
    : "Car Details";
  const carDescription = car
    ? (() => {
        const clean = (value) =>
          value && value !== "N/A" ? value.trim() : "";
        const make = clean(car.make) || "";
        const model = clean(car.model) || "";
        const year = car.year || "";
        const city = clean(car.city) || "";
        const price = car.price?.toLocaleString() || "0";
        const cc = clean(car.engineCapacity);
        const color = clean(car.colorExterior);
        const mileage = car.mileage?.toLocaleString() || "";
        const transmission = clean(car.transmission);
        const vehicleType = clean(car.vehicleType);
        const condition = clean(car.condition);

        const headline = [make, model, year].filter(Boolean).join(" ") || "Car";
        const core = condition ? `${headline} ${condition}` : headline;
        const cityPart = city ? `Listed in ${city}. ` : "";
        const pricePart = `Price: PKR ${price}. `;
        const mileagePart = mileage ? `${mileage} KM driven. ` : "";
        const tail = "View details and contact seller on Sello.pk.";

        // Priority order: engine capacity, transmission, exterior color, vehicle type.
        // Lower-priority fields are dropped first when the description is too long.
        const extras = [];
        if (cc) extras.push(`${cc} cc.`);
        if (transmission) extras.push(`${transmission}.`);
        if (color) extras.push(`${color} color.`);
        if (vehicleType) extras.push(`${vehicleType}.`);

        const build = (parts) =>
          `${core} for sale. ${cityPart}${pricePart}${mileagePart}${parts.join(" ")}${parts.length ? " " : ""}${tail}`;

        const fitParts = [...extras];
        while (fitParts.length > 0 && build(fitParts).length > 158) {
          fitParts.pop();
        }
        const description = build(fitParts);
        return description.length > 158
          ? `${description.slice(0, 155)}...`
          : description;
      })()
    : "View car details on Sello";
  const carKeywords = car
    ? (() => {
        const make = (car.make || "").toLowerCase();
        const model = (car.model || "").toLowerCase();
        const year = car.year || "";
        const city = (car.city || "").toLowerCase();
        const keywords = [
          `${make} ${model} ${year} for sale`,
          `${make} ${model} ${year}`,
          `${make} ${model} ${year} ${city}`,
          `${year} ${make} ${model}`,
          `${make} ${model} for sale`,
          `used ${make} ${model} ${year}`,
        ];
        return keywords.join(", ");
      })()
    : "cars, buy cars, sell cars, used cars, new cars, Pakistan";
  const carImage = car?.images?.[0] || "/logo.png";

  return (
    <div className="min-h-screen w-full min-w-0 max-w-full overflow-x-hidden bg-gray-50">
      <SEO
        title={carTitle}
        description={carDescription}
        image={carImage}
        type="product"
        keywords={carKeywords}
        canonical={
          car ? `https://sello.pk${buildCarUrl(car)}` : undefined
        }
      />
      {/* Structured Data for SEO */}
      {car ? <StructuredData.VehicleSchema car={car} /> : null}
      <div className="max-w-8xl mx-auto px-4 sm:px-6 lg:px-8">
        <Breadcrumb items={breadcrumbItems} hideHome />
        <div className="mt-3">
          <ListingCompareControl car={car} label={carTitle} />
        </div>
      </div>

      {/* Auction: banner + inline bidding when car is in live/upcoming auction */}
      {liveAuctionByCar?.auctionCarId && (
        <div className="max-w-8xl mx-auto px-4 sm:px-6 lg:px-8 mt-2 space-y-4">
          <Link
            to={`/auctions/car-detail?id=${liveAuctionByCar.auctionCarId}`}
            className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-lg bg-amber-50 border border-amber-200 px-3 sm:px-4 py-3 text-amber-900 hover:bg-amber-100 transition-colors min-w-0"
          >
            <span className="font-medium min-w-0 break-words">
              {liveAuctionByCar.auction?.status === "live"
                ? "Also in Live Auction"
                : "In Upcoming Auction"}
              {liveAuctionByCar.auction?.title && ` — ${liveAuctionByCar.auction.title}`}
            </span>
            <span className="text-sm shrink-0">
              {liveAuctionByCar.currentBid != null
                ? `Current bid: PKR ${Number(liveAuctionByCar.currentBid).toLocaleString()}`
                : `Starting bid: PKR ${Number(liveAuctionByCar.startingBid || 0).toLocaleString()}`}
              {" · View full page →"}
            </span>
          </Link>
          {/* Inline bidding: countdown, current bid, bid history, place bid */}
          {liveAuctionByCar.auction?.status === "live" && (
            <div className="max-w-md">
              <AuctionBidBlock auctionCarId={liveAuctionByCar.auctionCarId} />
            </div>
          )}
        </div>
      )}

      {/* Hero Section */}
      <CarDetailsHeroSection key={`hero-${routeParam}`} />
      {featuredCheckoutEnabled && viewer?._id && viewer._id === (car.postedBy?._id ?? car.postedBy) &&
        car.status === "active" && car.isApproved !== false && !car.isSold && !car.featured && (
        <div className="mx-auto max-w-7xl px-4 py-4 md:px-20">
          <FeaturedListingOffer
            key={car._id}
            car={car}
            initiallyOpen={location.state?.openFeaturedPackages === true}
          />
        </div>
      )}

      {/* Gallery Section */}
      <CarDetailsGallerySection key={`gallery-${routeParam}`} />

      {/* Action Buttons */}
      <Btns />

      {/* Main Content */}
      <CarDetailsEtc />

      {car?._id && car.isApproved !== false && ["active", "sold"].includes(car.status) && (
        <ListingReviews key={car._id} car={car} />
      )}

      {/* Customer Reviews */}
      <div className="bg-white">
        <CustomerReviews />
      </div>

      {/* Ad slot: kept clear of the buy/bid buttons and the seller contact
          block so an ad is never mistaken for part of the Sello UI. */}
      <div className="bg-white">
        <AdSenseSlot slot="carDetailBottom" />
      </div>

      {/* Similar Listings Section */}
      {extractedCarId && <SimilarListings carId={extractedCarId} />}

      {/* Recently Viewed Section */}
      <RecentlyViewed />

      {/* Brands Section */}
      <div className="max-w-8xl mx-auto px-4 sm:px-6 lg:px-8 py-12 bg-white">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 mb-6">
          <div>
            <h2 className="text-2xl md:text-3xl font-bold text-gray-900">
              Explore Our Premium Brands
            </h2>
            <p className="text-gray-600 mt-2">
              Discover trusted automotive brands
            </p>
          </div>
          <Link
            to="/view-all-brands"
            className="text-primary-500 hover:text-primary-500 font-semibold flex items-center gap-2 transition-colors"
          >
            Show All Brands
            <svg
              className="w-5 h-5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M9 5l7 7-7 7"
              />
            </svg>
          </Link>
        </div>
        <BrandMarquee />
      </div>

      {/* Ads Section */}
      <div className="bg-gray-50">
        <AdSenseSlot slot="carDetail" />
      </div>

      {/* Blog Section */}
      <div className="bg-white">
        <BlogSection />
      </div>
    </div>
  );
};

export default CarDetails;
