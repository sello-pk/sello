import { useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import { useAdminReviewsQuery, useModerateReviewMutation } from "../../../redux/services/adminApi";
import { useGetMeQuery } from "../../../redux/services/api";
import { hasRolePermission } from "../../../utils/roleAccess";
import Pagination from "./Pagination";
import { AdminTabs, EmptyState, LoadError, StatusBadge, adminButton, adminCard, adminField, pkDate, useConfirm } from "./AdminUI";

/** Customer reviews of a seller or of one vehicle. Staff hide a review with a reason. Nobody edits a customer's words. */
const ReviewModeration = ({ kind }) => {
  const seller = kind === "seller";
  const { data: me } = useGetMeQuery();
  const canDecide = hasRolePermission(me, "manageTestimonials") || hasRolePermission(me, "moderateComments");
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const { data, isLoading, isError, error, refetch } = useAdminReviewsQuery({ kind, status, search, page, limit: 20 });
  const [moderate, { isLoading: saving }] = useModerateReviewMutation();
  const [ask, dialog] = useConfirm();
  const act = async (id, hide) => {
    const answer = await ask(hide ? { title: "Hide this review?", message: "It is no longer shown or counted.", danger: true, input: { label: "Reason", min: 5 }, confirmText: "Hide review" } : { title: "Show this review again?", confirmText: "Show review" });
    if (!answer) return;
    try { await moderate({ kind, id, hide, reason: answer === true ? "" : answer }).unwrap(); toast.success(hide ? "Review hidden" : "Review is visible again"); } catch (reason) { toast.error(reason?.data?.message || "Nothing was changed"); }
  };
  const rows = (data?.data || []).map((row) => seller
    ? { id: row._id, by: row.reviewer?.name, about: row.targetUser?.name, text: row.comment, rating: row.rating, at: row.createdAt, hidden: row.isApproved === false, reason: row.moderationReason, reported: row.isReported }
    : { id: row._id, by: row.author?.name, about: row.listing && (row.listing.title || `${row.listing.make} ${row.listing.model}`), link: row.listing && `/cars/${row.listing.slug || row.listing._id}`, text: row.description, rating: row.rating, at: row.createdAt, hidden: Boolean(row.hidden?.at), reason: row.hidden?.reason });
  return (
    <section>
      {dialog}
      <AdminTabs label="Show" value={status} onChange={(id) => { setStatus(id); setPage(1); }} tabs={[{ id: "all", label: "All" }, ...(seller ? [{ id: "reported", label: "Reported" }] : []), { id: "hidden", label: "Hidden" }]} />
      <label className="mb-4 block text-sm font-semibold">Search in the review text<input type="search" className={`mt-1 ${adminField}`} value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} /></label>
      {isError ? <LoadError error={error} what="reviews" onRetry={refetch} /> : isLoading ? <p role="status" className="py-8 text-center">Loading reviews…</p>
        : !rows.length ? <EmptyState>No review here.</EmptyState> : <ul className="space-y-3">{rows.map((row) => <li key={row.id} className={adminCard}>
          <div className="flex flex-wrap items-center gap-2"><strong>{row.by || "Deleted account"}</strong><span>about {row.link ? <Link className="underline" to={row.link}>{row.about}</Link> : row.about || "a deleted record"}</span><StatusBadge tone="info">{row.rating} of 5</StatusBadge>{row.reported && <StatusBadge tone="bad">Reported</StatusBadge>}{row.hidden && <StatusBadge tone="quiet">Hidden</StatusBadge>}<span className="text-sm text-gray-600 dark:text-gray-300">{pkDate(row.at)}</span></div>
          <p className="mt-2 break-words text-sm">{row.text}</p>{row.hidden && row.reason && <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">Hidden because: {row.reason}</p>}
          {canDecide && <button type="button" disabled={saving} className={`mt-3 ${adminButton.secondary}`} onClick={() => act(row.id, !row.hidden)}>{row.hidden ? "Show again" : "Hide"}</button>}
        </li>)}</ul>}
      <Pagination currentPage={page} totalPages={data?.pagination?.pages || 1} totalItems={data?.pagination?.total || 0} onPageChange={setPage} />
    </section>
  );
};

export default ReviewModeration;
