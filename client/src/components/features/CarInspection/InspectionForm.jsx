import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { useGetMeQuery } from "../../../redux/services/api";
import { inspectionApi } from "../../../redux/services/inspectionApi";
import { accidentLabels, conditionLabels, conditionSections, inspectionLayout, inspectionReference, panelLabels, paperChecks, paperChoices, readInspectionForm, usageName, usageText } from "../../../utils/inspectionForm.js";
import { inspectionInput, inspectionPrimary, inspectionSecondary } from "./inspectionStyles";
import InspectionLoading from "./InspectionLoading";
import { prepareInspectionPhoto } from "./inspectionPhoto";

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());
const extra = { ok: "OK", attention: "Needs attention", not_checked: "Not Checked" };
const Options = ({ labels }) => <><option value="">Choose</option>{Object.entries(labels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</>;
const box = "rounded-xl border border-slate-200 bg-white p-4";
const heading = "text-base font-bold text-[#0B1736]";

/** Sign with a finger, a pen or the mouse. The drawing is kept as a small picture. */
function SignaturePad({ value, onChange }) {
  const pad = useRef(null), drawing = useRef(false), last = useRef(null);
  useEffect(() => {
    const canvas = pad.current, context = canvas.getContext("2d");
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (!value) return undefined;
    const image = new Image();
    let current = true;
    image.onload = () => { if (current && !drawing.current) { context.clearRect(0, 0, canvas.width, canvas.height); context.drawImage(image, 0, 0); } };
    image.src = value;
    return () => { current = false; };
  }, [value]);
  const point = (event) => { const box = pad.current.getBoundingClientRect(); return [(event.clientX - box.left) * pad.current.width / box.width, (event.clientY - box.top) * pad.current.height / box.height]; };
  const line = (from, to) => { const context = pad.current.getContext("2d"); context.strokeStyle = "#0B1736"; context.lineWidth = 3; context.lineCap = "round"; context.lineJoin = "round"; context.beginPath(); context.moveTo(...from); context.lineTo(...to); context.stroke(); };
  const stop = () => { if (!drawing.current) return; drawing.current = false; onChange(pad.current.toDataURL("image/png")); };
  return <div className="space-y-2"><p id="signature-label" className="font-medium">Inspector Signature</p>
    <canvas ref={pad} width={600} height={180} role="img" aria-labelledby="signature-label" className="block h-[120px] w-full max-w-[400px] cursor-crosshair touch-none rounded-lg border border-dashed border-slate-400 bg-white"
      onPointerDown={(event) => { event.preventDefault(); event.currentTarget.setPointerCapture?.(event.pointerId); drawing.current = true; last.current = point(event); line(last.current, last.current); }}
      onPointerMove={(event) => { if (!drawing.current) return; const next = point(event); line(last.current, next); last.current = next; }} onPointerUp={stop} onPointerCancel={stop} />
    <div className="flex flex-wrap items-center gap-3"><button type="button" className={inspectionSecondary} disabled={!value} onClick={() => onChange("")}>Clear signature</button><span className="text-slate-600">{value ? "Signed" : "Sign in the box with your finger or mouse."}</span></div></div>;
}

/** The one inspection form. SELLO bookings and Dealer Direct inspections both use it. The details at the top are filled in already. */
function Form({ booking, draft }) {
  const { _id: id, vehicle = {}, source, checklist = [] } = booking;
  const template = booking.provider?.reportTemplate;
  const customer = source === "direct" ? booking.directCustomer : { name: booking.contact?.name || booking.customer?.name, phone: booking.contact?.phone, email: booking.customer?.email };
  const { parts, panels } = inspectionLayout(vehicle.category);
  const partName = Object.fromEntries(parts);
  const navigate = useNavigate();
  const { data: user } = useGetMeQuery();
  const [saveDraft, { isLoading: saving }] = inspectionApi.useSaveInspectionReportDraftMutation();
  const [complete, { isLoading: sending }] = inspectionApi.useCompleteInspectionReportMutation();
  const [addPhotos, { isLoading: adding }] = inspectionApi.useAddInspectionPhotosMutation();
  const [removePhoto, { isLoading: removing }] = inspectionApi.useRemoveInspectionPhotoMutation();
  const [photos, setPhotos] = useState(draft.photos || []);
  const [saved, setSaved] = useState("");
  const [error, setError] = useState("");
  const [form, setForm] = useState(() => ({
    version: 2, inspector: draft.inspector || "", registrationCity: draft.registrationCity || "", inspectionDate: draft.inspectionDate || today(), overall: draft.overall || "", remarks: draft.remarks || "",
    overallCondition: draft.overallCondition || "", conditions: draft.version === 2 ? draft.conditions : {}, panels: draft.version === 2 ? draft.panels : {}, accident: draft.accident || "", findings: draft.findings || {}, signature: draft.signature || "", vehicle: draft.vehicle || {},
    papers: draft.papers || {}, checklist: checklist.map((_, i) => draft.checklist?.[i] || ""),
  }));
  // Everything typed is saved by itself after a short pause, when the form is closed, and before the page is left.
  const latest = useRef(form), waiting = useRef(false), done = useRef(false), queue = useRef(Promise.resolve());
  const store = useCallback(() => {
    if (!waiting.current || done.current) return queue.current;
    waiting.current = false;
    const task = queue.current.then(() => done.current ? undefined : saveDraft({ id, draft: latest.current }).unwrap());
    queue.current = task.catch(() => {});
    return task.then(() => { setSaved(waiting.current ? "" : "All changes saved"); }, (reason) => { waiting.current = true; setSaved(""); throw reason; });
  }, [id, saveDraft]);
  const change = (update) => { latest.current = update(latest.current); waiting.current = true; setSaved(""); setForm(latest.current); };
  useEffect(() => {
    if (!waiting.current) return undefined;
    const timer = setTimeout(() => store().catch(() => setSaved("Not saved yet. Check your internet and press Save progress.")), 1500);
    return () => clearTimeout(timer);
  }, [form, store]);
  useEffect(() => {
    const warn = (event) => { if (waiting.current && !done.current) { store().catch(() => {}); event.preventDefault(); event.returnValue = ""; } };
    window.addEventListener("beforeunload", warn);
    return () => { window.removeEventListener("beforeunload", warn); store().catch(() => {}); };
  }, [store]);
  const set = (key, value) => change((old) => ({ ...old, [key]: value }));
  const inside = (group, key, value) => change((old) => ({ ...old, [group]: { ...old[group], [key]: value } }));
  const part = (key, next) => change((old) => ({ ...old, conditions: { ...old.conditions, [key]: { ...old.conditions[key], ...next } } }));
  const save = async () => {
    waiting.current = true;
    try { await store(); toast.success("Progress saved. You can close this and open it again later."); } catch (reason) { toast.error(reason?.data?.message || "Could not save the progress."); }
  };
  const choosePhotos = async (event) => {
    const files = [...event.target.files]; event.target.value = "";
    if (!files.length) return;
    setError("");
    if (photos.length + files.length > 5) return setError("An inspection can have up to five photos.");
    const body = new FormData();
    try { for (const file of files) body.append("photos", await prepareInspectionPhoto(file)); } catch (reason) { return setError(reason.message || "A photo could not be prepared. Choose a JPG or PNG photo."); }
    try { setPhotos(await addPhotos({ id, body }).unwrap()); } catch (reason) { setError(reason?.data?.message || "The photo was not added. Try again."); }
  };
  const dropPhoto = async (photo) => { try { setPhotos(await removePhoto({ id, photo }).unwrap()); } catch (reason) { setError(reason?.data?.message || "The photo was not removed. Try again."); } };
  const finish = async (event) => {
    event.preventDefault();
    setError("");
    const { problem } = readInspectionForm(form, { category: vehicle.category, finish: true });
    if (problem) return setError(problem);
    if (form.checklist.some((value) => !value)) return setError("Complete the extra checks.");
    if (template?.requirePhotos && !photos.length) return setError("Add at least one photo.");
    const body = new FormData();
    body.set("report", JSON.stringify(form));
    done.current = true;
    try {
      await queue.current;
      await complete({ id, body }).unwrap();
      toast.success("Inspection finished. The report is ready.");
      if (user?.role === "admin") navigate("/admin/inspection-marketplace?status=completed", { replace: true });
    } catch (reason) { done.current = false; setError(reason?.data?.message || "Could not finish the inspection."); }
  };
  const known = [["Customer / Vehicle Owner Name", customer?.name], ["Contact Number", customer?.phone], ["Email", customer?.email], ["Vehicle", [vehicle.year, vehicle.make, vehicle.model, vehicle.variant].filter(Boolean).join(" ")], ["Vehicle type", vehicle.category || "Car"], ["Registration Number", vehicle.registration], [usageName(vehicle.category), usageText(vehicle)], ["Chassis number", vehicle.vin]].filter(([, value]) => value);
  // Only what the booking or the owner did not give is asked here.
  const missing = [["registration", "Registration Number", 40], ["variant", "Variant (optional)", 100], ["mileage", `${usageName(vehicle.category)} (optional)`, 7], ["vin", "Chassis number (optional)", 40]].filter(([key]) => vehicle[key] == null || vehicle[key] === "");
  const text = (label, key, props = {}) => <label>{label}<textarea rows={2} maxLength={600} className={inspectionInput} value={form.findings[key] || ""} onChange={(event) => inside("findings", key, event.target.value)} {...props} /></label>;
  return (
    <form onSubmit={finish} className="space-y-4 text-sm">
      {template?.instructions && <p className="whitespace-pre-wrap rounded-lg bg-slate-50 p-3">{template.instructions}</p>}
      <p className="text-slate-600">Inspection reference: <strong className="break-all text-slate-900">{inspectionReference(id)}</strong>. Status: Draft / In Progress.</p>
      <section className={box}><h3 className={heading}>Customer / vehicle owner and vehicle</h3>
        <dl className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{known.map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-slate-600">{label}</dt><dd className="break-words font-semibold">{value}</dd></div>)}</dl>
        <div className="mt-3 grid gap-3 font-medium sm:grid-cols-2 lg:grid-cols-3">
          {missing.map(([key, label, max]) => <label key={key}>{label}<input maxLength={max} inputMode={key === "mileage" ? "numeric" : undefined} className={inspectionInput} value={form.vehicle[key] ?? ""} onChange={(event) => inside("vehicle", key, event.target.value)} /></label>)}
          <label>Registration city<input maxLength={60} className={inspectionInput} value={form.registrationCity} onChange={(event) => set("registrationCity", event.target.value)} /></label>
        </div></section>
      {conditionSections.map(([section, title, keys], index) => <section key={section} className={box}><h3 className={heading}>{index + 1}. {title}</h3>
        <ul className="mt-2 divide-y divide-slate-200">{keys.filter((key) => partName[key]).map((key) => { const label = partName[key], row = form.conditions[key] || {}; return <li key={key} className="grid gap-2 py-2 sm:grid-cols-[12rem_10rem_1fr] sm:items-center">
          <span className="font-semibold" id={`part-${id}-${key}`}>{label}</span>
          <select required aria-labelledby={`part-${id}-${key}`} className={inspectionInput} value={row.condition || ""} onChange={(event) => part(key, { condition: event.target.value })}><Options labels={conditionLabels} /></select>
          <input aria-label={`Note for ${label}`} maxLength={200} required={row.condition === "needs_repair"} placeholder={row.condition === "needs_repair" ? "What needs repair?" : "Note (optional)"} className={inspectionInput} value={row.note || ""} onChange={(event) => part(key, { note: event.target.value })} /></li>; })}</ul>
        {section === "body" && <div className="mt-3 space-y-3 border-t border-slate-200 pt-3">
        <label className="block font-medium sm:max-w-xs">Accident history<select required className={inspectionInput} value={form.accident} onChange={(event) => set("accident", event.target.value)}><Options labels={accidentLabels} /></select></label>
        <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-semibold">Body panels and paint</h4>
        <button type="button" className={inspectionSecondary} onClick={() => change((old) => ({ ...old, panels: Object.fromEntries(panels.map(([key]) => [key, old.panels[key] || "original"])) }))}>Set the empty ones to Original</button></div>
        <div className="grid gap-3 font-medium sm:grid-cols-2 lg:grid-cols-4">{panels.map(([key, label]) => <label key={key}>{label}<select required className={inspectionInput} value={form.panels[key] || ""} onChange={(event) => inside("panels", key, event.target.value)}><Options labels={panelLabels} /></select></label>)}</div></div>}
        <div className="mt-3 font-medium">{text("Findings and observations (optional)", section)}</div></section>)}
      <section className={box}><h3 className={heading}>Vehicle documentation checks</h3>
        <div className="mt-2 grid gap-3 font-medium sm:grid-cols-2 lg:grid-cols-4">{Object.entries(paperChecks).map(([key, label]) => <label key={key}>{label}<select required className={inspectionInput} value={form.papers[key] || ""} onChange={(event) => inside("papers", key, event.target.value)}><Options labels={paperChoices(key)} /></select></label>)}</div></section>
      {checklist.length > 0 && <section className={box}><h3 className={heading}>Extra checks of this garage</h3>
        <div className="mt-2 grid gap-3 font-medium sm:grid-cols-2">{checklist.map((item, i) => <label key={item}>{item}<select required className={inspectionInput} value={form.checklist[i]} onChange={(event) => set("checklist", form.checklist.map((value, n) => n === i ? event.target.value : value))}><Options labels={extra} /></select></label>)}</div></section>}
      <section className={box}><h3 className={heading}>Photographs</h3>
        <label className="mt-2 block font-medium">Photos of the vehicle and of defects ({template?.requirePhotos ? "at least one, " : ""}up to five)<input type="file" accept="image/jpeg,image/png" multiple disabled={adding || photos.length >= 5} className={inspectionInput} onChange={choosePhotos} /></label>
        {adding && <p role="status" className="mt-2">Adding photos…</p>}
        {photos.length > 0 && <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">{photos.map((photo, i) => <li key={photo.id} className="space-y-1"><img src={`data:${photo.contentType};base64,${photo.base64}`} alt={`Inspection photograph ${i + 1}`} className="aspect-[4/3] w-full rounded-lg border border-slate-200 bg-slate-100 object-contain" />
          <button type="button" disabled={removing} aria-label={`Remove photograph ${i + 1}`} className="min-h-11 font-semibold underline" onClick={() => dropPhoto(photo.id)}>Remove</button></li>)}</ul>}</section>
      <section className={box}><h3 className={heading}>Inspector remarks</h3>
        <div className="mt-2 grid gap-3 font-medium sm:grid-cols-[14rem_1fr]">
          <label>Overall condition<select required className={inspectionInput} value={form.overallCondition} onChange={(event) => set("overallCondition", event.target.value)}><Options labels={Object.fromEntries(Object.entries(conditionLabels).filter(([key]) => key !== "not_checked"))} /></select></label>
          <label>Overall Vehicle Condition / Inspection Summary<textarea required minLength={10} maxLength={800} rows={3} className={inspectionInput} value={form.overall} onChange={(event) => set("overall", event.target.value)} /></label>
          <label className="sm:col-span-2">Inspector’s Observations / Remarks (optional)<textarea maxLength={1000} rows={2} className={inspectionInput} value={form.remarks} onChange={(event) => set("remarks", event.target.value)} /></label>
        </div></section>
      <section className={box}><h3 className={heading}>Inspector details</h3>
        <div className="mt-2 grid gap-3 font-medium sm:grid-cols-2"><label>Inspector Name<input required maxLength={120} className={inspectionInput} value={form.inspector} onChange={(event) => set("inspector", event.target.value)} /></label>
          <label>Inspection Date<input type="date" required max={today()} className={inspectionInput} value={form.inspectionDate} onChange={(event) => set("inspectionDate", event.target.value)} /></label></div>
        <div className="mt-3"><SignaturePad value={form.signature} onChange={(value) => set("signature", value)} /></div></section>
      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-900">{error}</p>}
      <div className="flex flex-wrap items-center gap-2"><button type="submit" disabled={sending || adding} className={inspectionPrimary}>{sending ? "Finishing…" : "Finish and make the report"}</button><button type="button" disabled={saving} className={inspectionSecondary} onClick={save}>{saving ? "Saving…" : "Save progress"}</button><span role="status" className="text-slate-600">{saving ? "" : saved}</span></div>
    </form>
  );
}

export default function InspectionForm({ booking }) {
  const { data: draft, isError, refetch } = inspectionApi.useInspectionReportDraftQuery(booking._id, { refetchOnMountOrArgChange: true });
  if (isError) return <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">The form could not be loaded. <button type="button" className="underline" onClick={refetch}>Try again</button></p>;
  if (!draft) return <InspectionLoading>Loading the inspection form…</InspectionLoading>;
  return <Form booking={booking} draft={draft} />;
}
