import { corePageSeo } from "../../utils/corePageSeo.js";
import ContactForm from "../../components/sections/contact/ContactForm";
import ContactMap from "../../components/features/listings/ContactMap";
import SEO from "../../components/common/SEO";
import StructuredData from "../../components/common/StructuredData";

const Contact = () => {
  return (
    <div className="bg-slate-50">
      <StructuredData.ContactPageSchema />
      <SEO {...corePageSeo.contact} />
      <section className="bg-slate-50">
        <div className="mx-auto max-w-7xl px-4 pt-6 pb-0 sm:px-6 sm:pt-8 lg:px-8">
          <div className="flex min-h-[48vh] flex-col items-center justify-center rounded-3xl bg-gradient-to-r from-primary-500 to-amber-400 p-5 text-center text-white shadow-xl sm:p-7">
            <h1 className="mb-2 text-xl font-bold leading-tight tracking-tight sm:mb-3 sm:text-2xl lg:text-3xl">
              We’re Here to Help
            </h1>
            <p className="mb-5 max-w-3xl text-sm leading-relaxed text-white/90 sm:mb-8 lg:text-base">
              For information on buying or selling a car, get in touch with us.
              We’ll get back to you as soon as we can.
            </p>
          </div>
        </div>
      </section>
      <div className="mx-auto max-w-8xl px-4 pt-0 pb-8 sm:px-6 sm:pb-10 lg:px-8">
        <ContactForm />
      </div>
      <ContactMap />
    </div>
  );
};

export default Contact;
