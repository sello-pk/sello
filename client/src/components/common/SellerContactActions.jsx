import { Link, useLocation } from "react-router-dom";
import { FaPhone, FaWhatsapp } from "react-icons/fa";
import { useGetSingleCarQuery } from "../../redux/services/api";
import { sellerContactLinks } from "../../utils/pakistanPhone.js";
import { trackContact } from "../../utils/metaPixel.js";
import { trackSellerContact } from "../../utils/analyticsEvents.js";

export default function SellerContactActions({ car, lookupListingId, className = "" }) {
  // Auction payloads intentionally omit contacts. Reuse the existing public
  // listing-detail API rather than expanding list/search or auction projections.
  const { data: published, isLoading } = useGetSingleCarQuery(lookupListingId, { skip: !lookupListingId });
  const location = useLocation();
  const listing = lookupListingId ? published : car;
  if (isLoading) return <p role="status" className="text-sm text-slate-600">Loading seller contact…</p>;
  if (car?.saleInProgress || listing?.saleInProgress) return <p className={`text-sm font-semibold text-slate-800 ${className}`}>Sale in progress. This vehicle was won in an auction.</p>;
  if (car?.isSold || car?.status === "sold" || listing?.isSold || listing?.status === "sold") return null;
  // A prepared page comes without the phone number. The app asks for it as soon as it has loaded.
  if (listing?.prepared) return <p role="status" className="text-sm text-slate-600">Loading seller contact…</p>;
  const url = `${window.location.origin}${location.pathname}${location.search}${location.hash}`;
  const links = sellerContactLinks(listing, url);
  const button = "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-primary-500 px-4 py-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500";
  if (!links.tel && !links.whatsapp) return <div className={className}>
    <p className="text-sm text-slate-600">The seller has not published a valid contact number.</p>
    <Link className={button + " mt-2 text-slate-900"} to="/contact">Contact SELLO support</Link>
  </div>;
  return <div className={`flex flex-wrap gap-2 ${className}`}>
    {links.tel && <a className={button + " bg-primary-500 text-slate-950"} href={links.tel} onClick={() => { trackContact(); trackSellerContact("phone", listing); }}><FaPhone aria-hidden /> Call Seller</a>}
    {links.whatsapp && <a className={button + " bg-white text-slate-900"} href={links.whatsapp} target="_blank" rel="noopener noreferrer" onClick={() => { trackContact(); trackSellerContact("whatsapp", listing); }}><FaWhatsapp aria-hidden /> WhatsApp Seller</a>}
  </div>;
}
