import { corePageSeo } from "../../utils/corePageSeo.js";
import { Link } from "react-router-dom";
import contactHeroImage from "../../assets/images/PakistanCarListingsBanner.webp";
import ContactForm from "../../components/sections/contact/ContactForm";
import ContactMap from "../../components/features/listings/ContactMap";
import SEO from "../../components/common/SEO";
import StructuredData from "../../components/common/StructuredData";

const Contact = () => {
  return (
    <div className="bg-slate-50">
      <StructuredData.ContactPageSchema />
      <SEO {...corePageSeo.contact} />
      <section className="relative isolate min-h-[48vh] overflow-hidden bg-[#050B20] text-white">
        <img
          src={contactHeroImage}
          alt=""
          className="absolute inset-0 -z-20 h-full w-full object-cover object-center"
          decoding="async"
          fetchPriority="high"
        />
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-[#050B20]/75 via-[#050B20]/50 to-[#050B20]/20" />
        <div className="mx-auto max-w-8xl px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
          <nav aria-label="Breadcrumb" className="mb-4 flex flex-wrap items-center gap-2 text-sm text-slate-300">
            <Link to="/" className="hover:text-white hover:underline">Home</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page" className="text-white">Contact</span>
          </nav>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            We’re Here to Help
          </h1>
          <p className="mt-2 max-w-2xl text-slate-200">
            For information on buying or selling a car please get in touch with
            us. We will get back to you right away.
          </p>
        </div>
      </section>
      <div className="mx-auto max-w-8xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
        <ContactForm />
      </div>
      <ContactMap />
    </div>
  );
};

export default Contact;
