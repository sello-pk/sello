import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  Lock,
  MapPinned,
  Search,
  Shield,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import SEO from "../../common/SEO";
import NewsLatter from "../../utils/NewsLatter";
import { AdSenseSlot } from "../../ads";
import { DrivingLicenceLandingSchema } from "../../common/StructuredData";
import listingHero from "../../../assets/images/driving_licence.jpg";
import DrivingLicenceVerification from "../../../assets/images/DrivingLicenceVerification.webp";
import DrivingLicenceOnline from "../../../assets/images/DrivingLicenceOnline.webp";
import WhatYouCanDo from "../../../assets/images/WhatYouCanDo.webp";
import serviceListingsImg from "../../../assets/images/verification/1.png";
import serviceAuctionsImg from "../../../assets/images/verification/2.png";
import serviceEstimatorImg from "../../../assets/images/verification/3.png";
import serviceGuidesImg from "../../../assets/images/verification/4.png";
import guestPostsImg from "../../../assets/images/verification/post.jpeg";
import ownershipIcon from "../../../assets/images/verification/ownership.png";
import registrationIcon from "../../../assets/images/verification/registration.png";
import fraudIcon from "../../../assets/images/verification/fraud.png";
import buyerProtectionIcon from "../../../assets/images/verification/buyerProtection.png";
import enterDetailsIcon from "../../../assets/images/verification/enter_details.png";
import recordIcon from "../../../assets/images/verification/record.png";
import reportIcon from "../../../assets/images/verification/report.png";
import confidenceIcon from "../../../assets/images/verification/confidence.png";
import cnicIcon from "../../../assets/images/verification/cnic.png";
import tokenIcon from "../../../assets/images/verification/token.png";
import registrationBookIcon from "../../../assets/images/verification/registerationBook.png";
import fitnessCertificateIcon from "../../../assets/images/verification/fitnessCertificate.png";
import {
  DRIVING_LICENCE_GUIDES,
  HOW_IT_WORKS,
  WHAT_YOU_CAN_DO,
  PREPARATION_CHECKLIST,
  LANDING_FAQS,
  PROVINCE_META,
  OFFICIAL_VERIFICATION_SECTION,
  VERIFY_ONLINE_SECTION,
  LAST_VERIFIED_AT,
  formatVerifiedDate,
} from "./drivingLicenceContent";
import { FaqAccordionItem } from "../../common/FaqAccordion";

const scrollToId = (id) => (event) => {
  event.preventDefault();
  document
    .getElementById(id)
    ?.scrollIntoView({ behavior: "smooth", block: "start" });
};

