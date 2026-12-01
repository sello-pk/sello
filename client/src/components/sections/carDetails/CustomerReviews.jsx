import { useState } from "react";
import ReviewCard from "../../reviews/ReviewCard";
import { useGetTestimonialsQuery } from "../../../redux/services/api";

const CustomerReviews = () => {
  const [selectedId, setSelectedId] = useState(null);
  const { data: reviews = [] } = useGetTestimonialsQuery({ placement: "vehicle-details" });
  const selected = reviews.find((review) => review._id === selectedId) || reviews[0];

  if (!selected) return null;

  return (
    <section className="flex flex-col gap-6 bg-gray-50 px-4 py-12 md:flex-row md:gap-12 md:px-20">
      <div className="flex-1">
        <h2 className="text-2xl font-semibold leading-snug md:text-4xl">
          What Our Customers Say
        </h2>
      </div>

      <div className="min-w-0 flex-1">
        <ReviewCard review={selected} />

        {reviews.length > 1 && (
          <div className="mt-5 flex items-center gap-3 overflow-x-auto p-1">
            {reviews.map((review) => (
              <button
                key={review._id}
                type="button"
                aria-label={`Show review by ${review.name}`}
                aria-pressed={selected._id === review._id}
                onClick={() => setSelectedId(review._id)}
                className={`flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 bg-gray-100 font-semibold text-gray-700 ${
                  selected._id === review._id ? "border-primary-500" : "border-gray-200"
                }`}
              >
                {review.image ? (
                  <img src={review.image} alt="" loading="lazy" className="h-full w-full object-cover" />
                ) : review.name.charAt(0)}
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};

export default CustomerReviews;
