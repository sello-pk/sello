import { Link } from "react-router-dom";

const BUSINESS_TYPES = [
  "Car showrooms & dealers", "Bike dealers", "E-bike retailers",
  "Tractor & farm-equipment suppliers", "Truck dealers", "Bus dealers",
  "Van dealers", "Garages & workshops", "Vehicle inspection providers",
];
const STEPS = [
  ["Create a business account", "Sign up for a free SELLO account to get started."],
  ["Request business membership", "Apply for dealer / business access from your profile."],
  ["Submit required documents", "Provide your business details and verification documents."],
  ["Admin verification & approval", "Our team reviews and verifies your business. Payment alone does not grant the Verified Business badge."],
  ["Start selling", "Access your dealer dashboard, publish listings and receive buyer enquiries directly."],
];

export default function BecomeDealer() {
  return (
    <main className="min-h-screen bg-white">
      <section className="bg-[#0B1736] text-white">
        <div className="mx-auto max-w-5xl px-4 py-14 sm:py-20 text-center">
          <h1 className="text-3xl sm:text-4xl font-bold">Grow your vehicle business on SELLO</h1>
          <p className="mx-auto mt-4 max-w-2xl text-base sm:text-lg text-gray-200">List your inventory, reach buyers across Pakistan and receive enquiries directly on SELLO's buy-and-sell-direct marketplace.</p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link to="/sign-up?dealer=1" className="inline-flex min-h-11 items-center rounded-lg bg-primary-500 px-6 font-semibold text-slate-950 hover:opacity-90">Create a business account</Link>
            <Link to="/profile" className="inline-flex min-h-11 items-center rounded-lg border border-white/30 px-6 font-semibold text-white hover:bg-white/10">Already registered? Request dealer access</Link>
            <Link to="/business-membership" className="inline-flex min-h-11 items-center rounded-lg border border-white/30 px-6 font-semibold text-white hover:bg-white/10">View membership &amp; registration details</Link>
          </div>
        </div>
      </section>
      <section className="mx-auto max-w-5xl px-4 py-12">
        <h2 className="text-center text-2xl font-bold text-gray-900">Who can join</h2>
        <p className="mt-2 text-center text-gray-600">SELLO's Business Membership supports every kind of vehicle business:</p>
        <ul className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {BUSINESS_TYPES.map((t) => (
            <li key={t} className="flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-gray-800">
              <span className="font-bold text-primary-500">&#10003;</span>{t}
            </li>
          ))}
        </ul>
      </section>
      <section className="bg-gray-50">
        <div className="mx-auto max-w-5xl px-4 py-12">
          <h2 className="text-center text-2xl font-bold text-gray-900">How membership works</h2>
          <ol className="mt-6 space-y-4">
            {STEPS.map(([title, body], i) => (
              <li key={title} className="flex gap-4 rounded-xl border border-gray-200 bg-white p-4">
                <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-primary-500 font-bold text-slate-950">{i + 1}</span>
                <div><h3 className="font-semibold text-gray-900">{title}</h3><p className="mt-1 text-sm text-gray-600">{body}</p></div>
              </li>
            ))}
          </ol>
          <div className="mt-8 text-center">
            <Link to="/sign-up?dealer=1" className="inline-flex min-h-11 items-center rounded-lg bg-primary-500 px-8 font-semibold text-slate-950 hover:opacity-90">Get started</Link>
          </div>
        </div>
      </section>
    </main>
  );
}
