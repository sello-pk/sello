import { useNavigate } from "react-router-dom";
import { images } from "../../../assets/assets";

const AboutHeroSection = () => {
  const navigate = useNavigate();
  return (
    <section className="relative bg-[#050B20] min-h-[48vh] overflow-hidden md:flex md:items-center">
      <div className="mx-auto h-full w-full max-w-8xl px-3 sm:px-4 md:px-6 lg:px-8">
        <div className="h-full flex flex-col md:flex-row items-center">
          {/* Left Side */}
          <div className="w-full py-8 text-left md:w-[60%] md:py-10 md:pr-6 lg:pr-10">
            <div>
              <h1 className="mb-2 max-w-3xl text-balance text-xl font-bold leading-tight text-white sm:mb-3 sm:text-2xl lg:text-3xl">
                About SELLO
              </h1>
              <p className="mb-5 text-sm leading-relaxed text-gray-300 sm:mb-8 sm:text-sm lg:text-base">
                SELLO is an online car marketplace made for Pakistan. Private
                sellers and dealers list their vehicles, and buyers search by
                make, model, price and city, then contact the seller directly.
              </p>
            </div>
            <div className="my-5 flex flex-wrap items-center justify-start gap-3 sm:my-8">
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
          alt="Car parked beside trees"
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
