import { useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  ArrowUpRight,
  Calculator,
  Copy,
  Download,
  Plus,
  X,
} from "lucide-react";
import { useGetSingleCarQuery } from "../redux/services/api";
import FaqAccordion from "../components/common/FaqAccordion";
import GuideCards from "../components/common/GuideCards";
import loanHeroImage from "../assets/images/loanHeroImage.webp";
import PageHero from "../components/common/PageHero";
import alfalahLogo from "../assets/banks_logo/bank-alfalah-sello.png";
import faysalLogo from "../assets/banks_logo/faysal-bank-sello.png";
import hblLogo from "../assets/banks_logo/HBL-sello.png";
import mcbLogo from "../assets/banks_logo/mcb-sello.png";
import meezanLogo from "../assets/banks_logo/meezan-bank-sello.png";
import ublLogo from "../assets/banks_logo/UBL-Bank-sello.png";
import { carLoanGuidePosts } from "../utils/carLoanGuidePosts.js";
import { extractCarIdFromSlug } from "../utils/urlBuilders";
import {
  calculateBudget,
  calculateScenario,
  CAR_LOAN_SEO,
  DISCLAIMER,
  paymentFactor,
  readScenario,
} from "../utils/carLoanCalculator";
import SEO from "../components/common/SEO.jsx";

const money = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const pkr = (value) => `PKR ${money.format(value)}`;
const panel = "min-w-0 rounded-2xl border border-slate-200 bg-white p-5 sm:p-7";
const button =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45";
const fieldClass =
  "min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500";
const primary =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary-500 px-4 py-2 text-sm font-bold text-slate-950 hover:opacity-90";
const pageContainer = "mx-auto w-full max-w-8xl px-3 sm:px-4 md:px-6 lg:px-8";

const banks = [
  {
    name: "Meezan Bank",
    logo: meezanLogo,
    product: "Car Ijarah",
    link: "https://www.meezanbank.com/car-ijarah/",
    terms:
      "Meezan Bank provides Car Ijarah, which is an Islamic vehicle financing product based on leasing. They have a regular product which covers new locally assembled cars and a separate used car facility which has its own set of eligibility and conditions. The bank also puts out different security deposit, tenure and rental options for each of the product.",
  },
  {
    name: "HBL",
    logo: hblLogo,
    product: "HBL CarLoan",
    type: "Conventional",
    link: "https://www.hbl.com/carloan",
    terms:
      "HBL provides car financing for eligible applicants. Go to the bank for the latest markup rate, financing limit, repayment term, processing fees and insurance details. Also verify the present Key Fact Statement which may have changed from older rate sheets and promotional offers.",
  },
  {
    name: "Bank Alfalah",
    logo: alfalahLogo,
    product: "Auto Loan",
    link: "https://www.bankalfalah.com/personal-banking/loans/auto-loan/",
    terms:
      "Bank Alfalah provides financing for new and used locally assembled or manufactured vehicles which are eligible. We also see that they have variable rates which are 1 year KIBOR plus a bank margin which depends on the term you choose. Also they have a residual value option which is subject to eligibility and product conditions.",
  },
  {
    name: "UBL",
    logo: ublLogo,
    product: "UBL Drive",
    type: "Conventional",
    link: "https://ubldigital.com/Loans/Consumer-Loans/UBL-Drive",
    terms:
      "UBL  Drive is to finance eligible new and used locally assembled vehicles, we have fixed and floating rate options. We publish financing terms which also vary by vehicle engine capacity.",
  },
  {
    name: "Faysal Bank",
    logo: faysalLogo,
    product: "Faysal Islami Car Finance",
    link: "https://www.faysalbank.com/car-finance/faysal-islami-car-finance",
    terms:
      "Faysal Bank provides Islamic car financing via Diminishing Musharakah. We see that they have put out info on finance for eligible new and used local makes, a required equity contribution and also that tenure terms vary by engine size.",
  },
  {
    name: "MCB Bank",
    logo: mcbLogo,
    product: "Car4U",
    link: "https://www.mcb.com.pk/personal/consumer-loans/consumer-loans/car4u",
    terms:
      "MCB Car4U is a choice you have when it comes to auto financing. Go to MCB and find out what they are offering in terms of current financing limit, markup structure, down payment, insurance costs and repayment schedule before you decide.",
  },
];

