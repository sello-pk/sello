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
        <div className="mx-auto max-w-8xl px-4 pt-6 pb-0 sm:px-6 sm:pt-8 lg:px-8">
          <div className="rounded-3xl bg-gradient-to-r from-primary-500 to-amber-400 p-8 text-white shadow-xl sm:p-10 md:p-12">
            <h1 className="text-xl font-bold tracking-tight sm:text-2xl lg:text-3xl">
              We’re Here to Help
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/90 lg:text-base">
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
