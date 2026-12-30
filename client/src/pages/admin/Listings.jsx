import { COMMERCIAL_FIELDS, commercialFacts, usageLabel } from "../../utils/commercialFields";
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import { FiDownload, FiEdit2, FiTrash2 } from "react-icons/fi";
import AdminLayout from "../../components/features/admin/AdminLayout";
import ListingReports from "../../components/features/admin/ListingReports";
import Pagination from "../../components/features/admin/Pagination";
import BulkActionsToolbar from "../../components/features/admin/BulkActionsToolbar";
import FilterPanel from "../../components/features/admin/FilterPanel";
import { AdminTabs, EmptyState, LoadError, PageHeader, StatusBadge, adminButton, adminCard, adminField, pkDate, pkr, useConfirm } from "../../components/features/admin/AdminUI";
import {
  useApproveCarMutation, useDeleteCarMutation, useFeatureCarMutation, useGetAllListingsQuery, useLazyGetAllListingsQuery, useListingReportsQuery,
} from "../../redux/services/adminApi";
import { useGetMeQuery } from "../../redux/services/api";
import { hasRolePermission } from "../../utils/roleAccess";
import { collectAllRows, exportToCSV, formatCurrencyForExport, formatDateForExport } from "../../utils/exportUtils";

const options = (values) => values.map(([value, label]) => ({ value, label }));
const filterConfig = [
  { id: "dateRange", label: "Created Date Range", type: "daterange" },
  { id: "priceRange", label: "Price Range", type: "number" },
  { id: "yearRange", label: "Year Range", type: "number" },
  { id: "condition", label: "Condition", type: "select", options: options([["new", "New"], ["used", "Used"], ["certified", "Certified Pre-Owned"]]) },
  { id: "fuelType", label: "Fuel Type", type: "select", options: options([["petrol", "Petrol"], ["diesel", "Diesel"], ["electric", "Electric"], ["hybrid", "Hybrid"]]) },
  { id: "transmission", label: "Transmission", type: "select", options: options([["manual", "Manual"], ["automatic", "Automatic"], ["cvt", "CVT"]]) },
  { id: "featured", label: "Featured", type: "select", options: options([["yes", "Featured"], ["no", "Not Featured"]]) },
];
const listingName = (car) => car.title || [car.make, car.model, car.year].filter(Boolean).join(" ");
const listingState = (car) => car.status === "deleted" ? ["Deleted", "bad"] : car.status === "sold" ? ["Sold", "quiet"] : car.saleInProgress ? ["Sale in progress", "info"] : car.isApproved ? ["Approved", "good"] : car.approvedAt ? ["Rejected", "bad"] : ["Waiting", "warn"];
const csvColumns = [
  { label: "Title", accessor: listingName }, ...["make", "model", "year"].map((key) => ({ label: key[0].toUpperCase() + key.slice(1), accessor: key })),
  { label: "Price", accessor: (car) => formatCurrencyForExport(car.price) }, { label: "Condition", accessor: "condition" }, { label: "Mileage", accessor: "mileage" }, { label: "Vehicle type", accessor: "vehicleType" }, { label: "Body type", accessor: "bodyType" },
  ...Object.entries(COMMERCIAL_FIELDS).map(([name, { label, unit }]) => ({ label: unit ? `${label} (${unit})` : label, accessor: name })),
  { label: "Fuel type", accessor: "fuelType" }, { label: "Transmission", accessor: "transmission" }, { label: "City", accessor: "city" },
  { label: "Status", accessor: (car) => listingState(car)[0] }, { label: "Reason", accessor: "rejectionReason" }, { label: "Featured", accessor: (car) => car.featured ? "Yes" : "No" },
  { label: "Created", accessor: (car) => formatDateForExport(car.createdAt) }, { label: "Seller", accessor: (car) => car.postedBy?.name || "" },
];
const small = `${adminButton.secondary} !px-3`;

