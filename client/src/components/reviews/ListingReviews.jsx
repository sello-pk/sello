import { useEffect, useId, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Star, UserRound } from "lucide-react";
import { useGetListingReviewsQuery, useGetMeQuery, useSaveListingReviewMutation } from "../../redux/services/api";
import { isAuthenticated } from "../../utils/tokenManager";

const button = "min-h-11 rounded-lg px-4 py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500";
const primary = `${button} bg-primary-500 text-slate-950 hover:opacity-90 disabled:opacity-50`;

const Avatar = ({ src }) => (
  <span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-full bg-slate-100 text-slate-500">
    {src ? <img src={src} alt="" className="h-full w-full object-cover" /> : <UserRound aria-hidden="true" size={20} />}
  </span>
);

export default function ListingReviews({ car, dialogOnly = false, onClose }) {
  const navigate = useNavigate();
  const { hash } = useLocation();
  const signedIn = typeof window !== "undefined" && isAuthenticated();
  const [open, setOpen] = useState(dialogOnly || (hash === "#vehicle-reviews" && signedIn));
  const section = useRef(null);
  const dialog = useRef(null);
  const titleId = useId();
  const [page, setPage] = useState(1);
  const [draft, setDraft] = useState(null);
  const [notice, setNotice] = useState(null);
  const busy = useRef(false);
  const { currentData, isError, isFetching, refetch } = useGetListingReviewsQuery(
    { listingId: car._id, page }, { refetchOnMountOrArgChange: true },
  );
  const { data: profile, isError: profileError, refetch: retryProfile } = useGetMeQuery(undefined, { skip: !open || !signedIn });
  const [saveReview, { isLoading }] = useSaveListingReviewMutation();
  const review = draft || currentData?.own || { rating: 0, description: "" };
  const title = [car.year, car.make, car.model].filter(Boolean).join(" ") || car.title;

  useEffect(() => {
    if (hash !== "#vehicle-reviews") return;
    const frame = requestAnimationFrame(() => section.current?.scrollIntoView({ block: "start" }));
    return () => cancelAnimationFrame(frame);
  }, [hash]);

  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
  }, [open]);

  const submit = async (event) => {
    event.preventDefault();
    if (busy.current) return;
    const description = review.description.trim();
    if (!review.rating || description.length < 10) {
      setNotice({ error: true, text: "Choose a rating and write at least 10 characters." });
      return;
    }
    busy.current = true;
    setNotice(null);
    try {
      await saveReview({ listingId: car._id, rating: review.rating, description }).unwrap();
      setNotice({ text: "Your review has been saved." });
      setPage(1);
      setDraft(null);
      if (!dialogOnly) dialog.current?.close();
    } catch (error) {
      setNotice({ error: true, text: error?.data?.message || "Couldn’t save your review. Please try again." });
    } finally {
      busy.current = false;
    }
  };

  const popup = open && (
    <dialog ref={dialog} aria-labelledby={titleId} onClose={() => {
      setOpen(false);
      setDraft(null);
      setNotice((previous) => previous?.error ? null : previous);
      onClose?.();
    }} className="m-auto max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/55 sm:p-6">
      <h2 id={titleId} className="mb-4 text-xl font-bold">{currentData?.own ? "Edit vehicle review" : "Review vehicle"}</h2>
      {!signedIn ? (
        <div>
          <p className="text-sm text-slate-600">Sign in to review {title}.</p>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" className={button} onClick={() => dialog.current?.close()}>Cancel</button>
            <button type="button" className={primary} onClick={() => navigate("/login", { state: { reviewListing: car._id } })}>Sign in</button>
          </div>
        </div>
      ) : dialogOnly && notice && !notice.error ? (
        <button type="button" className={primary} onClick={() => dialog.current?.close()}>Done</button>
      ) : (
          <form onSubmit={submit} className="space-y-4">
            <div className="flex items-center gap-3">
              {car.images?.[0] && <img src={car.images[0]} alt="" className="h-12 w-16 shrink-0 rounded-lg object-cover" />}
              <p className="min-w-0 break-words font-semibold text-slate-900">{title}</p>
            </div>
            {profile ? (
              <div className="flex items-center gap-3 border-t border-slate-200 pt-4">
                <Avatar src={profile.avatar} />
                <div className="min-w-0 break-words">
                  <p className="text-sm font-semibold">{profile.name}</p>
                  <p className="text-sm text-slate-600">{profile.email}</p>
                </div>
              </div>
            ) : profileError ? (
              <button type="button" className="text-sm underline" onClick={retryProfile}>Couldn’t load your profile. Retry</button>
            ) : <p role="status" className="text-sm text-slate-600">Loading your profile…</p>}
            <fieldset>
              <legend className="text-sm font-semibold">Rating</legend>
              <div className="mt-1 flex flex-wrap gap-1">
                {[1, 2, 3, 4, 5].map((rating) => (
                  <label key={rating} className="cursor-pointer">
                    <input type="radio" name="listing-rating" aria-label={`${rating} out of 5 stars`} checked={review.rating === rating} onChange={() => setDraft({ ...review, rating })} className="peer sr-only" required />
                    <span className="grid h-11 w-10 place-items-center rounded-lg peer-focus-visible:ring-2 peer-focus-visible:ring-primary-500">
                      <Star aria-hidden="true" size={22} className={rating <= review.rating ? "fill-primary-500 text-primary-500" : "text-slate-400"} />
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="block text-sm font-semibold">Your review
              <textarea required minLength={10} maxLength={2000} rows={4} value={review.description} onChange={(event) => setDraft({ ...review, description: event.target.value })} placeholder="Share your experience with this vehicle" className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-3 font-normal" />
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" disabled={isLoading} onClick={() => dialog.current?.close()} className={`${button} border border-slate-200 bg-white`}>Cancel</button>
              <button type="submit" disabled={!profile || isLoading} className={primary}>{isLoading ? "Saving…" : "Submit Review"}</button>
            </div>
          </form>
      )}
      {notice && <p role={notice.error ? "alert" : "status"} className={`mt-3 text-sm ${notice.error ? "text-red-700" : "text-emerald-800"}`}>{notice.text}</p>}
    </dialog>
  );

  if (dialogOnly) return popup;

  return (
    <section ref={section} id="vehicle-reviews" aria-labelledby="vehicle-reviews-title" className="mx-auto max-w-8xl scroll-mt-28 px-4 py-8 sm:px-6 lg:px-8">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="vehicle-reviews-title" className="text-xl font-bold text-slate-900 sm:text-2xl">Vehicle Reviews</h2>
        </div>
        {!signedIn && <p className="mt-2 text-sm text-slate-600">Sign in to share your experience with this vehicle.</p>}
        {popup}
        {!open && notice && <p role="status" className="mt-3 text-sm text-emerald-800">{notice.text}</p>}
        {isError ? (
          <button type="button" onClick={refetch} className="mt-4 text-sm underline">Couldn’t load reviews. Retry</button>
        ) : !currentData ? (
          <p role="status" className="mt-4 text-sm text-slate-600">Loading reviews…</p>
        ) : (Array.isArray(currentData.data) ? currentData.data : []).length === 0 ? (
          <p className="mt-4 text-sm text-slate-600">No reviews for this listing yet.</p>
        ) : (
          <div className="mt-4 divide-y divide-slate-100">
            {(Array.isArray(currentData.data) ? currentData.data : []).map((item) => (
              <article key={item._id} className="py-4">
                <div className="flex items-center gap-3">
                  <Avatar src={item.avatar} />
                  <div>
                    <p className="font-semibold text-slate-900">{item.name}</p>
                    <p className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1"><Star aria-hidden="true" size={13} className="fill-primary-500 text-primary-500" /> {item.rating}/5</span>
                      <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleDateString("en-PK")}</time>
                    </p>
                  </div>
                </div>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-700">{item.description}</p>
              </article>
            ))}
          </div>
        )}
        {(page > 1 || currentData?.hasMore) && <div className="mt-2 flex gap-2">
          <button type="button" disabled={page === 1 || isFetching} onClick={() => setPage(page - 1)} className={`${button} border disabled:opacity-50`}>Previous</button>
          <button type="button" disabled={!currentData?.hasMore || isFetching} onClick={() => setPage(page + 1)} className={`${button} border disabled:opacity-50`}>Next</button>
        </div>}
      </div>
    </section>
  );
}
