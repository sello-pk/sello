import { images } from "../../../assets/assets";
import PageHero from "../../common/PageHero";

const BlogsHeroSection = () => (
  <PageHero
    backgroundImage={images.userHeroSectionImg}
    eyebrow="SELLO automotive insights"
    title="Insights, Reviews & Automotive Updates"
    description="Explore practical car buying guides, ownership tips, industry trends, and expert comparisons for drivers across Pakistan."
    primaryAction={{ label: "Browse blogs", to: "/blog/all" }}
    secondaryAction={{ label: "Contact SELLO", to: "/contact" }}
    trustItems={[
      { label: "Car buying guides" },
      { label: "Ownership tips" },
      { label: "Automotive updates" },
    ]}
  />
);

export default BlogsHeroSection;
