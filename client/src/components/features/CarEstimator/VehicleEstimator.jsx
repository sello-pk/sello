import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { useCarCategories } from "../../../hooks/useCarCategories";
import { useCreateValuationMutation } from "../../../redux/services/api";
import { capitalize } from "../../../utils/formatters";
import { isAuthenticated } from "../../../utils/tokenManager";

/** The estimator for every vehicle that is not a Car. The Car form and its result stay as they were. */
export const estimatorCategories = [["Car", "Car"], ["Bike", "Bike"], ["E-bike", "E-Bike"], ["Farm", "Tractor and farm"], ["Bus", "Bus"], ["Truck", "Truck"], ["Van", "Van"]];

const list = (...values) => values.map((value) => [value, value.charAt(0).toUpperCase() + value.slice(1)]);
const number = (label, hint) => ({ label, type: "number", hint }), choice = (label, options) => ({ label, options });
const accident = choice("Accident history", list("none", "minor", "major"));
const engineWork = choice("Engine", list("original", "overhauled", "needs work"));
const tyres = choice("Tyres", list("good", "worn"));
const airConditioner = choice("Air conditioner", list("working", "not working", "not fitted"));
/** The keys and values are the same as VALUATION_CATEGORIES on the server. */
const questions = {
  Bike: { engineCc: number("Engine size in cc", "For example 70 or 125"), engineWork, accident },
  "E-bike": { batteryKwh: number("Battery size in kWh", "Written on the battery"), rangeKm: number("Range on one charge in km"), batteryHealth: choice("Battery health", list("80 to 100%", "60 to 79%", "below 60%")), charger: choice("Charger included", list("yes", "no")), accident },
  Farm: { horsepower: number("Horsepower"), drive: choice("Drive", list("2 wheel drive", "4 wheel drive")), hydraulics: choice("Hydraulics", list("working", "not working")), tyres, engineWork },
  Bus: { seats: number("Seats"), airConditioner, bodyRebuilt: choice("Body", list("factory body", "rebuilt body")), tyres, engineWork },
  Truck: { payloadTons: number("Payload in tons"), axles: number("Axles"), body: choice("Body", list("flatbed", "container", "dumper", "tanker", "refrigerated", "other")), tyres, engineWork, accident },
  Van: { seats: number("Seats"), transmission: choice("Transmission", list("manual", "automatic")), airConditioner, engineWork, accident },
};
const conditions = [["excellent", "Excellent"], ["good", "Good"], ["fair", "Fair"], ["needs repair", "Needs repair"]];
const field = "mt-1 min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-base text-gray-900 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/40 sm:text-sm";
const label = "block text-sm font-semibold text-[#0B1736]";
const card = "rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-6";
const orange = "inline-flex min-h-11 items-center justify-center rounded-lg bg-primary-500 px-5 py-2 font-semibold text-[#0B1736] hover:opacity-90 disabled:opacity-60";
const plain = "inline-flex min-h-11 items-center justify-center rounded-lg border border-gray-300 bg-white px-5 py-2 font-semibold text-[#0B1736] hover:bg-gray-50";
const pkr = (value) => `PKR ${Number(value || 0).toLocaleString("en-PK", { maximumFractionDigits: 0 })}`;

export const EstimatorCategoryPicker = ({ value, onChange }) => (
  <fieldset className={`${card} mb-4`}>
    <legend className="sr-only">Vehicle category</legend>
    <p className="mb-3 font-bold text-[#0B1736]">What kind of vehicle is it?</p>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">{estimatorCategories.map(([id, text]) => (
      <label key={id} className={`flex min-h-11 cursor-pointer items-center justify-center rounded-lg border px-3 py-2 text-center text-sm font-semibold focus-within:ring-2 focus-within:ring-primary-500 ${value === id ? "border-[#0B1736] bg-[#0B1736] text-white" : "border-gray-300 bg-white text-[#0B1736] hover:bg-[#EEEDFE]"}`}>
        <input type="radio" name="estimator-category" className="sr-only" checked={value === id} onChange={() => onChange(id)} />{text}</label>))}</div>
  </fieldset>
);

