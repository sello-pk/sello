const kinds = ["comprehensive", "third-party"];
const normalized = (value) => value.trim().toLowerCase();
const validNumber = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0;
const positive = (value) => validNumber(value) && value > 0;
const within = (value, min, max) => (min == null && max == null) ||
  (validNumber(value) && (min == null || value >= min) && (max == null || value <= max));
const matches = (value, options) => !options?.length || options.some((option) => normalized(option) === normalized(value));
const money = (value) => Math.round((value + Number.EPSILON) * 100) / 100;
const pakistanYear = (now) => Number(new Intl.DateTimeFormat("en", { year: "numeric", timeZone: "Asia/Karachi" }).format(now));

export const unavailableMessage = "An estimated premium is currently unavailable for this vehicle. Please check with an insurance provider for a confirmed quotation.";

export function validateInsuranceInput(input, now = new Date()) {
  const { insuranceType, make, model, year, city, engineCc, insuredValuePkr } = input ?? {};
  if (!kinds.includes(insuranceType)) return { error: "Choose an insurance type." };
  for (const [label, value] of [["make", make], ["model", model], ["city", city]]) {
    if (typeof value !== "string" || !value.trim() || value.trim().length > 80) return { error: `Enter a valid ${label}.` };
  }
  if (!Number.isInteger(year) || year < 1886 || year > pakistanYear(now) + 1) return { error: "Choose a valid model year." };
  if (engineCc != null && (!Number.isInteger(engineCc) || engineCc < 0 || engineCc > 20000)) {
    return { error: "Enter a valid engine capacity in CC." };
  }
  if ((insuranceType === "comprehensive" || insuredValuePkr != null) &&
      (!positive(insuredValuePkr) || insuredValuePkr > 1_000_000_000)) {
    return { error: "Enter a valid insured vehicle value in PKR." };
  }
  return { value: { insuranceType, make: make.trim(), model: model.trim(), city: city.trim(), year, engineCc, insuredValuePkr } };
}

export function isInsuranceSource(url) {
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}

export function estimateInsurance(input, rates, companies, now = new Date()) {
  const age = Math.max(0, pakistanYear(now) - input.year);
  const quotes = rates.flatMap((rate) => {
    const company = companies.get(rate.companySlug);
    const verified = Date.parse(rate.lastVerifiedAt);
    const effective = Date.parse(rate.effectiveAt);
    const expiry = rate.expiresAt == null ? Infinity : Date.parse(rate.expiresAt);
    if (!company || rate.active !== true || rate.verificationStatus !== "verified" ||
        rate.vehicleCategory !== "Car" || rate.insuranceType !== input.insuranceType ||
        !isInsuranceSource(rate.sourceUrl) || !(verified <= now) || !(effective <= now && expiry > now) ||
        !matches(input.make, rate.makes) || !matches(input.model, rate.models) || !matches(input.city, rate.cities) ||
        !within(input.engineCc, rate.minEngineCc, rate.maxEngineCc) ||
        !within(age, rate.minVehicleAge, rate.maxVehicleAge) ||
        !within(input.year, rate.minModelYear, rate.maxModelYear) ||
        !within(input.insuredValuePkr, rate.minInsuredValue, rate.maxInsuredValue)) return [];

    const percentage = input.insuranceType === "comprehensive";
    if (percentage ? rate.method !== "percentage" || !positive(rate.ratePercent) ||
        rate.ratePercent > 100 || !positive(input.insuredValuePkr)
      : rate.method !== "fixed" || !positive(rate.fixedPremiumPkr)) return [];

    if ((rate.trackerRequired === true && !validNumber(rate.trackerPkr)) ||
        (rate.trackerPkr != null && (!validNumber(rate.trackerPkr) || typeof rate.trackerRequired !== "boolean")) ||
        (rate.feePkr != null && !validNumber(rate.feePkr)) ||
        (rate.taxPercent != null && (!validNumber(rate.taxPercent) || rate.taxPercent > 100 ||
          (rate.taxPercent > 0 && !["base", "base-plus-required-charges"].includes(rate.taxBasis))))) return [];

    const base = money(percentage ? input.insuredValuePkr * rate.ratePercent / 100 : rate.fixedPremiumPkr);
    const tracker = rate.trackerRequired ? rate.trackerPkr : 0;
    const fees = rate.feePkr ?? 0;
    const taxable = rate.taxBasis === "base-plus-required-charges" ? base + tracker + fees : base;
    const tax = rate.taxPercent == null ? null : money(taxable * rate.taxPercent / 100);
    return [{
      id: String(rate._id),
      company: company.name,
      method: rate.method,
      ratePercent: percentage ? rate.ratePercent : null,
      base,
      tracker: rate.trackerRequired ? tracker : null,
      optionalTracker: rate.trackerRequired === false ? rate.trackerPkr ?? null : null,
      fees: rate.feePkr ?? null,
      tax,
      annualPremium: money(base + tracker + fees + (tax ?? 0)),
      deductible: rate.deductible,
      coverage: rate.coverage,
      sourceUrl: rate.sourceUrl,
      lastVerifiedAt: rate.lastVerifiedAt,
    }];
  }).sort((a, b) => a.annualPremium - b.annualPremium);

  return quotes.length
    ? { quotes, lowest: quotes[0].annualPremium, highest: quotes.at(-1).annualPremium }
    : { quotes, message: unavailableMessage };
}
