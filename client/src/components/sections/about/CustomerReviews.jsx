import ReviewCard from "../../reviews/ReviewCard";
import { useGetTestimonialsQuery } from "../../../redux/services/api";

const CustomerReviews = () => {
  const { data: reviews = [] } = useGetTestimonialsQuery({ placement: "about" });
  if (!reviews.length) return null;

  return (
    <div className="bg-gray-50 relative overflow-hidden">
      <div className="relative bg-white py-16 md:py-20 w-full rounded-tr-[60px] md:rounded-tr-[80px] shadow-lg">
        <div className="max-w-8xl mx-auto w-full px-3 sm:px-4 md:px-6 lg:px-8">
        {/* Header */}
        <div className="text-center mb-12 md:mb-16">
          <div className="inline-block mb-4">
            <span className="text-primary-500 font-bold text-xs md:text-sm uppercase tracking-widest px-4 py-2 bg-primary-100 rounded-full">
              Customer Testimonials
            </span>
          </div>
          <h2 className="text-4xl md:text-5xl lg:text-6xl font-extrabold text-gray-900 mb-4">
            Hear From Our Happy Customers
          </h2>
          <div className="flex items-center justify-center gap-3 mb-6">
            <div className="w-24 h-1.5 bg-gradient-to-r from-primary-500 to-primary-500 rounded-full"></div>
            <div className="w-3 h-3 bg-primary-500 rounded-full"></div>
            <div className="w-24 h-1.5 bg-primary-500 rounded-full"></div>
          </div>
          <p className="text-lg md:text-xl text-gray-600 max-w-2xl mx-auto">
            Real experiences from our valued customers across Pakistan
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 lg:gap-8">
          {reviews.map((review) => <ReviewCard key={review._id} review={review} />)}
        </div>
        </div>
      </div>
    </div>
  );
};

export default CustomerReviews;
