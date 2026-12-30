import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertCircle, ArrowRight, Brain, CheckCircle, CheckCircle2, ChevronDown, ChevronLeft, ChevronUp, Loader2, Tag, TrendingDown, TrendingUp } from "lucide-react";
import CreatableSelect from "react-select/creatable";
import Select from "react-select";
import toast from "react-hot-toast";
import { API_BASE_URL } from "../../../redux/config";
import { useCarCategories } from "../../../hooks/useCarCategories";
import { useCreateValuationMutation } from "../../../redux/services/api";
import { trackEvent } from "../../../utils/analyticsEvents";
import { capitalize } from "../../../utils/formatters";
import { isAuthenticated } from "../../../utils/tokenManager";

/** The estimator for every vehicle that is not a Car. It looks and works like the Car estimator, which stays as it was. Only the questions differ. */
export const estimatorCategories = [["Car", "Car"], ["Bike", "Bike"], ["E-bike", "E-Bike"], ["Farm", "Tractor and farm"], ["Bus", "Bus"], ["Truck", "Truck"], ["Van", "Van"]];

const list = (...values) => values.map((value) => [value, value.charAt(0).toUpperCase() + value.slice(1)]);
const ask = (step, label, rest = {}) => ({ step, label, ...rest });
const number = (step, label, hint, rest) => ask(step, label, { type: "number", hint, ...rest });
const accident = ask(3, "Accident History", { options: list("none", "minor", "major") });
const engineWork = ask(3, "Engine Condition", { options: [["original", "Good, original engine"], ["overhauled", "Overhauled"], ["needs work", "Needs work"]] });
const tyres = ask(3, "Tyre Condition", { options: list("good", "worn") });
const airConditioner = ask(3, "Air Conditioner", { options: list("working", "not working", "not fitted") });
const city = "Registration City";
/** The keys and values are the same as VALUATION_CATEGORIES on the server. */
const categories = {
  Bike: { example: "CD 70", condition: "Condition", usage: "Mileage (Kilometres)", usageNeeded: true, questions: { engineCc: number(2, "Engine Capacity (CC)", "e.g., 70 or 125", { needed: true }), engineWork, accident } },
  "E-bike": { example: "", usage: "Mileage (Kilometres)", questions: { batteryHealth: ask(2, "Battery Health", { needed: true, options: list("80 to 100%", "60 to 79%", "below 60%") }), batterySize: ask(2, "Battery Capacity / Size", { hint: "e.g., 72V 32Ah or 2.3 kWh" }),
    charger: ask(2, "Charger Included", { options: list("yes", "no") }), rangeKm: number(2, "Range on one charge (Kilometres)", "e.g., 80"), accident } },
  Farm: { example: "", usage: "Total Working Hours (Hours)", usageNeeded: true, usageHelp: "The total operating hours of the tractor since it was new. Read them from the hour meter on the dashboard.",
    questions: { drive: ask(2, "Drive Type", { needed: true, options: [["2 wheel drive", "2WD"], ["4 wheel drive", "4WD"]] }), horsepower: number(2, "Horsepower (HP)", "e.g., 50"), engineWork, tyres, hydraulics: ask(3, "Hydraulics", { options: list("working", "not working") }) } },
  Bus: { example: "", variant: true, usage: "Mileage (Kilometres)", usageNeeded: true, condition: "Vehicle Condition", questions: { body: ask(2, "Body Type", { needed: true, options: list("coaster or mini bus", "city bus", "coach", "sleeper", "school bus", "other") }),
    seats: number(2, "Seats", "e.g., 29"), bodyRebuilt: ask(3, "Body Work", { options: list("factory body", "rebuilt body") }), airConditioner, engineWork, tyres } },
  Truck: { example: "", variant: true, usage: "Mileage (Kilometres)", usageNeeded: true, questions: { body: ask(2, "Body / Truck Type", { needed: true, options: list("flatbed", "container", "dumper", "tanker", "refrigerated", "other") }),
    payloadTons: number(2, "Load Capacity (Tons)", "e.g., 5"), axles: number(2, "Axles", "e.g., 2"), engineWork, tyres, accident } },
  Van: { example: "", variant: true, usage: "Mileage (Kilometres)", usageNeeded: true, questions: { body: ask(2, "Body Type / Van Type", { needed: true, options: list("carry van", "passenger van", "cargo van", "high roof", "other") }),
    seats: number(2, "Seats", "e.g., 7"), transmission: ask(2, "Transmission", { options: list("manual", "automatic") }), airConditioner, engineWork, accident } },
};
const conditions = [["excellent", "Excellent"], ["good", "Good"], ["fair", "Fair"], ["needs repair", "Needs repair"]];

