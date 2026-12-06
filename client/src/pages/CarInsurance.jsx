import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Calculator,
  ClipboardList,
  ExternalLink,
  FileCheck2,
  Info,
  Shield,
  ShieldCheck,
} from "lucide-react";
import CarInsuranceHero from "../assets/images/CarInsuranceHero.webp";
import PageHero from "../components/common/PageHero";
import GuideCards from "../components/common/GuideCards";
import SearchableSelect from "../components/common/SearchableSelect";
import Faqs from "../components/utils/Faqs";
import { useCarCategories } from "../hooks/useCarCategories";
import { api } from "../redux/services/api";
import { insuranceGuides } from "../utils/carInsuranceGuides";

const wording =
  "https://jubileegeneral.com.pk/coverage/uploads/pdfs/help_center/policy_wording/policy-wording-old-car-comprehensive.pdf";
const claims = "https://jubileegeneral.com.pk/getinsurance/help-center";
const types = [
  ["comprehensive", "Comprehensive", "Uses the vehicle value you enter."],
  ["third-party", "Third-party", "Checks fixed tariffs for your vehicle."],
];
const insuranceFaqs = [
  {
    q: "Is this a confirmed insurance quote?",
    a: "No. The calculator only estimates premiums from verified, eligible rates. The insurer confirms the price and policy terms.",
  },
  {
    q: "Does one premium rate apply across Pakistan?",
    a: "No single rate is used here. Premiums vary by insurer, vehicle, coverage and applicable charges. Ask the insurer to confirm the full amount.",
  },
  {
    q: "Why is a premium estimate unavailable?",
    a: "The calculator shows this when no active, verified tariff matches the details supplied. You can still contact an insurer for a quote.",
  },
  {
    q: "Can I use a listing price as the insured value?",
    a: "Enter the value you want to insure and confirm the amount with the insurer. Your policy schedule records the agreed insured value.",
  },
];
const panel = "min-w-0 rounded-2xl border border-slate-200 bg-white p-5 sm:p-7";
const inputClass =
  "mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500";
const money = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 2 });
const pkr = (amount) => `PKR ${money.format(amount)}`;
const dateLabel = (value) =>
  new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeZone: "Asia/Karachi",
  }).format(new Date(value));
const options = (categories) =>
  [...new Set(categories.map(({ name }) => String(name).trim()))]
    .filter(Boolean)
    .map((value) => ({ value, label: value }));

function Source({ href, children }) {
  return (
    <a
      className="font-semibold text-slate-900 underline underline-offset-4 hover:text-slate-700"
      href={href}
      target="_blank"
      rel="noreferrer"
    >
      {children}
    </a>
  );
}

function CalculatorResults({ result }) {
  if (!result) return null;
  if (!result.quotes.length)
    return (
      <div
        role="status"
        className="flex gap-3 rounded-xl border border-primary-200 bg-primary-50 p-4 text-sm text-slate-800"
      >
        <Info
          aria-hidden="true"
          className="mt-0.5 shrink-0 text-slate-700"
          size={18}
        />
        <div>
          <p className="font-bold">No verified rate found</p>
          <p className="mt-1 leading-relaxed">{result.message}</p>
          <a
            href="#insurance-companies"
            className="mt-2 inline-block font-semibold underline underline-offset-4"
          >
            See insurance providers
          </a>
        </div>
      </div>
    );

  return (
    <section aria-label="Annual premium estimates" className="space-y-4">
      <div
        aria-live="polite"
        className="grid grid-cols-2 gap-3 rounded-xl bg-slate-900 p-4 text-white"
      >
        <div>
          <p className="text-sm text-slate-300">Lowest estimate</p>
          <p className="font-bold sm:text-xl">{pkr(result.lowest)}</p>
        </div>
        <div>
          <p className="text-sm text-slate-300">Highest estimate</p>
          <p className="font-bold sm:text-xl">{pkr(result.highest)}</p>
        </div>
      </div>
      <p className="text-sm text-slate-600">
        The range includes verified applicable charges. Unconfirmed charges and
        optional add-ons are excluded. Ask the insurer for a confirmed quote.
      </p>
      <div className="grid gap-3 lg:grid-cols-2">
        {result.quotes.map((quote) => (
          <article
            key={quote.id}
            className="rounded-xl border border-slate-200 p-4"
          >
            <h3 className="font-bold">{quote.company}</h3>
            <p className="mb-3 text-lg font-bold">
              {pkr(quote.annualPremium)}{" "}
              <span className="text-xs font-normal text-slate-600">
                estimated per year
              </span>
            </p>
            <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
              <dt>Applied method</dt>
              <dd>
                {quote.method === "percentage"
                  ? `${quote.ratePercent}% of insured value`
                  : "Fixed tariff"}
              </dd>
              <dt>Base premium</dt>
              <dd>{pkr(quote.base)}</dd>
              <dt>Required tracker</dt>
              <dd>
                {quote.tracker == null ? "None included" : pkr(quote.tracker)}
              </dd>
              <dt>Taxes included</dt>
              <dd>{quote.tax == null ? "Unconfirmed" : pkr(quote.tax)}</dd>
              <dt>Fees included</dt>
              <dd>{quote.fees == null ? "Unconfirmed" : pkr(quote.fees)}</dd>
            </dl>
            {quote.optionalTracker != null && (
              <p className="mt-2 text-sm text-slate-600">
                Optional tracker excluded from total (
                {pkr(quote.optionalTracker)}).
              </p>
            )}
            {quote.deductible && (
              <p className="mt-2 text-sm">Deductible: {quote.deductible}</p>
            )}
            {quote.coverage && <p className="mt-2 text-sm">{quote.coverage}</p>}
            <p className="mt-3 text-xs text-slate-600">
              Verified {dateLabel(quote.lastVerifiedAt)} ·{" "}
              <Source href={quote.sourceUrl}>Rate source</Source>
            </p>
          </article>
        ))}
      </div>
    </section>
  );
}

