import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import ReviewCard from "../../reviews/ReviewCard";
import { useGetMeQuery, useGetTestimonialsQuery } from "../../../redux/services/api";
import { useSubmitReviewMutation } from "../../../redux/services/api";
import toast from "react-hot-toast";

const CustomerReview = ({ placement = "home" }) => {
  const navigate = useNavigate();
  const [currentReview, setCurrentReview] = useState(0);
  const [showReviewForm, setShowReviewForm] = useState(false);
  const [formData, setFormData] = useState({
    name: "",
    role: "",
    text: "",
    rating: 5,
  });

  // Get user authentication state
  const token = localStorage.getItem("token");
  const { data: user } = useGetMeQuery(undefined, {
    skip: !token,
  });

  // Check if user is logged in
  const [isLoggedIn, setIsLoggedIn] = useState(!!user && !!token);

  // Update login state when user or token changes
  useEffect(() => {
    const loginState = !!user && !!token;
    setIsLoggedIn(loginState);
  }, [user, token]);

  // Submit review mutation
  const [submitReview, { isLoading: isSubmitting }] = useSubmitReviewMutation();

  const { data: allReviews = [] } = useGetTestimonialsQuery({ placement });
  const reviewCount = allReviews.length;
  const activeIndex = currentReview % Math.max(reviewCount, 1);

  // Auto-play slider for mobile only
  useEffect(() => {
    if (reviewCount < 2) return;
    const interval = setInterval(() => {
      setCurrentReview((prev) => (prev + 1) % reviewCount);
    }, 4000);
    return () => clearInterval(interval);
  }, [reviewCount]);

  // Pre-fill form with user data if logged in
  useEffect(() => {
    if (user?.name) {
      setFormData((prev) => ({
        ...prev,
        name: user.name,
      }));
    }
  }, [user]);

  const handleOpenReviewForm = () => {
    if (!isLoggedIn) {
      toast.error("Please login to write a review");
      navigate("/login");
      return;
    }
    setShowReviewForm(true);
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: name === "rating" ? parseInt(value) : value,
    }));
  };

  const handleSubmitReview = async (e) => {
    e.preventDefault();

    if (!isLoggedIn) {
      toast.error("Please login to submit a review");
      navigate("/login");
      return;
    }

    if (!formData.name || !formData.text) {
      toast.error("Please fill in all required fields");
      return;
    }

    try {
      const formDataToSend = new FormData();
      formDataToSend.append("name", formData.name);
      formDataToSend.append("role", formData.role || "");
      formDataToSend.append("text", formData.text);
      formDataToSend.append("rating", formData.rating);

      await submitReview(formDataToSend).unwrap();
      toast.success(
        "Review submitted successfully! It will be published after admin approval.",
      );
      setFormData({ name: user?.name || "", role: "", text: "", rating: 5 });
      setShowReviewForm(false);
    } catch (error) {
      toast.error(
        error?.data?.message || "Failed to submit review. Please try again.",
      );
    }
  };

  if (!reviewCount && placement !== "home") return null;

  return (
    <section className="relative px-3 max-w-8xl mx-auto sm:px-4 md:px-6 lg:px-8 py-16 overflow-hidden">
      {/* Background: gradient + decoration (behind content) */}
      <div className="absolute inset-0 z-0 bg-gradient-to-br from-slate-50 via-white to-primary-50/30" aria-hidden />
      <div className="absolute inset-0 z-0 bg-grid-black/[0.02] bg-[size:50px_50px]" aria-hidden />
      <div className="absolute top-0 left-1/4 w-72 h-72 bg-primary-300 rounded-full mix-blend-multiply filter blur-xl opacity-20 animate-blob z-0" aria-hidden />
      <div className="absolute top-0 right-1/4 w-72 h-72 rounded-full mix-blend-multiply filter blur-xl opacity-20 animate-blob animation-delay-2000 z-0" aria-hidden />
      <div className="absolute -bottom-8 left-1/3 w-72 h-72 bg-primary-300 rounded-full mix-blend-multiply filter blur-xl opacity-20 animate-blob animation-delay-4000 z-0" aria-hidden />

      <div className="relative z-10 max-w-full mx-auto">
        {/* Header */}
        {reviewCount > 0 && (
        <>
        <div className="text-center mb-12">
          <h2 className="text-3xl font-bold text-slate-900 mb-3">
            What Our Customers Say
          </h2>
          <p className="text-base text-slate-600 max-w-2xl mx-auto">
            Real experiences from genuine buyers and sellers across Pakistan
          </p>
        </div>

        <div className="hidden gap-8 lg:grid lg:grid-cols-3">
          {allReviews.map((review) => (
            <ReviewCard key={review._id ?? review.id} review={review} />
          ))}
        </div>

        <div className="lg:hidden">
          <ReviewCard review={allReviews[activeIndex]} />
          {allReviews.length > 1 && (
            <div className="mt-5 flex items-center justify-center gap-3">
              <button
                type="button"
                aria-label="Previous review"
                onClick={() => setCurrentReview((index) => (index + allReviews.length - 1) % allReviews.length)}
                className="rounded-full border border-slate-200 bg-white p-2 text-slate-700"
              >
                <ChevronLeft aria-hidden="true" className="h-5 w-5" />
              </button>
              <div className="flex flex-wrap justify-center gap-1">
                {allReviews.map((review, index) => (
                  <button
                    key={review._id ?? review.id}
                    type="button"
                    aria-label={`Go to review ${index + 1}`}
                    aria-pressed={index === activeIndex}
                    onClick={() => setCurrentReview(index)}
                    className="grid h-8 w-6 place-items-center"
                  >
                    <span aria-hidden="true" className={`h-2 rounded-full ${index === activeIndex ? "w-5 bg-primary-500" : "w-2 bg-slate-300"}`} />
                  </button>
                ))}
              </div>
              <button
                type="button"
                aria-label="Next review"
                onClick={() => setCurrentReview((index) => (index + 1) % allReviews.length)}
                className="rounded-full border border-slate-200 bg-white p-2 text-slate-700"
              >
                <ChevronRight aria-hidden="true" className="h-5 w-5" />
              </button>
            </div>
          )}
        </div>

        {/* Add Review Button */}
        </>
        )}
        <div className="text-center mt-12">
          {token ? (
            <button
              type="button"
              onClick={handleOpenReviewForm}
              className="bg-primary-500 hover:opacity-90 text-white px-8 py-4 rounded font-semibold transition-[transform,opacity] duration-200 shadow-lg hover:shadow-xl transform hover:scale-105 active:scale-95 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-primary-700"
            >
              Write a Review
            </button>
          ) : (
            <div className="flex flex-col sm:flex-row gap-4 items-center justify-center">
              <p className="text-slate-700 font-medium">
                Want to share your experience?
              </p>
              <button
                type="button"
                onClick={() => navigate("/login")}
                className="bg-primary-500 hover:opacity-90 text-white px-8 py-4 rounded-xl font-semibold transition-[transform,opacity] duration-200 shadow-lg hover:shadow-xl transform hover:scale-105 active:scale-95 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-primary-700"
              >
                Login to Write a Review
              </button>
            </div>
          )}
        </div>

        {/* Stats */}
        {reviewCount > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-16 max-w-4xl mx-auto">
          <div className="text-center">
            <div className="text-3xl md:text-4xl font-bold text-slate-900 mb-2">
              4.8/5
            </div>
            <div className="text-sm text-slate-600">Average Rating</div>
          </div>
          <div className="text-center">
            <div className="text-3xl md:text-4xl font-bold text-slate-900 mb-2">
              10,000+
            </div>
            <div className="text-sm text-slate-600">Happy Customers</div>
          </div>
          <div className="text-center">
            <div className="text-3xl md:text-4xl font-bold text-slate-900 mb-2">
              98%
            </div>
            <div className="text-sm text-slate-600">Satisfaction Rate</div>
          </div>
        </div>
        )}
      </div>

      {/* Review Form Modal */}
      {showReviewForm && isLoggedIn && (
        <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-white border-b border-gray-200 px-6 py-4 flex items-center justify-between">
              <h3 className="text-2xl font-semibold text-gray-800">
                Write a Review
              </h3>
              <button
                onClick={() => {
                  setShowReviewForm(false);
                  setFormData({
                    name: user?.name || "",
                    role: "",
                    text: "",
                    rating: 5,
                  });
                }}
                className="text-gray-400 hover:text-gray-600 transition-colors"
                aria-label="Close modal"
              >
                <svg
                  className="w-6 h-6"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </div>

            <form onSubmit={handleSubmitReview} className="p-6 space-y-5">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Your Name *
                </label>
                <input
                  type="text"
                  name="name"
                  value={formData.name}
                  onChange={handleInputChange}
                  required
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none"
                  placeholder="Enter your name"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Your Role/Title (optional)
                </label>
                <input
                  type="text"
                  name="role"
                  value={formData.role}
                  onChange={handleInputChange}
                  placeholder="e.g., Designer, Developer, Customer"
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Rating *
                </label>
                <div className="flex gap-2 items-center">
                  {[1, 2, 3, 4, 5].map((rating) => (
                    <button
                      key={rating}
                      type="button"
                      onClick={() =>
                        setFormData((prev) => ({ ...prev, rating }))
                      }
                      className={`text-4xl transition-transform hover:scale-110 ${
                        rating <= formData.rating
                          ? "text-primary-500"
                          : "text-gray-300"
                      }`}
                      aria-label={`Rate ${rating} stars`}
                    >
                      ★
                    </button>
                  ))}
                  <span className="ml-2 text-gray-600 font-medium">
                    {formData.rating} / 5
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Your Review *
                </label>
                <textarea
                  name="text"
                  value={formData.text}
                  onChange={handleInputChange}
                  required
                  rows={5}
                  placeholder="Share your experience with us..."
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none resize-none"
                />
                <p className="text-xs text-gray-500 mt-1">
                  {formData.text.length} characters
                </p>
              </div>

              <div className="flex gap-3 pt-4 border-t border-gray-200">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex-1 bg-primary-500 hover:bg-primary-600 text-white px-6 py-3 rounded-lg font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isSubmitting ? (
                    <span className="flex items-center justify-center gap-2">
                      <svg
                        className="animate-spin h-5 w-5"
                        xmlns="http://www.w3.org/2000/svg"
                        fill="none"
                        viewBox="0 0 24 24"
                      >
                        <circle
                          className="opacity-25"
                          cx="12"
                          cy="12"
                          r="10"
                          stroke="currentColor"
                          strokeWidth="4"
                        ></circle>
                        <path
                          className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                        ></path>
                      </svg>
                      Submitting...
                    </span>
                  ) : (
                    "Submit Review"
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowReviewForm(false);
                    setFormData({
                      name: user?.name || "",
                      role: "",
                      text: "",
                      rating: 5,
                    });
                  }}
                  className="px-6 py-3 bg-gray-200 hover:bg-gray-300 text-gray-800 rounded-lg font-medium transition-colors"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Custom styles for blob animation - using inline styles instead */}
      <style>{`
        @keyframes blob {
          0% {
            transform: translate(0px, 0px) scale(1);
          }
          33% {
            transform: translate(30px, -50px) scale(1.1);
          }
          66% {
            transform: translate(-20px, 20px) scale(0.9);
          }
          100% {
            transform: translate(0px, 0px) scale(1);
          }
        }
        .animate-blob {
          animation: blob 7s infinite;
        }
        .animation-delay-2000 {
          animation-delay: 2s;
        }
        .animation-delay-4000 {
          animation-delay: 4s;
        }
      `}</style>
    </section>
  );
};

export default CustomerReview;
