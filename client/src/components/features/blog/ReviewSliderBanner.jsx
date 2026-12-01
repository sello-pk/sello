import { useMemo, useState } from "react";
import { useGetTestimonialsQuery } from "../../../redux/services/api";
import { FaArrowLeft, FaArrowRight } from "react-icons/fa";
import ReviewCard from "../../reviews/ReviewCard";

const ReviewSliderBanner = () => {
  const [selectedIndex, setCurrentIndex] = useState(0);
  const { data: customerReviews = [] } = useGetTestimonialsQuery({ placement: "blog" });

  const total = customerReviews.length;
  const currentIndex = Math.min(selectedIndex, Math.max(0, total - 1));

  const nextSlide = () => {
    setCurrentIndex((currentIndex + 1) % total);
  };

  const prevSlide = () => {
    setCurrentIndex((currentIndex + total - 1) % total);
  };

  const review = customerReviews?.[currentIndex];

  const dots = useMemo(() => {
    const maxDots = 6;
    if (!total) return [];
    if (total <= maxDots) return Array.from({ length: total }, (_, i) => i);
    // show first 5 + last
    return [0, 1, 2, 3, 4, total - 1];
  }, [total]);

  if (!review) return null;

  return (
    <section className="bg-gray-50 relative overflow-hidden">
      <div className="relative bg-white py-12 md:py-16 w-full rounded-tl-[60px] md:rounded-tl-[80px] shadow-lg">
        <div className="max-w-8xl mx-auto w-full px-3 sm:px-4 md:px-6 lg:px-8">
          <div className="text-center mb-10 md:mb-14">
            <div className="inline-block mb-4">
              <span className="text-primary-500 font-bold text-xs md:text-sm uppercase tracking-widest px-4 py-2 bg-primary-100 rounded-full">
                Testimonials
              </span>
            </div>
            <h2 className="text-3xl md:text-4xl lg:text-5xl font-extrabold text-gray-900 mb-4">
              Trusted by Car Buyers & Sellers
            </h2>
            <div className="flex items-center justify-center gap-3 mb-6">
              <div className="w-24 h-1.5 bg-gradient-to-r from-primary-500 to-primary-500 rounded-full" />
              <div className="w-3 h-3 bg-primary-500 rounded-full" />
              <div className="w-24 h-1.5 bg-gradient-to-r from-primary-500 to-primary-500 rounded-full" />
            </div>
            <p className="text-base md:text-lg text-gray-600 max-w-3xl mx-auto">
              A quick snapshot of what customers consistently highlight about
              their experience on Sello.
            </p>
          </div>

          <div className="mx-auto max-w-3xl">
            <ReviewCard key={review._id} review={review} />

                <div className="mt-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <div className="flex items-center justify-center sm:justify-start gap-1.5">
                    {dots.map((i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setCurrentIndex(i)}
                        className={`h-2 rounded-full transition-[width,background-color] duration-200 ${
                          i === currentIndex
                            ? "bg-primary-500 w-7"
                            : "bg-gray-200 w-2 hover:bg-gray-300"
                        }`}
                        aria-label={`Go to review ${i + 1}`}
                      />
                    ))}
                  </div>

                  <div className="flex items-center justify-center sm:justify-end gap-3 shrink-0">
                    <button
                      type="button"
                      onClick={prevSlide}
                      className="w-10 h-10 flex items-center justify-center rounded-full bg-white text-gray-700 shadow-md border border-gray-200 hover:bg-primary-500 hover:text-white hover:border-primary-500 transition-colors duration-200"
                      aria-label="Previous review"
                    >
                      <FaArrowLeft className="text-sm" aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={nextSlide}
                      className="w-10 h-10 flex items-center justify-center rounded-full bg-white text-gray-700 shadow-md border border-gray-200 hover:bg-primary-500 hover:text-white hover:border-primary-500 transition-colors duration-200"
                      aria-label="Next review"
                    >
                      <FaArrowRight className="text-sm" aria-hidden />
                    </button>
                  </div>
                </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default ReviewSliderBanner;
