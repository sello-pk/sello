import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { FiCheckCircle } from "react-icons/fi";
import { ourStoryData, servicesData } from "../../../assets/about/aboutAssets";

const OutStorySection = () => {
  const [isVisible, setIsVisible] = useState({ story: false, group: false });
  const storyRef = useRef(null);
  const groupRef = useRef(null);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            if (entry.target === storyRef.current) {
              setIsVisible((prev) => ({ ...prev, story: true }));
            } else if (entry.target === groupRef.current) {
              setIsVisible((prev) => ({ ...prev, group: true }));
            }
          }
        });
      },
      { threshold: 0.2 },
    );

    if (storyRef.current) observer.observe(storyRef.current);
    if (groupRef.current) observer.observe(groupRef.current);

    return () => {
      if (storyRef.current) observer.unobserve(storyRef.current);
      if (groupRef.current) observer.unobserve(groupRef.current);
    };
  }, []);

  return (
    <div className="py-20 md:py-28 w-full bg-white">
      <div className="max-w-8xl mx-auto w-full px-3 sm:px-4 md:px-6 lg:px-8">
        {/* Our Story */}
        <div
          ref={storyRef}
          className={`flex flex-col md:flex-row gap-12 md:gap-16 lg:gap-20 justify-between items-center md:items-start transition-all duration-1000 mb-24 md:mb-32 ${
            isVisible.story
              ? "opacity-100 translate-y-0"
              : "opacity-0 translate-y-10"
          }`}
        >
        {/* Text */}
        <div className="w-full md:w-1/2 space-y-6">
          <div className="inline-block mb-3">
            <span className="text-primary-500 font-bold text-xs md:text-sm uppercase tracking-widest px-4 py-2 bg-primary-500/10 rounded-full">
              Our Story
            </span>
          </div>
          <h2 className="text-4xl md:text-5xl lg:text-6xl font-extrabold leading-tight text-gray-900">
            {ourStoryData.title}
          </h2>
          <div className="flex items-center gap-3">
            <div className="w-24 h-1.5 bg-primary-500 rounded-full"></div>
            <div className="w-3 h-3 bg-primary-500 rounded-full"></div>
          </div>
          {ourStoryData.paragraphs.map((text) => (
            <p key={text} className="text-base md:text-lg leading-relaxed text-gray-700">
              {text}
            </p>
          ))}
        </div>

        {/* Image */}
        <div className="w-full md:w-[40%] shadow-sm shadow-gray-300 border-2 overflow-hidden border-primary-500 rounded-xl ">
          <img
            src={ourStoryData.img}
            className="h-full w-full object-cover"
            alt="Our Story"
          />
        </div>
        </div>

        {/* Services */}
        <div
          ref={groupRef}
          className={`flex flex-col md:flex-row-reverse gap-12 md:gap-16 lg:gap-20 justify-between items-center md:items-start transition-all duration-1000 ${
            isVisible.group
              ? "opacity-100 translate-y-0"
              : "opacity-0 translate-y-10"
          }`}
        >
        {/* Text */}
        <div className="w-full md:w-1/2 space-y-6">
          <div className="inline-block mb-3">
            <span className="text-primary-500 font-bold text-xs md:text-sm uppercase tracking-widest px-4 py-2 bg-primary-500/10 rounded-full">
              Our Services
            </span>
          </div>
          <h2 className="text-4xl md:text-5xl lg:text-6xl font-extrabold leading-tight text-gray-900">
            {servicesData.title}
          </h2>
          <div className="flex items-center gap-3">
            <div className="w-24 h-1.5 bg-primary-500 rounded-full"></div>
            <div className="w-3 h-3 bg-primary-500 rounded-full"></div>
          </div>
          <ul className="space-y-4">
            {servicesData.items.map((item) => (
              <li key={item.title} className="flex gap-3">
                <FiCheckCircle className="mt-1 h-5 w-5 shrink-0 text-primary-500" aria-hidden />
                <p className="text-base md:text-lg leading-relaxed text-gray-700">
                  <Link to={item.to} className="font-bold text-gray-900 hover:text-primary-500 hover:underline">
                    {item.title}
                  </Link>
                  : {item.text}
                </p>
              </li>
            ))}
          </ul>
        </div>

        {/* Image */}
        <div className="w-full md:w-[40%] shadow-sm shadow-gray-300 border-2 overflow-hidden border-primary-500 rounded-xl ">
          <img
            src={servicesData.img}
            className="h-full w-full object-cover"
            alt="Browsing cars on a phone"
          />
        </div>
        </div>
      </div>
    </div>
  );
};

export default OutStorySection;
