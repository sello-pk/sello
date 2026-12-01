import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Flag, Star, X } from "lucide-react";
import ListingReviews from "../reviews/ListingReviews";
import { buildCarUrl } from "../../utils/urlBuilders";
import { useReportListingMutation } from "../../redux/services/api";

const reasons = [
  ["incorrect", "Incorrect information"], ["misleading", "Fake or misleading listing"],
  ["fraud", "Suspected fraud or scam"], ["duplicate", "Duplicate listing"],
  ["unavailable", "Sold or unavailable vehicle"], ["inappropriate", "Inappropriate content"],
  ["other", "Other"],
];
const action = "inline-flex min-h-9 items-center gap-1 rounded-md px-2 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500";

const ReportDialog = ({ car, onClose }) => {
  const ref = useRef(null);
  const titleId = useId();
  const [report, { isLoading }] = useReportListingMutation();
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);
  const busy = useRef(false);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const submit = async (event) => {
    event.preventDefault();
    if (busy.current) return;
    busy.current = true;
    const form = new FormData(event.currentTarget);
    setMessage("");
    try {
      const result = await report({ listingId: car._id, reason: form.get("reason"), description: form.get("description") }).unwrap();
      setSuccess(true);
      setMessage(result.message);
    } catch (error) {
      setMessage(error?.data?.message || "Couldn’t submit your report. Please try again.");
    } finally {
      busy.current = false;
    }
  };
  return (
    <dialog ref={ref} aria-labelledby={titleId} onClose={onClose} className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md rounded-2xl border border-slate-200 p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/55 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 id={titleId} className="text-xl font-bold">Report listing</h2>
        <button type="button" aria-label="Close report" onClick={() => ref.current.close()} className="rounded-lg p-2 hover:bg-slate-100"><X size={18} /></button>
      </div>
      <p className="mb-4 break-words text-sm text-slate-600">{car.title || [car.make, car.model, car.year].filter(Boolean).join(" ")}</p>
      {success ? (
        <div>
          <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p>
          <button type="button" onClick={() => ref.current.close()} className="mt-4 rounded-lg bg-primary-500 px-4 py-2 font-semibold">Done</button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <label className="block text-sm font-semibold">Reason
            <select name="reason" required defaultValue="" className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 p-2">
              <option value="" disabled>Choose a reason</option>
              {reasons.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="block text-sm font-semibold">Description <span className="font-normal text-slate-500">(optional)</span>
            <textarea name="description" maxLength={1000} rows={3} className="mt-1 w-full rounded-lg border border-slate-300 p-2" />
          </label>
          {message && <p role="alert" className="text-sm text-red-700">{message}</p>}
          <button type="submit" disabled={isLoading} className="min-h-11 rounded-lg bg-primary-500 px-4 font-semibold disabled:opacity-50">{isLoading ? "Submitting…" : "Submit Report"}</button>
        </form>
      )}
    </dialog>
  );
};

export default function ListingActions({ car, showView = true }) {
  const [open, setOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  if (!car?._id) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-1" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
      {showView && <Link to={buildCarUrl(car)} className={`${action} bg-primary-50 text-slate-900 hover:bg-primary-100`}>
        View <ArrowUpRight aria-hidden="true" size={13} />
      </Link>}
      <button type="button" onClick={() => setOpen(true)} className={`${action} text-slate-600 hover:bg-slate-100`}>
        <Flag aria-hidden="true" size={13} /> Report
      </button>
      <button type="button" onClick={() => setReviewOpen(true)} className={`${action} text-slate-600 hover:bg-slate-100`}>
        <Star aria-hidden="true" size={13} /> Review
      </button>
      {open && <ReportDialog car={car} onClose={() => setOpen(false)} />}
      {reviewOpen && <ListingReviews car={car} dialogOnly onClose={() => setReviewOpen(false)} />}
    </div>
  );
}
