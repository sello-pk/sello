import { useState } from "react";
import toast from "react-hot-toast";
import { FiDownload } from "react-icons/fi";
import { businessMembershipApi as api } from "../../../redux/services/businessMembershipApi";
import { BusinessTools } from "../../../components/features/profile/BusinessMembershipPanel";
import { exportToCSV } from "../../../utils/exportUtils";
import { inspectionSecondary } from "../../../components/features/CarInspection/inspectionStyles";

const card = "min-w-0 space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6";
const number = (value) => Number(value || 0).toLocaleString("en-PK");
const money = (value) => `PKR ${number(value)}`;
const date = (value) => value ? new Date(value).toLocaleDateString("en-PK", { timeZone: "Asia/Karachi" }) : "";
// A spreadsheet must never run a listing title as a formula.
const safe = (value) => typeof value === "string" && /^[\s=+@-]/.test(value) ? `'${value}` : value;

function Figures({ items }) {
  return <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">{items.map(([label, value]) => <div key={label} className="min-w-0 rounded-xl border border-slate-200 p-3">
    <dt className="text-sm text-slate-600">{label}</dt><dd className="mt-1 break-words text-xl font-semibold tabular-nums text-slate-950">{value}</dd></div>)}</dl>;
}

export default function DealerAnalytics({ summary, isError, refetch, business }) {
  const [load] = api.useLazyDealerListingsExportQuery();
  const [exporting, setExporting] = useState(false);
  if (isError) return <p role="alert" className={card}>Could not load your analytics. <button type="button" className="font-semibold underline" onClick={refetch}>Try again</button></p>;
  if (!summary) return <p role="status" className={card}>Loading your analytics…</p>;
  const { listings, auctions, inspections } = summary;
  const download = async () => {
    setExporting(true);
    try {
      const rows = await load().unwrap();
      if (!rows.length) { toast("You have no listings to export yet."); return; }
      exportToCSV(rows, [
        { label: "Year", accessor: "year" }, { label: "Make", accessor: (row) => safe(row.make) }, { label: "Model", accessor: (row) => safe(row.model) },
        { label: "Variant", accessor: (row) => safe(row.variant) }, { label: "City", accessor: (row) => safe(row.city) }, { label: "Type", accessor: "type" },
        { label: "Status", accessor: "status" }, { label: "Price (PKR)", accessor: "price" }, { label: "Sale price (PKR)", accessor: "salePrice" },
        { label: "Views", accessor: "views" }, { label: "Inquiries", accessor: "inquiries" }, { label: "Posted", accessor: (row) => date(row.createdAt) },
        { label: "Sold", accessor: (row) => date(row.soldAt) }, { label: "Listing ID", accessor: "id" },
      ], "sello-listings-report");
    } catch { toast.error("Could not create the report. Please try again."); }
    finally { setExporting(false); }
  };
  return <div className="space-y-5">
    <section className={card}>
      <header className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">Listings</h2>
        <button type="button" className={inspectionSecondary} disabled={exporting} onClick={download}><FiDownload aria-hidden />{exporting ? "Preparing…" : "Download all listings (CSV)"}</button></header>
      <Figures items={[["Total listings", number(listings.total)], ["Active", number(listings.active)], ["Sale in progress", number(listings.in_progress)], ["Pending approval", number(listings.pending)], ["Sold", number(listings.sold)],
        ["Expired", number(listings.expired)], ["Rejected", number(listings.rejected)], ["Total views", number(summary.views)], ["Buyer inquiries", number(summary.inquiries)]]} />
      {summary.topListings.length > 0 && <div className="overflow-x-auto"><table className="w-full min-w-[32rem] text-left text-sm">
        <caption className="pb-2 text-left font-semibold">Most viewed listings</caption>
        <thead><tr className="border-b border-slate-200 text-slate-600"><th scope="col" className="py-2 pr-3 font-medium">Vehicle</th><th scope="col" className="px-3 font-medium">Status</th><th scope="col" className="px-3 text-right font-medium">Price</th><th scope="col" className="px-3 text-right font-medium">Views</th><th scope="col" className="pl-3 text-right font-medium">Inquiries</th></tr></thead>
        <tbody>{summary.topListings.map((row) => <tr key={row.id} className="border-b border-slate-100 last:border-0"><th scope="row" className="py-3 pr-3 font-medium">{row.title}</th><td className="px-3 capitalize">{row.state}</td>
          <td className="px-3 text-right tabular-nums">{money(row.price)}</td><td className="px-3 text-right tabular-nums">{number(row.views)}</td><td className="pl-3 text-right tabular-nums">{number(row.inquiries)}</td></tr>)}</tbody>
      </table></div>}
    </section>
    <section className={card}><h2 className="text-lg font-semibold">Auctions</h2>
      <Figures items={[["Vehicles submitted", number(auctions.submitted)], ["Waiting for approval", number(auctions.pending)], ["In auction now", number(auctions.active)], ["Sold at auction", number(auctions.sold)],
        ["Not sold", number(auctions.unsold)], ["Rejected", number(auctions.rejected)], ["Bids received", number(auctions.bidsReceived)], ["Auction sales", money(auctions.revenue)],
        ["Vehicles you bid on", number(auctions.bidOn)], ["Auctions you won", number(auctions.won)], ["Total of won cars", money(auctions.spent)]]} />
    </section>
    <section className={card}><h2 className="text-lg font-semibold">Vehicle inspections</h2>
      {inspections ? <Figures items={[["Bookings", number(inspections.bookings)], ["Upcoming", number(inspections.upcoming)], ["Completed", number(inspections.completed)], ["Cancelled", number(inspections.cancelled)], ["Earnings", money(inspections.earnings)]]} />
        : <p className="text-sm text-slate-600">No inspection activity yet.</p>}
    </section>
    <section className={card}><h2 className="text-lg font-semibold">Inventory and pricing tools</h2>
      {business?.badge ? <BusinessTools disabledTools={business.disabledTools || []} /> : <p className="text-sm text-slate-600">These tools open with an active Business Membership.</p>}
    </section>
  </div>;
}
