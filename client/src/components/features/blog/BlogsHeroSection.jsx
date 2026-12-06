import React from "react";
import { images } from "../../../assets/assets";
import { LuArrowUpRight } from "react-icons/lu";
import { useNavigate } from "react-router-dom";

const BlogsHeroSection = () => {
  const navigate = useNavigate();

  return (
    <section className="relative bg-[#050B20] min-h-[48vh] overflow-hidden">
      <div className="mx-auto h-full w-full max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="h-full flex flex-col md:flex-row items-center">
          {/* Left Side */}
          <div className="w-full py-5 text-center md:w-[60%] md:py-0 md:pr-6 lg:pr-10">
            <div>
              <h1 className="mb-2 max-w-3xl text-balance text-xl font-bold leading-tight text-white sm:mb-3 sm:text-2xl lg:text-3xl">
                Insights, Reviews & Automotive Updates
              </h1>
              <p className="mb-3 text-sm leading-relaxed text-gray-300 sm:text-sm lg:text-base">
                Explore practical car buying guides, ownership tips, industry
                trends, and expert comparisons crafted for drivers across
                Pakistan.
              </p>
              <p className="mb-5 text-sm leading-relaxed text-gray-300 sm:mb-8 sm:text-sm lg:text-base">
                From understanding total ownership costs to choosing the right
                model for your needs, our blog helps you make informed decisions
                with confidence.
              </p>
            </div>
            <div className="my-5 flex flex-wrap items-center justify-center gap-3 sm:my-8">
              <button
                onClick={() => navigate("/blog/all")}
                className="px-6 w-48 py-3 rounded-lg border-[1px] flex items-center justify-center gap-3 bg-primary text-white border-transparent hover:bg-white hover:text-black transition-colors ease-in"
              >
                Browse Blogs
                <LuArrowUpRight size={20} />
              </button>
              <button
                onClick={() => navigate("/contact")}
                className="px-6 w-48 py-3 rounded-lg border-[1px] flex items-center justify-center gap-3 border-black text-black hover:bg-primary hover:text-white transition-colors ease-in bg-white"
              >
                Contact
                <LuArrowUpRight size={20} />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Right Side - hard pinned to right edge */}
      <div className="w-full h-64 md:absolute md:top-0 md:right-0 md:h-full md:w-[40%] bg-[#050B20] shrink-0">
        <img
          src={images.userHeroSectionImg}
          alt="Blog hero section image"
          width="960"
          height="720"
          fetchpriority="high"
          decoding="async"
          className="h-full rounded-bl-[155px] w-full object-cover"
        />
      </div>
    </section>
  );
};

export default BlogsHeroSection;
