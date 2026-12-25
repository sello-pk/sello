import React from "react";
import {
  FiCheckCircle,
  FiClipboard,
  FiMapPin,
  FiMessageSquare,
  FiMonitor,
  FiShield,
  FiUsers,
} from "react-icons/fi";

const JoinUsSection = () => {
  const features = [
    { title: "Made for Pakistan", icon: FiMapPin, description: "Local cities, rupee prices and local guides." },
    { title: "For Private Sellers and Dealers", icon: FiUsers, description: "Both can list vehicles on SELLO." },
    { title: "Direct Contact", icon: FiMessageSquare, description: "Speak to the seller before you decide." },
    { title: "Dealer Verification", icon: FiCheckCircle, description: "Dealers approved by SELLO are marked as verified." },
    { title: "Inspection Option", icon: FiClipboard, description: "Book an independent check where a provider is available." },
    { title: "Useful Tools", icon: FiMonitor, description: "Compare, estimate and plan in one place." },
  ];

  return (
    <div className="w-full bg-gray-50 rounded-tr-[50px] md:rounded-tr-[70px] overflow-hidden relative">
      {/* Content Section */}
      <div className="bg-white rounded-tl-[50px] py-12 md:py-14">
        <div className="max-w-8xl mx-auto w-full px-3 sm:px-4 md:px-6 lg:px-8 flex flex-col justify-between gap-8">
        {/* Header */}
        <div className="text-center mb-8">
          <div className="inline-block mb-4">
            <span className="text-primary-500 font-bold text-xs md:text-sm uppercase tracking-widest px-4 py-2 bg-primary-50 rounded-full">
              Why SELLO
            </span>
          </div>
          <h2 className="text-4xl md:text-5xl lg:text-6xl font-extrabold text-gray-900 mb-4">
            Why Use SELLO?
          </h2>
          <div className="flex items-center justify-center gap-3">
            <div className="w-24 h-1.5 bg-primary-200 rounded-full"></div>
            <div className="w-3 h-3 bg-primary-500 rounded-full"></div>
            <div className="w-24 h-1.5 bg-primary-200 rounded-full"></div>
          </div>
        </div>

        {/* Features Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 md:gap-8 w-full mx-auto">
          {features.map((feature, index) => (
            <div
              key={index}
              className="group relative bg-white/95 backdrop-blur-sm rounded-2xl p-6 md:p-8 shadow-xl hover:shadow-2xl transition-all duration-300 border border-white/20 hover:-translate-y-2 hover:scale-[1.02]"
            >
              {/* Hover Effect Background */}
              <div className="absolute inset-0 bg-gradient-to-br from-primary-400/10 to-primary-500/10 rounded-2xl opacity-0 group-hover:opacity-100 transition-opacity duration-300"></div>

              {/* Content */}
              <div className="relative">
                {/* Icon */}
                <div className="text-primary-500 mb-4 transform group-hover:scale-110 transition-transform duration-300">
                  <feature.icon className="w-12 h-12 md:w-14 md:h-14" />
                </div>

                {/* Title */}
                <h3 className="text-lg md:text-xl font-bold text-gray-900 mb-3 leading-tight">
                  {feature.title}
                </h3>

                {/* Description */}
                <p className="text-sm md:text-base text-gray-600 leading-relaxed">
                  {feature.description}
                </p>
              </div>

              {/* Decorative Corner */}
              <div className="absolute top-0 right-0 w-16 h-16 bg-gradient-to-br from-primary-400/20 to-transparent rounded-bl-full opacity-0 group-hover:opacity-100 transition-opacity duration-300"></div>
            </div>
          ))}
        </div>

        <div className="flex items-start gap-3 rounded-2xl border border-primary-200 bg-primary-50 p-5 md:p-6">
          <FiShield className="mt-0.5 h-6 w-6 shrink-0 text-primary-500" aria-hidden />
          <p className="text-sm md:text-base text-gray-700">
            <strong className="text-gray-900">Buy safely.</strong> Sellers are
            responsible for the details in their listings. Before you pay, see the
            car, check its documents and consider an inspection.
          </p>
        </div>
        </div>
      </div>
    </div>
  );
};

export default JoinUsSection;
