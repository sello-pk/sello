import { BadgeCheck, MapPin, Quote, Star } from "lucide-react";

const ReviewCard = ({ review, children }) => {
  const { name, text, image, location, role, company, verified } = review;
  const rating = Math.min(5, Math.max(0, Number(review.rating ?? 5)));
  const initials = review.avatar || name.trim().split(/\s+/).slice(0, 2)
    .map((word) => word.charAt(0)).join("").toUpperCase();
  const subtitle = location || [role, company].filter(Boolean).join(" · ");

  return (
    <article className="flex h-full min-w-0 flex-col rounded-3xl border border-white bg-gradient-to-br from-white via-white to-primary-50/40 p-5 shadow-lg sm:p-7 lg:p-8">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-500 text-slate-950 shadow-lg shadow-primary-500/30 sm:h-14 sm:w-14">
          <Quote aria-hidden="true" className="h-6 w-6 rotate-180 fill-current" />
        </span>
        <div aria-label={`${rating} out of 5 stars`} className="flex items-center gap-1.5 rounded-full bg-white/80 px-2 py-1.5 text-primary-500">
          {Array.from({ length: 5 }, (_, index) => (
            <Star
              key={index}
              aria-hidden="true"
              className={`h-4 w-4 fill-current ${index + 1 <= rating ? "" : "text-slate-300"}`}
            />
          ))}
          <span aria-hidden="true" className="ml-1 text-xs font-semibold">{rating.toFixed(1)}</span>
        </div>
      </div>
      <blockquote className="flex-1 break-words text-base leading-relaxed text-slate-700">
        <span aria-hidden="true" className="font-bold text-slate-950">“</span>
        {text}
        <span aria-hidden="true" className="font-bold text-slate-950">”</span>
      </blockquote>
      {children}
      <footer className="mt-7 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-white bg-slate-200 text-sm font-bold text-slate-700 shadow-md shadow-primary-500/20">
            {image ? <img src={image} alt="" loading="lazy" className="h-full w-full object-cover" /> : initials}
          </span>
          <div className="min-w-0">
            <p className="break-words font-bold text-slate-900">{name}</p>
            {subtitle && (
              <p className="flex items-center gap-1 break-words text-sm text-slate-600">
                {location && <MapPin aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-slate-400" />}
                {subtitle}
              </p>
            )}
          </div>
        </div>
        {verified && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-100 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
            <BadgeCheck aria-hidden="true" className="h-4 w-4 text-emerald-600" />
            Verified
          </span>
        )}
      </footer>
    </article>
  );
};

export default ReviewCard;
