import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Info,
  Lock,
  Search,
  Shield,
} from "lucide-react";
import SEO from "../../common/SEO";
import GuideCards from "../../common/GuideCards";
import NewsLatter from "../../utils/NewsLatter";
import { AdSenseSlot } from "../../ads";
import { VehicleVerificationProvinceSchema } from "../../common/StructuredData";
import listingHero from "../../../assets/images/verification/vehicleVerificationHeroSection.jpeg";
import enterDetailsIcon from "../../../assets/images/verification/enter_details.png";
import recordIcon from "../../../assets/images/verification/record.png";
import reportIcon from "../../../assets/images/verification/report.png";
import confidenceIcon from "../../../assets/images/verification/confidence.png";
import {
  getGuideBySlug,
  PROVINCE_META,
  PORTAL_LABELS,
  formatVerifiedDate,
  VEHICLE_VERIFICATION_GUIDES,
} from "./vehicleVerificationContent";
import { FaqAccordionItem } from "../../common/FaqAccordion";

const stepVisuals = [
  { icon: enterDetailsIcon, circle: "bg-emerald-50" },
  { icon: recordIcon, circle: "bg-sky-50" },
  { icon: reportIcon, circle: "bg-violet-50" },
  { icon: confidenceIcon, circle: "bg-amber-50" },
];

const provinceDisplayName = (slug, fallback) => {
  if (fallback) return fallback;
  if (slug === "kpk") return "Khyber Pakhtunkhwa";
  if (slug === "gilgit-baltistan") return "Gilgit-Baltistan";
  if (slug === "azad-kashmir") return "Azad Kashmir";
  return slug.charAt(0).toUpperCase() + slug.slice(1);
};

