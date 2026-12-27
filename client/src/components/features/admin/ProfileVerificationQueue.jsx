import { pkDateTime } from "./AdminUI";
import { useState } from "react";
import toast from "react-hot-toast";
import { API_BASE_URL } from "../../../redux/config";
import { getAccessToken } from "../../../utils/tokenRefresh";
import { profileVerificationApi, verificationLabels } from "../profile/ProfileVerification";

const actions = {
  pending: { approved: "Approve", rejected: "Reject" },
  approved: { suspended: "Suspend", revoked: "Revoke" },
  suspended: { approved: "Restore approval", revoked: "Revoke" },
};
const control = "rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900";

const ProfileVerificationQueue = () => {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState({ search: "", status: "", page: 1 });
  const [decision, setDecision] = useState(null);
  const { currentData, isFetching, error, refetch } = profileVerificationApi.useGetAdminProfileVerificationsQuery(filters, { skip: !open });
  const [review, { isLoading: saving }] = profileVerificationApi.useReviewProfileVerificationMutation();

  const download = async (id, document) => {
    try {
      const token = getAccessToken();
      const response = await fetch(`${API_BASE_URL}/admin/profile-verifications/${id}/documents/${document}`, {
        credentials: "include", headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!response.ok) throw new Error("Document unavailable.");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = window.document.createElement("a");
      link.href = url;
      link.download = blob.type === "image/png" ? "identity-document.png" : "identity-document.jpg";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      toast.error("Could not download the private document.");
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    try {
      await review(decision).unwrap();
      setDecision(null);
      toast.success("Verification decision saved.");
    } catch (failure) {
      toast.error(failure?.data?.message || "Could not save the decision.");
    }
  };

  return (
    <section className="mb-6 space-y-4 rounded-xl border border-gray-200 bg-white p-4 text-gray-900">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="font-semibold underline">
        Normal User Verification
      </button>
      {open && (
        <>
          <form onSubmit={(event) => { event.preventDefault(); setFilters({ ...filters, search: search.trim(), page: 1 }); }} className="flex flex-wrap gap-2">
            <input className={control} aria-label="Search verification requests" placeholder="Name or email" maxLength={100} value={search} onChange={(event) => setSearch(event.target.value)} />
            <select className={control} aria-label="Verification status" value={filters.status} onChange={(event) => setFilters({ ...filters, status: event.target.value, page: 1 })}>
              <option value="">All statuses</option>
              {Object.entries(verificationLabels).filter(([status]) => status !== "not_requested").map(([status, label]) => <option key={status} value={status}>{label}</option>)}
            </select>
            <button className={control} type="submit">Search</button>
          </form>
          {isFetching && <p role="status">Loading requests…</p>}
          {error && <button type="button" onClick={refetch} className="underline">Could not load requests. Retry</button>}
          {currentData?.records.length === 0 && <p>No matching verification requests.</p>}
          {currentData?.records.map((record) => (
            <article key={record._id} className="space-y-2 rounded-lg border p-3 text-sm">
              <h3 className="font-semibold">{record.user?.name || "Unavailable account"} · {verificationLabels[record.status]}</h3>
              <p className="break-all">{record.user?.email}</p>
              <p>{record.documentType === "cnic" ? "CNIC" : "Driving Licence"}</p>
              <div className="flex flex-wrap gap-2">
                {Object.entries(actions[record.status] || {}).map(([status, label]) => (
                  <button type="button" className={control} key={status} onClick={() => setDecision({ id: record._id, expectedStatus: record.status, status, reason: "" })}>{label}</button>
                ))}
              </div>
              {decision?.id === record._id && (
                <form onSubmit={submit} className="flex flex-wrap gap-2">
                  <input className={control} aria-label="Decision reason" placeholder="Decision reason" required maxLength={500} value={decision.reason} onChange={(event) => setDecision({ ...decision, reason: event.target.value })} />
                  <button className={control} type="submit" disabled={saving || !decision.reason.trim()}>Confirm {actions[record.status]?.[decision.status]}</button>
                  <button className={control} type="button" onClick={() => setDecision(null)}>Cancel</button>
                </form>
              )}
              <details>
                <summary className="cursor-pointer font-semibold">History and private documents</summary>
                <ul className="mt-2 space-y-2">
                  {record.history.map((event) => (
                    <li key={event._id} className="break-words">
                      {verificationLabels[event.status]} · {pkDateTime(event.at)} · Actor {event.actor}
                      {event.reason && <p>{event.reason}</p>}
                      {event.document && <button type="button" className="block underline" onClick={() => download(record._id, event.document)}>Download private document</button>}
                    </li>
                  ))}
                </ul>
              </details>
            </article>
          ))}
          {currentData?.total > 25 && (
            <div className="flex gap-2">
              <button type="button" className={control} disabled={filters.page === 1} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>Previous</button>
              <button type="button" className={control} disabled={filters.page * 25 >= currentData.total} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>Next</button>
            </div>
          )}
        </>
      )}
    </section>
  );
};

export default ProfileVerificationQueue;
