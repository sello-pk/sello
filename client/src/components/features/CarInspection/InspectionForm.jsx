import { useState } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { useGetMeQuery } from "../../../redux/services/api";
import { inspectionApi } from "../../../redux/services/inspectionApi";
import { conditionLabels, inspectionLayout, panelLabels, paperChecks, paperLabels, readInspectionForm } from "../../../utils/inspectionForm.js";
import { inspectionInput, inspectionPrimary, inspectionSecondary } from "./inspectionStyles";
import InspectionLoading from "./InspectionLoading";
import { prepareInspectionPhoto } from "./inspectionPhoto";

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());
const extra = { ok: "OK", attention: "Needs attention", not_checked: "Not Checked" };
const Options = ({ labels }) => <><option value="">Choose</option>{Object.entries(labels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</>;
const box = "rounded-xl border border-slate-200 bg-white p-4";
const heading = "text-base font-bold text-[#0B1736]";

/** The one inspection form. SELLO bookings and Dealer Direct inspections both use it. The details at the top are filled in already. */
function Form({ booking, draft }) {
  const { _id: id, vehicle = {}, source, checklist = [] } = booking;
  const template = booking.provider?.reportTemplate;
  const customer = source === "direct" ? booking.directCustomer : { name: booking.contact?.name || booking.customer?.name, phone: booking.contact?.phone, email: booking.customer?.email };
  const { parts, panels } = inspectionLayout(vehicle.category);
  const navigate = useNavigate();
  const { data: user } = useGetMeQuery();
  const [saveDraft, { isLoading: saving }] = inspectionApi.useSaveInspectionReportDraftMutation();
  const [complete, { isLoading: sending }] = inspectionApi.useCompleteInspectionReportMutation();
  const [photos, setPhotos] = useState([]);
  const [error, setError] = useState("");
  const [form, setForm] = useState(() => ({
    version: 2, inspector: draft.inspector || "", registrationCity: draft.registrationCity || "", inspectionDate: draft.inspectionDate || today(), overall: draft.overall || "", remarks: draft.remarks || "",
    overallCondition: draft.overallCondition || "", conditions: draft.version === 2 ? draft.conditions : {}, panels: draft.version === 2 ? draft.panels : {}, papers: draft.papers || {}, checklist: checklist.map((_, i) => draft.checklist?.[i] || ""),
  }));
  const set = (key, value) => setForm((old) => ({ ...old, [key]: value }));
  const inside = (group, key, value) => setForm((old) => ({ ...old, [group]: { ...old[group], [key]: value } }));
  const part = (key, change) => setForm((old) => ({ ...old, conditions: { ...old.conditions, [key]: { ...old.conditions[key], ...change } } }));
  const save = async () => {
    try { await saveDraft({ id, draft: form }).unwrap(); toast.success("Progress saved. Photos are added when you finish."); } catch (reason) { toast.error(reason?.data?.message || "Could not save the progress."); }
  };
  const finish = async (event) => {
    event.preventDefault();
    setError("");
    const { problem } = readInspectionForm(form, { category: vehicle.category, finish: true });
    if (problem) return setError(problem);
    if (form.checklist.some((value) => !value)) return setError("Complete the extra checks.");
    if (template?.requirePhotos && !photos.length) return setError("Add at least one photo.");
    if (photos.length > 5) return setError("Choose up to five photos.");
    const body = new FormData();
    body.set("report", JSON.stringify(form));
    try { for (const file of photos) body.append("photos", await prepareInspectionPhoto(file)); } catch (reason) { return setError(reason.message || "A photo could not be prepared. Choose a JPG or PNG photo."); }
    try {
      await complete({ id, body }).unwrap();
      toast.success("Inspection finished. The report is ready.");
      if (user?.role === "admin") navigate("/admin/inspection-marketplace?status=completed", { replace: true });
    } catch (reason) { setError(reason?.data?.message || "Could not finish the inspection."); }
  };
  const known = [["Customer", customer?.name], ["Phone", customer?.phone], ["Email", customer?.email], ["Vehicle", [vehicle.year, vehicle.make, vehicle.model, vehicle.variant].filter(Boolean).join(" ")], ["Vehicle type", vehicle.category || "Car"], ["Registration number", vehicle.registration], ["Mileage", vehicle.mileage != null && `${Number(vehicle.mileage).toLocaleString("en-PK")} km`], ["Chassis number", vehicle.vin]].filter(([, value]) => value);
  return (
    <form onSubmit={finish} className="space-y-4 text-sm">
      {template?.instructions && <p className="whitespace-pre-wrap rounded-lg bg-slate-50 p-3">{template.instructions}</p>}
      <section className={box}><h3 className={heading}>1. Customer and vehicle</h3>
        <dl className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{known.map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-slate-600">{label}</dt><dd className="break-words font-semibold">{value}</dd></div>)}</dl>
        <div className="mt-3 grid gap-3 font-medium sm:grid-cols-3">
          <label>Inspector name<input required maxLength={120} className={inspectionInput} value={form.inspector} onChange={(event) => set("inspector", event.target.value)} /></label>
          <label>Registration city<input maxLength={60} className={inspectionInput} value={form.registrationCity} onChange={(event) => set("registrationCity", event.target.value)} /></label>
          <label>Inspection date<input type="date" required max={today()} className={inspectionInput} value={form.inspectionDate} onChange={(event) => set("inspectionDate", event.target.value)} /></label>
        </div></section>
      <section className={box}><h3 className={heading}>2. Condition</h3>
        <ul className="mt-2 divide-y divide-slate-200">{parts.map(([key, label]) => { const row = form.conditions[key] || {}; return <li key={key} className="grid gap-2 py-2 sm:grid-cols-[12rem_10rem_1fr] sm:items-center">
          <span className="font-semibold" id={`part-${id}-${key}`}>{label}</span>
          <select required aria-labelledby={`part-${id}-${key}`} className={inspectionInput} value={row.condition || ""} onChange={(event) => part(key, { condition: event.target.value })}><Options labels={conditionLabels} /></select>
          <input aria-label={`Note for ${label}`} maxLength={200} required={row.condition === "needs_repair"} placeholder={row.condition === "needs_repair" ? "What needs repair?" : "Note (optional)"} className={inspectionInput} value={row.note || ""} onChange={(event) => part(key, { note: event.target.value })} /></li>; })}</ul></section>
      <section className={box}><div className="flex flex-wrap items-center justify-between gap-2"><h3 className={heading}>3. Body and paint</h3>
        <button type="button" className={inspectionSecondary} onClick={() => setForm((old) => ({ ...old, panels: Object.fromEntries(panels.map(([key]) => [key, old.panels[key] || "original"])) }))}>Set the empty ones to Original</button></div>
        <div className="mt-2 grid gap-3 font-medium sm:grid-cols-2 lg:grid-cols-4">{panels.map(([key, label]) => <label key={key}>{label}<select required className={inspectionInput} value={form.panels[key] || ""} onChange={(event) => inside("panels", key, event.target.value)}><Options labels={panelLabels} /></select></label>)}</div></section>
      <section className={box}><h3 className={heading}>4. Documents</h3>
        <div className="mt-2 grid gap-3 font-medium sm:grid-cols-2 lg:grid-cols-4">{Object.entries(paperChecks).map(([key, label]) => <label key={key}>{label}<select required className={inspectionInput} value={form.papers[key] || ""} onChange={(event) => inside("papers", key, event.target.value)}><Options labels={paperLabels} /></select></label>)}</div></section>
      {checklist.length > 0 && <section className={box}><h3 className={heading}>Extra checks of this garage</h3>
        <div className="mt-2 grid gap-3 font-medium sm:grid-cols-2">{checklist.map((item, i) => <label key={item}>{item}<select required className={inspectionInput} value={form.checklist[i]} onChange={(event) => set("checklist", form.checklist.map((value, n) => n === i ? event.target.value : value))}><Options labels={extra} /></select></label>)}</div></section>}
      <section className={box}><h3 className={heading}>5. Result</h3>
        <div className="mt-2 grid gap-3 font-medium sm:grid-cols-[14rem_1fr]">
          <label>Overall condition<select required className={inspectionInput} value={form.overallCondition} onChange={(event) => set("overallCondition", event.target.value)}><Options labels={Object.fromEntries(Object.entries(conditionLabels).filter(([key]) => key !== "not_checked"))} /></select></label>
          <label>Summary<textarea required minLength={10} maxLength={800} rows={3} className={inspectionInput} value={form.overall} onChange={(event) => set("overall", event.target.value)} /></label>
          <label className="sm:col-span-2">Remarks (optional)<textarea maxLength={1000} rows={2} className={inspectionInput} value={form.remarks} onChange={(event) => set("remarks", event.target.value)} /></label>
          <label className="sm:col-span-2">Photos of defects ({template?.requirePhotos ? "at least one, " : ""}up to five)<input type="file" accept="image/jpeg,image/png" multiple className={inspectionInput} onChange={(event) => setPhotos([...event.target.files])} /></label>
        </div></section>
      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-900">{error}</p>}
      <div className="flex flex-wrap gap-2"><button type="submit" disabled={sending} className={inspectionPrimary}>{sending ? "Finishing…" : "Finish and make the report"}</button><button type="button" disabled={saving} className={inspectionSecondary} onClick={save}>{saving ? "Saving…" : "Save progress"}</button></div>
    </form>
  );
}

export default function InspectionForm({ booking }) {
  const { data: draft, isError, refetch } = inspectionApi.useInspectionReportDraftQuery(booking._id, { refetchOnMountOrArgChange: true });
  if (isError) return <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">The form could not be loaded. <button type="button" className="underline" onClick={refetch}>Try again</button></p>;
  if (!draft) return <InspectionLoading>Loading the inspection form…</InspectionLoading>;
  return <Form booking={booking} draft={draft} />;
}
