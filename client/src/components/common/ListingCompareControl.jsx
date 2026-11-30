import { Link } from "react-router-dom";
import { compareSearch, parseCompareIds, setCompareSelection, useCompareSelection } from "../../utils/compareSelection";

export default function ListingCompareControl({ car, label }) {
  const ids = useCompareSelection();
  const [id] = parseCompareIds(String(car?._id || ""));
  if (!id || car.isSold || car.isAutoDeleted || car.isApproved === false ||
      (car.status && car.status !== "active") ||
      (car.expiryDate && new Date(car.expiryDate) <= new Date())) return null;

  const selected = ids.includes(id);
  const full = ids.length === 3;

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" onClick={(event) => event.stopPropagation()}>
      <button
        type="button"
        aria-label={`Compare ${label}`}
        aria-pressed={selected}
        disabled={full && !selected}
        className={`rounded-lg border px-3 py-1.5 font-semibold disabled:opacity-50 ${selected ? "border-primary-500 bg-amber-50 text-gray-950" : "border-gray-300 text-gray-800 hover:border-primary-500"}`}
        onClick={() => setCompareSelection(selected ? ids.filter((entry) => entry !== id) : [...ids, id])}
      >
        {selected ? "Selected for compare" : "Compare"}
      </button>
      {(selected || full) && (
        <Link className="font-semibold text-gray-900 underline underline-offset-2" to={`/car-compare?${compareSearch(ids)}`}>
          Open comparison ({ids.length})
        </Link>
      )}
    </div>
  );
}
