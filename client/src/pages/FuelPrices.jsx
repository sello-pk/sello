import { useState } from "react";
import { Fuel } from "lucide-react";
import { images } from "../assets/assets";
import GuideCards from "../components/common/GuideCards";
import SEO from "../components/common/SEO";
import { FAQSchema } from "../components/common/StructuredData";
import {
  fuelPricesSeo,
  fuelPricesHeading,
  fuelPricesIntroduction,
  fuelPricesRatesHeading,
  fuelPriceSource,
  fuelPriceGuidesHeading,
  fuelPriceGuidesIntroduction,
  fuelPriceHighlightsHeading,
  highOctaneHeading,
  highOctaneParagraphs,
  fuelPriceFaqHeading,
  fuelPriceFaqs,
  fuelPricesClosing,
} from "../utils/fuelPricesContent.js";
import { fuelVerificationPosts } from "../components/features/VehicleVerification/fuelVerificationPosts.js";
import { useGetFuelPricesQuery } from "../redux/services/api";
import FaqAccordion from "../components/common/FaqAccordion";
import PageHero from "../components/common/PageHero";

const formatPrice = new Intl.NumberFormat("en-PK", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const formatEffectiveDate = new Intl.DateTimeFormat("en-PK", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

function FuelPriceCard({ price }) {
  const effectiveDate = new Date(price.effective_date);
  const change = price.change_pkr;
  const changeText = !Number.isFinite(change)
    ? "Change unavailable"
    : change === 0
      ? "No change"
      : `PKR ${formatPrice.format(Math.abs(change))} ${change > 0 ? "increase" : "decrease"}`;

  return (
    <article className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-7">
      <h3 className="flex items-center gap-2 text-lg font-semibold text-stone-900">
        <Fuel aria-hidden="true" className="h-5 w-5 text-primary-500" />
        {price.fuel}
      </h3>
      <p className="mt-4 flex flex-wrap items-baseline gap-x-2">
        <span className="text-3xl font-bold tabular-nums sm:text-4xl">
          {formatPrice.format(price.price_pkr)}
        </span>
        <span className="text-sm text-stone-600">PKR per litre</span>
      </p>
      <p className="mt-3 text-sm text-stone-700">{changeText}</p>
      {price.effective_date && !Number.isNaN(effectiveDate.getTime()) && (
        <p className="mt-1 text-sm text-stone-600">
          Effective{" "}
          <time dateTime={price.effective_date}>
            {formatEffectiveDate.format(effectiveDate)}
          </time>
        </p>
      )}
      {price.price_updated_at &&
        /^\d{4}-\d{2}-\d{2}/.test(price.price_updated_at) && (
          <p className="mt-1 text-xs text-stone-500">
            Source record updated {price.price_updated_at.slice(0, 10)}
          </p>
        )}
    </article>
  );
}

export default function FuelPrices() {
  const [openFaqIndex, setOpenFaqIndex] = useState(null);
  const { data, isFetching, isError, fulfilledTimeStamp, refetch } =
    useGetFuelPricesQuery(undefined, {
      skipPollingIfUnfocused: true, pollingInterval: 300000,
      refetchOnMountOrArgChange: 300,
      refetchOnFocus: true,
      refetchOnReconnect: true,
    });
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const prices = Array.isArray(data?.prices)
    ? data.prices.filter(
        (price) =>
          price &&
          (price.slug === "petrol" || price.slug === "diesel") &&
          Number.isFinite(price.price_pkr) &&
          price.price_pkr > 0 &&
          /^\d{4}-\d{2}-\d{2}$/.test(price.effective_date || "") &&
          !Number.isNaN(Date.parse(price.effective_date)) &&
          price.effective_date <= today,
      )
    : [];

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-stone-900">
      <SEO {...fuelPricesSeo} />
      <FAQSchema items={fuelPriceFaqs} />
      <PageHero
        backgroundImage={images.fuelPricesInPakistan}
        title={fuelPricesHeading}
        description={fuelPricesIntroduction}
      />

      <section
        className="mx-auto max-w-8xl px-3 py-8 sm:px-4 sm:py-12 md:px-6 xl:px-8"
        aria-labelledby="current-fuel-prices"
      >
        <h2
          id="current-fuel-prices"
          className="text-xl font-semibold sm:text-2xl"
        >
          {fuelPricesRatesHeading}
        </h2>
        {fulfilledTimeStamp && (
          <p className="mt-2 text-xs text-stone-500">
            Price information checked{" "}
            {new Date(fulfilledTimeStamp).toLocaleString("en-PK", {
              timeZone: "Asia/Karachi",
              dateStyle: "medium",
              timeStyle: "short",
            })}{" "}
            (Pakistan time).
          </p>
        )}
        {isError && prices.length > 0 && (
          <p role="status" className="mt-3 text-sm text-amber-800">
            The latest refresh failed. These are previously retrieved rates;
            verify the effective dates against the latest official notification.{" "}
            <button type="button" onClick={refetch} className="underline">
              Retry update
            </button>
          </p>
        )}
        {prices.length > 0 ? (
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            {prices.map((price) => (
              <FuelPriceCard key={price.slug} price={price} />
            ))}
          </div>
        ) : isFetching ? (
          <p role="status" className="mt-5 text-stone-600">
            Loading fuel prices…
          </p>
        ) : (
          <div className="mt-5 rounded-2xl border border-stone-200 bg-white p-5">
            <p role="status">
              Current fuel prices are temporarily unavailable.
            </p>
            <button
              type="button"
              onClick={refetch}
              className="mt-3 rounded-lg bg-primary-500 px-4 py-2 font-semibold text-stone-950"
            >
              Try again
            </button>
          </div>
        )}
        <p className="mt-5 text-sm text-stone-600">
          <a
            href="https://www.ogra.org.pk/notified-petroleum-prices"
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-primary-500 underline-offset-2"
          >
            {fuelPriceSource.split(". ", 1)[0]}.
          </a>{" "}
          {fuelPriceSource.slice(fuelPriceSource.indexOf(". ") + 2)}
        </p>
      </section>
      <section
        className="mx-auto max-w-8xl px-3 pb-8 sm:px-4 sm:pb-12 md:px-6 xl:px-8"
        aria-labelledby="fuel-verification-guides"
      >
        <h2
          id="fuel-verification-guides"
          className="mb-3 text-2xl font-semibold"
        >
          {fuelPriceGuidesHeading}
        </h2>
        <p className="mb-8 text-sm leading-relaxed text-stone-600">
          {fuelPriceGuidesIntroduction}
        </p>
        <GuideCards
          posts={fuelVerificationPosts}
          checklistTitle={fuelPriceHighlightsHeading}
          checklistFirst
        />
      </section>
      <section
        className="mx-auto max-w-8xl px-3 pb-10 sm:px-4 sm:pb-14 md:px-6 xl:px-8"
        aria-labelledby="fuel-high-octane"
      >
        <div className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-7">
          <h2 id="fuel-high-octane" className="text-2xl font-semibold">
            {highOctaneHeading}
          </h2>
          <div className="mt-4 space-y-3 text-sm leading-relaxed text-stone-700">
            {highOctaneParagraphs.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
          </div>
        </div>
      </section>
      <section className="bg-white py-16" aria-labelledby="fuel-price-faqs">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
          <h2 id="fuel-price-faqs" className="mb-8 text-3xl font-bold text-slate-900">
            {fuelPriceFaqHeading}
          </h2>
          <FaqAccordion
            items={fuelPriceFaqs}
            openIndex={openFaqIndex}
            onToggle={(index) =>
              setOpenFaqIndex((current) => (current === index ? null : index))
            }
          />
          <p className="mt-8 text-sm leading-relaxed text-stone-700">
            {fuelPricesClosing}
          </p>
        </div>
      </section>
    </div>
  );
}
