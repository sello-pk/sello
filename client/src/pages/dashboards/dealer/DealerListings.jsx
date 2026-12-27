import { withSaleFee } from "../../../utils/saleFee";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import { FiCheckCircle, FiChevronLeft, FiChevronRight, FiEdit, FiEye, FiRotateCcw, FiSearch, FiTrash2 } from "react-icons/fi";
import { useDeleteMyCarMutation, useGetMyCarsQuery, useMarkCarAsSoldMutation, useRelistCarMutation } from "../../../redux/services/api";
import { Image as LazyImage } from "../../../components/ui/Image";
import { Spinner } from "../../../components/ui/Loading";
import { images } from "../../../assets/assets";
import { buildCarUrl } from "../../../utils/urlBuilders";
import { businessButton, businessInput } from "../../../utils/businessMembershipFormat";
import { inspectionDanger, inspectionSecondary } from "../../../components/features/CarInspection/inspectionStyles";

const PAGE_SIZE = 12;
const filters = [["all", "All"], ["active", "Active"], ["in_progress", "Sale in progress"], ["pending", "Pending"], ["sold", "Sold"], ["expired", "Expired"], ["rejected", "Rejected"]];
const stateStyle = {
  active: "bg-emerald-100 text-emerald-800", pending: "bg-amber-100 text-amber-900", sold: "bg-slate-200 text-slate-800",
  expired: "bg-slate-200 text-slate-800", rejected: "bg-rose-100 text-rose-900",
};
const name = (car) => [car.year, car.make, car.model].filter(Boolean).join(" ");
const small = " whitespace-nowrap !gap-1.5 !px-2 text-sm";

/** One card, used for Recent Listings and for My Listings. */
export function ListingCard({ car, onAction }) {
  const inAuction = Boolean(car.auctionLot);
  return <article className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
    <Link to={buildCarUrl(car)} className="relative block aspect-[4/3] bg-slate-100" aria-label={`View ${name(car)}`}>
      <LazyImage src={car.images?.[0] || images.carPlaceholder} alt={car.title || name(car)} className="absolute inset-0 h-full w-full object-cover object-center" />
      {car.auctionLot !== "sold" && <span className={`absolute left-2 top-2 rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${stateStyle[car.listingState] || stateStyle.pending}`}>{car.listingState}</span>}
      {inAuction && <span className="absolute right-2 top-2 rounded-full bg-[#050B20] px-2.5 py-1 text-xs font-semibold text-white">{car.auctionLot === "pending" ? "Auction review" : car.auctionLot === "sold" ? "Sale in progress" : "In auction"}</span>}
    </Link>
    <div className="flex flex-1 flex-col gap-1 p-4">
      <h3 className="truncate font-semibold text-slate-950">{name(car)}</h3>
      <p className="font-semibold text-primary-700">PKR {Number(car.price || 0).toLocaleString("en-PK")}</p>
      <p className="text-sm text-slate-600">{Number(car.views || 0).toLocaleString("en-PK")} views{car.listingState === "sold" && car.actualSalePrice != null ? ` · Sold for PKR ${Number(car.actualSalePrice).toLocaleString("en-PK")}` : ""}</p>
      {car.listingState === "rejected" && car.rejectionReason && <p className="text-sm text-rose-800">{car.rejectionReason}</p>}
      {onAction && <div className="mt-auto grid grid-cols-2 gap-2 pt-3">
        <Link to={car.listingType === "auction" ? `/edit-auction-car/${car._id}` : `/edit-car/${car._id}`} className={inspectionSecondary + small}><FiEdit aria-hidden size={15} />Edit</Link>
        <Link to={buildCarUrl(car)} className={inspectionSecondary + small}><FiEye aria-hidden size={15} />View</Link>
        {["sold", "expired"].includes(car.listingState)
          ? <button type="button" className={inspectionSecondary + small} onClick={() => onAction("relist", car)}><FiRotateCcw aria-hidden size={15} />Reactivate</button>
          : <button type="button" className={inspectionSecondary + small} disabled={inAuction} onClick={() => onAction("sold", car)}><FiCheckCircle aria-hidden size={15} />Mark as Sold</button>}
        <button type="button" className={inspectionDanger + small} disabled={inAuction} onClick={() => onAction("delete", car)}><FiTrash2 aria-hidden size={15} />Delete</button>
        {inAuction && <p className="col-span-2 text-xs text-slate-600">{car.auctionLot === "sold" ? "Won in an auction. It becomes sold when the payment is released." : "In an auction, so it cannot be sold or deleted here."}</p>}
      </div>}
    </div>
  </article>;
}

const copy = {
  sold: { title: "Mark as sold", text: "The ad will show as sold and buyers can no longer contact you from it. You can reactivate it later.", button: "Mark as sold", done: "Listing marked as sold." },
  delete: { title: "Delete this listing?", text: "The ad will be removed from SELLO for buyers and from your list. You cannot undo this. Your messages and payment records are kept.", button: "Delete listing", done: "Listing deleted." },
  relist: { title: "Reactivate this listing?", text: "The ad will be active again and buyers can contact you.", button: "Reactivate", done: "Listing is active again." },
};

