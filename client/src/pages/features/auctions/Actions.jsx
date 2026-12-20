import { auctionDisplay, formatAuctionDate } from "../../../utils/auctionDisplay.js";
import useAuctionClock from "../../../hooks/useAuctionClock";
import { usePublicStats, formatPublicCount } from "../../../redux/services/publicSiteApi";
import React from "react";
import { Link } from "react-router-dom";
import {
  IoFlashOutline as Zap,
  IoArrowForward as ArrowRight,
  IoLocationOutline as MapPin,
  IoCalendarOutline as Calendar,
  IoPeopleOutline as Users,
  IoCarSportOutline as Car,
  IoTrendingUpOutline as TrendingUp,
  IoPlayOutline as Play,
  IoShieldOutline as Shield,
  IoTimeOutline as Clock,
  IoCheckmarkCircleOutline as CheckCircle,
} from "react-icons/io5";
import { GiGavel as Gavel } from "react-icons/gi";
import {
  useGetLiveAuctionQuery,
  useGetAuctionsQuery,
  useGetAuctionCarsQuery,
  useGetMeQuery,
  useGetMyAuctionAccessStatusQuery,
} from "@redux/services/api";
import HowAuctionsWork from "../../../components/auction/HowAuctionsWork";
import AuctionBlogsSection from "../../../components/features/auctions/AuctionBlogsSection";
import SEO from "../../../components/common/SEO";
import StructuredData from "../../../components/common/StructuredData";
import { AdSenseSlot } from "../../../components/ads";

