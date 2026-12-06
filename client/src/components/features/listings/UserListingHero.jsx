import React from "react";
import { useNavigate } from "react-router-dom";
import { images } from "../../../assets/assets";

const UserListingHero = () => {
  const navigate = useNavigate();

  return (
    <section className="relative bg-[#050B20] min-h-[48vh] overflow-hidden min-w-0">
      <div className="mx-auto h-full w-full min-w-0 max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="h-full flex flex-col md:flex-row items-center min-w-0">
          {/* Left Side */}
          <div className="w-full min-w-0 py-5 text-center md:w-[60%] md:py-0 md:pr-6 lg:pr-10">
            <div>
              <h1 className="mb-2 max-w-3xl text-balance text-xl font-bold leading-tight text-white sm:mb-3 sm:text-2xl lg:text-3xl">
                My Listings
              </h1>
              <p className="mb-3 text-sm leading-relaxed text-gray-300 sm:text-sm lg:text-base">
                Manage all your vehicle listings in one place. Track views, edit
                details, and monitor the performance of your posted cars.
              </p>
              <p className="mb-5 text-sm leading-relaxed text-gray-300 sm:mb-8 sm:text-sm lg:text-base">
                Whether you're selling multiple vehicles or just one, our
                dashboard gives you complete control over your listings with
                real-time updates and insights.
              </p>
            </div>
            <div className="my-5 flex flex-col flex-wrap items-center justify-center gap-3 sm:my-8 sm:flex-row sm:gap-3">
              <button
                onClick={() => navigate("/create-post")}
                className="px-6 w-full sm:w-48 py-3 rounded-lg border-[1px] flex items-center justify-center gap-3 bg-primary text-white border-transparent hover:bg-white hover:text-black transition-all ease-in"
              >
                Add New Listing
              </button>
              <button
                onClick={() => navigate("/listings")}
                className="px-6 w-full sm:w-48 py-3 rounded-lg border-[1px] flex items-center justify-center gap-3 border-black text-black hover:bg-primary hover:text-white transition-all ease-in bg-white"
              >
                Browse Cars
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Right Side - hard pinned to right edge */}
      <div className="w-full h-64 md:absolute md:top-0 md:right-0 md:h-full md:w-[40%]">
        <img
          src={images.userHeroSectionImg}
          alt="userHero section image"
          className="h-full rounded-bl-[155px] w-full object-cover"
        />
      </div>
    </section>
  );
};

export default UserListingHero;
