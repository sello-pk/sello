import { useState } from "react";
import { inspectionApi } from "../../redux/services/inspectionApi";
import { inspectionInput as field, inspectionPrimary, inspectionSecondary as secondary } from "../../components/features/CarInspection/inspectionStyles";
import InspectionLoading from "../../components/features/CarInspection/InspectionLoading";

const card = "min-w-0 space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6 dark:border-slate-700 dark:bg-slate-900";
const grid = "grid gap-3 sm:grid-cols-2 lg:grid-cols-3";
const label = "grid min-w-0 gap-1.5 text-sm font-medium";
const muted = "text-sm text-slate-600 dark:text-slate-300";
const pkr = (paisas) => paisas === "" || paisas == null ? "" : paisas / 100;
const paisas = (value) => value === "" ? "" : Math.round(Number(value) * 100);
// Offer times are entered and shown in Pakistan time.
const toInput = (value) => value ? new Date(+new Date(value) + 5 * 3600000).toISOString().slice(0, 16) : "";
const fromInput = (value) => value ? `${value}:00+05:00` : "";
const offerValue = { percent: ["Discount (%)", 99.99], fixed: ["Discount (PKR)", 1000000], special: ["Special price (PKR)", 1000000] };

function SettingsForm({ saved, providers }) {
  const [save, { isLoading }] = inspectionApi.useSaveInspectionSettingsMutation();
  const [draft, setDraft] = useState(() => ({
    ...saved,
    commission: saved.commission || { type: "percent", basisPoints: "" },
    services: saved.services.map((row) => ({ ...row, checklist: row.checklist.join("\n") })),
    offers: saved.offers.map((row) => ({ ...row, startsAt: toInput(row.startsAt), endsAt: toInput(row.endsAt) })),
  }));
  const [notice, setNotice] = useState(null);
  const patch = (value) => { setNotice(null); setDraft((old) => ({ ...old, ...value })); };
  const row = (key, index, value) => patch({ [key]: draft[key].map((item, i) => i === index ? { ...item, ...value } : item) });
  const remove = (key, index) => patch({ [key]: draft[key].filter((_, i) => i !== index) });
  const { commission } = draft;
  const commissionBlank = (commission.type === "fixed" ? commission.amountPaisas : commission.basisPoints) === "" ||
    (commission.type === "fixed" ? commission.amountPaisas : commission.basisPoints) == null;
  const submit = async (event) => {
    event.preventDefault();
    try {
      await save({
        commission: commissionBlank ? null : commission,
        serviceChargePaisas: draft.serviceChargePaisas || 0, noShowMinutes: Number(draft.noShowMinutes), vehicleCategories: draft.vehicleCategories,
        services: draft.services.map((item) => ({ ...item, checklist: item.checklist.split("\n").map((line) => line.trim()).filter(Boolean) })),
        offers: draft.offers.map((item) => ({ ...item, value: item.type === "free" ? 0 : item.value, startsAt: fromInput(item.startsAt), endsAt: fromInput(item.endsAt) })),
      }).unwrap();
      setNotice({ text: "Saved. New bookings use these settings; existing bookings keep their price and commission." });
    } catch (error) {
      setNotice({ error: true, text: error?.data?.message || "Could not save the settings." });
    }
  };
  return <form className="space-y-5" onSubmit={submit}>
    <section className={card} aria-labelledby="sello-commission">
      <div><h2 id="sello-commission" className="text-lg font-semibold">SELLO Commission</h2>
        <p className={muted}>The default for every provider without their own rate. Only Admin and the provider can see it, never the customer. Set a different rate for one provider in Providers → Edit setup.</p></div>
      <fieldset className="flex flex-wrap gap-4"><legend className="sr-only">Commission type</legend>
        {[["percent", "Percentage"], ["fixed", "Fixed PKR amount"]].map(([type, text]) => <label key={type} className="flex min-h-11 items-center gap-2 text-sm font-medium">
          <input type="radio" name="commission-type" checked={commission.type === type} onChange={() => patch({ commission: type === "percent" ? { type, basisPoints: "" } : { type, amountPaisas: "" } })} /> {text}</label>)}
      </fieldset>
      <label className={label + " max-w-xs"}>{commission.type === "percent" ? "Commission (%)" : "Commission per booking (PKR)"}
        <input className={field} type="number" min={0} max={commission.type === "percent" ? 100 : 1000000} step="0.01"
          value={pkr(commission.type === "percent" ? commission.basisPoints : commission.amountPaisas)}
          onChange={(event) => patch({ commission: { type: commission.type, [commission.type === "percent" ? "basisPoints" : "amountPaisas"]: paisas(event.target.value) } })} /></label>
      {commissionBlank && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">No default commission is set, so SELLO earns nothing from providers without their own rate.</p>}
    </section>

    <section className={card} aria-labelledby="inspection-services-rules">
      <div><h2 id="inspection-services-rules" className="text-lg font-semibold">Service categories, prices and checklists</h2>
        <p className={muted}>Providers must use one of these categories and stay between the minimum and maximum price. Inspectors must complete the checklist.</p></div>
      {!draft.services.length && <p className={muted}>No categories yet. Until you add one, providers can set any price.</p>}
      {draft.services.map((item, index) => <div key={item.id} className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
        <div className={grid}>
          <label className={label}>Category name<input className={field} required maxLength={100} value={item.name} onChange={(event) => row("services", index, { name: event.target.value })} /></label>
          <label className={label}>Minimum price (PKR)<input className={field} type="number" required min={1} max={1000000} step="0.01" value={pkr(item.minPaisas)} onChange={(event) => row("services", index, { minPaisas: paisas(event.target.value) })} /></label>
          <label className={label}>Maximum price (PKR)<input className={field} type="number" required min={1} max={1000000} step="0.01" value={pkr(item.maxPaisas)} onChange={(event) => row("services", index, { maxPaisas: paisas(event.target.value) })} /></label>
        </div>
        <label className={label}>Checklist, one item per line<textarea className={field} rows={4} value={item.checklist} onChange={(event) => row("services", index, { checklist: event.target.value })} /></label>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={item.active} onChange={(event) => row("services", index, { active: event.target.checked })} /> Providers can use this category</label>
          <button type="button" className={secondary} onClick={() => remove("services", index)}>Remove category</button></div>
      </div>)}
      <button type="button" className={secondary} onClick={() => patch({ services: [...draft.services, { id: crypto.randomUUID(), name: "", minPaisas: "", maxPaisas: "", checklist: "", active: true }] })}>Add service category</button>
    </section>

    <section className={card} aria-labelledby="inspection-offers">
      <div><h2 id="inspection-offers" className="text-lg font-semibold">Discounts, special prices and free inspections</h2>
        <p className={muted}>Offers lower the provider’s price, so commission and provider earnings use the lower price too. A free offer pays the provider nothing. When several offers match, the customer gets the lowest price.</p></div>
      {draft.offers.map((item, index) => <div key={item.id} className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
        <div className={grid}>
          <label className={label}>Offer name (customers see this)<input className={field} required maxLength={80} value={item.name} onChange={(event) => row("offers", index, { name: event.target.value })} /></label>
          <label className={label}>Offer type<select className={field} value={item.type} onChange={(event) => row("offers", index, { type: event.target.value, value: "" })}>
            <option value="percent">Percentage discount</option><option value="fixed">Fixed PKR discount</option><option value="special">Special price</option><option value="free">Free inspection</option></select></label>
          {offerValue[item.type] && <label className={label}>{offerValue[item.type][0]}<input className={field} type="number" required min={0.01} max={offerValue[item.type][1]} step="0.01" value={pkr(item.value)} onChange={(event) => row("offers", index, { value: paisas(event.target.value) })} /></label>}
          <label className={label}>Provider<select className={field} value={item.provider || ""} onChange={(event) => row("offers", index, { provider: event.target.value || null })}>
            <option value="">All providers</option>{providers.map((provider) => <option key={provider._id} value={provider._id}>{provider.name}</option>)}</select></label>
          <label className={label}>Starts (PKT)<input className={field} type="datetime-local" required value={item.startsAt} onChange={(event) => row("offers", index, { startsAt: event.target.value })} /></label>
          <label className={label}>Ends (PKT)<input className={field} type="datetime-local" required value={item.endsAt} onChange={(event) => row("offers", index, { endsAt: event.target.value })} /></label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={item.active} onChange={(event) => row("offers", index, { active: event.target.checked })} /> Offer is on</label>
          <button type="button" className={secondary} onClick={() => remove("offers", index)}>Remove offer</button></div>
      </div>)}
      <button type="button" className={secondary} onClick={() => patch({ offers: [...draft.offers, { id: crypto.randomUUID(), name: "", type: "percent", value: "", provider: null, startsAt: toInput(new Date()), endsAt: "", active: true }] })}>Add offer</button>
    </section>

    <section className={card} aria-labelledby="inspection-booking-rules">
      <h2 id="inspection-booking-rules" className="text-lg font-semibold">Booking rules</h2>
      <div className={grid}>
        <label className={label}>SELLO service charge (PKR)<input className={field} type="number" min={0} max={1000000} step="0.01" value={pkr(draft.serviceChargePaisas)} onChange={(event) => patch({ serviceChargePaisas: paisas(event.target.value) })} />
          <span className="font-normal text-slate-600 dark:text-slate-300">Included in the one total customers see. Enter 0 for none.</span></label>
        <label className={label}>Report a missed inspection after (minutes)<input className={field} type="number" required min={0} max={1440} value={draft.noShowMinutes} onChange={(event) => patch({ noShowMinutes: event.target.value })} />
          <span className="font-normal text-slate-600 dark:text-slate-300">How long after the start time a customer can report that the provider did not deliver.</span></label>
      </div>
      <fieldset><legend className="text-sm font-medium">Vehicle categories customers can book</legend>
        <div className="mt-1 flex flex-wrap gap-4">{saved.vehicleTypes.map((name) => <label key={name} className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={draft.vehicleCategories.includes(name)} onChange={(event) => patch({ vehicleCategories: event.target.checked ? [...draft.vehicleCategories, name] : draft.vehicleCategories.filter((value) => value !== name) })} /> {name}</label>)}</div>
      </fieldset>
    </section>
    {notice && <p role={notice.error ? "alert" : "status"} className={`rounded-xl border p-3 text-sm ${notice.error ? "border-rose-200 bg-rose-50 text-rose-900" : "border-emerald-200 bg-emerald-50 text-emerald-900"}`}>{notice.text}</p>}
    <button className={inspectionPrimary + " !bg-[#050B20] !text-white"} disabled={isLoading}>{isLoading ? "Saving…" : "Save pricing and rules"}</button>
  </form>;
}

export default function InspectionSettings({ providers = [] }) {
  const { data, isLoading, isError, refetch } = inspectionApi.useInspectionSettingsQuery(undefined, { refetchOnMountOrArgChange: true });
  if (isLoading) return <InspectionLoading>Loading pricing and rules…</InspectionLoading>;
  if (isError || !data) return <p role="alert" className={card}>Could not load pricing and rules. <button type="button" className="underline" onClick={refetch}>Try again</button></p>;
  return <SettingsForm saved={data} providers={providers} />;
}