const loanFaqs = [
  {
    question: "1. How can I calculate my monthly car instalment in Pakistan?",
    answer: "Enter in the vehicle price, down payment, annual markup or estimated profit rate and financing term into the SELLO car loan calculator. It will determine your monthly payment, financing amount and total repayment based on what you put in.",
  },
  {
    question: "2. Which bank is best for a car loan in Pakistan?",
    answer: "There is no one bank that suits all. Meezan Bank, HBL, Bank Alfalah, UBL, Faysal Bank and MCB present different financing options. Go over the total repayment, monthly installment, down payment, fees, tenure and eligibility before you choose a bank.",
  },
  {
    question: "3. How much down payment is required for car financing in Pakistan?",
    answer: "The required down payment varies by bank, vehicle category and as per SBP regulations. In general we have a 30% minimum which is put forth by the auto financing rules, which in some cases do not apply. Also some banks or products may require a higher contribution.",
  },
  {
    question: "4. Can I buy a used car on bank instalments in Pakistan?",
    answer: "Some banks provide finance for uses which are locally assembled or manufactured. Also the age of the car, its condition, valuation, engine size and other terms of eligibility may differ by bank. Check with the provider to see if your car of choice is a go.",
  },
  {
    question: "5. Are there cars on instalments without interest in Pakistan?",
    answer: "Islamic banks present Shariah compliant auto financing options like Ijarah and Diminishing Musharakah. These do not fall in the category of traditional interest based loans but do include rental payments, profit shares or other defined contractual payments. Carefully go over the full agreement and payment plan before you apply.",
  },
];

