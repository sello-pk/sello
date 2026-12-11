const field = "min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900";
const group = "space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700";
const secondary = "rounded-lg border px-3 py-2 text-sm font-medium";
const grid = "grid gap-3 sm:grid-cols-2 lg:grid-cols-3";
const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const time = (minutes) => [Math.floor((minutes % 1440) / 60), minutes % 60].map((part) => String(part).padStart(2, "0")).join(":");
const minutes = (value) => {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
};
const visitModes = [["onsite", "At provider"], ["mobile", "Home visit"]];

function Field({ label, as = "input", ...props }) {
  const Control = as;
  return <label className="grid min-w-0 gap-1.5 text-sm font-medium">{label}<Control className={field} {...props} /></label>;
}

export const inspectionProviderTemplate = {
  name: "", kind: "dealer", city: "", address: "", status: "pending",
  capacity: 1, holdMinutes: 15, slotMinutes: 15, bufferMinutes: 15, cancellationHours: 24,
  commissionBasisPoints: 0, taxBasisPoints: 0, blockedDates: [],
  reportTemplate: { instructions: "", requirePhotos: false },
  hours: [{ weekday: 1, opens: 540, closes: 1020 }],
  services: [{ name: "Vehicle inspection", durationMinutes: 60, pricePaisas: "", active: true, modes: ["onsite"] }],
};

