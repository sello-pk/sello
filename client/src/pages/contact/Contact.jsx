import { corePageSeo } from "../../utils/corePageSeo.js";
import contactHeroImage from "../../assets/images/listingHero.webp";
import ContactForm from "../../components/sections/contact/ContactForm";
import ContactMap from "../../components/features/listings/ContactMap";
import SEO from "../../components/common/SEO";
import StructuredData from "../../components/common/StructuredData";
import PageHero from "../../components/common/PageHero";

const Contact = () => {
  return (
    <div className="bg-slate-50">
      <StructuredData.ContactPageSchema />
      <SEO {...corePageSeo.contact} />
      <PageHero
        backgroundImage={contactHeroImage}
        eyebrow="SELLO customer support"
        title="We’re Here to Help"
        description="For information on buying or selling a car please get in touch with us. We will get back to you right away."
        primaryAction={{ label: "Contact support", href: "#contact-form" }}
        secondaryAction={{ label: "Email SELLO", href: "mailto:info@sello.pk" }}
        trustItems={[
          { label: "Support for buyers and sellers" },
          { label: "Helpful assistance" },
          { label: "Pakistan marketplace" },
        ]}
      />
      <div id="contact-form" className="mx-auto max-w-8xl scroll-mt-24 px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
        <ContactForm />
      </div>
      <ContactMap />
    </div>
  );
};

export default Contact;
