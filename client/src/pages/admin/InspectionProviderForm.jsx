import { inspectionInput as field, inspectionSecondary as secondary, inspectionPrimary } from "../../components/features/CarInspection/inspectionStyles";
import AccordionSummary from "../../components/common/AccordionSummary";
import { lazy, Suspense } from "react";
import InspectionDealerPicker from "./InspectionDealerPicker";
const InspectionPinPicker = lazy(() => import("../../components/features/CarInspection/InspectionPinPicker"));
const group = "min-w-0 space-y-4 rounded-xl bg-slate-50 p-4 dark:bg-slate-800";
const grid = "grid gap-3 sm:grid-cols-2 lg:grid-cols-3";
const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const time = (minutes) => [Math.floor((minutes % 1440) / 60), minutes % 60].map((part) => String(part).padStart(2, "0")).join(":");
const minutes = (value) => {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
};
const visitModes = [["onsite", "Customer comes to us"], ["mobile", "We go to the customer"]];

function Field({ label, as = "input", ...props }) {
  const Control = as;
  return <label className="grid min-w-0 gap-1.5 text-sm font-medium">{label}<Control className={field} {...props} /></label>;
}

export default function InspectionProviderForm({ draft, update, save, cancel, saving, selfService = false, rules }) {
  const patch = (key, value) => update({ ...draft, [key]: value });
  const text = (key) => ({ value: draft[key] ?? "", onChange: (event) => patch(key, event.target.value) });
  const number = (key, scale = 1) => ({
    type: "number", value: draft[key] == null || draft[key] === "" ? "" : draft[key] / scale,
    onChange: (event) => patch(key, event.target.value === "" ? "" : Math.round(event.target.valueAsNumber * scale)),
  });
  const setRow = (key, index, value) => patch(key, draft[key].map((row, i) => i === index ? { ...row, ...value } : row));
  const removeRow = (key, index) => patch(key, draft[key].filter((_, i) => i !== index));
  const office = draft.kind === "okara_office";
  const homeVisits = draft.services.some((service) => service.active && service.modes.includes("mobile"));
  const categories = rules?.services || [];
  const ruleFor = (service) => categories.find((rule) => rule.id === service.category);
  const commissionMode = draft.commissionMode || (draft.commissionFixedPaisas != null && draft.commissionFixedPaisas !== "" ? "fixed" : draft.commissionBasisPoints > 0 ? "percent" : "default");
  const earnings = (service) => {
    const price = Math.round(Number(service.pricePKR ?? service.pricePaisas / 100) * 100);
    if (!selfService || !rules?.commission || !(price > 0)) return null;
    const tax = Math.round(price * (draft.taxBasisPoints || 0) / 10000);
    const commission = Math.min(price - tax, rules.commission.type === "fixed" ? rules.commission.amountPaisas : Math.round(price * rules.commission.basisPoints / 10000));
    const pkr = (value) => `PKR ${(value / 100).toLocaleString("en-PK")}`;
    return `SELLO commission ${pkr(commission)}${tax ? ` · Tax ${pkr(tax)}` : ""} · You receive ${pkr(price - commission - tax)}`;
  };
  const freeDay = weekdays.findIndex((_, day) => !draft.hours.some((row) => row.weekday === day));
  return <form className="min-w-0 space-y-5" onSubmit={save}>
    <div>
      <h3 className="text-lg font-semibold">{selfService ? "Your prices and hours" : draft.id ? "Edit inspection provider" : "Add inspection provider"}</h3>
      <p className="text-sm text-slate-500">{selfService ? "Customers see this when they book you." : "Set what customers can book and when."}</p>
    </div>
    <fieldset className={group}>
      <legend className="px-1 font-semibold">{selfService ? "1. Your business" : "Provider and approval"}</legend>
      <div className={grid}>
        <Field label={selfService ? "Business name" : "Provider name"} {...text("name")} required maxLength={120} />
        {!selfService && <><Field label="Provider type" as="select" value={draft.kind} disabled={Boolean(draft.id)} onChange={(event) => {
          const kind = event.target.value;
          update({ ...draft, kind, owner: kind === "okara_office" ? undefined : draft.owner });
        }}>
          <option value="okara_office">SELLO Okara office</option><option value="dealer">Dealer partner</option><option value="garage">Garage partner</option>
        </Field>
        <Field label="Booking status" as="select" {...text("status")}>
          <option value="pending">Pending approval</option><option value="approved">Approved</option><option value="suspended">Suspended</option><option value="revoked">Revoked</option>
        </Field>
        {["suspended", "revoked"].includes(draft.status) && <Field label="Suspension or revocation reason" as="textarea" rows={2}
          value={draft.statusReason || ""} onChange={(event) => patch("statusReason", event.target.value)} required maxLength={500} />}
        {!office && <InspectionDealerPicker kind={draft.kind} value={draft.owner} onChange={value => patch("owner", value)} readOnly={Boolean(draft.id)} />}</>}
        <Field label="City" {...text("city")} required maxLength={100} />
        <Field label="Address" {...text("address")} required maxLength={250} />
      </div>
      {!office && !selfService && <p className="text-sm text-slate-500">Eligible dealers receive a provider profile automatically. This form is an optional Admin override.</p>}
      <details open={!office} className="group/accordion [&>summary]:min-h-11 [&>summary]:py-2 [&>summary:hover]:text-slate-950"><AccordionSummary>Business location on the map {homeVisits ? "(needed for home visits)" : "(optional, you can skip this)"}</AccordionSummary>
        <div className="mt-2"><Suspense fallback={<p role="status">Loading map…</p>}>
          <InspectionPinPicker latitude={draft.latitude} longitude={draft.longitude} city={draft.city} address={draft.address} onPick={(latitude, longitude) => update((old) => ({ ...old, latitude, longitude }))} />
        </Suspense></div>
      </details>
      {rules?.vehicleCategories && <fieldset><legend className="text-sm font-medium">Which vehicles do you inspect?</legend>
        <div className="mt-1 flex flex-wrap gap-4">{rules.vehicleCategories.map((name) => {
          const chosen = draft.vehicleCategories?.length ? draft.vehicleCategories : ["Car"];
          return <label key={name} className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={chosen.includes(name)}
            onChange={(event) => patch("vehicleCategories", event.target.checked ? [...chosen, name] : chosen.filter((value) => value !== name))} /> {name}{selfService && chosen.includes(name) && Array.isArray(draft.approvedCategories) && !draft.approvedCategories.includes(name) && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">Waiting for SELLO</span>}</label>;
        })}</div>{selfService && <p className="text-sm text-slate-500">SELLO approves each new vehicle type before customers can book it. The types you already offer continue.</p>}</fieldset>}
      {<Field label="How far do you travel for home visits? (km, leave empty if you do not)" type="number" min={1} max={100} step="any"
        value={draft.mobileRadiusKm ?? ""} onChange={(event) => patch("mobileRadiusKm", event.target.value === "" ? "" : event.target.valueAsNumber)} />}
    </fieldset>
    <fieldset className={group}>
      <legend className="px-1 font-semibold">{selfService ? "2. Your inspections and prices" : "Services and pricing"}</legend>
      {office && <p className="text-sm text-slate-500">Office bookings stay off until every service has a price. SELLO keeps the full amount.</p>}
      {selfService && rules?.commission && <p className="rounded-lg border border-slate-200 bg-white p-3 text-sm">SELLO commission: <strong>{rules.commission.type === "fixed" ? `PKR ${(rules.commission.amountPaisas / 100).toLocaleString("en-PK")} per booking` : `${rules.commission.basisPoints / 100}% of your price`}</strong>. Customers do not see this.</p>}
      {draft.services.map((service, index) => <div key={service._id || index} className="space-y-3 rounded-lg border p-3">
        <div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold">Inspection {index + 1}</p>
          <button type="button" className={secondary} disabled={draft.services.length === 1} onClick={() => removeRow("services", index)}>Remove</button></div>
        <div className={grid}>
          <Field label="Name customers see" value={service.name} required maxLength={100} onChange={(event) => setRow("services", index, { name: event.target.value })} />
          {categories.length > 0 && <Field label="Inspection type" as="select" required={service.active} value={ruleFor(service) ? service.category : ""} onChange={(event) => setRow("services", index, { category: event.target.value })}>
            <option value="" disabled>Choose a type</option>{categories.map((rule) => <option key={rule.id} value={rule.id}>{rule.name}</option>)}
          </Field>}
          <Field label="Short description (optional)" value={service.description ?? ""} maxLength={500} onChange={(event) => setRow("services", index, { description: event.target.value })} />
          <Field label="How long it takes (minutes)" type="number" value={service.durationMinutes} required min={15} max={480} onChange={(event) => setRow("services", index, { durationMinutes: event.target.value === "" ? "" : event.target.valueAsNumber })} />
          {<Field label={ruleFor(service) ? `Price (PKR ${(ruleFor(service).minPaisas / 100).toLocaleString("en-PK")} to ${(ruleFor(service).maxPaisas / 100).toLocaleString("en-PK")})` : "Price (PKR)"} type="number" inputMode="decimal"
            value={service.pricePKR ?? (!service.pricePaisas ? "" : service.pricePaisas / 100)}
            required min={0.01} max={1000000} step="0.01"
            onChange={(event) => setRow("services", index, { pricePKR: event.target.value })} />}
        </div>
        {earnings(service) && <p className="text-sm font-medium text-slate-700">{earnings(service)}</p>}
        <div className="flex flex-wrap gap-4 text-sm">
          {visitModes.map(([mode, label]) => <label key={mode} className="flex min-h-11 items-center gap-2">
            <input type="checkbox" checked={service.modes.includes(mode)} onChange={(event) => setRow("services", index, { modes: event.target.checked ? [...service.modes, mode] : service.modes.filter((value) => value !== mode) })} /> {label}
          </label>)}
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={service.active} onChange={(event) => setRow("services", index, { active: event.target.checked })} /> Customers can book this</label>
        </div>
      </div>)}
      <button type="button" className={secondary} onClick={() => patch("services", [...draft.services, { name: "", durationMinutes: 60, pricePaisas: "", active: true, modes: ["onsite"] }])}>{draft.services.length ? "Add another inspection" : "Add your first inspection"}</button>
    </fieldset>
    {!office && !selfService && <fieldset className={group}>
      <legend className="px-1 font-semibold">SELLO Commission</legend>
      <p className="text-sm text-slate-500">Visible to Admin and this provider only. A new rate applies to new bookings.</p>
      <div className={grid}>
        <Field label="Commission for this provider" as="select" value={commissionMode} onChange={(event) => update({ ...draft, commissionMode: event.target.value })}>
          <option value="default">Use the SELLO default</option><option value="percent">Own percentage</option><option value="fixed">Own fixed PKR amount</option>
        </Field>
        {commissionMode === "percent" && <Field label="Commission (%)" {...number("commissionBasisPoints", 100)} min={0} max={100} step="0.01" required />}
        {commissionMode === "fixed" && <Field label="Commission per booking (PKR)" {...number("commissionFixedPaisas", 100)} min={0} max={1000000} step="0.01" required />}
        <Field label="Tax (%)" {...number("taxBasisPoints", 100)} min={0} max={100} step="0.01" required />
      </div>
    </fieldset>}
    <fieldset className={group}>
      <legend className="px-1 font-semibold">{selfService ? "3. Your working hours" : "Working hours and booking rules"}</legend>
      <p className="text-sm text-slate-500">Pakistan time. Add each day you work.</p>
      {draft.hours.map((row, index) => <div key={index} className="grid items-end gap-2 sm:grid-cols-[repeat(3,minmax(0,1fr))_auto]">
        <Field label="Day" as="select" value={row.weekday} onChange={(event) => setRow("hours", index, { weekday: Number(event.target.value) })}>
          {weekdays.map((day, i) => <option key={day} value={i} disabled={draft.hours.some((other, j) => j !== index && other.weekday === i)}>{day}</option>)}
        </Field>
        <Field label="Opens" type="time" required value={time(row.opens)} onChange={(event) => { if (event.target.value) setRow("hours", index, { opens: minutes(event.target.value) }); }} />
        <Field label="Closes" type="time" required value={time(row.closes)} onChange={(event) => { if (event.target.value) setRow("hours", index, { closes: minutes(event.target.value) || 1440 }); }} />
        <button type="button" className={secondary} disabled={draft.hours.length === 1} onClick={() => removeRow("hours", index)}>Remove day</button>
      </div>)}
      <button type="button" className={secondary} disabled={freeDay < 0} onClick={() => patch("hours", [...draft.hours, { weekday: freeDay, opens: 540, closes: 1020 }])}>Add working day</button>
      <details open={!selfService} className="group/accordion [&>summary]:min-h-11 [&>summary]:py-2"><AccordionSummary>More booking settings (you can leave these as they are)</AccordionSummary><div className={grid + " mt-2"}>{[
        ["capacity", "Vehicles you can inspect at the same time", 1, 20], ["slotMinutes", "Offer a start time every (minutes)", 5, 120],
        ["bufferMinutes", "Break between inspections (minutes)", 0, 120], ["holdMinutes", "Time the customer has to pay (minutes)", 5, 60],
        ["cancellationHours", "Customer can cancel until (hours before)", 0, 168],
      ].map(([key, label, min, max]) => <Field key={key} label={label} {...number(key)} min={min} max={max} required />)}</div></details>
      <div className="space-y-2">
        {draft.blockedDates.map((date, index) => <div key={index} className="flex flex-wrap items-end gap-2">
          <Field label="Day off" type="date" required value={date} onChange={(event) => patch("blockedDates", draft.blockedDates.map((item, i) => i === index ? event.target.value : item))} />
          <button type="button" className={secondary} onClick={() => removeRow("blockedDates", index)}>Remove</button>
        </div>)}
        <button type="button" className={secondary} onClick={() => patch("blockedDates", [...draft.blockedDates, ""])}>Add a day off</button>
      </div>
    </fieldset>
    <fieldset className={group}>
      <legend className="px-1 font-semibold">{selfService ? "4. Report (optional)" : "Inspection report"}</legend>
      <Field label="Notes for your inspector" as="textarea" rows={3} maxLength={1500} value={draft.reportTemplate.instructions}
        onChange={(event) => patch("reportTemplate", { ...draft.reportTemplate, instructions: event.target.value })} />
      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={draft.reportTemplate.requirePhotos}
        onChange={(event) => patch("reportTemplate", { ...draft.reportTemplate, requirePhotos: event.target.checked })} /> Photos must be added to every report</label>
    </fieldset>
    <div className="sticky bottom-0 z-10 flex flex-wrap gap-2 border-t border-slate-200 bg-white py-3 dark:border-slate-700 dark:bg-slate-900">
      <button className={inspectionPrimary + (!selfService ? " !bg-[#0B1736] !text-white" : "")} disabled={saving} type="submit">{saving ? "Saving…" : selfService ? "Save" : "Save provider"}</button>
      <button type="button" className={secondary} onClick={cancel} disabled={saving}>Cancel</button>
    </div>
  </form>;
}
