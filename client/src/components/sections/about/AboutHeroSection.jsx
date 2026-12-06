import { images } from "../../../assets/assets";
import PageHero from "../../common/PageHero";

const AboutHeroSection = () => (
  <PageHero
    backgroundImage={images.userHeroSectionImg}
    eyebrow="About SELLO"
    title="A more trusted way to buy and sell vehicles in Pakistan"
    description="SELLO connects buyers and sellers through vehicle listings, transparent information, and practical tools that help people make informed decisions with confidence."
    primaryAction={{ label: "Sell your car", to: "/create-post" }}
    secondaryAction={{ label: "Find your next car", to: "/listings" }}
    trustItems={[
      { label: "Transparent vehicle information" },
      { label: "Tools for buyers and sellers" },
      { label: "Serving Pakistan" },
    ]}
  />
);

export default AboutHeroSection;