export default function InspectionProviderForm({ draft, update, save, cancel, saving, selfService = false }) {
  const patch = (key, value) => update({ ...draft, [key]: value });
  const text = (key) => ({ value: draft[key] ?? "", onChange: (event) => patch(key, event.target.value) });
  const number = (key, scale = 1) => ({
    type: "number", value: draft[key] == null || draft[key] === "" ? "" : draft[key] / scale,
    onChange: (event) => patch(key, event.target.value === "" ? "" : Math.round(event.target.valueAsNumber * scale)),
  });
  const setRow = (key, index, value) => patch(key, draft[key].map((row, i) => i === index ? { ...row, ...value } : row));
  const removeRow = (key, index) => patch(key, draft[key].filter((_, i) => i !== index));
  const office = draft.kind === "okara_office";
  const freeDay = weekdays.findIndex((_, day) => !draft.hours.some((row) => row.weekday === day));
  return <form className="space-y-4 rounded-xl border p-4 sm:p-5" onSubmit={save}>
    <div>
      <h3 className="text-lg font-semibold">{draft.id ? "Edit inspection provider" : "Add inspection provider"}</h3>
      <p className="text-sm text-slate-500">Configure what customers can book and when.</p>
    </div>
    <fieldset className={group}>
      <legend className="px-1 font-semibold">{selfService ? "Provider details" : "Provider and approval"}</legend>
      <div className={grid}>
        <Field label="Provider name" {...text("name")} required maxLength={120} />
        {!selfService && <><Field label="Provider type" as="select" value={draft.kind} disabled={Boolean(draft.id)} onChange={(event) => {
          const kind = event.target.value;
          update({ ...draft, kind, owner: kind === "okara_office" ? undefined : draft.owner,
            city: kind === "okara_office" ? "Okara" : draft.city });
        }}>
          <option value="okara_office">SELLO Okara office</option><option value="dealer">Dealer partner</option><option value="garage">Garage partner</option>
        </Field>
        <Field label="Booking status" as="select" {...text("status")}>
          <option value="pending">Pending approval</option><option value="approved">Approved</option><option value="suspended">Suspended</option><option value="revoked">Revoked</option>
        </Field>
        {["suspended", "revoked"].includes(draft.status) && <Field label="Suspension or revocation reason" as="textarea" rows={2}
          value={draft.statusReason || ""} onChange={(event) => patch("statusReason", event.target.value)} required maxLength={500} />}
        {!office && <Field label="Business owner user ID" {...text("owner")} required pattern="[0-9a-fA-F]{24}" readOnly={Boolean(draft.id)} />}</>}
        <Field label="City" {...text("city")} required maxLength={100} readOnly={office} />
        <Field label="Address" {...text("address")} required maxLength={250} />
      </div>
      {!office && !selfService && <p className="text-sm text-slate-500">Partner approval requires an eligible verified business. Use the owner’s user ID from User Management.</p>}
      <details><summary className="cursor-pointer text-sm font-medium">Map coordinates (optional)</summary>
        <div className={grid + " mt-2"}>{[["latitude", -90, 90], ["longitude", -180, 180]].map(([key, min, max]) =>
          <Field key={key} label={key === "latitude" ? "Latitude" : "Longitude"} type="number" min={min} max={max} step="any"
            value={draft[key] ?? ""} onChange={(event) => patch(key, event.target.value === "" ? "" : event.target.valueAsNumber)} />)}</div>
      </details>
      {!office && <Field label="Home inspection radius (km)" type="number" min={1} max={100} step="any"
        value={draft.mobileRadiusKm ?? ""} onChange={(event) => patch("mobileRadiusKm", event.target.value === "" ? "" : event.target.valueAsNumber)} />}
    </fieldset>
    <fieldset className={group}>
      <legend className="px-1 font-semibold">Services and pricing</legend>
      {office && <p className="text-sm text-slate-500">SELLO Okara inspections are free and take place at the office.</p>}
      {draft.services.map((service, index) => <div key={service._id || index} className="space-y-3 rounded-lg border p-3">
        <div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold">Service {index + 1}</p>
          <button type="button" className={secondary} disabled={draft.services.length === 1} onClick={() => removeRow("services", index)}>Remove</button></div>
        <div className={grid}>
          <Field label="Service name" value={service.name} required maxLength={100} onChange={(event) => setRow("services", index, { name: event.target.value })} />
          <Field label="Public description" value={service.description ?? ""} maxLength={500} onChange={(event) => setRow("services", index, { description: event.target.value })} />
          <Field label="Duration (minutes)" type="number" value={service.durationMinutes} required min={15} max={480} onChange={(event) => setRow("services", index, { durationMinutes: event.target.value === "" ? "" : event.target.valueAsNumber })} />
          {office ? <div className="grid gap-1.5 text-sm font-medium">
            <span>Price</span><span className="rounded-lg border bg-slate-50 px-3 py-2 text-slate-700">Free · PKR 0</span>
          </div> : <Field label="Price (PKR)" type="number" inputMode="decimal"
            value={service.pricePKR ?? (service.pricePaisas === "" ? "" : service.pricePaisas / 100)}
            required min={0.01} max={1000000} step="0.01"
            onChange={(event) => setRow("services", index, { pricePKR: event.target.value })} />}
        </div>
        <div className="flex flex-wrap gap-4 text-sm">
          {(office ? visitModes.slice(0, 1) : visitModes).map(([mode, label]) => <label key={mode} className="flex items-center gap-2">
            <input type="checkbox" checked={office || service.modes.includes(mode)} disabled={office} onChange={(event) => setRow("services", index, { modes: event.target.checked ? [...service.modes, mode] : service.modes.filter((value) => value !== mode) })} /> {label}
          </label>)}
          <label className="flex items-center gap-2"><input type="checkbox" checked={service.active} onChange={(event) => setRow("services", index, { active: event.target.checked })} /> Available to book</label>
        </div>
      </div>)}
      <button type="button" className={secondary} onClick={() => patch("services", [...draft.services, { name: "", durationMinutes: 60, pricePaisas: office ? 0 : "", active: true, modes: ["onsite"] }])}>Add service</button>
      {!office && !selfService && <div className={grid}>
        <Field label="Commission (%)" {...number("commissionBasisPoints", 100)} min={0} max={100} step="0.01" required />
        <Field label="Fixed commission override (PKR)" {...number("commissionFixedPaisas", 100)} min={0} max={1000000} step="0.01" />
        <Field label="Tax (%)" {...number("taxBasisPoints", 100)} min={0} max={100} step="0.01" required />
      </div>}
    </fieldset>
    <fieldset className={group}>
      <legend className="px-1 font-semibold">Availability and booking rules</legend>
      <p className="text-sm text-slate-500">Working hours use Pakistan time. A midnight closing time ends the selected day.</p>
      {draft.hours.map((row, index) => <div key={index} className="grid items-end gap-2 sm:grid-cols-[repeat(3,minmax(0,1fr))_auto]">
        <Field label="Day" as="select" value={row.weekday} onChange={(event) => setRow("hours", index, { weekday: Number(event.target.value) })}>
          {weekdays.map((day, i) => <option key={day} value={i} disabled={draft.hours.some((other, j) => j !== index && other.weekday === i)}>{day}</option>)}
        </Field>
        <Field label="Opens" type="time" required value={time(row.opens)} onChange={(event) => { if (event.target.value) setRow("hours", index, { opens: minutes(event.target.value) }); }} />
        <Field label="Closes" type="time" required value={time(row.closes)} onChange={(event) => { if (event.target.value) setRow("hours", index, { closes: minutes(event.target.value) || 1440 }); }} />
        <button type="button" className={secondary} disabled={draft.hours.length === 1} onClick={() => removeRow("hours", index)}>Remove day</button>
      </div>)}
      <button type="button" className={secondary} disabled={freeDay < 0} onClick={() => patch("hours", [...draft.hours, { weekday: freeDay, opens: 540, closes: 1020 }])}>Add working day</button>
      <div className={grid}>{[
        ["capacity", "Simultaneous inspections", 1, 20], ["slotMinutes", "Slot interval (minutes)", 5, 120],
        ["bufferMinutes", "Buffer (minutes)", 0, 120], ["holdMinutes", "Payment hold (minutes)", 5, 60],
        ["cancellationHours", "Cancellation cutoff (hours)", 0, 168],
      ].map(([key, label, min, max]) => <Field key={key} label={label} {...number(key)} min={min} max={max} required />)}</div>
      <div className="space-y-2">
        {draft.blockedDates.map((date, index) => <div key={index} className="flex flex-wrap items-end gap-2">
          <Field label="Blocked date" type="date" required value={date} onChange={(event) => patch("blockedDates", draft.blockedDates.map((item, i) => i === index ? event.target.value : item))} />
          <button type="button" className={secondary} onClick={() => removeRow("blockedDates", index)}>Remove date</button>
        </div>)}
        <button type="button" className={secondary} onClick={() => patch("blockedDates", [...draft.blockedDates, ""])}>Add blocked date</button>
      </div>
    </fieldset>
    <fieldset className={group}>
      <legend className="px-1 font-semibold">Inspection report</legend>
      <Field label="Inspector instructions" as="textarea" rows={3} maxLength={1500} value={draft.reportTemplate.instructions}
        onChange={(event) => patch("reportTemplate", { ...draft.reportTemplate, instructions: event.target.value })} />
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.reportTemplate.requirePhotos}
        onChange={(event) => patch("reportTemplate", { ...draft.reportTemplate, requirePhotos: event.target.checked })} /> Require inspection photos</label>
    </fieldset>
    <div className="flex flex-wrap gap-2">
      <button className="rounded-lg bg-primary-500 px-4 py-2 font-semibold text-slate-950" disabled={saving} type="submit">{saving ? "Saving…" : "Save provider"}</button>
      <button type="button" className={secondary} onClick={cancel} disabled={saving}>Cancel</button>
    </div>
  </form>;
}
