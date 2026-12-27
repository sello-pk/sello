import { Link, useSearchParams } from "react-router-dom";
import OfficialContact from "../../components/common/OfficialContact";
import {
  ArrowRight,
  CarFront,
  CircleHelp,
  CreditCard,
  Gavel,
  Mail,
  MessageCircle,
  Search,
  ShieldCheck,
  Tag,
  UserRound,
} from "lucide-react";
import helpHeroImage from "../../assets/images/listingHero.webp";
import SEO from "../../components/common/SEO";

const topics = [
  {
    title: "My help requests",
    description: "Ask SELLO for help, make a complaint and follow the answers.",
    icon: MessageCircle,
    to: "/my-requests",
    keywords: "support ticket complaint dispute problem contact",
  },
  {
    title: "Frequently asked questions",
    description: "Find answers about using SELLO, listings and transactions.",
    icon: CircleHelp,
    to: "/help/faqs",
    keywords: "faq features uploads photos billing payments refunds shipping delivery token deposit",
  },
  {
    title: "Buy a car",
    description: "Browse available cars and view listing details.",
    icon: CarFront,
    to: "/listings",
    keywords: "buying shopping purchase",
  },
  {
    title: "Sell a car",
    description: "Create a listing for your vehicle.",
    icon: Tag,
    to: "/create-post",
    keywords: "selling post upload manage",
  },
  {
    title: "Account and login",
    description: "Sign in to access your SELLO account.",
    icon: UserRound,
    to: "/login",
    keywords: "profile settings password sign in",
  },
  {
    title: "Auctions",
    description: "Explore auction guides and upcoming auctions.",
    icon: Gavel,
    to: "/auctions",
    keywords: "bid offers bidding",
  },
  {
    title: "Payments and refunds",
    description: "Read SELLO’s terms for payments and refunds.",
    icon: CreditCard,
    to: "/terms-conditions",
    keywords: "billing membership transaction policy",
  },
  {
    title: "Vehicle verification",
    description: "Find the official registration check for your region.",
    icon: ShieldCheck,
    to: "/vehicle-verification",
    keywords: "safety security ownership registration excise",
  },
  {
    title: "Privacy policy",
    description: "See how SELLO handles your information.",
    icon: ShieldCheck,
    to: "/privacy-policy",
    keywords: "data safety security terms",
  },
];

const HelpCenter = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get("q")?.trim() || "";
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const visibleTopics = topics.filter(({ title, description, keywords }) => {
    const searchableText = `${title} ${description} ${keywords}`.toLowerCase();
    return terms.every((term) => searchableText.includes(term));
  });
  const supportEmail = import.meta.env.VITE_SUPPORT_EMAIL || "support@sello.pk";

  const handleSearch = (event) => {
    event.preventDefault();
    const nextQuery = new FormData(event.currentTarget).get("q").trim();
    setSearchParams(nextQuery ? { q: nextQuery } : {});
  };

  return (
    <>
      <SEO
        title="Help Center | Support for Buying & Selling Cars – Sello.pk"
        description="Get support for listings, auctions, payments, and account issues through the Sello.pk Help Center."
        keywords="help center, car buying help, car selling support, payment assistance, account login help"
        canonical="https://sello.pk/help-center"
      />
      <div className="bg-slate-50">
        <section className="relative isolate min-h-[48vh] overflow-hidden bg-[#050B20] text-white">
          <img
            src={helpHeroImage}
            alt=""
            className="absolute inset-0 -z-20 h-full w-full object-cover object-center"
            decoding="async"
            fetchpriority="high"
          />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-[#050B20]/75 via-[#050B20]/50 to-[#050B20]/20" />
          <div className="mx-auto max-w-8xl px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
            <nav aria-label="Breadcrumb" className="mb-4 flex items-center gap-2 text-sm text-slate-300">
              <Link to="/" className="hover:text-white hover:underline">Home</Link>
              <span aria-hidden="true">/</span>
              <span aria-current="page" className="text-white">Help Center</span>
            </nav>
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Help Center</h1>
            <p className="mt-2 max-w-2xl text-slate-200">
              Find help with listings, your account, auctions and vehicle verification.
            </p>
            <form
              role="search"
              aria-label="Help Center"
              onSubmit={handleSearch}
              className="mt-5 flex max-w-xl flex-col gap-2 sm:flex-row"
            >
              <div className="relative min-w-0 flex-1">
                <label htmlFor="help-search" className="sr-only">Search help topics</label>
                <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" />
                <input
                  key={query}
                  id="help-search"
                  name="q"
                  type="search"
                  defaultValue={query}
                  placeholder="Search help topics"
                  className="min-h-11 w-full rounded-lg border border-white bg-white py-2.5 pl-10 pr-3 text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
                />
              </div>
              <button
                type="submit"
                className="min-h-11 rounded-lg bg-primary-500 px-5 py-2.5 font-semibold text-slate-950 hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                Search
              </button>
            </form>
          </div>
        </section>

        <div className="mx-auto max-w-8xl space-y-8 px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
          <section aria-labelledby="help-topics-title">
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="help-topics-title" className="text-2xl font-bold text-slate-900">
                {query ? "Search results" : "Browse help topics"}
              </h2>
              {query && (
                <button
                  type="button"
                  onClick={() => setSearchParams({})}
                  className="rounded text-sm font-semibold text-slate-700 underline underline-offset-4 focus-visible:outline focus-visible:outline-primary-500"
                >
                  Clear search
                </button>
              )}
            </div>
            {query && (
              <p role="status" className="mb-4 break-words text-sm text-slate-600">
                {visibleTopics.length} {visibleTopics.length === 1 ? "topic" : "topics"} for “{query}”
              </p>
            )}
            {visibleTopics.length > 0 ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {visibleTopics.map((topic) => (
                  <Link
                    key={topic.to}
                    to={topic.to}
                    className="group flex min-w-0 items-start gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-primary-500 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-50 text-slate-900">
                      <topic.icon aria-hidden="true" className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className="font-semibold text-slate-900">{topic.title}</h3>
                      <p className="mt-1 text-sm leading-relaxed text-slate-600">{topic.description}</p>
                    </div>
                    <ArrowRight aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-slate-500 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                ))}
              </div>
            ) : (
              <p className="rounded-2xl border border-slate-200 bg-white p-5 text-slate-600">
                Try another search or contact SELLO support below.
              </p>
            )}
          </section>

          <section aria-labelledby="help-contact-title" className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
            <h2 id="help-contact-title" className="text-2xl font-bold text-slate-900">Still need help?</h2>
            <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
              <Link
                to="/contact"
                className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary-500 px-4 text-sm font-semibold text-slate-950 hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500"
              >
                <MessageCircle aria-hidden="true" className="h-4 w-4" />
                Contact support
              </Link>
              <OfficialContact whatsapp={false} />
              <a href={`mailto:${supportEmail}`} className="inline-flex min-h-11 min-w-0 items-center gap-2 text-sm font-medium text-slate-700 hover:underline">
                <Mail aria-hidden="true" className="h-4 w-4 shrink-0" />
                <span className="break-all">{supportEmail}</span>
              </a>
            </div>
          </section>
        </div>
      </div>
    </>
  );
};

export default HelpCenter;
