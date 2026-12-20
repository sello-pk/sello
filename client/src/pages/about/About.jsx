import { corePageSeo } from "../../utils/corePageSeo.js";
import React from "react";
import AboutHeroSection from "../../components/sections/about/AboutHeroSection";
import OutStorySection from "../../components/sections/about/OutStorySection";
import JoinUsSection from "../../components/sections/about/JoinUsSection";
import OurTeam from "../../components/sections/about/OurTeam";
import ReviewsAnalysis from "../../components/sections/about/ReviewsAnalysis";
import CustomerReviews from "../../components/sections/about/CustomerReviews";
import SEO from "../../components/common/SEO";
import OfficialContact from "../../components/common/OfficialContact";
import StructuredData from "../../components/common/StructuredData";
import { AdSenseSlot } from "../../components/ads";

const About = () => {
  return (
    <div>
      <StructuredData.AboutPageSchema />
      <SEO {...corePageSeo.about} />
      <AboutHeroSection />
      <OutStorySection />
      <div className="px-4 sm:px-6 lg:px-8">
        <AdSenseSlot slot="about" />
      </div>
      <JoinUsSection />
      <OfficialContact className="mx-auto max-w-7xl px-4 py-6" />
      <OurTeam />
      <ReviewsAnalysis />
      <CustomerReviews />
    </div>
  );
};

export default About;
