import { useState } from "react";
import toast from "react-hot-toast";
import AdminLayout from "../../components/features/admin/AdminLayout";
import Pagination from "../../components/features/admin/Pagination";
import { EmptyState, LoadError, PageHeader, StatusBadge, adminButton, adminCard, adminField, pkDateTime, pkr, useConfirm } from "../../components/features/admin/AdminUI";
import { estimatorCategories } from "../../components/features/CarEstimator/VehicleEstimator";
import { useDeleteValuationAdminMutation, useGetAllValuationsAdminQuery } from "../../redux/services/adminApi";
import { useGetMeQuery } from "../../redux/services/api";
import { hasRolePermission } from "../../utils/roleAccess";

const labels = Object.fromEntries(estimatorCategories);
const facts = (vehicle = {}) => [
  vehicle.mileage != null && `${Number(vehicle.mileage).toLocaleString("en-PK")} ${vehicle.usageUnit || "km"}`, vehicle.engineType, vehicle.transmission, vehicle.registrationCity,
  vehicle.overallCondition && `condition ${vehicle.overallCondition}`, ...Object.entries(vehicle.details || {}).map(([key, value]) => `${key.replace(/([A-Z])/g, " $1").toLowerCase()} ${value}`),
].filter(Boolean).join(", ");

const Valuations = () => {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const { data, isLoading, isError, error, refetch } = useGetAllValuationsAdminQuery({ page, limit: 20, ...(search && { search }), ...(category && { category }) });
  const [remove] = useDeleteValuationAdminMutation();
  const { data: me } = useGetMeQuery();
  const [ask, dialog] = useConfirm();
  const canDelete = ["manageUsers", "editReports", "deleteReports"].some((key) => hasRolePermission(me, key));
  const rows = data?.valuations || [];
  const erase = async (id) => {
    if (!await ask({ title: "Delete this estimate?", message: "It is removed from the history of the customer too.", confirmText: "Delete", danger: true })) return;
    try { await remove(id).unwrap(); toast.success("Deleted"); } catch (reason) { toast.error(reason?.data?.message || "Nothing was deleted"); }
  };
  return (
    <AdminLayout>
      {dialog}
      <PageHeader title="Price Estimator" description="Every estimate customers made, for all vehicle categories." />
      <div className={`${adminCard} mb-4 grid gap-4 text-sm font-semibold sm:grid-cols-2`}>
        <label>Make or model<input type="search" className={`mt-1 ${adminField}`} value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} /></label>
        <label>Category<select className={`mt-1 ${adminField}`} value={category} onChange={(event) => { setCategory(event.target.value); setPage(1); }}><option value="">All</option>{estimatorCategories.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select></label>
      </div>
      {isError ? <LoadError error={error} what="the estimates" onRetry={refetch} /> : isLoading ? <p role="status" className="py-10 text-center">Loading…</p> : !rows.length ? <EmptyState>No estimates match.</EmptyState>
        : <ul className="space-y-3">{rows.map((row) => <li key={row._id} className={`${adminCard} text-sm`}>
          <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h2 className="font-bold text-[#0B1736] dark:text-white">{row.vehicleData.year} {row.vehicleData.make} {row.vehicleData.model} {row.vehicleData.variant}</h2>
            <p className="text-gray-600 dark:text-gray-300">{facts(row.vehicleData)}</p></div><StatusBadge tone="info">{labels[row.vehicleData.category] || "Car"}</StatusBadge></div>
          <p className="mt-3"><strong>{pkr(row.estimation.averagePrice)}</strong>, range {pkr(row.estimation.minPrice)} to {pkr(row.estimation.maxPrice)}. Data quality {row.estimation.confidenceScore}%{row.estimation.isAIPowered && ", with AI"}.</p>
          {row.estimation.marketContext?.dataSource && <p className="mt-1 text-gray-600 dark:text-gray-300">Prices from: {row.estimation.marketContext.dataSource}{row.estimation.marketContext.similarListingsCount > 0 && ` (${row.estimation.marketContext.similarListingsCount})`}</p>}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3"><p className="text-gray-600 dark:text-gray-300">{row.userId ? `${row.userId.name}, ${row.userId.email}` : "Visitor"}, {pkDateTime(row.createdAt)}</p>
            {canDelete && <button type="button" className={adminButton.secondary} onClick={() => erase(row._id)}>Delete</button>}</div>
        </li>)}</ul>}
      <Pagination currentPage={page} totalPages={data?.pages || 1} itemsPerPage={20} totalItems={data?.total || 0} onPageChange={setPage} />
    </AdminLayout>
  );
};

export default Valuations;
