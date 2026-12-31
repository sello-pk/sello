import { Link, useLocation } from "react-router-dom";
import { FaPhone, FaWhatsapp } from "react-icons/fa";
import { useGetSingleCarQuery } from "../../redux/services/api";
import { trackContact } from "../../utils/metaPixel.js";
import { trackSellerContact } from "../../utils/analyticsEvents.js";
import { useRevealContact } from "../../hooks/useRevealContact.js";

// Contact numbers are no longer embedded in public listing payloads. The Call /
// WhatsApp buttons reveal the authorised contact on tap via the secure endpoint.
export default function SellerContactActions({ car, lookupListingId, className = "" }) {
  const { data: published, isLoading } = useGetSingleCarQuery(lookupListingId, { skip: !lookupListingId });
  const location = useLocation();
  const listing = lookupListingId ? published : car;
  const { reveal, pending, error } = useRevealContact();

  const button = "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-primary-500 px-4 py-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 disabled:opacity-60";

  if (isLoading) return <p role="status" className="text-sm text-slate-600">Loading seller contact…</p>;
  if (car?.saleInProgress || listing?.saleInProgress) return <p className={`text-sm font-semibold text-slate-800 ${className}`}>Sale in progress. This vehicle was won in an auction.</p>;
  if (car?.isSold || car?.status === "sold" || listing?.isSold || listing?.status === "sold") return null;
  if (listing?.prepared) return <p role="status" className="text-sm text-slate-600">Loading seller contact…</p>;

  const carId = lookupListingId || listing?._id || car?._id;
  if (!carId) return (
    <div className={className}>
      <p className="text-sm text-slate-600">The seller has not published a valid contact number.</p>
      <Link className={button + " mt-2 text-slate-900"} to="/contact">Contact SELLO support</Link>
    </div>
  );

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const url = `${origin}${location.pathname}${location.search}${location.hash}`;
  const title = listing?.title || car?.title;
  return (
    <div className={className}>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={pending === "phone"} className={button + " bg-primary-500 text-slate-950"}
          onClick={() => { trackContact(); trackSellerContact("phone", listing); reveal(carId, "phone", { title, pageUrl: url }); }}>
          <FaPhone aria-hidden /> {pending === "phone" ? "Loading…" : "Call Seller"}
        </button>
        <button type="button" disabled={pending === "whatsapp"} className={button + " bg-white text-slate-900"}
          onClick={() => { trackContact(); trackSellerContact("whatsapp", listing); reveal(carId, "whatsapp", { title, pageUrl: url }); }}>
          <FaWhatsapp aria-hidden /> {pending === "whatsapp" ? "Loading…" : "WhatsApp Seller"}
        </button>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
    </div>
  );
}