export const VehicleEstimatorForm = ({ category, onEstimate }) => {
  const navigate = useNavigate();
  const { makes, years, cities, getModelsByMake, isLoading } = useCarCategories(category);
  const [form, setForm] = useState({ make: "", model: "", variant: "", year: "", usage: "", condition: "", registrationCity: "", details: {} });
  const [create, { isLoading: working }] = useCreateValuationMutation();
  const [noPrices, setNoPrices] = useState("");
  const set = (change) => { setForm((old) => ({ ...old, ...change })); setNoPrices(""); };
  const make = makes.find(({ _id }) => _id === form.make), models = getModelsByMake?.[form.make] || [];
  const unit = category === "Farm" ? "hours" : "km";
  const name = estimatorCategories.find(([id]) => id === category)[1].toLowerCase();
  const submit = async (event) => {
    event.preventDefault();
    if (!isAuthenticated()) return navigate("/login");
    try {
      const saved = await create({ ...form, category, make: make?.name, year: Number(form.year), usage: form.usage }).unwrap();
      const record = saved?.data || saved;
      if (record.insufficient) return setNoPrices(record.message);
      const { estimation, vehicleData } = record;
      onEstimate({ category, min: estimation.minPrice, max: estimation.maxPrice, average: estimation.averagePrice, confidence: estimation.confidenceScore, summary: estimation.analysisSummary,
        guidance: estimation.guidance, marketContext: estimation.marketContext, formData: vehicleData });
    } catch (error) {
      if (error?.status === 401) return navigate("/login");
      toast.error(error?.data?.message || "Could not make the estimate. Check your connection and try again.");
    }
  };
  if (!isLoading && !makes.length) return <p className={card}>The SELLO catalogue has no makes for this category yet, so we cannot make an estimate.</p>;
  return (
    <form onSubmit={submit} className={card}>
      <h2 className="text-xl font-bold text-[#0B1736]">{category === "Farm" ? "Your tractor or farm vehicle" : `Your ${name}`}</h2>
      <p className="mt-1 text-sm text-gray-600">Fields with a star are needed. The other answers make the estimate better.</p>
      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <label className={label}>Make *<select required className={field} value={form.make} onChange={(event) => set({ make: event.target.value, model: "" })}>
          <option value="">{isLoading ? "Loading…" : "Select make"}</option>{makes.map(({ _id, name: text }) => <option key={_id} value={_id}>{capitalize(text)}</option>)}</select></label>
        <label className={label}>Model *<select required disabled={!form.make} className={field} value={form.model} onChange={(event) => set({ model: event.target.value })}>
          <option value="">{form.make ? "Select model" : "Select make first"}</option>{models.map(({ _id, name: text }) => <option key={_id} value={text}>{capitalize(text)}</option>)}</select></label>
        <label className={label}>Variant<input className={field} maxLength={60} value={form.variant} onChange={(event) => set({ variant: event.target.value })} /></label>
        <label className={label}>Model year *<select required className={field} value={form.year} onChange={(event) => set({ year: event.target.value })}>
          <option value="">Select year</option>{years.map(({ _id, name: text }) => <option key={_id || text} value={text}>{text}</option>)}</select></label>
        <label className={label}>{unit === "hours" ? "Working hours" : "Kilometres driven"}<input type="number" min="0" max="3000000" inputMode="numeric" className={field} value={form.usage} onChange={(event) => set({ usage: event.target.value })} /></label>
        <label className={label}>Condition *<select required className={field} value={form.condition} onChange={(event) => set({ condition: event.target.value })}>
          <option value="">Select condition</option>{conditions.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select></label>
        <label className={label}>Registration city<select className={field} value={form.registrationCity} onChange={(event) => set({ registrationCity: event.target.value })}>
          <option value="">Select city</option>{cities.map(({ _id, name: text }) => <option key={_id} value={text}>{text}</option>)}</select></label>
        {Object.entries(questions[category]).map(([key, item]) => <label key={key} className={label}>{item.label}
          {item.options ? <select className={field} value={form.details[key] || ""} onChange={(event) => set({ details: { ...form.details, [key]: event.target.value } })}><option value="">Not sure</option>{item.options.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select>
            : <input type="number" min="0" step="any" inputMode="decimal" placeholder={item.hint} className={field} value={form.details[key] || ""} onChange={(event) => set({ details: { ...form.details, [key]: event.target.value } })} />}</label>)}
      </div>
      <button disabled={working} className={`${orange} mt-6 w-full sm:w-auto`}>{working ? "Looking for prices, up to one minute…" : "Get free estimate"}</button>
      {noPrices && <div role="status" className="mt-5 rounded-xl bg-[#EEEDFE] p-4 text-sm text-[#0B1736]"><p className="font-bold">No estimate for this vehicle</p><p className="mt-1">{noPrices}</p></div>}
    </form>
  );
};

export const VehicleEstimatorResult = ({ result, onSave, onSell }) => {
  const { changes = [], future = [], futureNote, yearlyFall, prices = [] } = result.guidance || {};
  const { year, make, model, variant } = result.formData;
  return (
    <section className="space-y-4" aria-label="Estimate">
      <div className={card}>
        <h2 className="text-xl font-bold text-[#0B1736]">{[year, capitalize(make), capitalize(model), variant].filter(Boolean).join(" ")}</h2>
        <p className="mt-4 text-sm text-gray-600">Estimated value today</p>
        <p className="text-2xl font-bold text-[#0B1736] sm:text-3xl">{pkr(result.average)}</p>
        <p className="mt-1 text-gray-700">Range: {pkr(result.min)} to {pkr(result.max)}</p>
        <p className="mt-3 text-sm text-gray-600">{result.summary} Data quality: {result.confidence >= 80 ? "good" : result.confidence >= 65 ? "medium" : "low"}.</p>
        <div className="mt-5 flex flex-wrap gap-3"><button type="button" onClick={onSell} className={orange}>Sell this vehicle</button><button type="button" onClick={onSave} className={plain}>Save estimate</button></div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className={card}><h3 className="font-bold text-[#0B1736]">What changed the value</h3>
          {changes.length ? <ul className="mt-3 divide-y divide-gray-200 text-sm">{changes.map((row) => <li key={row.label} className="flex justify-between gap-3 py-2"><span>{row.label}</span><strong className="whitespace-nowrap">{row.percent > 0 ? "+" : "−"}{Math.abs(row.percent)}%</strong></li>)}</ul>
            : <p className="mt-3 text-sm text-gray-600">Nothing. Your vehicle is like the ones we compared.</p>}</div>
        <div className={card}><h3 className="font-bold text-[#0B1736]">Value if you sell later</h3>
          {future.length > 0 && <><ul className="mt-3 divide-y divide-gray-200 text-sm">{future.map((row) => <li key={row.years} className="flex justify-between gap-3 py-2"><span>In {row.years} {row.years === 1 ? "year" : "years"}</span><strong>About {pkr(row.value)}</strong></li>)}</ul>
            <p className="mt-3 text-sm text-gray-600">Older vehicles of this model are about {yearlyFall}% cheaper for each year of age. These are today&apos;s prices, without inflation, new taxes or new models.</p></>}
          {futureNote && <p className="mt-3 text-sm text-gray-600">{futureNote}</p>}</div>
      </div>
      <div className={card}><h3 className="font-bold text-[#0B1736]">Prices we compared</h3>
        <ul className="mt-3 divide-y divide-gray-200 text-sm">{prices.map((row, index) => <li key={index} className="flex flex-wrap justify-between gap-2 py-2">
          <span>{row.year}{row.usage ? `, ${row.usage.toLocaleString("en-PK")} ${result.formData.usageUnit || "km"}` : ""}{row.city ? `, ${row.city}` : ""}</span>
          <span><strong>{pkr(row.price)}</strong> {row.source === "SELLO" ? <Link className="underline" to={row.url}>SELLO</Link> : <a className="underline" href={row.url} target="_blank" rel="noopener noreferrer nofollow">{row.source}</a>}</span></li>)}</ul></div>
      <p className="rounded-xl bg-[#EEEDFE] p-4 text-sm text-[#0B1736]"><strong>This is guidance, not a promise.</strong> The real price depends on the vehicle, its papers and the buyer. An inspection before you buy or sell gives you a better picture. <Link to="/car-inspection" className="font-semibold underline">Book an inspection</Link></p>
    </section>
  );
};
