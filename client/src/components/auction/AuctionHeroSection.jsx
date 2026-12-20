import { auctionDisplay, formatAuctionDate } from "../../utils/auctionDisplay.js";
import useAuctionClock from "../../hooks/useAuctionClock";
import { usePublicStats, formatPublicCount } from "../../redux/services/publicSiteApi";
import React from "react";
import { Link } from "react-router-dom";
import { useGetLiveAuctionQuery, useGetAuctionStatsQuery, useGetAuctionsQuery } from "@redux/services/api";
import CountdownTimer from "./CountdownTimer";

export default function AuctionHeroSection() {
  const publicStats = usePublicStats();
  const now = useAuctionClock();
  const { data: upcoming = [] } = useGetAuctionsQuery({ status: "scheduled", limit: 1 });
  const { data: liveData, isLoading } = useGetLiveAuctionQuery(undefined, { pollingInterval: 60000 });
  const liveAuction = auctionDisplay(liveData, now).state === "live" ? liveData : null;
  const nextAuction = upcoming.find(item => auctionDisplay(item, now).state === "upcoming");
  const auctionId = liveAuction?._id;
  const { data: statsData } = useGetAuctionStatsQuery(auctionId, { skip: !auctionId, pollingInterval: 30000 });
  const statsBar = [
    { value: formatPublicCount(liveAuction?.totalCars), label: "Cars in Auction" },
    { value: formatPublicCount(statsData?.activeBidders), label: "Active Bidders" },
    { value: formatPublicCount(publicStats?.carsSold), label: "Listings sold" },
    { value: formatPublicCount(publicStats?.verifiedDealers), label: "Verified dealers" },
  ].filter(item => item.value !== null);

  if (isLoading) return null;
  if (!liveAuction) return <section className="border-y border-slate-200 bg-slate-50 p-6 text-center"><h2 className="text-xl font-semibold">Coming soon</h2>
    <p className="mt-2 text-sm text-slate-600">{nextAuction ? `Next auction: ${formatAuctionDate(nextAuction.startTime)}` : "Confirmed dates will appear in the auction schedule."}</p>
    <Link className="mt-3 inline-flex min-h-11 items-center underline" to="/auctions/schedule">View auction schedule</Link></section>;
  const targetDate = liveAuction.endTime;
  const activeBidders = formatPublicCount(statsData?.activeBidders);

  return (
    <section className="bg-gradient-to-br from-slate-900 to-slate-800 border-y border-slate-700/50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div>
            <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-medium bg-red-500/20 text-red-400 border border-red-500/30 mb-4">
              Live Auction
            </span>
            <h2 className="text-2xl md:text-3xl font-bold text-white mb-2">
              {liveAuction.title || "Live Auction"} – Ends Soon
            </h2>
            <p className="text-slate-400 text-sm mb-4">
              {activeBidders !== null ? `${activeBidders} active bidders · ` : ""}Okara Auction Yard
            </p>
            <Link
              to="/auctions/live"
              className="inline-flex items-center justify-center px-6 py-3 rounded-lg font-medium bg-gradient-to-r from-[#FFA602] to-amber-500 text-white hover:from-amber-500 hover:to-[#FFA602] transition-all shadow-lg shadow-[#FFA602]/20"
            >
              View Live Auction
            </Link>
          </div>
          <div className="bg-white/5 backdrop-blur border border-white/10 rounded-xl px-6 py-4 min-w-[200px]">
            <p className="text-slate-400 text-xs mb-1">Ends in</p>
            <CountdownTimer targetDate={targetDate} size="default" showLabel={false} />
          </div>
        </div>
        {/* Stats bar */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-8 pt-6 border-t border-white/10">
          {statsBar.map((s, i) => (
            <div key={i} className="text-center">
              <p className="text-xl md:text-2xl font-bold text-white">{s.value}</p>
              <p className="text-xs text-slate-400">{s.label}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