const Listings = () => {
  const [params, setParams] = useSearchParams();
  const { search: listQuery } = useLocation();
  const status = params.get("status") || "all";
  const { data: me } = useGetMeQuery();
  const can = (...rights) => rights.some((right) => hasRolePermission(me, right));
  const canApprove = can("approveListings", "editListings");
  const canFeature = can("featureListings", "editListings");
  const canEdit = can("editListings");
  const canDelete = can("deleteListings", "editListings");
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [brand, setBrand] = useState("all");
  const [showFilters, setShowFilters] = useState(false);
  const [filters, setFilters] = useState({});
  const [selected, setSelected] = useState(new Set());
  const [working, setWorking] = useState(false);
  const [ask, dialog] = useConfirm();

  const query = useMemo(() => ({
    search, status, brand,
    ...(filters.dateRange?.start && { dateFrom: filters.dateRange.start }), ...(filters.dateRange?.end && { dateTo: filters.dateRange.end }),
    ...(filters.priceRange?.min && { priceMin: filters.priceRange.min }), ...(filters.priceRange?.max && { priceMax: filters.priceRange.max }),
    ...(filters.yearRange?.min && { yearMin: filters.yearRange.min }), ...(filters.yearRange?.max && { yearMax: filters.yearRange.max }),
    ...(filters.condition && { condition: filters.condition }), ...(filters.fuelType && { fuelType: filters.fuelType }),
    ...(filters.transmission && { transmission: filters.transmission }), ...(filters.featured && { featured: filters.featured === "yes" }),
  }), [search, status, brand, filters]);
  const { data, isLoading, isError, error, refetch } = useGetAllListingsQuery({ ...query, page, limit: 20 }, { skip: status === "reported" });
  const reported = useListingReportsQuery({ limit: 1 });
  const [loadPage] = useLazyGetAllListingsQuery();
  const [approveCar] = useApproveCarMutation();
  const [featureCar] = useFeatureCarMutation();
  const [deleteCar] = useDeleteCarMutation();
  const cars = data?.cars || [];
  const total = data?.pagination?.total || 0;

  useEffect(() => { setPage(1); setSelected(new Set()); }, [query]);

  /** Run one action on one or many adverts and say exactly how many worked. */
  const run = async (ids, action, done) => {
    setWorking(true);
    const results = await Promise.allSettled(ids.map((id) => action(id).unwrap()));
    const failed = results.filter((row) => row.status === "rejected");
    if (results.length > failed.length) toast.success(`${results.length - failed.length} listing(s) ${done}`);
    if (failed.length) toast.error(`${failed.length} not changed: ${failed[0].reason?.data?.message || "please try again"}`);
    setSelected(new Set()); setWorking(false); refetch();
  };
  const approve = async (ids) => {
    if (await ask({ title: `Approve ${ids.length} listing(s)?`, message: "They are visible to everyone.", confirmText: "Approve" })) run(ids, (carId) => approveCar({ carId, isApproved: true }), "approved");
  };
  const reject = async (ids) => {
    const reason = await ask({ title: `Reject ${ids.length} listing(s)?`, message: "They are hidden from the website. The seller gets your reason by email.", danger: true, input: { label: "Reason for the seller", min: 5 }, confirmText: "Reject" });
    if (reason) run(ids, (carId) => approveCar({ carId, isApproved: false, rejectionReason: reason }), "rejected");
  };
  const remove = async (ids) => {
    if (await ask({ title: `Delete ${ids.length} listing(s)?`, message: "They leave the website but stay in Admin under Deleted, with their chats and payments.", danger: true, confirmText: "Delete" })) run(ids, (id) => deleteCar(id), "deleted");
  };
  const exportAll = async () => {
    setWorking(true);
    try {
      const rows = await collectAllRows(async (nextPage, limit) => {
        const result = await loadPage({ ...query, page: nextPage, limit }).unwrap();
        return { rows: result.cars, total: result.pagination.total };
      });
      exportToCSV(rows, csvColumns, `listings_${new Date().toISOString().slice(0, 10)}`);
      toast.success(`${rows.length} listings exported`);
    } catch { toast.error("The export could not be made. Please try again."); } finally { setWorking(false); }
  };
  const toggle = (id) => setSelected((old) => { const next = new Set(old); if (!next.delete(id)) next.add(id); return next; });

  return (
    <AdminLayout>
      {dialog}
      <PageHeader title="Listings" description="Review every advert. A rejected or deleted advert stays on record.">
        {status !== "reported" && <button type="button" onClick={exportAll} disabled={!total || working} className={adminButton.primary}><FiDownload aria-hidden="true" /> {working ? "Working…" : `Export all ${total.toLocaleString("en-PK")}`}</button>}
      </PageHeader>
      <AdminTabs label="Listing status" value={status} onChange={(id) => setParams(id === "all" ? {} : { status: id })}
        tabs={[["all", "All"], ["pending", "Waiting"], ["reported", "Reported"], ["approved", "Approved"], ["rejected", "Rejected"], ["sold", "Sold"], ["deleted", "Deleted"]].map(([id, label]) => ({ id, label, ...(id === "reported" && { count: reported.data?.pagination?.total }) }))} />
      {status === "reported" ? <ListingReports canDecide={canApprove} /> : <>
        <div className={`${adminCard} mb-4 grid gap-4 md:grid-cols-2`}>
          <label className="text-sm font-semibold">Search<input type="search" className={`mt-1 ${adminField}`} placeholder="Title, make or model" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
          <label className="text-sm font-semibold">Make<select className={`mt-1 ${adminField}`} value={brand} onChange={(event) => setBrand(event.target.value)}><option value="all">All makes</option>{(data?.brands || []).map((name) => <option key={name}>{name}</option>)}</select></label>
        </div>
        <FilterPanel isOpen={showFilters} onToggle={() => setShowFilters(!showFilters)} onApply={setFilters} onReset={() => setFilters({})} filters={filterConfig} />
        <BulkActionsToolbar selectedCount={selected.size} onDeselectAll={() => setSelected(new Set())}
          onBulkAction={(action) => ({ approve, reject, delete: remove })[action]([...selected])}
          actions={[...(canApprove ? [{ id: "approve", label: "Approve", variant: "success" }, { id: "reject", label: "Reject", variant: "default" }] : []), ...(canDelete ? [{ id: "delete", label: "Delete", variant: "danger" }] : [])]} />
        {isError ? <LoadError error={error} what="listings" onRetry={refetch} />
          : isLoading ? <p role="status" className="py-10 text-center text-gray-600">Loading listings…</p>
            : !cars.length ? <EmptyState>No listing here.</EmptyState> : (
              <div className={`${adminCard} mt-4 overflow-x-auto !p-0`}><table className="w-full text-sm">
                <thead className="bg-[#EEEDFE] text-left text-[#0B1736]"><tr>
                  <th scope="col" className="px-4 py-3"><input type="checkbox" className="h-5 w-5" aria-label="Select all listings on this page" checked={selected.size === cars.length} onChange={() => setSelected(selected.size === cars.length ? new Set() : new Set(cars.map(({ _id }) => _id)))} /></th>
                  {["Vehicle", "Price", "City", "Status", "Seller", "Added", "Actions"].map((text) => <th key={text} scope="col" className="px-4 py-3">{text}</th>)}</tr></thead>
                <tbody className="divide-y divide-gray-200 dark:divide-gray-700">{cars.map((car) => {
                  const [label, tone] = listingState(car);
                  const open = !["deleted", "sold"].includes(car.status);
                  return <tr key={car._id} className={selected.has(car._id) ? "bg-amber-50 dark:bg-gray-700" : ""}>
                    <td className="px-4 py-3"><input type="checkbox" className="h-5 w-5" aria-label={`Select ${listingName(car)}`} checked={selected.has(car._id)} onChange={() => toggle(car._id)} /></td>
                    <td className="px-4 py-3"><span className="flex items-center gap-3">{car.images?.[0] ? <img src={car.images[0]} alt="" loading="lazy" className="h-12 w-16 rounded-lg object-cover" /> : <span className="grid h-12 w-16 place-items-center rounded-lg bg-gray-200 text-xs text-gray-700">No photo</span>}
                      <Link to={`/cars/${car.slug || car._id}`} className="font-semibold text-gray-900 underline dark:text-white">{listingName(car)}</Link></span>
                      <span className="mt-1 block text-xs text-gray-600 dark:text-gray-300">{[car.vehicleType, car.bodyType, usageLabel(car), ...commercialFacts(car).filter(({ name }) => name !== "hoursUsed").map(({ label, value }) => `${label}: ${value}`)].filter(Boolean).join(" · ")}</span></td>
                    <td className="whitespace-nowrap px-4 py-3">{pkr(car.price)}</td><td className="px-4 py-3">{car.city || "—"}</td>
                    <td className="px-4 py-3"><div><StatusBadge tone={tone}>{label}</StatusBadge>{car.featured && <span className="ml-1"><StatusBadge tone="info">Featured</StatusBadge></span>}{label === "Rejected" && car.rejectionReason && <span className="mt-1 block max-w-[16rem] text-gray-600 dark:text-gray-300">{car.rejectionReason}</span>}</div></td>
                    <td className="px-4 py-3">{car.postedBy?.name || "—"}</td><td className="whitespace-nowrap px-4 py-3">{pkDate(car.createdAt)}</td>
                    <td className="px-4 py-3"><div className="flex flex-wrap gap-2">
                      {open && canEdit && <Link to={`/edit-car/${car._id}`} state={{ adminList: listQuery || "?" }} aria-label={`Edit ${listingName(car)}`} className={small}><FiEdit2 aria-hidden="true" /> Edit</Link>}
                      {open && canApprove && (car.isApproved ? <button type="button" disabled={working} className={small} onClick={() => reject([car._id])}>Reject</button> : <>
                        <button type="button" disabled={working} className={small} onClick={() => approve([car._id])}>Approve</button>{!car.approvedAt && <button type="button" disabled={working} className={small} onClick={() => reject([car._id])}>Reject</button>}</>)}
                      {open && canFeature && car.isApproved && <button type="button" disabled={working} className={small} onClick={() => run([car._id], (carId) => featureCar({ carId, featured: !car.featured }), car.featured ? "removed from featured" : "featured for 7 days")}>{car.featured ? "Stop featuring" : "Feature 7 days"}</button>}
                      {car.status !== "deleted" && canDelete && <button type="button" disabled={working} className={`${adminButton.danger} !px-3`} onClick={() => remove([car._id])}><FiTrash2 aria-hidden="true" /> Delete</button>}
                    </div></td></tr>;
                })}</tbody></table></div>)}
        <Pagination currentPage={page} totalPages={data?.pagination?.pages || 1} onPageChange={setPage} itemsPerPage={20} totalItems={total} />
      </>}
    </AdminLayout>
  );
};

export default Listings;