const RegistrationTopics = ({ topics }) => {
  if (!topics?.length) return null;

  return (
    <section className="border-t border-slate-100 bg-white py-12 sm:py-16">
      <div className="mx-auto max-w-5xl space-y-5 px-4 sm:px-6 lg:px-8">
        {topics.map((topic) => (
          <div key={topic.title} className="space-y-4 rounded-3xl border border-slate-200 bg-slate-50 p-6 text-slate-600 sm:p-8">
            <h2 className="text-2xl font-bold text-slate-900 sm:text-3xl">
              {topic.title}
            </h2>
            {topic.paragraphs.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
            {topic.links?.length > 0 && (
              <div className="flex flex-wrap gap-3">
                {topic.links.map(({ url, label }) => (
                  <a
                    key={url}
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-lg bg-primary-500 px-4 py-2.5 font-semibold text-slate-950 hover:opacity-90"
                  >
                    {label}
                    <ExternalLink className="h-4 w-4 shrink-0" />
                  </a>
                ))}
              </div>
            )}
            {topic.closingNote && <p>{topic.closingNote}</p>}
          </div>
        ))}
      </div>
    </section>
  );
};

const VehicleVerificationProvincePage = () => {
  const { provinceSlug } = useParams();
  const slug = String(provinceSlug || "").toLowerCase();
  const guide = getGuideBySlug(slug);
  const [openFaq, setOpenFaq] = useState(null);

  if (!guide) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-20 text-center">
        <SEO
          title="Vehicle Verification Guide Not Found | Sello.pk"
          description="The requested vehicle verification province guide was not found."
          canonical="https://sello.pk/vehicle-verification"
          robots="noindex, follow"
        />
        <h1 className="text-2xl font-bold mb-3">Guide not found</h1>
        <p className="text-slate-600 mb-6">
          Choose a province from the vehicle verification hub.
        </p>
        <Link
          to="/vehicle-verification"
          className="inline-flex items-center justify-center gap-2 bg-primary-500 text-white px-6 py-3 rounded-lg font-semibold"
        >
          Back to Vehicle Verification <ArrowRight className="w-4 h-4" />
        </Link>
      </div>
    );
  }

  const name = provinceDisplayName(slug, guide.name);
  const heroImage = guide.heroImage || listingHero;
  const heroTitle = guide.heroTitle || `${name} Vehicle Verification`;
  const heroDescription =
    guide.heroDescription ||
    `${guide.shortDescription}. Read the steps below, then continue on the official government portal — Sello never asks for your CNIC or registration number here.`;
  const canonical = `https://sello.pk/vehicle-verification/${slug}`;
  const otherGuides = VEHICLE_VERIFICATION_GUIDES.filter((g) => g.slug !== slug);
  const checkHalf = Math.ceil((guide.whatYouCanCheck?.length || 0) / 2);
  const copy = guide.pageCopy || {};
  const registrationTopics = copy.registrationTopics ||
    (copy.registrationServices ? [copy.registrationServices] : []);
  const overviewCards = [
    copy.portalOverview,
    { title: guide.overviewTitle, content: guide.overviewContent, image: guide.overviewImage },
  ].filter((section) => section?.image && section.content);

  return (
    <div className="w-full min-w-0 max-w-full overflow-x-hidden bg-white pb-24 lg:pb-0">
      <SEO
        title={guide.seoTitle}
        description={guide.seoDescription}
        canonical={canonical}
        keywords={`${name} vehicle verification, Excise vehicle check, MTMIS, car registration verification Pakistan`}
      />
      <VehicleVerificationProvinceSchema guide={guide} />

      <section className="relative flex min-h-[48vh] w-full items-center overflow-hidden bg-gray-200">
        <img
          src={heroImage}
          alt={heroTitle}
          className="absolute inset-0 h-full w-full object-cover object-right"
          fetchpriority="high"
          decoding="async"
          width="1600"
          height="400"
        />
        <div className="absolute inset-0 bg-black/60" />
        <div className="relative z-10 mx-auto w-full max-w-8xl px-3 py-5 sm:px-4 sm:py-7 md:px-6 lg:px-8">
          <div className="text-left w-full min-w-0 max-w-3xl lg:max-w-5xl">
            <nav
              className="mb-3 flex flex-wrap items-center gap-2 text-xs sm:text-sm text-white/75"
              aria-label="Breadcrumb"
            >
              <Link to="/" className="hover:text-white transition-colors">
                Home
              </Link>
              <span aria-hidden="true">/</span>
              <Link
                to="/vehicle-verification"
                className="hover:text-white transition-colors"
              >
                Vehicle Verification
              </Link>
              <span aria-hidden="true">/</span>
              <span className="text-white font-medium">{name}</span>
            </nav>

            <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold text-white mb-2 sm:mb-3 leading-tight text-balance">
              {heroTitle}
            </h1>
            <div className="mb-4 max-w-xl space-y-2 text-pretty text-sm leading-snug text-gray-100 sm:text-base sm:leading-snug lg:max-w-3xl">
              {heroDescription.split(/\r?\n\s*\r?\n/).map((paragraph) => (
                <p key={paragraph} className="whitespace-pre-line">{paragraph}</p>
              ))}
            </div>

            <div className="flex flex-col min-[420px]:flex-row flex-wrap justify-start items-stretch min-[420px]:items-center gap-2.5 sm:gap-3 mb-3 sm:mb-4 max-w-xl lg:max-w-2xl">
              <a
                href={guide.officialPortalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 bg-primary-500 text-white px-6 py-2 rounded-lg font-semibold hover:opacity-90 hover:-translate-y-0.5 transition-all shadow-lg shadow-primary-500/25"
              >
                <Search className="w-4 h-4 shrink-0" />
                {copy.heroPortalLabel || (copy.regionTitle ? "Official portal" : "Visit official portal")}
                <ExternalLink className="w-4 h-4 shrink-0" />
              </a>
              <a
                href="#official-actions"
                className="inline-flex items-center justify-center gap-2 bg-white text-slate-900 px-6 py-2 rounded-lg font-semibold hover:bg-gray-100 hover:-translate-y-0.5 transition-all"
              >
                {copy.heroActionsLabel || "View actions"}
              </a>
            </div>

            <ul className="flex flex-wrap justify-start gap-1.5 sm:gap-3 text-[10px] sm:text-sm text-gray-100 max-w-xl lg:max-w-2xl">
              <li className="inline-flex items-center gap-1 sm:gap-2 whitespace-nowrap rounded-full bg-white/10 px-2 sm:px-3.5 py-1 sm:py-1.5 backdrop-blur-sm">
                <Shield className="w-3 h-3 sm:w-4 sm:h-4 text-primary-500 shrink-0" />
                {copy.trustLabels?.[0] || "Secure"}
              </li>
              <li className="inline-flex items-center gap-1 sm:gap-2 whitespace-nowrap rounded-full bg-white/10 px-2 sm:px-3.5 py-1 sm:py-1.5 backdrop-blur-sm">
                <Building2 className="w-3 h-3 sm:w-4 sm:h-4 text-green-400 shrink-0" />
                {copy.trustLabels?.[1] || "Official Government Portals"}
              </li>
              <li className="inline-flex items-center gap-1 sm:gap-2 whitespace-nowrap rounded-full bg-white/10 px-2 sm:px-3.5 py-1 sm:py-1.5 backdrop-blur-sm">
                <Lock className="w-3 h-3 sm:w-4 sm:h-4 text-blue-300 shrink-0" />
                {copy.trustLabels?.[2] || "No CNIC collected"}
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* Province switcher */}
      <section className="border-b border-slate-100 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          {copy.regionTitle && (
            <h2 className="mb-3 text-sm font-semibold text-slate-900">
              {copy.regionTitle}
            </h2>
          )}
          <div className="flex gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {VEHICLE_VERIFICATION_GUIDES.map((item) => {
              const active = item.slug === slug;
              return (
                <Link
                  key={item.slug}
                  to={`/vehicle-verification/${item.slug}`}
                  className={`shrink-0 inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-sm font-medium transition-colors ${
                    active
                      ? "bg-primary-500 text-white shadow-sm"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  {PROVINCE_META[item.slug]?.icon ? (
                    <img
                      src={PROVINCE_META[item.slug].icon}
                      alt=""
                      className="h-5 w-5 object-contain"
                    />
                  ) : null}
                  {item.name}
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      <section
        id="official-actions"
        className="scroll-mt-24 py-12 sm:py-16 bg-slate-50"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-10">
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 mb-3">
              {copy.actionsTitle || "Official Actions"}
            </h2>
            <p className="text-base text-slate-600 max-w-2xl mx-auto">
              {copy.actionsDescription ||
                `These buttons leave Sello and open ${name} government services. Vehicle checks happen only on official portals.`}
            </p>
          </div>
          <div className={`grid grid-cols-1 gap-4 mx-auto ${
            guide.actionLinks.length > 2 ? "max-w-5xl md:grid-cols-3" : "max-w-3xl sm:grid-cols-2"
          }`}>
            {(guide.actionLinks || []).map((link, i) => (
              <a
                key={`${link.key}-${link.url}`}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className="group flex flex-col rounded-2xl border border-slate-200 bg-white p-5 hover:border-primary-400 hover:shadow-lg hover:-translate-y-0.5 transition-all"
              >
                <div
                  className={`w-14 h-14 rounded-full flex items-center justify-center mb-4 ${stepVisuals[i % stepVisuals.length].circle}`}
                >
                  <img
                    src={stepVisuals[i % stepVisuals.length].icon}
                    alt=""
                    className="w-8 h-8 object-contain"
                  />
                </div>
                <p className="text-base font-bold text-slate-900 mb-1">
                  {copy.actionLabels?.[link.key] || link.label}
                </p>
                {copy.actionSubtitles?.[link.key] && (
                  <p className="mb-1 text-sm font-semibold text-slate-700">
                    {copy.actionSubtitles[link.key]}
                  </p>
                )}
                <p className="text-sm text-slate-500 mb-4 flex-1 leading-relaxed">
                  {link.note || "Opens official government site"}
                </p>
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary-500 group-hover:gap-2 transition-all">
                  Continue <ExternalLink className="w-4 h-4" />
                </span>
              </a>
            ))}
          </div>
        </div>
      </section>

      <section className="py-12 sm:py-16 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          {copy.expandOverview && overviewCards.length ? (
            <>
              <GuideCards
                key={slug}
                initialPostId={copy.openPortalOverview ? "verification-overview-0" : null}
                scrollToInitialPost={false}
                posts={overviewCards.map((section, index) => {
                  const [excerpt, ...details] = section.content.split("\n\n");
                  return {
                    id: `verification-overview-${index}`,
                    author: guide.authorityName,
                    date: `Last verified: ${formatVerifiedDate(guide.lastVerifiedAt)}`,
                    title: section.title,
                    excerpt,
                    fullContent: details.join("\n\n"),
                    image: section.image,
                    category: "Vehicle Verification",
                  };
                })}
              />
              <a
                href="#how-to-verify"
                className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-primary-500 hover:underline"
              >
                {copy.processLinkLabel || "View step-by-step process"} <ArrowRight className="w-4 h-4" />
              </a>
            </>
          ) : guide.overviewImage ? (
            <div className="grid lg:grid-cols-2 gap-8 lg:gap-12 items-center">
              <div>
                <p className="text-xs sm:text-sm text-primary-500 font-semibold mb-2 tracking-wide uppercase">
                  {guide.authorityName}
                </p>
                <h2 className="text-2xl sm:text-3xl lg:text-4xl font-bold text-slate-900 mb-5 leading-tight text-balance">
                  {guide.overviewTitle || `About ${name} verification`}
                </h2>
                <p className="text-slate-600 leading-relaxed text-base sm:text-lg mb-6 text-pretty whitespace-pre-line">
                  {guide.overviewContent || guide.introduction}
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <p className="inline-flex items-center gap-2 rounded-full bg-slate-50 border border-slate-100 px-3.5 py-1.5 text-xs sm:text-sm text-slate-600 font-medium">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    Last verified: {formatVerifiedDate(guide.lastVerifiedAt)}
                  </p>
                  <a
                    href="#how-to-verify"
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary-600 hover:text-primary-700 hover:gap-2 transition-all"
                  >
                    View step-by-step process <ArrowRight className="w-4 h-4" />
                  </a>
                </div>
              </div>

              <div className="relative rounded-3xl overflow-hidden shadow-lg border border-slate-100 bg-slate-100 aspect-[4/3] sm:aspect-[16/10] lg:aspect-[4/3]">
                <img
                  src={guide.overviewImage}
                  alt={guide.overviewTitle || "Vehicle Registration Check"}
                  className="w-full h-full object-cover object-center"
                  loading="lazy"
                  decoding="async"
                  width="800"
                  height="600"
                />
              </div>
            </div>
          ) : (
            <div className="max-w-3xl mx-auto text-center">
              <p className="text-sm text-primary-500 font-semibold mb-2 tracking-wide uppercase">
                {guide.authorityName}
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 mb-4">
                About {name} verification
              </h2>
              <p className="text-slate-600 leading-relaxed text-pretty text-base sm:text-lg">
                {guide.introduction}
              </p>
              <p className="mt-5 inline-flex items-center gap-2 rounded-full bg-slate-50 px-3 py-1.5 text-xs text-slate-500">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                Last verified: {formatVerifiedDate(guide.lastVerifiedAt)}
              </p>
            </div>
          )}
        </div>
      </section>

      <section
        id="how-to-verify"
        className="scroll-mt-24 py-12 sm:py-16 bg-slate-50"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-10 sm:mb-12">
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 mb-3">
              {copy.stepsTitle || `How ${name} Verification Works`}
            </h2>
            {copy.stepsIntro && (
              <p className="mx-auto mb-3 max-w-2xl text-slate-600">{copy.stepsIntro}</p>
            )}
            <p className="text-slate-600 max-w-2xl mx-auto">
              {copy.stepsDescription ||
                "Follow these steps, then open the official portal to complete the check."}
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
            {(guide.howToVerify || []).map((step, i) => (
              <div
                key={step}
                className="relative rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 text-center shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all"
              >
                <div
                  className={`w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4 ${stepVisuals[i % stepVisuals.length].circle}`}
                >
                  <img
                    src={stepVisuals[i % stepVisuals.length].icon}
                    alt=""
                    className="w-9 h-9 object-contain"
                  />
                </div>
                <p className="text-xs font-bold uppercase tracking-wider text-primary-500 mb-2">
                  Step {i + 1}
                </p>
                {copy.stepTitles?.[i] && (
                  <h3 className="mb-2 text-base font-semibold text-slate-900">{copy.stepTitles[i]}</h3>
                )}
                <p className="text-sm text-slate-600 leading-relaxed break-words">{step}</p>
              </div>
            ))}
          </div>

          {copy.stepsNote && (
            <p className="mx-auto mt-6 max-w-2xl text-center text-sm leading-relaxed text-slate-600">
              {copy.stepsNote}
            </p>
          )}
          <div className="mt-10 flex justify-center">
            <a
              href={guide.cnicPortalUrl || guide.officialPortalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 bg-primary-500 text-white px-8 py-3.5 rounded-lg font-semibold hover:opacity-90 hover:-translate-y-0.5 transition-all shadow-lg shadow-primary-500/25"
            >
              {guide.cnicPortalUrl
                ? "Open Official CNIC Verification"
                : `Open ${PORTAL_LABELS[slug] || "official portal"}`}
              <ExternalLink className="w-4 h-4" />
            </a>
          </div>
        </div>
      </section>

      <div className="bg-white py-6">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <AdSenseSlot
            slot="vehicleVerificationTop"
            format="auto"
            fullWidthResponsive
            minHeight={100}
          />
        </div>
      </div>

      <section className="py-12 sm:py-16 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="rounded-3xl border border-slate-200 bg-gradient-to-br from-white to-slate-50 p-6 sm:p-8 lg:p-10 shadow-sm">
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 mb-8">
              {copy.recordsTitle || "Information You Can Verify"}
            </h2>
            {copy.recordsIntro && (
              <p className="mb-5 whitespace-pre-line text-sm text-slate-600">{copy.recordsIntro}</p>
            )}
            <div className="grid lg:grid-cols-[1fr_1fr_minmax(220px,280px)] gap-8 items-start">
              <div className="space-y-3">
                {(guide.whatYouCanCheck || [])
                  .slice(0, checkHalf)
                  .map((item) => (
                    <div key={item} className="flex items-start gap-3">
                      <CheckCircle2 className="w-5 h-5 text-primary-500 shrink-0 mt-0.5" />
                      <span className="text-sm text-slate-600 leading-relaxed">
                        {item}
                      </span>
                    </div>
                  ))}
              </div>
              <div className="space-y-3">
                {(guide.whatYouCanCheck || []).slice(checkHalf).map((item) => (
                  <div key={item} className="flex items-start gap-3">
                    <CheckCircle2 className="w-5 h-5 text-primary-500 shrink-0 mt-0.5" />
                    <span className="text-sm text-slate-600 leading-relaxed">
                      {item}
                    </span>
                  </div>
                ))}
              </div>
              <div className="rounded-2xl bg-primary-500 px-6 py-8 text-center text-white shadow-lg shadow-primary-500/20">
                <div className="w-14 h-14 mx-auto mb-4 rounded-full bg-white/15 flex items-center justify-center">
                  <Shield className="w-7 h-7 text-white" />
                </div>
                <h3 className="text-lg font-bold mb-2">
                  {copy.officialOnly || "Official only"}
                </h3>
                <p className="text-sm text-white/90 leading-relaxed">
                  {copy.officialOnlyNote ||
                    `Enter vehicle details only on ${PORTAL_LABELS[slug] || "the government portal"} — never on unofficial forms.`}
                </p>
              </div>
            </div>
            {copy.recordsNote && (
              <p className="mt-5 text-sm leading-relaxed text-slate-600">
                {copy.recordsNote}
              </p>
            )}
          </div>
        </div>
      </section>

      <RegistrationTopics topics={registrationTopics} />

      <section className="py-12 sm:py-16 bg-slate-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 text-center mb-10">
            {copy.tipsTitle || "Before You Buy or Sell"}
          </h2>
          {copy.tipsIntro && (
            <p className="mx-auto mb-5 max-w-5xl text-sm leading-relaxed text-slate-600">
              {copy.tipsIntro}
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-5xl mx-auto">
            {(guide.tips || []).map((tip, i) => (
              <div
                key={tip}
                className="flex items-start gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-50 text-sm font-bold text-primary-600">
                  {i + 1}
                </span>
                <div className="pt-1">
                  {copy.tipTitles?.[i] && (
                    <h3 className="mb-1 text-sm font-semibold text-slate-900">{copy.tipTitles[i]}</h3>
                  )}
                  <p className="text-sm text-slate-600 leading-relaxed">{tip}</p>
                </div>
              </div>
            ))}
          </div>
          {copy.tipsNote && (
            <p className="mx-auto mt-5 max-w-5xl text-sm leading-relaxed text-slate-600">
              {copy.tipsNote}
            </p>
          )}
        </div>
      </section>

      <RegistrationTopics topics={copy.registrationTopicsAfterTips} />

      {guide.faqs?.length ? (
        <section className="py-12 sm:py-16 bg-white">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
            {copy.faqIntro && (
              <p className="mb-2 text-sm font-semibold text-slate-600">{copy.faqIntro}</p>
            )}
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 mb-8">
              {guide.faqTitle || "Frequently Asked Questions"}
            </h2>
            <div className="space-y-3">
              {guide.faqs.map((faq, i) => (
                <FaqAccordionItem
                  key={faq.question}
                  title={faq.question}
                  open={openFaq === i}
                  onToggle={() => setOpenFaq(openFaq === i ? null : i)}
                >
                  <p>{faq.answer}</p>
                </FaqAccordionItem>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      <section className="py-12 sm:py-16 bg-slate-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-10">
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 mb-3">
              {copy.relatedTitle || "Other Regions"}
            </h2>
            <p className="text-base text-slate-600 max-w-2xl mx-auto">
              {copy.relatedDescription ||
                "Need a different province? Open another Sello guide, then continue to that region's official portal."}
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {otherGuides.map((item) => {
              const itemMeta = PROVINCE_META[item.slug] || {};
              const relatedCopy = copy.related?.[item.slug];
              const opensAuthority = relatedCopy?.opensAuthority;
              return (
                <Link
                  key={item.slug}
                  to={opensAuthority ? item.officialPortalUrl : `/vehicle-verification/${item.slug}`}
                  target={opensAuthority ? "_blank" : undefined}
                  rel={opensAuthority ? "noopener noreferrer" : undefined}
                  className="group flex flex-col items-center text-center bg-white rounded-2xl border border-slate-200 p-6 hover:shadow-lg hover:border-primary-400 transition-all hover:bg-green-50"
                >
                  <div className="w-20 h-20 mb-4 flex items-center justify-center rounded-full bg-slate-50 group-hover:bg-primary-50 transition-colors">
                    {itemMeta.icon ? (
                      <img
                        src={itemMeta.icon}
                        alt=""
                        className="max-w-[70%] max-h-[70%] object-contain"
                      />
                    ) : null}
                  </div>
                  <h3 className="text-lg font-bold text-slate-900 mb-1.5 group-hover:text-primary-600 transition-colors">
                    {item.name}
                  </h3>
                  <p className="text-sm text-slate-500 leading-relaxed">
                    {relatedCopy?.description || item.shortDescription}
                  </p>
                  {relatedCopy?.label && (
                    <span className="mt-3 text-sm font-semibold text-slate-700">
                      {relatedCopy.label}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      <div className="bg-white pt-2">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <AdSenseSlot
            slot="vehicleVerificationBottom"
            format="auto"
            fullWidthResponsive
            minHeight={100}
          />
        </div>
      </div>

      <section className="pb-10 pt-10 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="relative overflow-hidden rounded-2xl bg-slate-100 px-5 sm:px-8 py-6">
            <Lock
              className="hidden sm:block absolute right-8 top-1/2 -translate-y-1/2 w-24 h-24 text-slate-300/70"
              aria-hidden
            />
            <div className="relative flex items-start gap-4">
              <div className="w-10 h-10 rounded-full bg-white flex items-center justify-center shrink-0">
                <Info className="w-5 h-5 text-slate-600" />
              </div>
              <div className="pr-0 sm:pr-24">
                <h3 className="font-bold text-slate-900 mb-1">Disclaimer</h3>
                <p className="text-sm text-slate-600 leading-relaxed whitespace-pre-line">
                  {copy.disclaimer ||
                    "Sello.pk publishes guidance only. Vehicle verification happens on official government portals. Confirm results with the vehicle and original documents before you buy or sell."}
                  {copy.disclaimer ? "\n\n" : " "}
                  {copy.sourceLabel || "Official source"}:{" "}
                  <a
                    href={guide.officialPortalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary-600 hover:underline break-all"
                  >
                    {guide.officialPortalUrl}
                  </a>
                </p>
              </div>
            </div>
          </div>

          {copy.moreTitle && (
            <h2 className="mt-6 text-sm font-semibold text-slate-900">{copy.moreTitle}</h2>
          )}
          <div className={`flex flex-wrap gap-3 ${copy.moreTitle ? "mt-3" : "mt-6"}`}>
            <Link
              to="/vehicle-verification"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:border-primary-500 hover:text-primary-600 transition-colors"
            >
              {copy.allGuidesLabel || (copy.moreTitle ? "All Verification Guides" : "All verification guides")}
            </Link>
            <Link
              to="/listings"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:border-primary-500 hover:text-primary-600 transition-colors"
            >
              {copy.moreTitle ? "Browse Vehicles" : "Browse vehicles"}
            </Link>
            <Link
              to="/driving-licence"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:border-primary-500 hover:text-primary-600 transition-colors"
            >
              {copy.moreTitle ? "Driving Licence Guides" : "Driving licence guides"}
            </Link>
          </div>
        </div>
      </section>

      <div className="lg:hidden fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <a
          href={guide.officialPortalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary-500 text-white font-semibold px-4 py-3 shadow-lg shadow-primary-500/20"
        >
          {copy.heroPortalLabel || "Verify on official portal"}
          <ExternalLink className="w-4 h-4" />
        </a>
      </div>

      <NewsLatter />
    </div>
  );
};

export default VehicleVerificationProvincePage;