function PremiumCalculator() {
  const [input, setInput] = useState({
    insuranceType: "comprehensive",
    make: "",
    model: "",
    year: "",
    city: "",
    engineCc: "",
    insuredValuePkr: "",
  });
  const [estimate, { data, error, isLoading, reset }] =
    api.useEstimateInsuranceMutation();
  const [validation, setValidation] = useState("");
  const {
    makes,
    years,
    cities,
    getModelsByMake,
    isLoading: catalogLoading,
    carCategoriesQuery,
    yearCategoriesQuery,
    locationCategoriesQuery,
  } = useCarCategories("Car");
  const selectedMake = makes.find(({ name }) => name === input.make);
  const models = getModelsByMake[selectedMake?._id] || [];
  const comprehensive = input.insuranceType === "comprehensive";
  const catalogError =
    carCategoriesQuery.isError ||
    yearCategoriesQuery.isError ||
    locationCategoriesQuery.isError;

  function change(key, value) {
    setInput((current) => ({
      ...current,
      [key]: value,
      ...(key === "make" ? { model: "" } : {}),
    }));
    setValidation("");
    reset();
  }

  function submit(event) {
    event.preventDefault();
    const missingField = [
      ["make", "a car make"],
      ["model", "a car model"],
      ["year", "a model year"],
      ["city", "a city"],
    ].find(([key]) => !input[key]);
    if (missingField) {
      setValidation(`Select ${missingField[1]} to continue.`);
      return;
    }
    estimate({
      ...input,
      year: Number(input.year),
      engineCc: input.engineCc === "" ? undefined : Number(input.engineCc),
      insuredValuePkr: comprehensive
        ? Number(input.insuredValuePkr)
        : undefined,
    });
  }

  return (
    <section
      id="premium-calculator"
      className="scroll-mt-28 rounded-3xl border border-slate-200 bg-white shadow-[0_18px_60px_-36px_rgba(15,23,42,0.4)]"
      aria-labelledby="calculator-title"
    >
      <div className="min-w-0 p-4 sm:p-7 lg:p-9">
        <div className="mb-6 flex items-start gap-3">
          <span className="rounded-xl bg-primary-100 p-2.5">
            <Calculator
              className="text-slate-950"
              aria-hidden="true"
              size={21}
            />
          </span>
          <div>
            <h2
              id="calculator-title"
              className="text-xl font-bold tracking-tight sm:text-3xl"
            >
              Car insurance premium calculator
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Select your cover and enter your car details to check for a
              verified rate.
            </p>
          </div>
        </div>
        <form onSubmit={submit} className="space-y-5">
          <fieldset disabled={isLoading} className="min-w-0">
            <legend className="mb-2 text-sm font-semibold">
              Insurance type
            </legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {types.map(([value, label, description]) => (
                <label
                  key={value}
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm transition-colors sm:p-4 ${input.insuranceType === value ? "border-primary-500 bg-primary-50 ring-1 ring-primary-200" : "border-slate-200 hover:bg-slate-50"}`}
                >
                  <input
                    type="radio"
                    name="insuranceType"
                    value={value}
                    checked={input.insuranceType === value}
                    onChange={() => change("insuranceType", value)}
                    className="mt-0.5 shrink-0 accent-primary-500"
                  />
                  <span>
                    <span className="block font-semibold">{label}</span>
                    <span className="block text-xs text-slate-600">
                      {description}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[
                ["make", "Car make", makes],
                ["model", "Car model", models],
                ["year", "Model year", years],
                ["city", "City", cities],
              ].map(([key, label, values]) => (
                <SearchableSelect
                  key={key}
                  label={label}
                  value={input[key]}
                  options={options(values)}
                  required
                  onChange={(value) => change(key, value)}
                  isLoading={catalogLoading}
                  disabled={key === "model" && !input.make}
                  placeholder={
                    key === "model" && !input.make
                      ? "Select a make first"
                      : `Select ${label.toLowerCase()}`
                  }
                />
              ))}
              <label className="text-sm font-semibold">
                Engine capacity (CC)
                <input
                  className={inputClass}
                  type="number"
                  min="0"
                  max="20000"
                  step="1"
                  value={input.engineCc}
                  onChange={(event) => change("engineCc", event.target.value)}
                />
                <span className="mt-1 block text-xs font-normal text-slate-600">
                  Enter it if known. Some tariffs require it.
                </span>
              </label>
              {comprehensive && (
                <label className="text-sm font-semibold">
                  Insured vehicle value (PKR)
                  <input
                    className={inputClass}
                    type="number"
                    min="0.01"
                    max="1000000000"
                    step="0.01"
                    required
                    value={input.insuredValuePkr}
                    onChange={(event) =>
                      change("insuredValuePkr", event.target.value)
                    }
                  />
                  <span className="mt-1 block text-xs font-normal text-slate-600">
                    Enter the value you intend to insure.
                  </span>
                </label>
              )}
            </div>
          </fieldset>
          {catalogError && (
            <p role="alert" className="text-sm text-red-800">
              Some vehicle options could not load.{" "}
              <button
                type="button"
                className="underline"
                onClick={() => {
                  carCategoriesQuery.refetch();
                  yearCategoriesQuery.refetch();
                  locationCategoriesQuery.refetch();
                }}
              >
                Try again
              </button>
            </p>
          )}
          {validation && (
            <p
              role="alert"
              className="rounded-lg bg-red-50 p-3 text-sm text-red-800"
            >
              {validation}
            </p>
          )}
          <div className="flex flex-col items-start gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center">
            <button
              type="submit"
              disabled={isLoading || catalogLoading || catalogError}
              className="inline-flex min-h-12 w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-primary-500 px-5 py-2 text-sm font-bold text-slate-950 transition-colors hover:bg-primary-400 disabled:opacity-60 sm:w-auto"
            >
              {isLoading
                ? "Checking verified rates…"
                : "Estimate annual premium"}
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          </div>
        </form>
        {error && (
          <p
            role="alert"
            className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800"
          >
            {error.data?.message ||
              "The calculator is unavailable right now. Please try again."}
          </p>
        )}
        {data && (
          <div className="mt-5">
            <CalculatorResults result={data} />
          </div>
        )}
        <aside className="mt-5 flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
          <Info
            size={18}
            className="mt-0.5 shrink-0 text-slate-600"
            aria-hidden="true"
          />
          <div>
            <h3 className="font-semibold text-slate-950">
              {comprehensive
                ? "How comprehensive is calculated"
                : "How third-party is calculated"}
            </h3>
            <p className="mt-1 leading-relaxed">
              {comprehensive
                ? "The estimate multiplies the insured value by the insurer’s rate and adds verified required charges."
                : "The estimate uses a fixed tariff for eligible vehicles. Engine capacity can affect which tariff applies."}
            </p>
            <p className="mt-1">
              Your insurer confirms the premium, cover and policy terms.
            </p>
          </div>
        </aside>
      </div>
    </section>
  );
}

function InsuranceCompanies() {
  const { data, isLoading, isError, refetch } =
    api.useGetInsuranceCompaniesQuery();
  return (
    <section id="insurance-companies" className={`${panel} scroll-mt-28`}>
      <h2 className="text-2xl font-bold">
        Car insurance companies in Pakistan
      </h2>
      <p className="mt-2 text-slate-600">
        Explore published products below. The calculator compares rates when
        verified tariffs match your car.
      </p>
      {isLoading && (
        <p role="status" className="mt-4">
          Loading insurers…
        </p>
      )}
      {isError && (
        <p role="alert" className="mt-4">
          Company information could not load.{" "}
          <button type="button" className="underline" onClick={refetch}>
            Try again
          </button>
        </p>
      )}
      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {data?.companies.map((company) => (
          <article
            key={company.slug}
            className="flex min-w-0 flex-col rounded-xl border border-slate-200 p-4"
          >
            <span className="mb-3 grid size-10 place-items-center rounded-xl bg-slate-100 text-slate-700">
              <Shield size={18} aria-hidden="true" />
            </span>
            <h3 className="text-lg font-bold tracking-tight">{company.name}</h3>
            <p className="mt-2 text-sm text-slate-600">{company.description}</p>
            {!!company.products.length && (
              <ul className="mt-2 list-disc pl-5 text-sm">
                {company.products.map((product) => (
                  <li key={product}>{product}</li>
                ))}
              </ul>
            )}
            <div className="mt-auto pt-4">
              <p className="text-xs text-slate-600">
                Product information reviewed {dateLabel(company.lastVerifiedAt)}
              </p>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2 text-sm">
                <Source href={company.sourceUrl}>Product details</Source>
                <a
                  href={company.website}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-semibold underline underline-offset-4"
                >
                  Official website <ExternalLink size={13} aria-hidden="true" />
                </a>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

export default function CarInsurance() {
  return (
    <div className="bg-slate-50 text-slate-950">
      <PageHero
        backgroundImage={CarInsuranceHero}
        title="Car Insurance in Pakistan – Coverage, Premiums & Estimates"
        description="Compare car cover options in Pakistan and estimate premiums using your vehicle details."
        primaryAction={{
          label: "Open premium calculator",
          href: "#premium-calculator",
        }}
        secondaryAction={{
          label: "Explore insurance companies",
          href: "#insurance-companies",
        }}
        trustItems={[
          { label: "Compare coverage options" },
          { label: "Estimate premiums" },
          { label: "Plan with vehicle details" },
        ]}
      />

      <div className="mx-auto max-w-8xl space-y-6 px-3 py-8 sm:space-y-8 sm:px-6 sm:py-12 md:px-8">
        <PremiumCalculator />

        <InsuranceCompanies />

        <section className={panel}>
          <h2 className="text-2xl font-bold">Exclusions and deductibles</h2>
          <p className="mt-2 leading-relaxed text-slate-600">
            Check the policy schedule for excesses, depreciation, restrictions
            and exclusions. Confirm whether any cover needs an add-on.
          </p>
          <p className="mt-2 text-sm">
            <Source href={wording}>Example private-car policy wording</Source>
          </p>
        </section>

        <section className={panel}>
          <div className="flex items-center gap-3">
            <FileCheck2 className="text-primary-500" aria-hidden="true" />
            <h2 className="text-2xl font-bold">
              Buying cover and making a claim
            </h2>
          </div>
          <div className="mt-4 grid gap-5 md:grid-cols-3">
            <article className="rounded-xl border border-slate-200 p-4">
              <ShieldCheck
                size={19}
                className="mb-3 text-slate-700"
                aria-hidden="true"
              />
              <h3 className="font-bold">How to buy car insurance</h3>
              <p className="mt-1 text-sm leading-relaxed text-slate-600">
                Compare written quotes, cover, limits and excess. Confirm the
                insured value, dates and terms before accepting.
              </p>
            </article>
            <article className="rounded-xl border border-slate-200 p-4">
              <FileCheck2
                size={19}
                className="mb-3 text-slate-700"
                aria-hidden="true"
              />
              <h3 className="font-bold">How to make a claim</h3>
              <p className="mt-1 text-sm leading-relaxed text-slate-600">
                Notify your insurer, record the incident and follow its evidence
                and repair instructions.
              </p>
            </article>
            <article className="rounded-xl border border-slate-200 p-4">
              <ClipboardList
                size={19}
                className="mb-3 text-slate-700"
                aria-hidden="true"
              />
              <h3 className="font-bold">Documents to prepare</h3>
              <p className="mt-1 text-sm leading-relaxed text-slate-600">
                Check the insurer’s list. You may need your ID, registration,
                policy and claim documents.
              </p>
            </article>
          </div>
          <p className="mt-3 text-sm">
            <Source href={claims}>
              Insurer motor claims and policy guidance
            </Source>
          </p>
        </section>

        <section aria-labelledby="insurance-guides">
          <h2 id="insurance-guides" className="mb-5 text-2xl font-bold">
            Car insurance guides
          </h2>
          <GuideCards
            posts={insuranceGuides}
            checklistTitle="Key points"
            checklistFirst
          />
        </section>

        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <Faqs faqs={insuranceFaqs} />
        </div>
        <nav
          aria-label="Related SELLO guides"
          className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold"
        >
          <Link
            className="underline underline-offset-4"
            to="/vehicle-verification"
          >
            Vehicle verification guide
          </Link>
          <Link
            className="underline underline-offset-4"
            to="/car-loan-calculator"
          >
            Car loan calculator
          </Link>
          <Link className="underline underline-offset-4" to="/listings">
            Browse car listings
          </Link>
        </nav>
      </div>
    </div>
  );
}