function AmountField({
  id,
  label,
  value,
  onChange,
  error,
  suffix = "PKR",
  optional = false,
}) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type="number"
          min="0"
          step="any"
          inputMode="decimal"
          className={`${fieldClass} pr-14`}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={optional ? "0" : undefined}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-error` : undefined}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs font-medium text-slate-500"
        >
          {suffix}
        </span>
      </div>
      {error && (
        <p id={`${id}-error`} className="mt-1 text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

function resultRows(result) {
  return [
    ["Car price", result.price],
    ["Down payment", result.downPayment],
    [
      result.markup === null
        ? "Price less upfront contribution"
        : "Financing amount",
      result.principal,
    ],
    ...(result.markup === null ? [] : [["Total markup", result.markup]]),
    ["Total repayment", result.repayment],
    ["Estimated additional charges", result.charges],
    ["Total initial payment", result.initial],
    ["Total paid including upfront costs", result.total],
  ];
}

function ListingPrice({ onApply }) {
  const [url, setUrl] = useState("");
  const [carId, setCarId] = useState("");
  const [invalid, setInvalid] = useState(false);
  const { currentData: car, isFetching } = useGetSingleCarQuery(carId, {
    skip: !carId,
  });
  const price = Number(car?.price);
  return (
    <details className="mt-6 border-t border-slate-200 pt-4">
      <summary className="cursor-pointer text-sm font-semibold">
        Use a SELLO listing price
      </summary>
      <form
        className="mt-3 flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const match = url
            .trim()
            .match(
              /^(?:https?:\/\/(?:www\.)?sello\.pk)?\/(?:cars|car-details)\/([^/?#]+)/i,
            );
          const id = match ? extractCarIdFromSlug(match[1]) : "";
          setCarId(id || "");
          setInvalid(!id);
        }}
      >
        <input
          aria-label="SELLO listing URL"
          className={`${fieldClass} flex-1 basis-48`}
          value={url}
          onChange={(event) => {
            setUrl(event.target.value);
            setCarId("");
            setInvalid(false);
          }}
          placeholder="Paste a SELLO listing link"
        />
        <button className={button} type="submit">
          Find listing
        </button>
      </form>
      {invalid && (
        <p role="status" className="mt-2 text-sm">
          Enter a valid SELLO car listing link.
        </p>
      )}
      {carId &&
        (isFetching ? (
          <p role="status" className="mt-2 text-sm">
            Looking up listing…
          </p>
        ) : Number.isFinite(price) && price > 0 ? (
          <button
            type="button"
            className={`${button} mt-2`}
            onClick={() => onApply(String(price))}
          >
            Use {pkr(price)}
          </button>
        ) : (
          <p role="status" className="mt-2 text-sm">
            A listing price could not be loaded.
          </p>
        ))}
    </details>
  );
}

export default function CarLoanCalculator() {
  const { search } = useLocation();
  const [values, setValues] = useState(() => readScenario(search));
  const [scenarios, setScenarios] = useState([]);
  const [openFaqIndex, setOpenFaqIndex] = useState(null);
  const nextScenarioId = useRef(0);
  const [notice, setNotice] = useState("");
  const [shareUrl, setShareUrl] = useState("");
  const [budget, setBudget] = useState({
    income: "",
    expenses: "",
    reserve: "",
  });
  const { errors, result } = calculateScenario(values);
  const islamic = values.kind === "islamic";
  const percentageDown = values.downUnit === "percent";
  const sliderDown = Math.min(
    100,
    Math.max(0, Math.round(Number(values.down) || 0)),
  );
  const available = calculateBudget(
    budget.income,
    budget.expenses,
    budget.reserve,
  );
  const factor =
    result && !islamic
      ? paymentFactor(Number(values.rate), result.months)
      : null;
  const affordablePrincipal =
    factor && available !== null ? available / factor : null;
  const affordablePrice =
    affordablePrincipal === null
      ? null
      : values.downUnit === "percent"
        ? Number(values.down) < 100
          ? affordablePrincipal / (1 - Number(values.down) / 100)
          : null
        : affordablePrincipal + Number(values.down);

  const update = (key, value) => {
    setValues((previous) => ({ ...previous, [key]: value }));
    setNotice("");
    setShareUrl("");
  };
  const amount = (key, label, options = {}) => (
    <AmountField
      id={`loan-${key}`}
      label={label}
      value={values[key]}
      onChange={(value) => update(key, value)}
      error={errors[key]}
      {...options}
    />
  );
  const getLink = () => {
    const shared = new URL("/car-loan-calculator", window.location.origin);
    const { rental, finalPayment, rate, ...common } = values;
    shared.search = new URLSearchParams({
      ...common,
      ...(islamic ? { rental, finalPayment } : { rate }),
    }).toString();
    return shared.href;
  };
  const copyLink = async () => {
    const link = getLink();
    try {
      await navigator.clipboard.writeText(link);
      setNotice("Calculation link copied.");
    } catch {
      setShareUrl(link);
      setNotice("Copy the calculation link below.");
    }
  };
  const download = async () => {
    try {
      const { jsPDF } = await import("jspdf");
      const doc = new jsPDF();
      doc.setFontSize(19);
      doc.text("SELLO Car Financing Estimate", 18, 24);
      doc.setFontSize(11);
      doc.text(
        `${islamic ? "Islamic provider quote" : "Conventional reducing-balance financing"} | ${result.months} months`,
        18,
        36,
      );
      const rows = [["Monthly payment", result.monthly], ...resultRows(result)];
      rows.forEach(([label, value], index) => {
        doc.text(label, 18, 51 + index * 9);
        doc.text(pkr(value), 192, 51 + index * 9, { align: "right" });
      });
      doc.text(doc.splitTextToSize(DISCLAIMER.join("\n\n"), 174), 18, 149);
      doc.save("sello-car-financing-estimate.pdf");
    } catch {
      setNotice("The PDF could not be downloaded. Please try again.");
    }
  };

  return (
    <div className="bg-[#F6F7F9] text-[#0A1025]">
      <SEO
        {...CAR_LOAN_SEO}
        keywords="car loan calculator Pakistan,car installment calculator Pakistan,car finance calculator Pakistan,car financing calculator Pakistan,car loan installment calculator,monthly car installment calculator,car payment calculator Pakistan,car leasing calculator Pakistan,car loan calculator online,calculate car installment online,car financing in Pakistan,car installment plan Pakistan,monthly car payment Pakistan,car down payment calculator,car loan monthly payment calculator"
      />
      <PageHero
        backgroundImage={loanHeroImage}
        title={"Car Loan Calculator Pakistan: Estimate Your Monthly Car Instalment"}
        description={"Planning to get a car on a payment plan? We have a car loan calculator which will give you an idea of your monthly payment, down payment, financing amount and total repayment."}
      />

      <div className={`${pageContainer} grid gap-6 py-8`}>
        <div className="grid items-start gap-6 lg:grid-cols-[1.15fr_1fr]">
          <section className={panel} aria-labelledby="loan-inputs">
            <h2
              id="loan-inputs"
              className="flex items-center gap-2 text-xl font-bold"
            >
              <Calculator aria-hidden="true" className="h-5 w-5" /> Financing
              details
            </h2>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label
                  htmlFor="loan-kind"
                  className="mb-1.5 block text-sm font-semibold"
                >
                  Financing type
                </label>
                <select
                  id="loan-kind"
                  className={fieldClass}
                  value={islamic ? "islamic" : "conventional"}
                  onChange={(event) => update("kind", event.target.value)}
                >
                  <option value="conventional">Conventional financing</option>
                  <option value="islamic">Islamic financing</option>
                </select>
              </div>
              {amount("price", "Car price")}
              <div>
                <label
                  htmlFor="loan-years"
                  className="mb-1.5 block text-sm font-semibold"
                >
                  Financing tenure
                </label>
                <select
                  id="loan-years"
                  className={fieldClass}
                  value={values.years}
                  aria-invalid={!!errors.years}
                  onChange={(event) => update("years", event.target.value)}
                >
                  {[1, 2, 3, 4, 5].map((year) => (
                    <option key={year} value={year}>
                      {year} {year === 1 ? "year" : "years"}
                    </option>
                  ))}
                </select>
                {errors.years && (
                  <p className="mt-1 text-sm text-red-700">{errors.years}</p>
                )}
              </div>
              {amount("down", "Down payment", {
                suffix: percentageDown ? "%" : "PKR",
              })}
              <div>
                <label
                  htmlFor="loan-unit"
                  className="mb-1.5 block text-sm font-semibold"
                >
                  Down payment unit
                </label>
                <select
                  id="loan-unit"
                  className={fieldClass}
                  value={percentageDown ? "percent" : "cash"}
                  onChange={(event) => {
                    const downUnit = event.target.value;
                    const price = Number(values.price);
                    const down = Number(values.down);
                    const converted =
                      downUnit === "cash"
                        ? (price * down) / 100
                        : price > 0
                          ? (down * 100) / price
                          : NaN;
                    setValues((previous) => ({
                      ...previous,
                      downUnit,
                      down:
                        Number.isFinite(converted) && values.down
                          ? String(Number(converted.toFixed(6)))
                          : "",
                    }));
                    setNotice("");
                    setShareUrl("");
                  }}
                >
                  <option value="percent">Percentage (%)</option>
                  <option value="cash">Amount (PKR)</option>
                </select>
              </div>
              {percentageDown && (
                <div className="rounded-lg border border-primary-100 bg-primary-50 p-3 sm:col-span-2">
                  <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-sm">
                    <label htmlFor="loan-down-slider" className="font-semibold">
                      Adjust down payment
                    </label>
                    {!errors.price && !errors.down && (
                      <span className="font-semibold tabular-nums">
                        {pkr(
                          (Number(values.price) * Number(values.down)) / 100,
                        )}
                      </span>
                    )}
                  </div>
                  <input
                    id="loan-down-slider"
                    type="range"
                    min="0"
                    max="100"
                    step="1"
                    value={sliderDown}
                    onChange={(event) => update("down", event.target.value)}
                    aria-valuetext={`${sliderDown}% down payment`}
                    className="mt-2 block h-7 w-full cursor-pointer accent-primary-500"
                  />
                  <div
                    aria-hidden="true"
                    className="flex justify-between text-xs text-slate-600"
                  >
                    <span>0%</span>
                    <span>100%</span>
                  </div>
                </div>
              )}
              {islamic ? (
                <>
                  <p className="rounded-lg bg-primary-50 p-3 text-sm text-slate-700 sm:col-span-2">
                    Enter the monthly rental or payment from your provider’s
                    quote. This estimate assumes equal payments and adds any
                    quoted final payment. Ijarah and Diminishing Musharakah have
                    different terms.
                  </p>
                  {amount("rental", "Quoted monthly payment")}
                  {amount("finalPayment", "Quoted final payment (optional)", {
                    optional: true,
                  })}
                </>
              ) : (
                amount("rate", "Annual markup", { suffix: "%" })
              )}
              {amount("fee", "Processing fee (optional)", { optional: true })}
              {amount("insurance", "Upfront insurance / takaful (optional)", {
                optional: true,
              })}
            </div>
            <ListingPrice onApply={(price) => update("price", price)} />
          </section>

          <section className={panel} aria-labelledby="loan-result">
            <div className="rounded-xl bg-[#050B20] p-5 text-white">
              <h2
                id="loan-result"
                className="text-sm font-semibold text-slate-200"
              >
                {islamic
                  ? "Quoted monthly payment"
                  : "Estimated monthly instalment"}
              </h2>
              <p
                aria-live="polite"
                className="mt-2 break-words text-3xl font-bold tabular-nums text-primary-500 sm:text-4xl"
              >
                {result ? pkr(result.monthly) : "—"}
              </p>
              {result && (
                <p className="mt-1 text-sm text-slate-200">
                  {result.months} monthly payments
                </p>
              )}
            </div>
            {result ? (
              <dl className="mt-4 divide-y divide-slate-100 text-sm">
                {resultRows(result).map(([label, value]) => (
                  <div
                    key={label}
                    className="flex flex-wrap justify-between gap-x-3 gap-y-1 py-2.5"
                  >
                    <dt className="text-slate-600">{label}</dt>
                    <dd className="font-semibold tabular-nums">{pkr(value)}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="mt-4 text-sm text-slate-600">
                Complete the financing details to see your estimate.
              </p>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                className={button}
                disabled={!result || scenarios.length >= 3}
                onClick={() => {
                  const id = nextScenarioId.current++;
                  setScenarios((previous) => [
                    ...previous,
                    { id, values, result },
                  ]);
                  setNotice("Scenario added to the comparison below.");
                }}
              >
                <Plus aria-hidden="true" className="h-4 w-4" /> Save scenario
              </button>
              <button className={button} disabled={!result} onClick={copyLink}>
                <Copy aria-hidden="true" className="h-4 w-4" /> Copy link
              </button>
              <button
                className={button}
                disabled={!result}
                onClick={() =>
                  window.open(
                    `https://wa.me/?text=${encodeURIComponent(`SELLO car financing estimate: ${pkr(result.monthly)} per month. ${getLink()}`)}`,
                    "_blank",
                    "noopener,noreferrer",
                  )
                }
              >
                WhatsApp
              </button>
              <button className={button} disabled={!result} onClick={download}>
                <Download aria-hidden="true" className="h-4 w-4" /> PDF
              </button>
            </div>
            {notice && (
              <p role="status" className="mt-3 text-sm">
                {notice}
              </p>
            )}
            {shareUrl && (
              <input
                aria-label="Shareable calculation link"
                className={`${fieldClass} mt-2`}
                value={shareUrl}
                readOnly
                onFocus={(event) => event.target.select()}
              />
            )}
          </section>
        </div>

        <section className={panel} aria-labelledby="loan-compare">
          <h2 id="loan-compare" className="text-xl font-bold">
            {"Compare Financing Scenarios"}
          </h2>
          <div className="mt-3 space-y-3 text-sm leading-relaxed text-slate-700">
            <p>{"Save as many as three estimates to compare monthly payments and total cost of financing which varies by car price, down payment, markup rate and repayment period."}</p>
            <p>{"For instance compare a 30% down payment with a 40% to see how a larger initial outlay may in fact reduce the total interest you pay over time. Also you can look at a short term and long term loan tenure to see the trade off between more each month and in total how much you end up repaying."}</p>
          </div>
          {scenarios.length > 0 && (
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {scenarios.map(
                ({ id, values: saved, result: estimate }, index) => (
                  <article
                    key={id}
                    className="rounded-xl border border-slate-200 p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-semibold">Scenario {index + 1}</h3>
                      <button
                        type="button"
                        className="rounded-md p-2 hover:bg-slate-100"
                        aria-label={`Remove scenario ${index + 1}`}
                        onClick={() => {
                          setScenarios((previous) =>
                            previous.filter((scenario) => scenario.id !== id),
                          );
                          setNotice("");
                        }}
                      >
                        <X aria-hidden="true" className="h-4 w-4" />
                      </button>
                    </div>
                    <p className="text-sm text-slate-600">
                      {saved.kind === "islamic"
                        ? "Islamic quote"
                        : `${saved.rate}% annual markup`}{" "}
                      · {estimate.months} months
                    </p>
                    <p className="mt-3 text-xl font-bold">
                      {pkr(estimate.monthly)}
                      <span className="text-xs font-normal"> / month</span>
                    </p>
                    <p className="mt-2 text-sm">
                      Upfront {pkr(estimate.initial)}
                    </p>
                    <p className="text-sm">Total paid {pkr(estimate.total)}</p>
                    <button
                      type="button"
                      className={`${button} mt-3`}
                      onClick={() => {
                        setValues(saved);
                        setShareUrl("");
                        setNotice(
                          `Scenario ${index + 1} loaded into the calculator.`,
                        );
                        document.getElementById("loan-price")?.focus();
                      }}
                    >
                      Load scenario
                    </button>
                  </article>
                ),
              )}
            </div>
          )}
        </section>

        <section className={panel} aria-labelledby="loan-budget">
          <h2 id="loan-budget" className="text-xl font-bold">
            {"How Much Car Can I Afford?"}
          </h2>
          <div className="mt-3 space-y-3 text-sm leading-relaxed text-slate-700">
            <p>{"Before you apply for car financing, think about what you can afford on a monthly basis. Your monthly payment should fit into your post tax income which also includes your current debt payments and savings."}</p>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            {[
              ["income", "Monthly take-home income"],
              ["expenses", "Monthly expenses and debts"],
              ["reserve", "Monthly amount to set aside"],
            ].map(([key, label]) => (
              <AmountField
                key={key}
                id={`budget-${key}`}
                label={label}
                value={budget[key]}
                optional={key !== "income"}
                onChange={(value) =>
                  setBudget((previous) => ({ ...previous, [key]: value }))
                }
              />
            ))}
          </div>
          {available !== null && (
            <div
              className="mt-4 rounded-lg bg-slate-50 p-4 text-sm"
              aria-live="polite"
            >
              <p>
                Monthly amount available <strong>{pkr(available)}</strong>
              </p>
              {affordablePrice !== null && (
                <p className="mt-1">
                  Estimated car budget before fees{" "}
                  <strong>{pkr(affordablePrice)}</strong>
                </p>
              )}
            </div>
          )}
          {budget.income && available === null && (
            <p className="mt-3 text-sm text-red-700">
              Enter valid monthly amounts between zero and PKR 1 billion.
            </p>
          )}
        </section>

        <section className={panel} aria-labelledby="loan-banks">
          <h2 id="loan-banks" className="scroll-mt-28 text-xl font-bold">
            {"Compare Car Financing Options in Pakistan"}
          </h2>
          <div className="mt-3 space-y-3 text-sm leading-relaxed text-slate-700">
            <p>{"If you are a car buyer in Pakistan do a thorough research which goes beyond the advertised interest rate. Look into the down payment, financing limit, term of the loan, processing fees, insurance or takaful, what is involved in an early settlement and the eligibility criteria."}</p>
          </div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {banks.map((bank) => (
              <article
                key={bank.name}
                className="flex flex-col items-start rounded-2xl border border-slate-200 bg-white p-4 shadow-sm hover:border-primary-300 hover:shadow-lg focus-within:border-primary-300 focus-within:shadow-md motion-safe:transition-[transform,border-color,box-shadow] motion-safe:duration-200 motion-safe:hover:-translate-y-0.5"
              >
                <div className="mb-3 flex w-full items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-semibold">{bank.name}</h3>
                    <a
                      href={bank.link}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 inline-flex items-center gap-1 text-sm underline decoration-primary-500 underline-offset-4"
                    >
                      {bank.product}
                      <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
                    </a>
                    {bank.type && (
                      <p className="mt-2 w-fit rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700">
                        {bank.type}
                      </p>
                    )}
                  </div>
                  <img
                    src={bank.logo}
                    alt=""
                    width={96}
                    height={48}
                    loading="lazy"
                    decoding="async"
                    className="h-12 w-20 shrink-0 object-contain object-right-top sm:w-24"
                  />
                </div>
                <p className="text-sm leading-relaxed text-slate-700">
                  {bank.terms}
                </p>
              </article>
            ))}
          </div>
          <div className="mt-6 border-t border-slate-200 pt-5">
            <h3 className="font-semibold">{"Other Banks to Compare"}</h3>
            <div className="mt-3 space-y-3 text-sm leading-relaxed text-slate-700">
              <p>{"You also may reach out to BankIslami, Bank AL Habib, Bank of Punjab (BOP) and Dubai Islamic Bank (DIB) for information on their present car financing or leasing programs."}</p>
              <p>{"For each bank check to see what vehicle types (new or used) they finance and what the minimum equity required is, what the profit or markup rate is, what the processing fees are and the total repayment amount. Also note that not all banks offer the same vehicle types or financing terms."}</p>
            </div>
          </div>
        </section>

        <section className={panel} aria-labelledby="loan-rules">
          <h2 id="loan-rules" className="text-xl font-bold">
            {"Car Financing Rules in Pakistan"}
          </h2>
          <div className="mt-3 space-y-3 text-sm leading-relaxed text-slate-700">
            <p>{"The State Bank of Pakistan (SBP) issues prudential guidelines for auto financing. What also varies by vehicle type and current laws."}</p>
            <p>{"According to the published rules the general maximum auto financing term is:"}</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>{"Up to 5 years’ for vehicles up to 1000cc."}</li>
              <li>{"Up to 3 years for vehicles over 1000cc."}</li>
            </ul>
            <p>{"In 2021 SBP introduced a general minimum 30% down payment and an aggregate financing limit of PKR 3 million which had some exceptions for certain vehicle categories. We saw that for locally manufactured or assembled vehicles up to 1,000cc and also for locally manufactured or assembled electric vehicles."}</p>
            <p>{"These are regulatory requirements which do not guarantee bank approval of financing. Banks may add their own terms and will review each application separately."}</p>
          </div>
        </section>

        <section className={panel} aria-labelledby="loan-method">
          <h2 id="loan-method" className="scroll-mt-28 text-xl font-bold">
            {"How the Estimate Works"}
          </h2>
          <div className="mt-3 space-y-3 text-sm leading-relaxed text-slate-700">
            <p>{"The calculator determines monthly payments which are based on the car price, down payment, finance amount, annual rate and term."}</p>
            <p>{"For in the case of reducing balance finance the monthly payment is a result of the financed amount, the monthly interest rate and the number of monthly payments. Should the markup rate be zero the financed amount is split evenly among the repayment months."}</p>
            <p>{"A greater down payment reduces the financing amount. Also a longer term may reduce what you pay each month, but it may in the end increase the total interest you pay."}</p>
            <p>{"The at large payment includes the down payment and any processing fee or upfront insurance or takaful as put into the calculator. As for other repeat expenses they should be included in your monthly budget separately."}</p>
            <p>{"Important:  Islamic financing products may present rental and ownership payment structures in a different way. In the case of using this calculator for Islamic financing options, we present it as an indicative estimate only, not as a formal bank Ijarah or Diminishing Musharakah repayment plan. Please request the bank’s exact payment terms."}</p>
          </div>
        </section>

        <section className={panel} aria-labelledby="loan-browse">
          <h2 id="loan-browse" className="text-xl font-bold">
            {"Find Your Next Car on SELLO"}
          </h2>
          <div className="mt-3 space-y-3 text-sm leading-relaxed text-slate-700">
            <p>{"Looking for a car before you finance? Check out the options at SELLO and compare which model best fits your budget and requirements."}</p>
            <p>{"You can start with a car’s listed price in the finance calculator, also which is a good base to determine the up front costs and to compare different monthly payment options."}</p>
          </div>
          <Link to="/listings" className={`${primary} mt-5`}>
            {"Browse Cars on SELLO"}{" "}
            <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
          </Link>
        </section>

        <section aria-labelledby="loan-financing-guides">
          <h2 id="loan-financing-guides" className="mb-4 text-xl font-bold">
            {"Car Financing Guides"}
          </h2>
          <GuideCards posts={carLoanGuidePosts} />
        </section>

        <section className={panel} aria-labelledby="loan-disclaimer">
          <h2 id="loan-disclaimer" className="text-xl font-bold">
            {"Disclaimer"}
          </h2>
          <div className="mt-3 space-y-3 text-sm leading-relaxed text-slate-700">
            {DISCLAIMER.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
          </div>
        </section>
      </div>

      <section className="bg-white py-16" aria-labelledby="loan-faq">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
          <h2 id="loan-faq" className="mb-8 scroll-mt-28 text-3xl font-bold text-slate-900">
            Frequently Asked Questions About Car Loan Calculators in Pakistan
          </h2>
          <FaqAccordion
            items={loanFaqs}
            openIndex={openFaqIndex}
            onToggle={(index) =>
              setOpenFaqIndex((current) => (current === index ? null : index))
            }
          />
        </div>
      </section>
    </div>
  );
}
