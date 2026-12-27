import { useState } from "react";
import toast from "react-hot-toast";
import { useLazyNewsletterSubscribersQuery, useNewsletterSubscribersQuery } from "../../../redux/services/adminApi";
import { collectAllRows, exportToCSV, formatDateForExport } from "../../../utils/exportUtils";
import Pagination from "./Pagination";
import { EmptyState, LoadError, StatusBadge, adminButton, adminCard, adminField, pkDate } from "./AdminUI";

/** People who asked for the newsletter. Staff can only read and export this list. */
const NewsletterSubscribers = () => {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const filters = { ...(status && { status }), ...(search && { search }) };
  const { data, isLoading, isError, error, refetch } = useNewsletterSubscribersQuery({ page, limit: 50, ...filters });
  const [load, { isFetching }] = useLazyNewsletterSubscribersQuery();
  const exportAll = async () => {
    try {
      const rows = await collectAllRows(async (nextPage, limit) => { const result = await load({ ...filters, page: nextPage, limit }).unwrap(); return { rows: result.subscribers, total: result.total }; });
      exportToCSV(rows, [{ label: "Email", accessor: "email" }, { label: "Status", accessor: "status" }, { label: "Since", accessor: (row) => formatDateForExport(row.subscribedAt) }], "newsletter_subscribers");
    } catch { toast.error("The export could not be made."); }
  };
  return (
    <section>
      <div className="mb-4 flex flex-wrap items-end gap-3 text-sm font-semibold">
        <label className="min-w-0 flex-1">Search<input type="search" className={`mt-1 ${adminField}`} placeholder="Email" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} /></label>
        <label>Status<select className={`mt-1 ${adminField}`} value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}><option value="">All</option><option value="subscribed">Subscribed</option><option value="unsubscribed">Unsubscribed</option></select></label>
        <button type="button" className={adminButton.secondary} disabled={!data?.total || isFetching} onClick={exportAll}>Export all {data?.total || 0}</button>
      </div>
      {isError ? <LoadError error={error} what="subscribers" onRetry={refetch} /> : isLoading ? <p role="status" className="py-8 text-center">Loading…</p>
        : !data?.subscribers?.length ? <EmptyState>No subscriber found.</EmptyState> : <ul className={`${adminCard} divide-y divide-gray-200 !py-1 text-sm dark:divide-gray-700`}>{data.subscribers.map((row) => <li key={row._id} className="flex flex-wrap items-center justify-between gap-2 py-3"><span className="break-all font-semibold">{row.email}</span><span className="flex items-center gap-3"><StatusBadge tone={row.status === "subscribed" ? "good" : "quiet"}>{row.status}</StatusBadge>{pkDate(row.subscribedAt)}</span></li>)}</ul>}
      <Pagination currentPage={page} totalPages={data?.pages || 1} itemsPerPage={50} totalItems={data?.total || 0} onPageChange={setPage} />
    </section>
  );
};

export default NewsletterSubscribers;