const CountdownTimer = ({ targetDate }) => {
  const [time, setTime] = React.useState({ d: 0, h: 0, m: 0, s: 0 });

  React.useEffect(() => {
    if (!targetDate) return;
    const tick = () => {
      const diff = Math.max(0, new Date(targetDate) - Date.now());
      setTime({
        d: Math.floor(diff / 86400000),
        h: Math.floor((diff % 86400000) / 3600000),
        m: Math.floor((diff % 3600000) / 60000),
        s: Math.floor((diff % 60000) / 1000),
      });
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [targetDate]);

  const pad = (n) => String(n).padStart(2, "0");

  return (
    <div className="grid min-w-0 grid-cols-4 gap-1.5 text-lg sm:gap-2">
      {[
        { val: time.d, label: "Days" },
        { val: time.h, label: "Hours" },
        { val: time.m, label: "Mins" },
        { val: time.s, label: "Secs" },
      ].map((t) => (
        <div
          key={t.label}
          className="min-w-0 rounded-lg bg-white/20 p-2 text-center"
        >
          <div className="font-bold text-white">{pad(t.val)}</div>
          <div className="text-xs text-white/70">{t.label}</div>
        </div>
      ))}
    </div>
  );
};

const Badge = ({ children, className = "", ...props }) => (
  <span
    className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-medium ${className}`}
    {...props}
  >
    {children}
  </span>
);

const Button = ({
  children,
  variant = "default",
  size = "default",
  className = "",
  ...props
}) => {
  const base =
    "inline-flex items-center justify-center font-medium transition-all duration-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-offset-2";
  const variants = {
    default:
      "bg-gradient-to-r from-primary to-amber-500 text-white hover:from-amber-500 hover:to-primary focus:ring-primary shadow-lg shadow-primary/30",
    outline:
      "border-2 border-primary text-primary hover:bg-primary hover:text-white focus:ring-primary",
    white: "bg-white text-primary hover:bg-white/90 focus:ring-white shadow-lg",
  };
  const sizes = { default: "px-4 py-2 text-sm", lg: "px-6 py-3 text-base" };

  return (
    <button
      className={`${base} ${variants[variant]} ${sizes[size]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
};

export default function AuctionsActions() {
  const publicStats = usePublicStats();
  const now = useAuctionClock();
  const { data: liveData } = useGetLiveAuctionQuery(undefined, { pollingInterval: 30000 });
  const liveAuction = auctionDisplay(liveData, now).state === "live" ? liveData : null;
  const { data: upcomingAuctions = [] } = useGetAuctionsQuery({ status: "scheduled", limit: 1 });
  const nextAuction = upcomingAuctions.find(item => auctionDisplay(item, now).state === "upcoming");
  const { data: liveAuctionCars } = useGetAuctionCarsQuery(
    { auctionId: liveAuction?._id, limit: 10 },
    { skip: !liveAuction?._id },
  );
  const token = localStorage.getItem("token");
  const { data: user } = useGetMeQuery(undefined, { skip: !token });
  const { data: auctionAccess } = useGetMyAuctionAccessStatusQuery(undefined, {
    skip: !user,
  });

  const isLoggedIn = !!user;
  const bidderStatus =
    auctionAccess?.auctionCapabilities?.auctionBidder?.status ||
    "not_requested";
  const dealerStatus =
    auctionAccess?.auctionCapabilities?.auctionDealer?.status ||
    "not_requested";
  const hasAuctionAccess = auctionAccess?.role === "dealer"
    ? Boolean(auctionAccess.dealerFeatureEligibility?.auctions)
    : bidderStatus === "approved" || dealerStatus === "approved";
  const registerLink = isLoggedIn ? "/auctions/token-payment" : "/sign-up";
  const registerLabel = isLoggedIn
    ? hasAuctionAccess
      ? "Start Bidding"
      : "Pay Token / Request Access"
    : "Register to Bid";
  const ctaLabel = isLoggedIn
    ? hasAuctionAccess
      ? "Pay Token & Bid"
      : "Pay Token / Request Access"
    : "Register Now";

  const stats = [
    { value: formatPublicCount(publicStats?.activeListings), label: "Active listings", icon: Car },
    { value: formatPublicCount(publicStats?.registeredUsers), label: "Registered users", icon: TrendingUp },
    { value: formatPublicCount(publicStats?.carsSold), label: "Cars sold", icon: Users },
    { value: formatPublicCount(publicStats?.verifiedDealers), label: "Verified dealers", icon: Shield },
  ].filter(item => item.value !== null);

  const howItWorks = [
    {
      step: "01",
      title: "Register",
      desc: "Request bidder/dealer approval and set up token or wallet",
      icon: Users,
    },
    {
      step: "02",
      title: "Browse",
      desc: "Explore cars in current or upcoming auctions",
      icon: Car,
    },
    {
      step: "03",
      title: "Bid",
      desc: "Place bids online or visit Okara yard",
      icon: Gavel,
    },
    {
      step: "04",
      title: "Win & Collect",
      desc: "Pay within 48hrs & pickup from Okara",
      icon: CheckCircle,
    },
  ];

  return (
    <>
      <SEO
        title="Online Auctions in Pakistan | Bid & Win Deals – Sello.pk"
        description="Explore online auctions on Sello.pk. Bid on cars, electronics & more. Get the best deals with secure bidding and verified listings across Pakistan."
        canonical="https://sello.pk/auctions"
      />
      <StructuredData.AuctionsPageSchema
        auction={liveAuction}
        cars={liveAuctionCars?.data || []}
      />
      <div className="min-h-screen w-full bg-slate-50">
        {/* Hero */}
        <section
          aria-labelledby="auction-hero-title"
          className="relative isolate min-h-[48vh] overflow-hidden bg-slate-900"
        >
          <div className="absolute inset-0">
            <img
              src="https://images.unsplash.com/photo-1492144534655-ae79c964c9d7?w=1920"
              alt="Luxury car"
              width="1920"
              height="1080"
              decoding="async"
              fetchpriority="high"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-slate-900/95 via-slate-900/80 to-slate-900/60" />
          </div>
          <div className="relative mx-auto w-full max-w-8xl px-4 py-8 sm:px-6 sm:py-6 lg:px-8 lg:py-10 xl:py-12">
            <div className="grid min-w-0 items-center gap-7 md:gap-8 lg:grid-cols-2 lg:gap-12">
              <div className="min-w-0">
                <h1
                  id="auction-hero-title"
                  className="mb-4 break-words text-3xl font-bold leading-10 text-white sm:text-4xl md:mb-6"
                >
                  Pakistan's Largest Hybrid <br />
                  <span className="text-transparent bg-clip-text bg-primary">
                    Car Auction
                  </span>{" "}
                  Platform
                </h1>
                <p className="text-base md:text-lg text-slate-300 mb-5 md:mb-6 max-w-xl">
                  Buy, sell, or bid on verified cars across Pakistan. Join live
                  online auctions or attend our physical auction events.
                </p>
                <div className="flex items-start sm:items-center gap-2 text-slate-400 mb-5 md:mb-6">
                  <MapPin className="h-5 w-5 shrink-0 text-primary" />
                  <span className="leading-snug">
                    Serving Buyers & Sellers Across Pakistan
                  </span>
                </div>
                <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                  <Link
                    to="/auctions/live"
                    className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-primary-500 px-5 py-2 text-center text-sm font-semibold text-white shadow-lg transition hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary-500 sm:w-auto sm:text-base"
                  >
                    <Play className="h-5 w-5 shrink-0" aria-hidden="true" />{" "}
                    View Live Auction
                  </Link>
                  <Link
                    to={registerLink}
                    className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg border-2 border-white/30 bg-white/10 px-5 py-2 text-center text-sm font-semibold text-white transition hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white sm:w-auto sm:text-base"
                  >
                    {registerLabel}{" "}
                    <ArrowRight
                      className="h-5 w-5 shrink-0"
                      aria-hidden="true"
                    />
                  </Link>
                </div>
              </div>
              <aside
                aria-labelledby="auction-hero-countdown"
                className="w-full min-w-0 lg:max-w-xl lg:justify-self-end"
              >
                <div className="rounded-2xl border border-white/20 bg-white/10 p-4 backdrop-blur-md sm:rounded-3xl sm:p-6 xl:p-8">
                  <div className="text-center mb-6">
                    <h2 
                      id="auction-hero-countdown"
                      className="mb-2 text-xl font-semibold text-white"
                    >
                      {liveAuction ? "Auction Ends In" : "Coming soon"}
                    </h2>
                    <p className="text-slate-400 text-sm">
                      {liveAuction ? `Ends ${formatAuctionDate(liveAuction.endTime)}` : nextAuction ? `Next auction: ${formatAuctionDate(nextAuction.startTime)}` : "Confirmed dates will appear in the auction schedule."}
                    </p>
                  </div>
                  {liveAuction ? (
                    <CountdownTimer targetDate={liveAuction.endTime} />
                  ) : (
                    <div className="text-center text-slate-400 py-4">
                      No live auction right now
                    </div>
                  )}
                  {liveAuction && <div className="mt-6 grid grid-cols-3 gap-2 border-t border-white/10 pt-6 text-center sm:gap-4 [&>div]:min-w-0 [&_p]:break-words">
                    <div>
                      <p className="text-2xl font-bold text-white">
                        {liveAuction?.totalCars || 0}
                      </p>
                      <p className="text-xs text-slate-400">Cars Available</p>
                    </div>
                    <div>
                      <p className="text-2xl font-bold text-white">
                        {liveAuction?.totalBids || 0}
                      </p>
                      <p className="text-xs text-slate-400">Total Bids</p>
                    </div>
                    <div>
                      <p className="text-2xl font-bold text-white">
                        {liveAuction?.totalSold || 0}
                      </p>
                      <p className="text-xs text-slate-400">Cars Sold</p>
                    </div>
                  </div>}
                </div>
              </aside>
            </div>
          </div>
        </section>

        {/* Stats */}
        <section className="bg-white border-y border-slate-200 py-8">
          <div className="max-w-8xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-5 md:gap-8">
              {stats.map((stat, i) => (
                <div key={i} className="text-center">
                  <stat.icon className="w-8 h-8 mx-auto mb-2 text-primary" />
                  <p className="text-2xl md:text-3xl font-bold text-slate-900">
                    {stat.value}
                  </p>
                  <p className="text-sm text-slate-500">{stat.label}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Trust Badges */}
        <section className="py-16 px-4 sm:px-6 lg:px-8 max-w-8xl mx-auto">
          <div className="text-center mb-10">
            <h2 className="text-3xl md:text-4xl font-bold text-[#050B20] mb-3">
              Why Choose Us?
            </h2>
            <p className="text-slate-500 max-w-2xl mx-auto">
              Pakistan's most transparent and trusted car auction platform
            </p>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[
              { icon: Shield, text: "Secure Payment" },
              { icon: Clock, text: "Fast Delivery" },
              { icon: Users, text: "Verified Bidders" },
              { icon: CheckCircle, text: "Quality Checked" },
            ].map((item, i) => (
              <div
                key={i}
                className="bg-white p-4 rounded-xl shadow-md text-center border border-slate-100 hover:-translate-y-1 transition-transform duration-200"
              >
                <item.icon className="w-8 h-8 mx-auto text-primary mb-2" />
                <p className="font-medium text-sm">{item.text}</p>
              </div>
            ))}
          </div>
        </section>

        <HowAuctionsWork />

        <AdSenseSlot slot="auctionsIndex" />

        <AuctionBlogsSection />

        {/* CTA */}
        <section className="bg-gray-50 relative overflow-hidden">
          <div className="relative bg-white py-16 md:py-20 w-full rounded-tl-[60px] md:rounded-tl-[80px] shadow-lg">
            <div className="max-w-8xl mx-auto w-full px-3 sm:px-4 md:px-6 lg:px-8">
              <div className="max-w-full mx-auto text-center">
                <div className="group relative bg-white rounded-2xl md:rounded-3xl p-8 sm:p-10 md:p-12 shadow-lg border border-gray-100 hover:border-primary-200 hover:shadow-2xl transition-all duration-500 overflow-hidden">
                  <div className="absolute inset-0 bg-gradient-to-br from-primary-50/60 to-transparent rounded-2xl md:rounded-3xl opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none" />
                  <div className="relative">
                    <h2 className="text-3xl md:text-4xl font-bold text-slate-900 mb-4">
                      Ready to Find Your Next Car?
                    </h2>
                    <p className="text-slate-600 mb-8 text-lg max-w-2xl mx-auto">
                      Join thousands of buyers who trust Okara Auto Auction
                    </p>
                    <div className="flex flex-col sm:flex-row gap-4 justify-center mt-2">
                      <Link to={registerLink}>
                        <Button size="lg" className="w-full sm:w-auto">
                          {ctaLabel} <ArrowRight className="w-5 h-5 ml-2" />
                        </Button>
                      </Link>
                      <Link to="/auctions/schedule">
                        <Button
                          size="lg"
                          variant="outline"
                          className="w-full sm:w-auto"
                        >
                          <Calendar className="w-5 h-5 mr-2" /> View Schedule
                        </Button>
                      </Link>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </>
  );
}