function ActionDialog({ action, car, onClose }) {
  const [markSold, sold] = useMarkCarAsSoldMutation();
  const [remove, removal] = useDeleteMyCarMutation();
  const [relist, relisting] = useRelistCarMutation();
  const [price, setPrice] = useState("");
  const [error, setError] = useState("");
  const dialog = useRef(null);
  const busy = sold.isLoading || removal.isLoading || relisting.isLoading;
  useEffect(() => { const element = dialog.current; element?.showModal(); return () => element?.close(); }, []);
  const confirm = async (event) => {
    event.preventDefault();
    setError("");
    try {
      if (action === "sold") {
        const agreed = await withSaleFee((acceptSaleFee) => markSold({ carId: car._id, isSold: true, acceptSaleFee, ...(price && { actualSalePrice: Number(price) }) }).unwrap());
        if (!agreed) return;
      }
      else if (action === "delete") await remove(car._id).unwrap();
      else await relist(car._id).unwrap();
      toast.success(copy[action].done);
      onClose();
    } catch (failure) { setError(failure?.data?.message || "Could not update this listing. Please try again."); }
  };
  return <dialog ref={dialog} aria-labelledby="listing-action-title" onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
    className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-black/50">
    <form onSubmit={confirm} className="space-y-4">
      <div><h2 id="listing-action-title" className="text-lg font-semibold">{copy[action].title}</h2><p className="mt-1 text-sm font-medium">{name(car)}</p></div>
      <p className="text-sm text-slate-600">{copy[action].text}</p>
      {action === "sold" && <label className="block text-sm font-medium">Sale price in PKR (optional)
        <input type="number" min="0" step="1" inputMode="numeric" className={businessInput} value={price} onChange={(event) => setPrice(event.target.value)} /></label>}
      {error && <p role="alert" className="text-sm text-rose-800">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={inspectionSecondary} disabled={busy} onClick={onClose}>Cancel</button>
        <button className={action === "delete" ? inspectionDanger : businessButton} disabled={busy}>{busy ? "Saving…" : copy[action].button}</button>
      </div>
    </form>
  </dialog>;
}

export default function DealerListings() {
  const [query, setQuery] = useState({ status: "all", sort: "newest", search: "", page: 1 });
  const [search, setSearch] = useState("");
  const [action, setAction] = useState(null);
  const { currentData, isFetching, isError, refetch } = useGetMyCarsQuery({ ...query, limit: PAGE_SIZE }, { refetchOnMountOrArgChange: true });
  useEffect(() => {
    const timer = setTimeout(() => setQuery((current) => current.search === search.trim() ? current : { ...current, search: search.trim(), page: 1 }), 350);
    return () => clearTimeout(timer);
  }, [search]);
  const { cars = [], total = 0, pages = 1, stats = {} } = currentData || {};
  useEffect(() => { if (currentData && query.page > Math.max(1, pages)) setQuery((current) => ({ ...current, page: Math.max(1, pages) })); }, [currentData, pages, query.page]);
  const all = filters.slice(1).reduce((sum, [key]) => sum + (stats[key] || 0), 0);
  const filtered = query.status !== "all" || query.search;
  return <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_13rem]">
      <label className="relative block"><span className="sr-only">Search my listings</span>
        <FiSearch aria-hidden className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" size={18} />
        <input type="search" placeholder="Search by make, model, year or city" className={businessInput.replace("mt-1 ", "") + " pl-10"} value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      <label><span className="sr-only">Sort listings</span><select className={businessInput.replace("mt-1 ", "")} value={query.sort} onChange={(event) => setQuery({ ...query, sort: event.target.value, page: 1 })}>
        <option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="price_high">Highest price</option>
        <option value="price_low">Lowest price</option><option value="views">Most viewed</option></select></label>
    </div>
    <div role="group" aria-label="Filter by status" className="flex flex-wrap gap-2">
      {filters.map(([key, label]) => <button key={key} type="button" aria-pressed={query.status === key} onClick={() => setQuery({ ...query, status: key, page: 1 })}
        className={`min-h-11 rounded-full border px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 ${query.status === key ? "border-[#050B20] bg-[#050B20] text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}>
        {label} <span className="tabular-nums">{currentData ? (key === "all" ? all : stats[key] || 0) : ""}</span></button>)}
    </div>
    {isError ? <p role="alert" className="text-sm">Could not load your listings. <button type="button" className="font-semibold underline" onClick={refetch}>Try again</button></p>
      : !currentData ? <div className="grid min-h-40 place-items-center"><Spinner fullScreen={false} /></div>
        : cars.length === 0 ? <p className="rounded-xl bg-slate-50 px-4 py-10 text-center text-sm text-slate-600">{filtered ? "No listings match your search." : "You have no listings yet. Use Post New Ad to add your first vehicle."}</p>
          : <>
            <p role="status" className="text-sm text-slate-600">Showing {cars.length} of {total} {total === 1 ? "listing" : "listings"}{isFetching ? " · Updating…" : ""}</p>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{cars.map((car) => <ListingCard key={car._id} car={car} onAction={(type, item) => setAction({ type, car: item })} />)}</div>
            {pages > 1 && <nav aria-label="Listing pages" className="flex items-center justify-center gap-3 border-t border-slate-100 pt-4">
              <button type="button" className={inspectionSecondary} disabled={query.page === 1} onClick={() => setQuery({ ...query, page: query.page - 1 })}><FiChevronLeft aria-hidden />Previous</button>
              <span className="text-sm font-medium">Page {query.page} of {pages}</span>
              <button type="button" className={inspectionSecondary} disabled={query.page >= pages} onClick={() => setQuery({ ...query, page: query.page + 1 })}>Next<FiChevronRight aria-hidden /></button>
            </nav>}
          </>}
    {action && <ActionDialog key={action.car._id + action.type} action={action.type} car={action.car} onClose={() => setAction(null)} />}
  </section>;
}
