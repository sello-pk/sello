import { useRef, useState } from "react";
import toast from "react-hot-toast";
import { inspectionApi } from "../../../redux/services/inspectionApi";
import { inspectionCard, inspectionInput, inspectionPrimary, inspectionSecondary, inspectionStatus } from "./inspectionStyles";
import InspectionForm from "./InspectionForm";
import { DownloadInspectionReport } from "./InspectionReport";

const empty = { customer: { name: "", phone: "", email: "" }, vehicle: { category: "Car", make: "", model: "", variant: "", year: "", registration: "", mileage: "", vin: "" } };
const time = (value) => new Date(value).toLocaleString("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });

/** Inspections of vehicles that came straight to the garage, without a SELLO booking. */
export default function DirectInspections({ rows = [] }) {
  const { data: access } = inspectionApi.useDirectInspectionAccessQuery();
  const [save, { isLoading: saving }] = inspectionApi.useSaveDirectInspectionMutation();
  const [stop] = inspectionApi.useStopDirectInspectionMutation();
  const [form, setForm] = useState(null);
  const [open, setOpen] = useState("");
  const [asking, setAsking] = useState("");
  const [error, setError] = useState("");
  const key = useRef("");
  const field = (group, name) => ({ value: form[group][name], onChange: (event) => setForm({ ...form, [group]: { ...form[group], [name]: event.target.value } }), className: inspectionInput });
  const submit = async (event) => {
    event.preventDefault();
    setError("");
    try {
      const { id } = await save({ id: form.id, key: key.current, customer: form.customer, vehicle: form.vehicle }).unwrap();
      setForm(null); setOpen(id);
    } catch (reason) { setError(reason?.data?.message || "The inspection was not saved."); }
  };
  const edit = (row) => setForm({ id: row._id, customer: { ...empty.customer, ...row.directCustomer }, vehicle: Object.fromEntries(Object.keys(empty.vehicle).map((name) => [name, row.vehicle?.[name] ?? ""])) });
  const end = async (id) => { try { await stop(id).unwrap(); setAsking(""); toast.success("Inspection stopped"); } catch (reason) { toast.error(reason?.data?.message || "Nothing was changed"); } };
  return (
    <section className={inspectionCard}>
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-semibold">Dealer Direct inspections</h2><p className="mt-1 text-sm text-slate-600">For a vehicle that came straight to your garage. It is not a SELLO booking, and the report says so.</p></div>
        {access?.allowed && !form && <button type="button" className={inspectionPrimary} onClick={() => { key.current = crypto.randomUUID(); setForm(empty); setError(""); }}>New direct inspection</button>}</div>
      {access && !access.allowed && <p role="status" className="rounded-xl bg-slate-50 p-3 text-sm">{access.reason}</p>}
      {form && <form onSubmit={submit} className="space-y-4 rounded-xl border border-slate-200 p-4 text-sm font-medium">
        <fieldset className="grid gap-3 sm:grid-cols-3"><legend className="mb-1 font-bold text-[#0B1736]">Customer</legend>
          <label>Name<input required minLength={2} maxLength={80} {...field("customer", "name")} /></label><label>Phone<input required type="tel" maxLength={20} {...field("customer", "phone")} /></label><label>Email (optional)<input type="email" maxLength={120} {...field("customer", "email")} /></label></fieldset>
        <fieldset className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><legend className="mb-1 font-bold text-[#0B1736]">Vehicle</legend>
          <label>Type<select {...field("vehicle", "category")}>{(access?.categories || ["Car"]).map((name) => <option key={name} value={name}>{name === "Farm" ? "Tractor or farm vehicle" : name}</option>)}</select></label>
          <label>Make<input required maxLength={80} {...field("vehicle", "make")} /></label><label>Model<input required maxLength={80} {...field("vehicle", "model")} /></label><label>Variant (optional)<input maxLength={100} {...field("vehicle", "variant")} /></label>
          <label>Year<input required type="number" min="1900" max={new Date().getFullYear() + 1} {...field("vehicle", "year")} /></label><label>Registration number<input maxLength={40} {...field("vehicle", "registration")} /></label>
          <label>Mileage in km (optional)<input type="number" min="0" max="9999999" {...field("vehicle", "mileage")} /></label><label>Chassis number (optional)<input maxLength={40} {...field("vehicle", "vin")} /></label></fieldset>
        {error && <p role="alert" className="text-rose-800">{error}</p>}
        <div className="flex flex-wrap gap-2"><button type="submit" disabled={saving} className={inspectionPrimary}>{form.id ? "Save details" : "Continue to the inspection form"}</button><button type="button" className={inspectionSecondary} onClick={() => setForm(null)}>Cancel</button></div>
      </form>}
      {rows.length === 0 ? access?.allowed && !form && <p className="text-sm text-slate-600">No direct inspection yet.</p> : <ul className="space-y-3">{rows.map((row) => <li key={row._id} className="rounded-xl border border-slate-200 p-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-base">{[row.vehicle?.year, row.vehicle?.make, row.vehicle?.model].filter(Boolean).join(" ")}</strong><span className="flex gap-2"><span className="rounded-full bg-[#EEEDFE] px-2.5 py-1 text-xs font-semibold text-[#0B1736]">Dealer Direct</span><span className={inspectionStatus(row.status)}>{{ in_progress: "Not finished", completed: "Finished", cancelled: "Stopped" }[row.status]}</span></span></div>
        <p className="mt-1 text-slate-600">{row.directCustomer?.name}, {row.directCustomer?.phone}. Started {time(row.startsAt)}</p>
        {row.status === "in_progress" && <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" aria-expanded={open === row._id} className={inspectionPrimary} onClick={() => setOpen(open === row._id ? "" : row._id)}>{open === row._id ? "Hide form" : "Open inspection form"}</button>
          <button type="button" className={inspectionSecondary} onClick={() => edit(row)}>Change details</button>
          {asking === row._id ? <><button type="button" className={inspectionSecondary} onClick={() => end(row._id)}>Yes, stop this inspection</button><button type="button" className={inspectionSecondary} onClick={() => setAsking("")}>Keep it</button></> : <button type="button" className={inspectionSecondary} onClick={() => setAsking(row._id)}>Stop</button>}</div>}
        {row.status === "in_progress" && open === row._id && <div className="mt-4"><InspectionForm key={`${row._id}${row.updatedAt}`} booking={row} /></div>}
        {row.status === "completed" && <div className="mt-3"><DownloadInspectionReport id={row._id} share /></div>}
      </li>)}</ul>}
    </section>
  );
}
