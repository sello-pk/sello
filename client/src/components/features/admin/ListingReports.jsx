import { useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import { useDecideListingReportsMutation, useListingReportsQuery } from "../../../redux/services/adminApi";
import Pagination from "./Pagination";
import { AdminTabs, EmptyState, LoadError, StatusBadge, adminButton, adminCard, pkDateTime, pkr, useConfirm } from "./AdminUI";

const reasons = { incorrect: "Wrong details", misleading: "Misleading", fraud: "Fake or fraud", duplicate: "Duplicate", unavailable: "Not available", inappropriate: "Inappropriate", other: "Other" };
const decisions = {
  hide: { title: "Hide this advert?", message: "It leaves the website and the seller is told your reason. All open reports are closed.", confirmText: "Hide advert", danger: true },
  resolve: { title: "Close these reports?", message: "Use this when the problem was solved and the advert can stay.", confirmText: "Close reports" },
  dismiss: { title: "Dismiss these reports?", message: "Use this when the reports are wrong. The advert stays.", confirmText: "Dismiss" },
};

/** Adverts that customers reported. All reports of one vehicle are handled together. */
const ListingReports = ({ canDecide }) => {
  const [view, setView] = useState("open");
  const [page, setPage] = useState(1);
  const { data, isLoading, isError, error, refetch } = useListingReportsQuery({ status: view, page, limit: 20 });
  const [decide, { isLoading: saving }] = useDecideListingReportsMutation();
  const [ask, dialog] = useConfirm();
  const act = async (carId, action) => {
    const note = action === "review" ? true : await ask({ ...decisions[action], input: { label: action === "hide" ? "Reason for the seller" : "What did you find?", min: 5 } });
    if (!note) return;
    try { toast.success((await decide({ carId, action, ...(note !== true && { note }) }).unwrap()).message); } catch (reason) { toast.error(reason?.data?.message || "Nothing was changed"); }
  };
  return (
    <section>
      {dialog}
      <AdminTabs label="Reports" value={view} onChange={(id) => { setView(id); setPage(1); }} tabs={[{ id: "open", label: "To check" }, { id: "closed", label: "Closed" }]} />
      {isError ? <LoadError error={error} what="reports" onRetry={refetch} /> : isLoading ? <p role="status" className="py-8 text-center">Loading reports…</p>
        : !data?.data?.length ? <EmptyState>{view === "open" ? "No reported advert is waiting." : "No closed report yet."}</EmptyState>
          : <ul className="space-y-4">{data.data.map(({ _id, listing, open, total, state, reports }) => <li key={_id} className={adminCard}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><h2 className="font-bold text-[#0B1736] dark:text-white">{listing ? <Link className="underline" to={`/cars/${listing.slug || listing._id}`}>{listing.title || `${listing.make} ${listing.model}`}</Link> : "Advert no longer exists"}</h2>
                {listing && <p className="mt-1 text-sm text-gray-700 dark:text-gray-200">{pkr(listing.price)}. Seller: {listing.postedBy?.name || "—"} ({listing.postedBy?.email || "no email"})</p>}</div>
              <div className="flex flex-wrap gap-2"><StatusBadge tone={open ? "bad" : "quiet"}>{open ? `${open} open` : `${total} closed`}</StatusBadge>{state === "reviewing" && <StatusBadge tone="warn">Being checked</StatusBadge>}
                {listing && <StatusBadge tone={listing.status === "active" && listing.isApproved ? "good" : "quiet"}>{listing.status !== "active" ? listing.status : listing.isApproved ? "On the website" : "Hidden"}</StatusBadge>}</div>
            </div>
            <ul className="mt-3 divide-y divide-gray-200 text-sm dark:divide-gray-700">{reports.map((report) => <li key={report._id} className="py-2">
              <strong>{reasons[report.reason] || report.reason}</strong> <span className="text-gray-600 dark:text-gray-300">{report.reporter?.name || "Visitor without an account"}, {pkDateTime(report.createdAt)}</span>
              {report.description && <p className="mt-1">{report.description}</p>}
              {report.history?.filter((row) => row.note).map((row, i) => <p key={i} className="mt-1 text-gray-600 dark:text-gray-300">{row.by?.name || "Staff"}: {row.note} ({pkDateTime(row.at)})</p>)}</li>)}</ul>
            {open > 0 && listing && canDecide && <div className="mt-4 flex flex-wrap gap-2">
              {listing.isApproved && listing.status === "active" && <button type="button" disabled={saving} className={adminButton.danger} onClick={() => act(_id, "hide")}>Hide advert</button>}
              <button type="button" disabled={saving} className={adminButton.primary} onClick={() => act(_id, "resolve")}>Solved</button>
              <button type="button" disabled={saving} className={adminButton.secondary} onClick={() => act(_id, "dismiss")}>Dismiss</button>
              {state !== "reviewing" && <button type="button" disabled={saving} className={adminButton.secondary} onClick={() => act(_id, "review")}>I am checking this</button>}</div>}
          </li>)}</ul>}
      <Pagination currentPage={page} totalPages={data?.pagination?.pages || 1} totalItems={data?.pagination?.total || 0} onPageChange={setPage} />
    </section>
  );
};

export default ListingReports;
