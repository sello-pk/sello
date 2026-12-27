import { useRef, useState } from "react";
import toast from "react-hot-toast";
import CreatableSelect from "react-select/creatable";
import { useCarCategories } from "../../../hooks/useCarCategories";
import { usageName } from "../../../utils/inspectionForm.js";
import { inspectionApi } from "../../../redux/services/inspectionApi";
import { inspectionCard, inspectionInput, inspectionPrimary, inspectionSecondary, inspectionStatus } from "./inspectionStyles";
import InspectionForm from "./InspectionForm";
import { DownloadInspectionReport } from "./InspectionReport";

const empty = { customer: { name: "", phone: "", email: "" }, vehicle: { category: "Car", make: "", model: "", variant: "", year: "", registration: "", mileage: "", vin: "" } };
const time = (value) => new Date(value).toLocaleString("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });

const plainName = (value) => String(value || "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const listStyle = { control: (base, state) => ({ ...base, minHeight: 44, fontSize: 16, borderRadius: 8, borderColor: state.isFocused ? "#FFA602" : "#cbd5e1", boxShadow: "none" }), menuPortal: (base) => ({ ...base, zIndex: 60 }) };
/** A list that opens on every phone. A name that is not in it can be typed. */
const NameList = ({ id, value, names, onChange, ...rest }) => <CreatableSelect inputId={id} required isClearable value={value ? { value, label: value } : null} options={names.map((name) => ({ value: name, label: name }))} onChange={(option) => onChange((option?.value || "").trim())}
  placeholder="Choose or type" noOptionsMessage={() => "Type the name"} formatCreateLabel={(text) => `Use "${text.trim()}"`} isValidNewOption={(text) => Boolean(plainName(text)) && text.trim().length <= 80 && !names.some((name) => plainName(name) === plainName(text))}
  filterOption={(option, text) => !text || Boolean(option.data.__isNew__) || plainName(option.label).includes(plainName(text))} styles={listStyle} menuPortalTarget={document.body} {...rest} />;
const years = Array.from({ length: new Date().getFullYear() + 2 - 1960 }, (_, i) => String(new Date().getFullYear() + 1 - i));

/** Make and model from the SELLO catalogue. A vehicle that is not in the list can be typed. */
function MakeAndModel({ vehicle, onChange }) {
  const { makes, getModelsByMake, isLoading } = useCarCategories(vehicle.category, { includeYearsAndLocations: false });
  const make = makes.find(({ name }) => plainName(name) === plainName(vehicle.make));
  const names = (rows) => [...new Set(rows.map(({ name }) => name))];
  return <>
    <div><label htmlFor="inspection-make">Make</label><NameList id="inspection-make" value={vehicle.make} names={names(makes)} isLoading={isLoading} onChange={(name) => onChange({ make: name, model: "" })} /></div>
    <div><label htmlFor="inspection-model">Model</label><NameList key={vehicle.make} id="inspection-model" value={vehicle.model} names={names((make && getModelsByMake[make._id]) || [])} isDisabled={!vehicle.make} placeholder={vehicle.make ? "Choose or type" : "Choose the make first"} onChange={(name) => onChange({ model: name })} /></div>
  </>;
}

/** Inspections started here, without a SELLO booking: a walk-in vehicle, a vehicle in stock or the garage's own vehicle. */
export default function DirectInspections({ rows = [], office = false }) {
  const { data: access, isError: accessFailed, refetch: retryAccess } = inspectionApi.useDirectInspectionAccessQuery(undefined, { refetchOnMountOrArgChange: true });
  const [save, { isLoading: saving }] = inspectionApi.useSaveDirectInspectionMutation();
  const [stop] = inspectionApi.useStopDirectInspectionMutation();
  const [form, setForm] = useState(null);
  const [open, setOpen] = useState("");
  const [asking, setAsking] = useState("");
  const [error, setError] = useState("");
  const key = useRef("");
  const [own, setOwn] = useState(false);
  const change = (group, next) => setForm((old) => ({ ...old, [group]: { ...old[group], ...next } }));
  const ownVehicle = (yes) => { setOwn(yes); change("customer", yes ? { name: access?.me?.name || "", phone: access?.me?.phone || "", email: access?.me?.email || "" } : empty.customer); };
  const start = () => { key.current = crypto.randomUUID(); setForm(empty); setOwn(false); setError(""); };
  const leave = () => { setForm(null); setError(""); };
  const field = (group, name) => ({ value: form[group][name], onChange: (event) => setForm({ ...form, [group]: { ...form[group], [name]: event.target.value } }), className: inspectionInput });
  const submit = async (event) => {
    event.preventDefault();
    setError("");
    try {
      const { id } = await save({ id: form.id, key: key.current, customer: form.customer, vehicle: form.vehicle }).unwrap();
      setForm(null); setOpen(id);
    } catch (reason) { setError(reason?.data?.message || "The inspection was not saved."); }
  };
  const edit = (row) => { setOwn(false); setError(""); setForm({ id: row._id, customer: { ...empty.customer, ...row.directCustomer }, vehicle: Object.fromEntries(Object.keys(empty.vehicle).map((name) => [name, row.vehicle?.[name] ?? ""])) }); };
  const end = async (id) => { try { await stop(id).unwrap(); setAsking(""); toast.success("Inspection stopped"); } catch (reason) { toast.error(reason?.data?.message || "Nothing was changed"); } };
  return (
    <section className={inspectionCard}>
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-semibold">Inspections without a booking</h2><p className="mt-1 text-sm text-slate-600">Inspect a customer’s vehicle, a vehicle in your stock or your own vehicle at any time. No booking is needed. The report says Dealer Direct, and that it is not a SELLO booking.</p></div>
        {access?.allowed && <button type="button" disabled={Boolean(form)} className={inspectionPrimary} onClick={start}>Create New Inspection</button>}</div>
      {accessFailed && !access && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">Could not check your access. <button type="button" className="underline" onClick={retryAccess}>Try again</button></p>}
      {access && !access.allowed && <p role="status" className="rounded-xl bg-slate-50 p-3 text-sm">{access.reason}</p>}
      {form && <form onSubmit={submit} className="space-y-4 rounded-xl border border-slate-200 p-4 text-sm font-medium">
        {!form.id && <fieldset className="flex flex-wrap gap-x-5"><legend className="mb-1 font-bold text-[#0B1736]">Whose vehicle is it?</legend>
          {[[false, "A customer’s vehicle"], [true, office ? "A SELLO vehicle" : "My own vehicle"]].map(([value, label]) => <label key={label} className="flex min-h-11 items-center gap-2"><input type="radio" name="inspection-owner" checked={own === value} onChange={() => ownVehicle(value)} /> {label}</label>)}</fieldset>}
        <fieldset className="grid gap-3 sm:grid-cols-3"><legend className="mb-1 font-bold text-[#0B1736]">Customer / vehicle owner</legend>
          <label>Customer / Vehicle Owner Name<input required minLength={2} maxLength={80} {...field("customer", "name")} /></label><label>Contact Number<input required type="tel" maxLength={20} {...field("customer", "phone")} /></label><label>Email Address (optional)<input type="email" maxLength={120} {...field("customer", "email")} /></label></fieldset>
        <fieldset className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><legend className="mb-1 font-bold text-[#0B1736]">Vehicle</legend>
          <label>Type<select className={inspectionInput} value={form.vehicle.category} onChange={(event) => change("vehicle", { category: event.target.value, make: "", model: "", variant: "" })}>{(access?.categories || ["Car"]).map((name) => <option key={name} value={name}>{name === "Farm" ? "Tractor or farm vehicle" : name}</option>)}</select></label>
          <MakeAndModel vehicle={form.vehicle} onChange={(next) => change("vehicle", next)} /><label>Variant (optional)<input maxLength={100} {...field("vehicle", "variant")} /></label>
          <label>Year<select required {...field("vehicle", "year")}><option value="">Choose</option>{form.vehicle.year && !years.includes(String(form.vehicle.year)) && <option>{form.vehicle.year}</option>}{years.map((year) => <option key={year}>{year}</option>)}</select></label><label>Registration Number<input maxLength={40} {...field("vehicle", "registration")} /></label>
          <label>{usageName(form.vehicle.category)} (optional)<input type="number" min="0" max="9999999" {...field("vehicle", "mileage")} /></label><label>Chassis number (optional)<input maxLength={40} {...field("vehicle", "vin")} /></label></fieldset>
        {error && <p role="alert" className="text-rose-800">{error}</p>}
        <div className="flex flex-wrap gap-2"><button type="submit" disabled={saving} className={inspectionPrimary}>{form.id ? "Save details" : "Continue to the inspection form"}</button><button type="button" className={inspectionSecondary} onClick={leave}>Cancel</button></div>
      </form>}
      {rows.length === 0 ? access?.allowed && !form && <p className="text-sm text-slate-600">No inspection yet. Press Create New Inspection to start one.</p> : <ul className="space-y-3">{rows.map((row) => <li key={row._id} className="rounded-xl border border-slate-200 p-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-base">{[row.vehicle?.year, row.vehicle?.make, row.vehicle?.model].filter(Boolean).join(" ")}</strong><span className="flex gap-2"><span className="rounded-full bg-[#EEEDFE] px-2.5 py-1 text-xs font-semibold text-[#0B1736]">Dealer Direct</span><span className={inspectionStatus(row.status)}>{{ in_progress: "Draft / In Progress", completed: "Finished", cancelled: "Stopped" }[row.status]}</span></span></div>
        <p className="mt-1 text-slate-600">{row.directCustomer?.name}, {row.directCustomer?.phone}. Started {time(row.startsAt)}</p>
        {row.status === "in_progress" && <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" aria-expanded={open === row._id} className={inspectionPrimary} onClick={() => setOpen(open === row._id ? "" : row._id)}>{open === row._id ? "Hide form" : "Open inspection form"}</button>
          <button type="button" className={inspectionSecondary} onClick={() => edit(row)}>Change details</button>
          {asking === row._id ? <><button type="button" className={inspectionSecondary} onClick={() => end(row._id)}>Yes, stop this inspection</button><button type="button" className={inspectionSecondary} onClick={() => setAsking("")}>Keep it</button></> : <button type="button" className={inspectionSecondary} onClick={() => setAsking(row._id)}>Stop</button>}</div>}
        {row.status === "in_progress" && open === row._id && <div className="mt-4"><InspectionForm key={`${row._id}${row.vehicle?.category}`} booking={row} /></div>}
        {row.status === "completed" && <div className="mt-3"><DownloadInspectionReport id={row._id} share admin={office} recipient={row.directCustomer} /></div>}
      </li>)}</ul>}
    </section>
  );
}