const stepMeta = [{ id: 1, label: "Make" }, { id: 2, label: "Specs" }, { id: 3, label: "Condition" }, { id: 4, label: "Review" }];
const customTheme = (theme) => ({ ...theme, colors: { ...theme.colors, primary: "var(--primary-500, #3b82f6)", primary75: "var(--primary-500-75, rgba(59, 130, 246, 0.75))", primary50: "var(--primary-500-50, rgba(59, 130, 246, 0.5))", primary25: "var(--primary-500-25, rgba(59, 130, 246, 0.25))" } });
const selectStyles = {
  control: (base, state) => ({ ...base, minHeight: "48px", height: "48px", borderRadius: "12px", borderColor: state.isFocused ? "var(--primary-500, #3b82f6)" : "#d1d5db",
    boxShadow: state.isFocused ? "0 0 0 2px var(--primary-500-25, rgba(59,130,246,0.25))" : "none", "&:hover": { borderColor: "var(--primary-500, #3b82f6)" } }),
  menu: (base) => ({ ...base, zIndex: 9999 }), menuPortal: (base) => ({ ...base, zIndex: 9999 }),
};
const inputClass = "h-12 w-full rounded-xl border border-gray-300 px-3 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary-500/30 focus:border-primary-500";
const card = "rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-6";
const looseText = (value) => String(value || "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
/** The catalogue writes "Cd70" or "Ys125". People know them as CD 70 and YS 125. */
const vehicleName = (name) => capitalize(name).replace(/^([a-z]{1,3})[ -]?(\d{2,4})\b/i, (_, letters, digits) => `${letters.toUpperCase()} ${digits}`);
const pkr = (value) => { const amount = Math.round(Number(value) || 0); return amount >= 100000 ? `PKR ${(amount / 100000).toLocaleString("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Lakh` : `PKR ${amount.toLocaleString("en-PK")}`; };

export const EstimatorCategoryPicker = ({ value, onChange }) => (
  <fieldset className={`${card} mb-4`}>
    <legend className="sr-only">Vehicle category</legend>
    <p className="mb-3 font-bold text-[#0B1736]">What kind of vehicle is it?</p>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">{estimatorCategories.map(([id, text]) => (
      <label key={id} className={`flex min-h-11 cursor-pointer items-center justify-center rounded-lg border px-3 py-2 text-center text-sm font-semibold focus-within:ring-2 focus-within:ring-primary-500 ${value === id ? "border-[#0B1736] bg-[#0B1736] text-white" : "border-gray-300 bg-white text-[#0B1736] hover:bg-[#EEEDFE]"}`}>
        <input type="radio" name="estimator-category" className="sr-only" checked={value === id} onChange={() => onChange(id)} />{text}</label>))}</div>
  </fieldset>
);

const Field = ({ id, label, needed, help, children }) => <div><label htmlFor={id} className="block text-sm font-medium text-gray-700 mb-1">{label} {needed && <span className="text-red-500">*</span>}</label>{children}{help && <p className="mt-1 text-xs text-gray-600">{help}</p>}</div>;
const Pick = ({ id, options, value, onChange, ...rest }) => {
  const Chosen = rest.formatCreateLabel ? CreatableSelect : Select;
  return <Chosen inputId={id} options={options} value={options.find((option) => option.value === value) || (value ? { value, label: value } : null)} onChange={(option) => onChange(option?.value || "")} isClearable isSearchable
    theme={customTheme} styles={selectStyles} menuPortalTarget={document.body} filterOption={(option, text) => !text || looseText(option.label).includes(looseText(text)) || Boolean(option.data.__isNew__)} {...rest} />;
};
const empty = { make: "", model: "", variant: "", year: "", usage: "", condition: "", registrationCity: "", details: {} };

