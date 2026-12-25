import { Link } from "react-router-dom";
import SEO from "../../components/common/SEO";
import OfficialContact from "../../components/common/OfficialContact";
import { getRouteSeo } from "../../utils/routeSeo";

function PolicyPage({ title, path, children }) {
  const meta = getRouteSeo(path);
  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10 sm:py-14">
      <SEO {...meta} />
      <article className="mx-auto max-w-3xl space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-9">
        <header className="space-y-2 border-b border-slate-200 pb-5">
          <h1 className="text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">{title}</h1>
          <p className="text-slate-600">{meta.description}</p>
        </header>
        {children}
        <OfficialContact />
        <p className="border-t border-slate-200 pt-5 text-sm text-slate-600">
          For questions about a booking or payment, <Link className="font-semibold underline" to="/contact">contact Sello support</Link> and include your order or booking reference.
        </p>
      </article>
    </div>
  );
}

function PolicySection({ title, children }) {
  return <section className="space-y-2 leading-relaxed text-slate-700">
    <h2 className="text-lg font-semibold text-slate-950">{title}</h2>
    {children}
  </section>;
}

export function RefundPolicy() {
  return (
    <PolicyPage title="Returns & Refunds" path="/refund-policy">
      <PolicySection title="Inspection bookings">
        <p>Use My Inspections to cancel or reschedule an eligible booking. The cancellation and rescheduling deadline depends on the provider and appointment. Whenever a confirmed paid booking is cancelled by you, the provider or Sello, or the provider does not deliver the inspection, you can choose a full refund or a new booking. Both return 100% of what you paid. Sello covers any payment gateway charges, and there is no cancellation fee. A new booking is paid separately.</p>
        <p>When a verified payment arrives after an appointment hold expires, use My Inspections to select another available slot or request a refund. For an open checkout, you can resume payment or let the hold expire.</p>
      </PolicySection>
      <PolicySection title="Membership and paid features">
        <p>Contact Sello support about duplicate charges or a technical issue that prevented delivery. The <Link className="underline" to="/privacy-policy#paid-feature-refunds">existing paid-feature refund and dispute terms</Link> apply where relevant. A refund or dispute on an active membership can suspend access while Sello reviews the payment.</p>
      </PolicySection>
      <PolicySection title="Vehicle returns">
        <p>Vehicle transactions between buyers and sellers are governed by their agreement and applicable rights. See the <Link className="underline" to="/terms-conditions">Terms &amp; Conditions</Link> for Sello’s role in marketplace transactions.</p>
      </PolicySection>
    </PolicyPage>
  );
}

export function ServicePolicy() {
  return (
    <PolicyPage title="Service Delivery Policy" path="/service-policy">
      <PolicySection title="Vehicle inspections">
        <p>Choose a provider, visit type, and available time through <Link className="underline" to="/car-inspection">Car Inspection</Link>. Office visits take place at the listed address. Mobile inspections depend on the provider’s service area.</p>
        <p>Paid appointments require verified payment and partner bookings require provider acceptance. Check My Inspections for the current status. Once the inspection is completed and the report submitted, you can view and download it there.</p>
      </PolicySection>
      <PolicySection title="Dealer membership">
        <p>Membership is delivered digitally. New paid dealer memberships require successful payment, approved business verification, and Admin activation. The Dealer Dashboard shows the current status and term. Check the plan details and price before purchasing or renewing.</p>
      </PolicySection>
      <PolicySection title="Marketplace vehicle delivery">
        <p>For vehicle sales arranged through marketplace listings, confirm pickup or delivery arrangements with the seller. Inspection reports and memberships are provided digitally.</p>
      </PolicySection>
      <p>See <Link className="underline" to="/refund-policy">Returns &amp; Refunds</Link> for cancellation and payment review information.</p>
    </PolicyPage>
  );
}