const ReadMoreButton = ({ expanded, onClick, controls }) => (
  <button
    type="button"
    onClick={onClick}
    aria-expanded={expanded}
    aria-controls={controls}
    className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-6 py-3 font-semibold focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-2 ${
      expanded
        ? "bg-primary-50 text-primary-800"
        : "bg-primary-500 text-white shadow-md hover:opacity-95 hover:shadow-lg"
    }`}
  >
    <span>{expanded ? "Read Less" : "Read More"}</span>
    {expanded ? (
      <ChevronUp className="h-5 w-5" aria-hidden />
    ) : (
      <ChevronDown className="h-5 w-5" aria-hidden />
    )}
  </button>
);

const ImageInfoCard = ({
  id,
  image,
  imageAlt,
  icon: Icon,
  title,
  summary,
  points,
  details,
  imageSide = "left",
}) => {
  const [expanded, setExpanded] = useState(false);

  return (
    <article className="overflow-hidden rounded-3xl border border-stone-200/60 bg-[#FDFBF7] shadow-lg">
      <div className="grid sm:grid-cols-2">
        <div className={`relative min-h-[220px] bg-[#FDFBF7] sm:min-h-[260px] md:min-h-[300px] lg:min-h-[340px] ${imageSide === "right" ? "sm:order-2" : ""}`}>
          <img
            src={image}
            alt={imageAlt}
            className="absolute inset-0 h-full w-full object-cover"
            loading="lazy"
            decoding="async"
          />
        </div>
        <div className="flex min-w-0 flex-col justify-center p-6 sm:p-8 lg:p-10">
          <div className="mb-4 flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-50">
              <Icon className="h-5 w-5 text-primary-500" aria-hidden />
            </span>
            <h2 className="text-2xl font-bold leading-tight text-slate-900 sm:text-3xl">
              {title}
            </h2>
          </div>
          <p className="text-base leading-relaxed text-slate-600">{summary}</p>
          <ul className="mt-5 space-y-3">
            {points.map((point) => (
              <li key={point} className="flex items-start gap-3">
                <CheckCircle2
                  className="mt-0.5 h-5 w-5 shrink-0 text-primary-500"
                  aria-hidden
                />
                <span className="text-sm leading-relaxed text-slate-600 sm:text-base">
                  {point}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-7">
            <ReadMoreButton
              expanded={expanded}
              onClick={() => setExpanded((value) => !value)}
              controls={`${id}-details`}
            />
          </div>
        </div>
      </div>
      <div id={`${id}-details`} hidden={!expanded}>
        {expanded ? (
          <div className="border-t border-stone-200/80 px-6 py-6 sm:px-8 sm:py-8 lg:px-10">
            <p className="text-sm leading-relaxed text-slate-600 sm:text-base">
              {details}
            </p>
          </div>
        ) : null}
      </div>
    </article>
  );
};

const whyLicence = [
  {
    icon: ownershipIcon,
    title: "Learner and Permanent Licence Guidance",
    desc: "Know the process for getting learner and permanent licenses in your province which includes eligibility, application steps and driving test requirements.",
    circle: "bg-green-50",
  },
  {
    icon: registrationIcon,
    title: "Renewal Guidance",
    desc: "Review the payment details and required documents before you access the official government payment or application portal.",
    circle: "bg-sky-50",
  },
  {
    icon: fraudIcon,
    title: "Safe Licence Verification",
    desc: "Use provincial government sites for punjab licence verification and other licence checks. Stay away from unofficial sites which request personal info.",
    circle: "bg-green-50",
  },
  {
    icon: buyerProtectionIcon,
    title: "Buyer and Seller Confidence",
    desc: "Licence awareness is a component of responsible driving and also which sees to it that people are informed of important documentation as they take part in Pakistan’s automotive market.",
    circle: "bg-sky-50",
  },
];

const stepIcons = [
  { icon: enterDetailsIcon, circle: "bg-green-50" },
  { icon: recordIcon, circle: "bg-sky-50" },
  { icon: reportIcon, circle: "bg-violet-50" },
  { icon: confidenceIcon, circle: "bg-green-50" },
];

const documents = [
  {
    icon: cnicIcon,
    title: "Valid CNIC",
    desc: "Original CNIC and clear scans for online forms.",
  },
  {
    icon: registrationBookIcon,
    title: "Photographs",
    desc: "Recent photos matching portal size rules.",
  },
  {
    icon: fitnessCertificateIcon,
    title: "Medical certificate",
    desc: "Required when your province or age group asks for it.",
  },
  {
    icon: tokenIcon,
    title: "Payment access",
    desc: "Bank or wallet ready for official PSID / 1Bill fees.",
  },
];

const exploreLinks = [
  {
    to: "/listings",
    title: "Listings",
    image: serviceListingsImg,
    cta: "Browse cars",
  },
  {
    to: "/auctions",
    title: "Auctions",
    image: serviceAuctionsImg,
    cta: "View auctions",
  },
  {
    to: "/car-estimator",
    title: "Estimator",
    image: serviceEstimatorImg,
    cta: "Estimate price",
  },
  {
    to: "/vehicle-verification",
    title: "Verification",
    image: serviceGuidesImg,
    cta: "Verify vehicle",
  },
];

const DrivingLicenceLandingPage = () => {
  const [openFaq, setOpenFaq] = useState(null);
  const guides = [
    ...DRIVING_LICENCE_GUIDES,
    {
      slug: "browse-vehicles",
      name: "Browse Vehicles",
      shortDescription: "Explore a wide range of vehicles for sale",
      to: "/listings",
    },
  ];

  return (
    <div className="w-full min-w-0 max-w-full overflow-x-hidden bg-white">
      <SEO
        title="Driving Licence Information & Verification in Pakistan | Sello.pk"
        description="Official-province guides for Pakistan driving licences. Explore Punjab, Sindh, KPK, Islamabad, Balochistan, Gilgit-Baltistan and Azad Kashmir processes, then continue to official government portals."
        canonical="https://sello.pk/driving-licence"
        keywords="driving licence Pakistan, DLIMS Punjab, DLS Sindh, Islamabad DLIMS, KPK driving licence, Balochistan driving licence, Gilgit-Baltistan driving licence, Azad Kashmir driving licence, verify driving licence"
      />
      <DrivingLicenceLandingSchema faqs={LANDING_FAQS} />

      <section className="relative w-full overflow-hidden min-h-[62vh] sm:min-h-[68vh] bg-gray-200">
        <img
          src={listingHero}
          alt="Driving Licence Information & Verification in Pakistan"
          className="absolute inset-0 h-full w-full object-cover object-right"
          fetchpriority="high"
          decoding="async"
          width="1600"
          height="400"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950/70 via-slate-900/40 to-transparent sm:from-slate-950/50 sm:via-slate-900/20" />
        <div className="relative z-10 flex min-h-[62vh] sm:min-h-[68vh] flex-col justify-start w-full min-w-0 max-w-8xl mx-auto px-3 sm:px-4 md:px-6 lg:px-8 pt-5 sm:pt-6 pb-10 sm:pb-14">
          <div className="text-left w-full min-w-0 max-w-xl lg:max-w-2xl">
            <div className="inline-flex max-w-full items-center gap-2 bg-white text-primary-500 px-3 sm:px-4 py-2 rounded-full text-xs sm:text-sm font-medium mb-3 sm:mb-5 shadow-sm">
              <Sparkles className="w-4 h-4 shrink-0" />
              <span className="truncate">
                Official DLIMS &amp; traffic police guides
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-bold text-white mb-3 sm:mb-4 leading-tight text-balance">
              Driving Licence Information & Verification in Pakistan
            </h1>
            <p className="text-sm sm:text-base lg:text-lg text-gray-100 mb-5 sm:mb-8 text-pretty">
              Looking for driving license services, online verification or
              application help in Pakistan? At Sello we help you out in finding
              the right provincial driving license info which in turn will point
              you to the government sites.
            </p>
            <div className="flex flex-col min-[420px]:flex-row flex-wrap justify-start items-stretch min-[420px]:items-center gap-2.5 sm:gap-3 mb-5 sm:mb-8">
              <a
                href="#select-province"
                onClick={scrollToId("select-province")}
                className="inline-flex items-center justify-center gap-2 bg-primary-500 text-white px-6 py-3 rounded-lg font-semibold hover:opacity-90 hover:-translate-y-0.5 transition-all shadow-lg shadow-primary-500/25"
              >
                <MapPinned className="w-4 h-4 shrink-0" />
                Choose province
              </a>
              <a
                href="#how-it-works"
                onClick={scrollToId("how-it-works")}
                className="inline-flex items-center justify-center gap-2 bg-white text-slate-900 px-6 py-3 rounded-lg font-semibold hover:bg-gray-100 hover:-translate-y-0.5 transition-all"
              >
                How it works
              </a>
            </div>
            <ul className="flex flex-wrap justify-start gap-1.5 sm:gap-3 text-[10px] sm:text-sm text-gray-100">
              <li className="inline-flex items-center gap-1 sm:gap-2 whitespace-nowrap rounded-full bg-white/10 px-2 sm:px-3.5 py-1 sm:py-1.5 backdrop-blur-sm">
                <Shield className="w-3 h-3 sm:w-4 sm:h-4 text-primary-500 shrink-0" />
                Secure Guidance
              </li>
              <li className="inline-flex items-center gap-1 sm:gap-2 whitespace-nowrap rounded-full bg-white/10 px-2 sm:px-3.5 py-1 sm:py-1.5 backdrop-blur-sm">
                <Building2 className="w-3 h-3 sm:w-4 sm:h-4 text-green-400 shrink-0" />
                Official Government Portals
              </li>
              <li className="inline-flex items-center gap-1 sm:gap-2 whitespace-nowrap rounded-full bg-white/10 px-2 sm:px-3.5 py-1 sm:py-1.5 backdrop-blur-sm">
                <Lock className="w-3 h-3 sm:w-4 sm:h-4 text-blue-300 shrink-0" />
                No CNIC Collected
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* Select Your Province */}
      <section
        id="select-province"
        className="scroll-mt-24 py-16 bg-white border-b border-slate-100"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className="text-3xl font-bold text-slate-900 mb-3">
              Select Your Province
            </h2>
            <p className="text-base text-slate-600 max-w-2xl mx-auto">
              In Pakistan each province issues its own driving licences. Go to
              the province which issued your licence or which you plan to apply
              in. There you will find the appropriate Sello guide which in turn
              will give you the official service links.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {guides.map((guide) => {
              const meta = PROVINCE_META[guide.slug] || {};
              return (
                <Link
                  key={guide.slug}
                  to={guide.to || `/driving-licence/${guide.slug}`}
                  className="group flex flex-col items-center text-center bg-white rounded-2xl border border-slate-200 p-6 hover:shadow-lg hover:border-primary-400 transition-all hover:bg-green-50"
                >
                  <div className="w-24 h-24 mb-4 flex items-center justify-center">
                    {meta.icon ? (
                      <img
                        src={meta.icon}
                        alt=""
                        className="max-w-full max-h-full object-contain"
                      />
                    ) : (
                      <Search className="w-12 h-12 text-primary-500" />
                    )}
                  </div>
                  <h3 className="text-lg font-bold text-slate-900 mb-1.5 group-hover:text-primary-600 transition-colors">
                    {guide.name}
                  </h3>
                  <p className="text-sm text-slate-500 leading-relaxed">
                    {guide.shortDescription}
                  </p>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {/* Official verification services */}
      <section className="py-12 sm:py-16 bg-slate-50/70 border-b border-slate-100">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <ImageInfoCard
            id="official-verification"
            image={DrivingLicenceVerification}
            imageAlt="Official driving licence verification guidance"
            icon={ShieldCheck}
            {...OFFICIAL_VERIFICATION_SECTION}
          />
        </div>
      </section>

      {/* Online verification steps */}
      <section className="py-12 sm:py-16 bg-white border-b border-slate-100">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <ImageInfoCard
            id="verify-online"
            imageSide="right"
            image={DrivingLicenceOnline}
            imageAlt="Online driving licence check"
            icon={Lock}
            {...VERIFY_ONLINE_SECTION}
          />
        </div>
      </section>

      <div className="bg-white">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <AdSenseSlot
            slot="vehicleVerificationTop"
            format="auto"
            fullWidthResponsive
            minHeight={100}
          />
        </div>
      </div>

      <section className="py-16 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-3xl font-bold text-slate-900 text-center mb-12">
            Why Driving Licence Guidance Matters
          </h2>
          <p>
            Grasping the licensing process’ details which in turn helps drivers
            to have the right documents in order and to use the correct
            government services.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {whyLicence.map((item) => (
              <div
                key={item.title}
                className="bg-white rounded-2xl border border-slate-200 p-6 text-center"
              >
                <div
                  className={`w-20 h-20 mx-auto mb-5 rounded-full flex items-center justify-center ${item.circle}`}
                >
                  <img
                    src={item.icon}
                    alt=""
                    className="w-12 h-12 object-contain"
                  />
                </div>
                <h3 className="text-lg font-bold text-slate-900 mb-2">
                  {item.title}
                </h3>
                <p className="text-sm text-slate-500 leading-relaxed">
                  {item.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="py-16 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid lg:grid-cols-2 gap-10 lg:gap-16 items-center">
            <div>
              <h2 className="text-3xl font-bold text-slate-900 mb-8">
                What You Can Do
              </h2>
              <div className="space-y-4">
                {WHAT_YOU_CAN_DO.map((item) => (
                  <div key={item.title} className="flex items-start gap-3">
                    <CheckCircle2 className="w-5 h-5 text-primary-500 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm sm:text-base font-semibold text-slate-800">
                        {item.title}
                      </p>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        {item.desc}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="relative rounded-2xl overflow-hidden shadow-lg border border-slate-200 min-h-[280px] lg:min-h-[360px]">
              <img
                src={WhatYouCanDo}
                alt="What You Can Do"
                className="w-full h-full object-cover min-h-[280px] lg:min-h-[360px]"
                loading="lazy"
                decoding="async"
              />
            </div>
          </div>
        </div>
      </section>

      <section id="how-it-works" className="scroll-mt-24 py-16 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-3xl font-bold text-slate-900 text-center mb-12">
            How Driving Licence Guides Work?
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 lg:gap-4">
            {HOW_IT_WORKS.map((item, i) => (
              <div key={item.step} className="relative text-center px-2">
                {i < HOW_IT_WORKS.length - 1 ? (
                  <ArrowRight
                    className="hidden lg:block absolute top-10 -right-3 w-6 h-6 text-slate-300"
                    aria-hidden
                  />
                ) : null}
                <div
                  className={`w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-4 ${stepIcons[i].circle}`}
                >
                  <img
                    src={stepIcons[i].icon}
                    alt=""
                    className="w-12 h-12 object-contain"
                  />
                </div>
                <h3 className="text-lg font-bold text-slate-900 mb-2">
                  {item.title}
                </h3>
                <p className="text-sm text-slate-500 leading-relaxed">
                  {item.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="py-16 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="rounded-2xl border border-slate-100 shadow-sm p-6 sm:p-8 lg:p-10">
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 mb-8">
              Prepare Before You Apply
            </h2>
            <div className="grid lg:grid-cols-[1fr_1fr_minmax(220px,280px)] gap-8 items-start">
              <div className="space-y-3">
                {PREPARATION_CHECKLIST.slice(
                  0,
                  Math.ceil(PREPARATION_CHECKLIST.length / 2),
                ).map((item) => (
                  <div key={item} className="flex items-center gap-3">
                    <CheckCircle2 className="w-5 h-5 text-primary-500 shrink-0" />
                    <span className="text-sm text-slate-600">{item}</span>
                  </div>
                ))}
              </div>
              <div className="space-y-3">
                {PREPARATION_CHECKLIST.slice(
                  Math.ceil(PREPARATION_CHECKLIST.length / 2),
                ).map((item) => (
                  <div key={item} className="flex items-center gap-3">
                    <CheckCircle2 className="w-5 h-5 text-primary-500 shrink-0" />
                    <span className="text-sm text-slate-600">{item}</span>
                  </div>
                ))}
              </div>
              <div className="rounded-2xl bg-primary-50 px-6 py-8 text-center">
                <div className="w-14 h-14 mx-auto mb-4 rounded-full bg-white flex items-center justify-center">
                  <ShieldCheck className="w-7 h-7 text-primary-500" />
                </div>
                <h3 className="text-lg font-bold text-slate-900 mb-2">
                  Confirm on portal
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Fees, ages and document lists can change. Always re-check the
                  live government portal before paying.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="py-16 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 mb-2">
            Documents You Should Prepare
          </h2>
          <p className="text-base text-slate-500 mb-8">
            Keep these ready before you open the official provincial licence
            portal.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {documents.map((doc) => (
              <div
                key={doc.title}
                className="bg-white rounded-2xl border border-slate-200 p-4 flex items-start gap-3"
              >
                <div className="w-11 h-11 rounded-xl bg-slate-50 flex items-center justify-center shrink-0">
                  <img
                    src={doc.icon}
                    alt=""
                    className="w-7 h-7 object-contain"
                  />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 mb-0.5">
                    {doc.title}
                  </h3>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    {doc.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <div className="bg-white pt-4">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <AdSenseSlot
            slot="vehicleVerificationBottom"
            format="auto"
            fullWidthResponsive
            minHeight={100}
          />
        </div>
      </div>

      <section className="py-16 bg-white">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 mb-8 leading-tight">
            Frequently Asked Questions About Driving Licence Information &amp;
            Verification in Pakistan
          </h2>
          <div className="space-y-3">
            {LANDING_FAQS.map((faq, i) => {
              const question = faq.question || faq.q;
              const answer = faq.answer || faq.a;
              return (
                <FaqAccordionItem
                  key={question}
                  title={question}
                  open={openFaq === i}
                  onToggle={() => setOpenFaq(openFaq === i ? null : i)}
                >
                  <p>{answer}</p>
                </FaqAccordionItem>
              );
            })}
          </div>
        </div>
      </section>

      <section className="py-16 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-3xl font-bold text-slate-900 text-center mb-10">
            Explore More Services on Sello
          </h2>
          <div className="grid md:grid-cols-4 gap-5">
            {exploreLinks.map((item) => (
              <Link
                key={item.title}
                to={item.to}
                aria-label={item.title}
                className="group relative block overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm hover:shadow-md transition-shadow"
              >
                <img src={item.image} alt="" className="block w-full h-full" />
                <span className="absolute left-5 bottom-2 inline-flex items-center gap-1.5 bg-primary-500 text-white text-xs font-semibold rounded-lg px-3 py-2 group-hover:opacity-90 transition-opacity">
                  {item.cta} <ArrowRight className="w-4 h-4" />
                </span>
              </Link>
            ))}
          </div>

          <Link
            to="/blog/all"
            aria-label="Read guest posts"
            className="group relative mt-5 block overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm hover:shadow-md transition-shadow"
          >
            <img src={guestPostsImg} alt="" className="block w-full" />
            <span className="absolute left-20 bottom-8 inline-flex items-center gap-1.5 bg-primary-500 text-white text-sm font-semibold rounded-lg px-4 py-2.5 group-hover:opacity-90 transition-opacity">
              Read Posts <ArrowRight className="w-4 h-4" />
            </span>
          </Link>
        </div>
      </section>

      <section className="pb-8 bg-white">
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
                <p className="text-sm text-slate-600 leading-relaxed">
                  Sello. Pk reports out and also gives guidance on that. Driving
                  license applications, payments, tests, renewals and
                  verification are the responsibility of the government portals.
                  Check live portals for current fees, eligibility, ages and
                  document requirements before you apply.
                  {formatVerifiedDate(LAST_VERIFIED_AT)}.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <NewsLatter />
    </div>
  );
};

export default DrivingLicenceLandingPage;
