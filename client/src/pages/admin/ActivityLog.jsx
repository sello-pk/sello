import { useState } from "react";
import AdminLayout from "../../components/features/admin/AdminLayout";
import Pagination from "../../components/features/admin/Pagination";
import { EmptyState, LoadError, PageHeader, adminCard, adminField, pkDateTime } from "../../components/features/admin/AdminUI";
import { useGetAuditLogsQuery } from "../../redux/services/adminApi";

const areas = { money: "Money and wallets", staff: "Staff and roles", listings: "Listings and reports", auctions: "Auctions", users: "Users and dealers", content: "Content, promotions and notices", settings: "Settings", requests: "Customer requests" };
const words = (value) => String(value || "").replace(/^(GET|POST|PUT|PATCH|DELETE) /, "").replace(/[_/:-]+/g, " ").replace(/\bid\b/g, "").replace(/\s+/g, " ").trim().replace("chatbot config", "automatic chat reply");
const verbs = { POST: "Added or sent", PUT: "Changed", PATCH: "Changed", DELETE: "Deleted" };
const titleOf = (row) => {
  const operation = row.details?.operation;
  if (row.action === "staff_change" && operation) return `${verbs[row.details.method] || "Changed"}: ${words(operation)}`;
  const text = words(operation || (row.details?.key ? `setting ${row.details.key}` : row.action));
  return text.charAt(0).toUpperCase() + text.slice(1);
};
const hidden = new Set(["operation", "method", "staffName", "staffRole", "reason"]);
const show = (value) => value === null || value === undefined ? "none" : typeof value === "object" ? Object.entries(value).filter(([key]) => !/^(_id|__v|createdAt|updatedAt)$/.test(key)).slice(0, 12).map(([key, item]) => `${words(key)}: ${typeof item === "object" && item ? JSON.stringify(item).slice(0, 80) : item}`).join(", ") : String(value);

const ActivityLog = () => {
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({ actor: "", area: "", dateFrom: "", dateTo: "" });
  const { data, isLoading, isError, error, refetch } = useGetAuditLogsQuery({ page, limit: 50, ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value)) });
  const set = (key) => (event) => { setFilters({ ...filters, [key]: event.target.value }); setPage(1); };
  const rows = data?.logs || [];
  return (
    <AdminLayout>
      <PageHeader title="Activity Log" description="Every change made by staff: who, what, when and why. Nobody can edit or delete this list. Pakistan time." />
      <div className={`${adminCard} mb-4 grid gap-4 text-sm font-semibold sm:grid-cols-2 xl:grid-cols-4`}>
        <label>Staff email<input type="search" className={`mt-1 ${adminField}`} value={filters.actor} onChange={set("actor")} /></label>
        <label>Area<select className={`mt-1 ${adminField}`} value={filters.area} onChange={set("area")}><option value="">All</option>{Object.entries(areas).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label>From<input type="date" className={`mt-1 ${adminField}`} value={filters.dateFrom} onChange={set("dateFrom")} /></label>
        <label>To<input type="date" className={`mt-1 ${adminField}`} value={filters.dateTo} onChange={set("dateTo")} /></label>
      </div>
      {isError ? <LoadError error={error} what="the activity log" onRetry={refetch} /> : isLoading ? <p role="status" className="py-10 text-center text-gray-600">Loading…</p>
        : !rows.length ? <EmptyState>No activity matches.</EmptyState> : <ul className={`${adminCard} divide-y divide-gray-200 !py-1 dark:divide-gray-700`}>{rows.map((row) => {
          const details = Object.entries(row.details || {}).filter(([key, value]) => !hidden.has(key) && value !== undefined && value !== "" && !(typeof value === "object" && value && !Object.keys(value).length));
          return <li key={row._id} className="py-3 text-sm">
            <div className="flex flex-wrap justify-between gap-2"><strong className="text-[#0B1736] dark:text-white">{titleOf(row)}</strong><span className="text-gray-600 dark:text-gray-300">{pkDateTime(row.timestamp)}</span></div>
            <p className="text-gray-700 dark:text-gray-200">{row.details?.staffName || row.actor?.name || "System"}{row.details?.staffRole && `, ${row.details.staffRole}`} ({row.actorEmail || row.actor?.email || "no email"}){row.target?.email && `, about ${row.target.name || row.target.email}`}</p>
            {row.details?.reason && <p className="mt-1">Reason: {row.details.reason}</p>}
            {details.length > 0 && <dl className="mt-1 text-gray-600 dark:text-gray-300">{details.map(([key, value]) => <div key={key} className="break-words"><dt className="inline font-semibold">{words(key)}: </dt><dd className="inline">{show(value)}</dd></div>)}</dl>}
          </li>;
        })}</ul>}
      <Pagination currentPage={page} totalPages={data?.pagination?.totalPages || 1} itemsPerPage={50} totalItems={data?.pagination?.total || 0} onPageChange={setPage} />
    </AdminLayout>
  );
};

export default ActivityLog;