export const VehicleEstimatorForm = ({ category, onEstimate }) => {
  const navigate = useNavigate();
  const rules = categories[category];
  const { makes, years, cities, getModelsByMake, isLoading } = useCarCategories(category);
  const [step, setStep] = useState(1);
  const [form, setForm] = useState(empty);
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState("");
  const [create, { isLoading: working }] = useCreateValuationMutation();
  const maxYear = new Date().getFullYear() + 1;
  const set = (change) => { setForm((old) => ({ ...old, ...change })); setFailure(""); setErrors({}); };
  const setDetail = (key, value) => set({ details: { ...form.details, [key]: value } });

  const make = makes.find(({ name }) => looseText(name) === looseText(form.make));
  const makeOptions = useMemo(() => makes.map(({ name }) => ({ value: name, label: capitalize(name) })), [makes]);
  const modelOptions = useMemo(() => [...new Map(((make && getModelsByMake?.[make._id]) || []).map(({ name }) => [looseText(name), { value: name, label: vehicleName(name) }])).values()], [make, getModelsByMake]);
  const yearOptions = useMemo(() => years.map(({ name }) => ({ value: name, label: name })), [years]);
  const cityOptions = useMemo(() => [...new Set(cities.map(({ name }) => name))].map((name) => ({ value: name, label: name })), [cities]);
  const typed = (text, _value, options) => text.trim().length > 0 && text.trim().length <= 60 && /[\p{L}\p{N}]/u.test(text) && !options.some((option) => looseText(option.label) === looseText(text));

  /** The same check for Next, for the review step and before sending. The server checks everything again. */
  const problems = (upTo) => {
    const found = {}, year = Number(form.year), usage = Number(form.usage);
    if (upTo >= 1) {
      if (!form.make) found.make = "Make is required"; if (!form.model) found.model = "Model is required";
      if (!form.year) found.year = "Year is required"; else if (!Number.isInteger(year) || year < 1960 || year > maxYear) found.year = `Year must be between 1960 and ${maxYear}`;
    }
    if (upTo >= 2 && (form.usage === "" ? rules.usageNeeded : !(Number.isInteger(usage) && usage >= 0 && usage <= 3000000))) found.usage = form.usage === "" ? `${rules.usage} is required` : `${rules.usage} must be a number from 0 to 3,000,000`;
    for (const [key, item] of Object.entries(rules.questions)) if (item.step <= upTo) {
      if (!form.details[key]) { if (item.needed) found[key] = `${item.label} is required`; } else if (item.type === "number" && !(Number(form.details[key]) > 0)) found[key] = `${item.label} must be a number above 0`;
    }
    if (upTo >= 3 && !form.condition) found.condition = `${rules.condition || "Overall Condition"} is required`;
    return found;
  };
  const next = () => {
    const found = problems(step);
    setErrors(found);
    if (Object.keys(found).length) return toast.error("Please complete required fields before continuing.");
    if (step === 1) trackEvent("estimator_start", { vehicle_type: category });
    setStep(step + 1);
  };
  const submit = async (event) => {
    event?.preventDefault();
    if (step < 4) return next();
    if (!isAuthenticated()) return navigate("/login");
    const found = problems(3);
    setErrors(found);
    if (Object.keys(found).length) return toast.error("Please fix required fields before estimating.");
    setFailure("");
    try {
      const details = Object.fromEntries(Object.entries(form.details).filter(([, value]) => value));
      const saved = await create({ category, make: form.make, model: form.model, ...(rules.variant && form.variant.trim() && { variant: form.variant.trim() }), year: Number(form.year), usage: form.usage === "" ? null : Number(form.usage), condition: form.condition, registrationCity: form.registrationCity, details }).unwrap();
      const record = saved?.data || saved;
      if (record.insufficient) return setFailure(record.message);
      const { estimation, vehicleData } = record;
      if (!estimation) throw new Error("Invalid answer");
      onEstimate({ category, min: estimation.minPrice, max: estimation.maxPrice, average: estimation.averagePrice, confidence: estimation.confidenceScore, summary: estimation.analysisSummary, isAIPowered: estimation.isAIPowered || false,
        guidance: estimation.guidance, marketContext: estimation.marketContext || null, formData: vehicleData });
      toast.success("Analysis complete!");
    } catch (error) {
      if (error?.status === 401) return navigate("/login");
      const message = typeof error?.data?.message === "string" ? error.data.message : "";
      setFailure(error?.status === "FETCH_ERROR" ? "Couldn't reach the estimator service. Please check your connection and try again." : message || "Failed to analyze the vehicle value. Please try again.");
    }
  };

  const question = ([key, item]) => <Field key={key} id={`q-${key}`} label={item.label} needed={item.needed}>
    {item.options ? <Pick id={`q-${key}`} options={item.options.map(([value, text]) => ({ value, label: text }))} value={form.details[key]} onChange={(value) => setDetail(key, value)} placeholder={item.needed ? "Select" : "Not sure"} isSearchable={false} />
      : <input id={`q-${key}`} type={item.type || "text"} min={item.type && 0} step={item.type && "any"} maxLength={40} inputMode={item.type && "decimal"} placeholder={item.hint} className={inputClass} value={form.details[key] || ""} onChange={(event) => setDetail(key, event.target.value)} />}</Field>;
  const asked = (at) => Object.entries(rules.questions).filter(([, item]) => item.step === at);
  const shown = (key, item) => item.options?.find(([value]) => value === form.details[key])?.[1] || form.details[key];
  const review = [["Make", capitalize(form.make)], ["Model", vehicleName(form.model)], ...(rules.variant && form.variant ? [["Variant", form.variant]] : []), ["Year", form.year], [rules.usage, form.usage && Number(form.usage).toLocaleString("en-PK")],
    ...Object.entries(rules.questions).map(([key, item]) => [item.label, shown(key, item)]), [rules.condition || "Overall Condition", conditions.find(([value]) => value === form.condition)?.[1]], [city, form.registrationCity]].filter(([, value]) => value);

  return (
    <form onSubmit={submit} noValidate className="w-full max-w-8xl mx-auto px-0 pb-8">
      <div className="bg-white border border-gray-200 rounded-2xl p-4 sm:p-5 mb-4 shadow-sm">
        <div className="flex items-center justify-center gap-2 text-gray-700 mb-4"><Brain className="w-5 h-5 text-primary-500" /><span className="font-semibold text-sm sm:text-base">AI-Powered Estimation</span></div>
        <div className="flex items-center justify-between gap-2">{stepMeta.map((s) => <div key={s.id} className="flex flex-col items-center flex-1" aria-current={s.id === step ? "step" : undefined}>
          <div className={`w-8 h-8 sm:w-10 sm:h-10 rounded-full flex items-center justify-center font-bold text-xs sm:text-sm transition-all ${s.id === step ? "bg-primary-500 text-white" : s.id < step ? "bg-green-500 text-white" : "bg-gray-100 text-gray-600"}`}>{s.id < step ? <CheckCircle2 className="w-4 h-4" /> : s.id}</div>
          <span className="text-[10px] sm:text-xs text-gray-600 mt-2">{s.label}</span></div>)}</div>
        <div className="mt-4 h-2 bg-gray-100 rounded-full overflow-hidden"><div className="h-full bg-primary-500 transition-all duration-300" style={{ width: `${(step / stepMeta.length) * 100}%` }} /></div>
      </div>

      <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-4 sm:p-6">
        {step === 1 && <div className="space-y-4"><h2 className="text-2xl font-bold text-gray-900">Vehicle Basics</h2>
          <p className="text-gray-600 text-sm">Select make, model and year. If yours is not in the list, type its name.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field id="vehicle-make" label="Make" needed><Pick id="vehicle-make" options={makeOptions} value={make?.name || form.make} isLoading={isLoading} placeholder="Select or type make" formatCreateLabel={(text) => `Use "${text.trim()}"`} isValidNewOption={typed} onChange={(value) => set({ make: value.trim(), model: "", variant: "" })} /></Field>
            <Field id="vehicle-model" label="Model" needed><Pick key={form.make} id="vehicle-model" options={modelOptions} value={form.model} isDisabled={!form.make} placeholder={!form.make ? "Select make first" : `Select or type model${rules.example ? `, e.g., ${rules.example}` : ""}`} noOptionsMessage={() => "Type the model name"} formatCreateLabel={(text) => `Use "${text.trim()}"`} isValidNewOption={typed} onChange={(value) => set({ model: value.trim() })} /></Field>
            <Field id="vehicle-year" label="Year" needed><Pick id="vehicle-year" options={yearOptions} value={form.year} placeholder="Select year" formatCreateLabel={(text) => `Use ${text.trim()}`} isValidNewOption={(text) => /^\d{4}$/.test(text.trim()) && Number(text) >= 1960 && Number(text) <= maxYear && !yearOptions.some(({ value }) => value === text.trim())} onChange={(value) => set({ year: value.trim() })} /></Field>
            {rules.variant && <Field id="vehicle-variant" label="Variant (optional)"><input id="vehicle-variant" type="text" maxLength={60} className={inputClass} value={form.variant} onChange={(event) => set({ variant: event.target.value })} /></Field>}
          </div></div>}
        {step === 2 && <div className="space-y-4"><h2 className="text-2xl font-bold text-gray-900">Specs & Usage</h2>
          <p className="text-gray-600 text-sm">Fields with a star are needed. The other answers make the estimate better.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field id="vehicle-usage" label={rules.usage} needed={rules.usageNeeded} help={rules.usageHelp}><input id="vehicle-usage" type="number" min="0" max="3000000" inputMode="numeric" placeholder={category === "Farm" ? "e.g., 3500" : "e.g., 25000"} className={inputClass} value={form.usage} onChange={(event) => set({ usage: event.target.value })} /></Field>
            {asked(2).map(question)}
            <Field id="vehicle-city" label={`${city} (optional)`}><Pick id="vehicle-city" options={cityOptions} value={form.registrationCity} onChange={(value) => set({ registrationCity: value })} placeholder="Select registration city" /></Field>
          </div></div>}
        {step === 3 && <div className="space-y-4"><h2 className="text-2xl font-bold text-gray-900">Condition Details</h2>
          <p className="text-gray-600 text-sm">Rate the key areas that affect valuation.</p>
          <div className="rounded-2xl border border-gray-200 bg-gray-50/70 p-4 sm:p-5"><div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field id="vehicle-condition" label={rules.condition || "Overall Condition"} needed><Pick id="vehicle-condition" options={conditions.map(([value, text]) => ({ value, label: text }))} value={form.condition} onChange={(value) => set({ condition: value })} placeholder="Select condition" isSearchable={false} /></Field>
            {asked(3).map(question)}</div></div></div>}
        {step === 4 && <div className="space-y-4"><h2 className="text-2xl font-bold text-gray-900">Review & Estimate</h2>
          <p className="text-gray-600 text-sm">Review your inputs and generate AI valuation.</p>
          <div className="rounded-xl border border-blue-200 bg-blue-50 p-4"><div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">{review.map(([label, value]) => <div key={label} className="break-words"><span className="text-blue-700">{label}:</span> <span className="font-semibold">{value}</span></div>)}</div></div></div>}

        <div className="mt-6 flex gap-3">
          {step > 1 && <button type="button" disabled={working} onClick={() => { setErrors({}); setFailure(""); setStep(step - 1); }} className="h-11 px-4 sm:px-6 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 font-medium inline-flex items-center gap-2"><ChevronLeft className="w-4 h-4" />Back</button>}
          <button type="submit" disabled={working} className="h-11 flex-1 rounded-lg bg-primary-500 text-white hover:opacity-90 font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60">
            {step < 4 ? <>Next<ArrowRight className="w-4 h-4" /></> : working ? <><Loader2 className="w-5 h-5 animate-spin" />Analyzing...</> : <>Get AI-Powered Valuation<ArrowRight className="w-4 h-4" /></>}</button>
        </div>
        {working && <p role="status" className="mt-3 text-center text-sm text-gray-600">Checking prices in Pakistan. This can take up to one minute.</p>}
        {Object.keys(errors).length > 0 && <div role="alert" className="mt-4 bg-red-50 border border-red-200 rounded-lg p-4"><p className="font-medium text-red-800 mb-2 text-sm">Please fix the following:</p><ul className="space-y-1 text-sm text-red-700">{Object.entries(errors).map(([key, error]) => <li key={key}>• {error}</li>)}</ul></div>}
        {failure && !working && <div role="alert" className="mt-4 bg-red-50 border border-red-200 rounded-lg p-4 text-sm text-red-700"><p className="mb-1 flex items-center gap-2 font-medium text-red-800"><AlertCircle className="h-4 w-4 shrink-0" />No estimate yet</p><p>{failure}</p>
          <button type="button" onClick={() => submit()} className="mt-3 min-h-11 rounded-lg border border-red-300 bg-white px-4 font-semibold text-red-800 hover:bg-red-50">Try again</button></div>}
      </div>
    </form>
  );
};

const Heading = ({ color, children }) => <h3 className="mb-3 flex items-center gap-3 font-bold text-gray-900"><span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${color}`}><span className="h-4 w-4 rounded-full bg-white" /></span>{children}</h3>;
const Rows = ({ rows }) => <div className="rounded-xl border border-gray-200 bg-gray-50/80 px-4 text-sm">{rows.map(([label, value]) => <div key={label} className="flex justify-between gap-3 border-b border-gray-200 py-3 last:border-b-0"><span className="text-gray-600">{label}</span><span className="text-right font-bold text-gray-900">{value}</span></div>)}</div>;
const Bars = ({ rows }) => { const top = Math.max(...rows.map(({ value }) => value)); return <div className="flex items-end gap-2 overflow-x-auto rounded-xl border border-gray-200 bg-white p-4">{rows.map((row, i) => <div key={row.label} className="flex min-w-[4.5rem] flex-1 flex-col items-center gap-1 text-center">
  <span className="text-xs font-semibold text-gray-800">{pkr(row.value).replace("PKR ", "")}</span><div className={`w-full rounded-t-lg ${i === rows.length - 1 ? "bg-primary-500" : "bg-primary-300"}`} style={{ height: `${Math.max(12, (row.value / top) * 110)}px` }} /><span className="text-xs text-gray-600">{row.label}</span></div>)}</div>; };

/** How prices of this model move: by model year from the prices found, and over time from earlier SELLO estimates. */
export const VehicleTrends = ({ result }) => {
  const { byYear = [], trend } = result.guidance || {}, { make, model, year } = result.formData;
  const [history, setHistory] = useState(null);
  useEffect(() => {
    let current = true;
    fetch(`${API_BASE_URL}/tools/trends?${new URLSearchParams({ category: result.category, make, model, year })}`).then((response) => response.ok ? response.json() : null).then((answer) => { if (current && answer?.success) setHistory(answer.data); }).catch(() => {});
    return () => { current = false; };
  }, [result.category, make, model, year]);
  return <div className="space-y-4"><Heading color="bg-blue-500">Price trends</Heading>
    {trend && <p className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-800">{trend} <span className="text-blue-700">(AI market note)</span></p>}
    {byYear.length > 1 && <><p className="text-sm text-gray-600">Usual asking price of this model by model year.</p><Bars rows={byYear.slice(-8).map((row) => ({ label: String(row.year), value: row.price }))} /></>}
    {history && <p className="flex items-center gap-2 rounded-xl border border-gray-200 bg-gray-50 p-4 text-sm text-gray-700">{history.isPositive ? <TrendingUp className="h-4 w-4 shrink-0 text-green-600" /> : <TrendingDown className="h-4 w-4 shrink-0 text-red-600" />}SELLO estimates for this model changed by {history.percentage} over {history.dataPoints} estimates.</p>}
    {!trend && byYear.length < 2 && !history && <p className="text-sm text-gray-600">There are not enough prices of this model yet to show a trend.</p>}</div>;
};

export const VehicleResale = ({ result }) => {
  const { future = [], futureNote } = result.guidance || {};
  return <div className="space-y-4"><Heading color="bg-green-500">Value if you sell later</Heading>
    {future.length > 0 ? <><Bars rows={[{ label: "Today", value: result.average }, ...future.map((row) => ({ label: `${row.years} ${row.years === 1 ? "year" : "years"}`, value: row.value }))]} /><Rows rows={future.map((row) => [`In ${row.years} ${row.years === 1 ? "year" : "years"}`, `About ${pkr(row.value)}`])} /></> : null}
    <p className="text-sm text-gray-600">{futureNote} Inflation, new taxes and new models are not included.</p></div>;
};

// The same four tabs as the Car result. Trends and Resale are at the top of the page, also like the Car.
const tabs = [["summary", "Summary", "bg-blue-500"], ["condition", "Condition", "bg-green-500"], ["basis", "Basis", "bg-orange-500"], ["tips", "Tips", "bg-purple-500"]];
/** How an answer about the condition is shown on the Condition tab. It is a picture of the answers and does not change the price. */
const scores = {
  overall: { excellent: 95, good: 85, fair: 75, "needs repair": 60 }, engineWork: { original: 90, overhauled: 75, "needs work": 60 }, tyres: { good: 85, worn: 70 }, batteryHealth: { "80 to 100%": 90, "60 to 79%": 75, "below 60%": 50 },
  accident: { none: 95, minor: 75, major: 60 }, airConditioner: { working: 90, "not working": 60 }, hydraulics: { working: 90, "not working": 60 }, bodyRebuilt: { "factory body": 90, "rebuilt body": 75 },
};
const shortNames = { overall: "Overall", engineWork: "Engine", tyres: "Tyres", batteryHealth: "Battery", accident: "Accident", airConditioner: "AC", hydraulics: "Hydraulics", bodyRebuilt: "Body" };
const ConditionTab = ({ data, rules }) => {
  const [all, setAll] = useState(false);
  const rows = Object.entries(scores).map(([key, values]) => {
    const answer = key === "overall" ? data.overallCondition : data.details?.[key], options = key === "overall" ? conditions : rules?.questions[key]?.options;
    return { key, score: values[answer], text: options?.find(([value]) => value === answer)?.[1] };
  }).filter(({ score, text }) => score && text);
  return <div className="space-y-4">
    <div className="mb-4 flex items-center justify-between"><h3 className="font-semibold text-gray-900">Condition Breakdown</h3>
      <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="flex min-h-11 items-center gap-1 text-sm text-primary-600 hover:text-primary-700">{all ? "Show Less" : "Show All"}{all ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}</button></div>
    <div className="grid grid-cols-2 gap-4 md:grid-cols-4">{rows.map(({ key, score }) => <div key={key} className="text-center">
      <div className="relative mb-2 inline-flex h-16 w-16 items-center justify-center"><svg aria-hidden="true" className="h-16 w-16 -rotate-90 transform"><circle cx="32" cy="32" r="28" stroke="#e5e7eb" strokeWidth="8" fill="none" />
        <circle cx="32" cy="32" r="28" stroke={score >= 85 ? "#10b981" : score >= 75 ? "#f59e0b" : "#ef4444"} strokeWidth="8" fill="none" strokeDasharray={`${(score / 100) * 176} 176`} /></svg><div className="absolute text-sm font-bold">{score}%</div></div>
      <div className="text-sm font-medium text-gray-900">{shortNames[key]}</div></div>)}</div>
    {all && <div className="mt-6 space-y-3 border-t pt-4">{rows.map(({ key, score, text }) => <div key={key} className="flex items-center justify-between rounded-lg bg-gray-50 p-3"><div><div className="font-medium text-gray-900">{shortNames[key]}</div><div className="text-xs text-gray-600">{text}</div></div><div className="text-sm font-medium text-gray-700">{score}%</div></div>)}</div>}
    <p className="text-sm text-gray-600">This shows the condition you entered. An inspection can confirm it.</p></div>;
};
const tips = (category) => [
  category === "E-bike" ? ["Look after the battery", "and keep the original charger with the bike."] : ["Regular maintenance", "to keep the engine in good condition. Keep the service bills."],
  ["Repair small body and paint marks", "to improve how the vehicle looks to a buyer."],
  category === "Farm" ? ["Check tyres and hydraulics", "and repair them before you show the tractor."] : ["Check tyres, brakes and lights", "and repair them before you show the vehicle."],
  ["Keep the papers ready", "such as registration, token tax and biometric verification."],
];
export const VehicleEstimatorResult = ({ result, onSave, onSell }) => {
  const [tab, setTab] = useState("summary");
  const { changes = [], prices = [] } = result.guidance || {}, data = result.formData, rules = categories[result.category];
  const confidence = result.confidence || 0, level = confidence >= 85 ? "High" : confidence >= 75 ? "Medium" : "Low";
  const unit = data.usageUnit || "km";
  const specs = [data.year, data.mileage != null && `${Number(data.mileage).toLocaleString("en-PK")} ${unit}`, data.registrationCity,
    ...Object.entries(rules?.questions || {}).filter(([key, item]) => item.step === 2 && data.details?.[key]).map(([key, item]) => `${item.label}: ${item.options?.find(([value]) => value === data.details[key])?.[1] || data.details[key]}`)].filter(Boolean);
  const boxes = [["Low", result.min, "Conservative", "bg-red-50/40 border-red-100", "text-red-700", "text-red-800", "text-red-600"], ["Average", result.average, "Most Likely", "bg-amber-50/50 border-yellow-100", "text-yellow-700", "text-yellow-800", "text-yellow-700"], ["High", result.max, "Optimistic", "bg-green-50/50 border-green-100", "text-green-700", "text-green-800", "text-green-700"]];
  return (
    <section aria-label="Estimate" className="bg-white rounded-2xl shadow-md border border-gray-200/80 overflow-hidden">
      <div className="bg-gradient-to-r from-primary-500 to-amber-500 text-white p-4 sm:p-5"><div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div><h1 className="text-xl sm:text-2xl font-bold mb-2">{result.category === "Farm" ? "Tractor and farm" : estimatorCategories.find(([id]) => id === result.category)?.[1]} market estimate</h1><p className="text-sm sm:text-base opacity-90">Market value in Pakistan, in PKR.</p></div>
        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
          <button type="button" onClick={onSell} className="bg-white text-primary-600 hover:bg-primary-50 min-h-11 px-4 py-2 rounded-lg text-sm font-semibold transition-colors flex items-center gap-2 justify-center border border-white/50 shadow-sm"><Tag className="w-4 h-4" />Sell your vehicle</button>
          <button type="button" onClick={onSave} className="bg-white/15 hover:bg-white/25 backdrop-blur-sm min-h-11 px-4 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 justify-center border border-white/30"><CheckCircle className="w-4 h-4" />Save</button></div></div></div>
      <div className="p-4 sm:p-6 bg-gradient-to-b from-white to-gray-50/70">
        <div className="bg-white rounded-2xl p-4 sm:p-5 mb-5 border border-gray-200 shadow-sm">
          <h2 className="text-lg sm:text-xl font-bold text-gray-900 mb-1 break-words">{[capitalize(data.make), vehicleName(data.model), data.variant].filter(Boolean).join(" ")}</h2>
          <div className="mb-4 sm:mb-6 flex flex-wrap gap-2 text-xs sm:text-sm text-gray-600">{specs.map((text, i) => <React.Fragment key={text}>{i > 0 && <span aria-hidden="true">•</span>}<span>{text}</span></React.Fragment>)}</div>
          <h3 className="text-base sm:text-lg font-semibold text-gray-800 mb-3 sm:mb-4">Current Market Value</h3>
          <div className="mb-4 grid grid-cols-1 gap-3 sm:mb-6 sm:grid-cols-3 sm:gap-4">{boxes.map(([name, value, note, box, first, second, third]) => <div key={name} className={`p-3 sm:p-4 rounded-xl border text-center ${box}`}><p className={`text-xs sm:text-sm font-medium ${first}`}>{name}</p><p className={`text-lg sm:text-2xl font-bold mt-1 ${second}`}>{pkr(value)}</p><p className={`text-xs ${third}`}>{note}</p></div>)}</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-4 border-t border-gray-200">
            <div className="rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 flex items-center justify-between"><span className="text-sm text-gray-600">Confidence Level</span><span className={`font-bold text-sm ${level === "High" ? "text-green-600" : level === "Medium" ? "text-yellow-700" : "text-red-600"}`}>{level}</span></div>
            <div className="rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 flex items-center justify-between"><span className="text-sm text-gray-600">Confidence Score</span><span className="font-bold text-primary-600 text-sm">{confidence}/100</span></div></div>
        </div>
        <div className="bg-white rounded-xl p-1 mb-6 border border-gray-200 shadow-sm"><div className="flex flex-col sm:flex-row gap-1">{tabs.map(([id, text, dot]) => <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}
          className={`flex-1 min-h-11 py-3 px-2 sm:px-4 rounded-lg font-medium text-sm transition-all duration-200 ${tab === id ? "bg-primary-50 text-primary-700 shadow-sm border border-primary-200" : "text-gray-600 hover:text-gray-800"}`}><span className="flex items-center justify-center gap-2"><span className={`w-2 h-2 rounded-full ${dot}`} />{text}</span></button>)}</div></div>
        <div className="min-h-[240px]">
          {tab === "summary" && <div className="bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200 rounded-xl p-4 sm:p-5 shadow-sm"><Heading color="bg-blue-500">{result.isAIPowered ? "AI market summary" : "Estimate summary"}</Heading><p className="rounded-lg border border-blue-100 bg-white p-3 text-sm leading-relaxed text-blue-800 sm:p-4">{result.summary}</p></div>}
          {tab === "condition" && <ConditionTab data={data} rules={rules} />}
          {tab === "basis" && <div className="space-y-4"><Heading color="bg-orange-500">How this estimate is built</Heading>
            <p className="text-sm leading-relaxed text-gray-600">Your PKR range is calculated from SELLO listings and other prices in Pakistan where possible, plus {data.usageUnit === "hours" ? "working hours" : "mileage"} and condition. AI checks the market when it is available.</p>
            <Rows rows={[["Mid estimate (average)", pkr(result.average)], ["Similar prices used", result.marketContext?.similarListingsCount ?? 0], ["Method", result.marketContext?.dataSource || "SELLO"]]} />
            <h4 className="font-semibold text-gray-900">What changed the value</h4>
            {changes.length ? <Rows rows={changes.map((row) => [row.label.charAt(0).toUpperCase() + row.label.slice(1), `${row.percent > 0 ? "+" : "−"}${Math.abs(row.percent)}%`])} /> : <p className="text-sm text-gray-600">Nothing. Your vehicle is like the ones we compared.</p>}
            {prices.length > 0 && <><h4 className="font-semibold text-gray-900">Prices we found</h4><ul className="divide-y divide-gray-200 rounded-xl border border-gray-200 bg-white px-4 text-sm">{prices.map((row, index) => <li key={index} className="flex flex-wrap justify-between gap-2 py-3"><span>{row.year}{row.usage ? `, ${row.usage.toLocaleString("en-PK")} ${unit}` : ""}{row.city ? `, ${row.city}` : ""}</span>
              <span><strong>{pkr(row.price)}</strong> {row.source === "SELLO" ? <Link className="underline" to={row.url}>SELLO</Link> : <a className="underline" href={row.url} target="_blank" rel="noopener noreferrer nofollow">{row.source}</a>}</span></li>)}</ul></>}</div>}
          {tab === "tips" && <div className="space-y-4"><Heading color="bg-purple-500">Value Enhancement Tips</Heading><div className="space-y-3">{tips(result.category).map(([name, text], index) => <div key={name} className="flex gap-4 rounded-xl border border-purple-200 bg-gradient-to-r from-purple-50 to-pink-50 p-4">
            <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-purple-500 text-sm font-bold text-white shadow-lg">{index + 1}</div><div className="flex-1"><div className="mb-1 font-semibold text-gray-900">{name}</div><div className="text-sm text-gray-600">{text}</div></div></div>)}</div></div>}
        </div>
        <p className="mt-6 rounded-xl border border-gray-200 bg-gray-50 p-4 text-sm text-gray-700"><strong>This is guidance, not a guaranteed selling price.</strong> The real price depends on the vehicle, its papers and the buyer. <Link to="/car-inspection" className="font-semibold underline">Book an inspection</Link> before you buy or sell.</p>
      </div>
    </section>
  );
};
