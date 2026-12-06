import { useNavigate } from "react-router-dom";
import { images } from "../../../assets/assets";

const AboutHeroSection = () => {
  const navigate = useNavigate();
  return (
    <section className="relative bg-[#050B20] min-h-[48vh] overflow-hidden">
      <div className="mx-auto h-full w-full max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="h-full flex flex-col md:flex-row items-center">
          {/* Left Side */}
          <div className="w-full py-5 text-center md:w-[60%] md:py-0 md:pr-6 lg:pr-10">
            <div>
              <h1 className="mb-2 max-w-3xl text-balance text-xl font-bold leading-tight text-white sm:mb-3 sm:text-2xl lg:text-3xl">
                About Us
              </h1>
              <p className="mb-3 text-sm leading-relaxed text-gray-300 sm:text-sm lg:text-base">
                Sello has created a platform which makes it easy for Pakistan to
                buy and sell cars. We aim to present a very trusted and
                transparent online marketplace in which to find your perfect car
                or to sell the one you have.
              </p>
              <p className="mb-5 text-sm leading-relaxed text-gray-300 sm:mb-8 sm:text-sm lg:text-base">
                As for used cars in Pakistan that you’re looking to purchase or
                new vehicles you’re in the market for, at Sello we connect you
                with the seller through our verified listings and transparent
                info. We at Sello focus on fair prices, in depth car info, and
                user friendly tools which in turn helps our customers make sure
                footed decisions free from stress and sales pressure.
              </p>
            </div>
            <div className="my-5 flex flex-wrap items-center justify-center gap-3 sm:my-8">
              <button
                onClick={() => navigate("/create-post")}
                className="px-6 w-48 py-3 rounded-lg border-[1px] flex items-center justify-center gap-3 bg-primary text-white border-transparent hover:bg-white hover:text-black transition-all ease-in"
              >
                Sell Your Car
              </button>
              <button
                onClick={() => navigate("/listings")}
                className="px-6 w-48 py-3 rounded-lg border-[1px] flex items-center justify-center gap-3 border-black text-black hover:bg-primary hover:text-white transition-all ease-in bg-white"
              >
                Find Your Next Car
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
          width="960"
          height="720"
          decoding="async"
          fetchpriority="high"
          className="h-full rounded-bl-[155px] w-full object-cover"
        />
      </div>
    </section>
  );
};

export default AboutHeroSection;
