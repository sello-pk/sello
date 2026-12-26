import { Link, useLocation } from "react-router-dom";
import { useGetLiveAuctionQuery } from "../redux/services/api";
import CountdownTimer from "./auction/CountdownTimer";
import { FiZap } from "react-icons/fi";
import { FaLocationDot } from "react-icons/fa6";
import { FaRegHeart } from "react-icons/fa";

const BottomHeader = () => {
  const location = useLocation();
  const { data: liveAuction, isLoading, isError, refetch } = useGetLiveAuctionQuery(undefined, {
    skipPollingIfUnfocused: true, pollingInterval: 120000,
  });

  if (location.pathname === "/listings") return null;
  if (location.pathname === "/about") return null;
  if (location.pathname === "/help/faqs") return null;
  if (location.pathname === "/auctions/live") return null;

  const targetDate = liveAuction?.endTime;
  const showAuction = liveAuction?.status === "live" && Date.parse(targetDate) > Date.now();
  const auctionVenue = liveAuction?.location?.trim();
  const auctionName = liveAuction?.title?.trim() || "Live Auction";

  return (
    <div
      style={{ zIndex: 1000 }}
      className="sello-bottom-bar bg-[#050B20] border-y border-gray-200/80 w-full flex items-center px-3 sm:px-4 md:px-8 lg:px-20 text-sm text-white h-[52px] md:h-[56px]"
      aria-busy={isLoading}
    >
      <div className="flex w-full h-full items-center gap-2 sm:gap-3">
        {/* LEFT — hidden on mobile, visible sm+ */}
        {showAuction && (
          <div className="hidden sm:flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
            {/* Live badge */}
            <Link
              to="/auctions/live"
              aria-label="Go to live auction"
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold bg-red-700 text-white border border-red-600 whitespace-nowrap shrink-0"
            >
              <FiZap className="w-3 h-3 shrink-0" aria-hidden />
              <span>Live</span>
            </Link>

            {/* Venue */}
            <Link
              to="/auctions/live"
              aria-label={auctionVenue ? `${auctionVenue} - ${auctionName}` : auctionName}
              className="min-w-0 inline-flex items-center gap-1.5 text-white hover:text-primary transition-colors"
            >
              <FaLocationDot className="w-3.5 h-3.5 shrink-0" />
              <div className="min-w-0 leading-tight max-w-xs">
                {auctionVenue && <p className="truncate text-xs font-semibold">{auctionVenue}</p>}
                <p className={auctionVenue ? "truncate text-[10px] text-white/70" : "truncate text-xs font-semibold"}>
                  {auctionName}
                </p>
              </div>
            </Link>
          </div>
        )}

        {!showAuction && (
          <Link
            to="/auctions"
            className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-2.5 py-1 text-xs font-semibold text-white/80 hover:bg-white/20 hover:text-white"
          >
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />
            <span className="truncate">
              {isLoading ? "Checking auctions…" : isError ? "Auction status unavailable" : "No live auction"}
            </span>
          </Link>
        )}

        {/* Mobile-only: compact Live icon badge */}
        {showAuction && (
          <Link
            to="/auctions/live"
            aria-label="Go to live auction"
            className="sm:hidden inline-flex items-center justify-center w-6 h-6 rounded-full bg-red-700 border border-red-600 shrink-0"
          >
            <FiZap className="w-3 h-3 text-white" aria-hidden />
          </Link>
        )}

        {/* RIGHT — always visible */}
        <div className="flex items-center gap-1.5 sm:gap-3 ml-auto shrink-0">
          {/* Countdown pill — tighter on mobile */}
          {showAuction && <div className="flex items-center gap-1 rounded-xl bg-white/10 px-1.5 sm:px-2.5 py-0.5 sm:py-1 min-w-[66px] sm:min-w-[85px] justify-center">
            <span className="hidden md:inline text-[9px] uppercase tracking-widest text-white/60 whitespace-nowrap mr-1">
              Ends In
            </span>
              <CountdownTimer
                targetDate={targetDate}
                size="small"
                showLabel={false}
                variant="glassDark"
                onComplete={refetch}
              />
          </div>}

          {/* Heart */}
          <Link
            to="/saved-cars"
            aria-label="View saved cars"
            className="inline-flex items-center justify-center w-7 h-7 sm:w-9 sm:h-9 shrink-0"
          >
            <FaRegHeart className="w-4 h-4 sm:w-5 sm:h-5 text-white hover:text-primary" />
          </Link>

          {/* Filter */}
          <Link
            to="/filter"
            aria-label="Open vehicle filters"
            className="text-white text-xs sm:text-sm font-medium whitespace-nowrap hover:underline underline-offset-4 shrink-0"
          >
            Filter
          </Link>
        </div>
      </div>
    </div>
  );
};

export default BottomHeader;
