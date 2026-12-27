import { inspectionInput, inspectionPrimary, inspectionSecondary, inspectionDanger, inspectionCard, inspectionStatus } from "./inspectionStyles";
import InspectionLoading from "./InspectionLoading";
import { useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { inspectionApi } from "../../../redux/services/inspectionApi";
import { DownloadInspectionReport } from "./InspectionReport";
import InspectionForm from "./InspectionForm";
import DirectInspections from "./DirectInspections";
import AccordionSummary from "../../common/AccordionSummary";
import InspectionProviderForm from "../../../pages/admin/InspectionProviderForm";
import { inspectionProviderTemplate, inspectionStartingRows } from "./inspectionProviderDefaults";

const paisas = (amount) => Number.isFinite(amount)
  ? `PKR ${(amount / 100).toLocaleString("en-PK")}` : "Not available";
const bookingTime = (value) => new Date(value).toLocaleString("en-GB", { timeZone: "Asia/Karachi", weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });
const statusName = { held: "Waiting for payment", confirmed: "Booked", in_progress: "Being inspected", completed: "Finished", cancelled: "Cancelled", expired: "Not paid in time", needs_reschedule: "New time needed" };
const waiting = (booking) => booking.status === "confirmed" && booking.providerDecision?.status === "pending";
const bookingStatus = (booking) => waiting(booking) ? "New: accept or decline" : statusName[booking.status] || booking.status;
const nextStep = (booking) => waiting(booking) ? "Accept this booking if you can inspect the vehicle at this time."
  : ({ confirmed: booking.mode === "mobile" ? "Go to the customer’s address at this time, then press Start inspection." : "When the vehicle arrives, press Start inspection.",
    in_progress: "Check the vehicle, fill in the report below and send it. Your earning is added after that.",
    held: "The customer has not paid yet. You do not need to do anything.", needs_reschedule: "SELLO is arranging a new time or a refund with the customer." })[booking.status];
const openFirst = (rows) => [...rows].sort((a, b) => (["confirmed", "in_progress"].includes(b.status) + waiting(b)) - (["confirmed", "in_progress"].includes(a.status) + waiting(a)));

function InspectionProviderWallet() {
  const { data, isLoading, isError } = inspectionApi.useInspectionWalletQuery(undefined, { refetchOnMountOrArgChange: true });
  const [request, { isLoading: requesting }] = inspectionApi.useRequestInspectionWithdrawalMutation();
  const pending = useRef(null);
  return <section className={inspectionCard}>
    <h3 className="font-semibold">Your earnings</h3>
    {isLoading && <InspectionLoading>Loading earnings…</InspectionLoading>}
    {isError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">Could not load earnings.</p>}
    {data && <>
      <p>You can withdraw · <strong>{paisas(data.availablePaisas)}</strong></p>
      <p>Coming after you finish booked inspections · {paisas(data.pendingPaisas)}</p>
      {data.availablePaisas > 0 && <form className="flex flex-wrap items-end gap-2" onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const values = new FormData(form);
        const amountPaisas = Math.round(Number(values.get("amount")) * 100);
        const destination = values.get("destination").trim();
        if (pending.current?.amountPaisas !== amountPaisas || pending.current?.destination !== destination) {
          pending.current = { key: crypto.randomUUID(), amountPaisas, destination };
        }
        try {
          await request(pending.current).unwrap();
          pending.current = null;
          form.reset();
          toast.success("Withdrawal requested.");
        } catch (error) {
          toast.error(error?.data?.message || "Could not request withdrawal.");
        }
      }}>
        <label className="grid gap-1">Amount (PKR)<input className={inspectionInput} name="amount" type="number" min="0.01" step="0.01" max={data.availablePaisas / 100} required /></label>
        <label className="grid gap-1">Bank, Easypaisa or JazzCash account to pay<input className={inspectionInput} name="destination" maxLength={120} required /></label>
        <button className={inspectionSecondary} disabled={requesting}>Request withdrawal</button>
      </form>}
      <details className="group/accordion [&>summary]:min-h-11 [&>summary]:py-2 [&>summary:hover]:text-slate-950"><AccordionSummary>Payment history</AccordionSummary>
        {data.transactions.length === 0 && <p>No payments yet.</p>}
        {data.transactions.map(row => <p key={row._id}>{row.description} · {paisas(Math.round(row.amount * 100))} · {row.inspectionPayout?.state || row.status}{row.inspectionPayout?.reason ? ` · ${row.inspectionPayout.reason}` : ""}</p>)}
      </details>
    </>}
  </section>;
}

function DealerInspectionSetup() {
  const { data: setup, isLoading, isError } = inspectionApi.useDealerInspectionSettingsQuery();
  const [save, { isLoading: saving }] = inspectionApi.useSaveDealerInspectionSettingsMutation();
  const provider = setup?.provider;
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState("");
  if (isLoading) return <InspectionLoading>Loading inspection settings…</InspectionLoading>;
  if (isError) return <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">Could not load your inspection settings.</p>;
  if (["suspended", "revoked"].includes(provider?.status)) return <p role="status">SELLO has paused your inspections. {provider.statusReason}</p>;
  if (!draft) return <div className="space-y-2">
    {setup?.rules?.commission && <p className="text-sm">SELLO commission on new bookings: <strong>{setup.rules.commission.type === "fixed" ? paisas(setup.rules.commission.amountPaisas) : `${setup.rules.commission.basisPoints / 100}%`}</strong></p>}
    {!provider && <p>Add your prices and working hours. Customers can then book you.</p>}
    <button type="button" className={inspectionSecondary} onClick={() => setDraft({
      ...inspectionProviderTemplate, ...provider, ...inspectionStartingRows(provider), id: provider?._id,
      reportTemplate: { ...inspectionProviderTemplate.reportTemplate, ...provider?.reportTemplate },
    })}>{provider ? "Change my prices and hours" : "Set my prices and hours"}</button>
  </div>;
  return <>
    {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">{error}</p>}
    <InspectionProviderForm selfService rules={setup.rules} draft={draft} update={setDraft} saving={saving}
      cancel={() => { setDraft(null); setError(""); }}
      save={async (event) => {
        event.preventDefault();
        setError("");
        const services = draft.services.map(({ pricePKR, ...service }) => ({
          ...service, pricePaisas: pricePKR === undefined ? service.pricePaisas : Math.round(Number(pricePKR) * 100),
        }));
        if (services.some(({ pricePaisas }) => !Number.isSafeInteger(pricePaisas) || pricePaisas < 1)) {
          setError("Enter a price for each service.");
          return;
        }
        const payload = { ...draft, services };
        for (const key of ["latitude", "longitude", "mobileRadiusKm"]) if (payload[key] === "") payload[key] = null;
        try {
          await save(payload).unwrap();
          setDraft(null);
          toast.success("Inspection services saved.");
        } catch (failure) {
          setError(failure?.data?.message || "Could not save your inspection services.");
        }
      }} />
  </>;
}

/** What the provider earns. Customers never see this. */
function BookingEarnings({ booking, office }) {
  const price = booking.pricePaisas ?? booking.totalPaisas;
  if (!price) return <p>Free booking{booking.offerName ? ` · ${booking.offerName}` : ""}</p>;
  const rate = booking.commissionRate?.type === "percent" ? ` (${booking.commissionRate.basisPoints / 100}%)` : "";
  const rows = [["Inspection price", price], ...(office ? [] : [[`SELLO commission${rate}`, booking.commissionPaisas || 0],
    ...(booking.taxPaisas ? [["Tax", booking.taxPaisas]] : []), ["You receive", booking.providerPayablePaisas]])];
  return <dl className="grid gap-1 rounded-lg bg-slate-50 p-3 sm:max-w-sm">
    {rows.map(([label, value]) => <div key={label} className="flex justify-between gap-3"><dt>{label}</dt><dd className="font-semibold">{paisas(value)}</dd></div>)}
    {booking.offerName && <p className="text-slate-600">Offer applied · {booking.offerName}</p>}
  </dl>;
}

export default function InspectionProviderBookings({ office = false, dealerSetup = false, compact = false }) {
  const { data: all, isLoading, isError } = inspectionApi.useInspectionProviderBookingsQuery(undefined, { refetchOnMountOrArgChange: true });
  const data = useMemo(() => all?.filter((row) => row.source !== "direct"), [all]);
  const [officePage, setOfficePage] = useState(1);
  const [officeStatus, setOfficeStatus] = useState("");
  const officeRows = (data || []).filter(booking => !officeStatus || booking.status === officeStatus);
  const page = Math.min(officePage, Math.max(1, Math.ceil(officeRows.length / 8)));
  const rows = compact ? officeRows.slice((page - 1) * 8, page * 8) : data && openFirst(data);
  const collapsible = compact || dealerSetup;
  const BookingContainer = collapsible ? "details" : "div";
  const [update, { isLoading: saving }] = inspectionApi.useUpdateInspectionProgressMutation();
  const [decide, { isLoading: deciding }] = inspectionApi.useDecideInspectionBookingMutation();
  const [propose, { isLoading: proposing }] = inspectionApi.useProposeInspectionRescheduleMutation();
  const [cancel, { isLoading: cancelling }] = inspectionApi.useCancelInspectionAsProviderMutation();
  return (
    <div className="space-y-5">
    <DirectInspections office={office} rows={(all || []).filter((row) => row.source === "direct")} />
    <section className={inspectionCard}>
      <h2 className="text-lg font-semibold">{office ? "SELLO office inspections" : "Your inspection bookings"}</h2>
      {dealerSetup && <DealerInspectionSetup />}
      {!office && (dealerSetup ? <details className="group/accordion rounded-xl border border-slate-200 p-4"><AccordionSummary>Your earnings</AccordionSummary><div className="mt-3"><InspectionProviderWallet /></div></details> : <InspectionProviderWallet />)}
      {isLoading && <InspectionLoading>Loading bookings…</InspectionLoading>}
      {isError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">Could not load bookings.</p>}
      {data?.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-sm text-slate-600">No bookings yet. New bookings appear here and we notify you.</p>}
      {compact && <label className="grid max-w-xs gap-1.5 text-sm font-medium">Office booking status
        <select className={inspectionInput} value={officeStatus} onChange={event => { setOfficeStatus(event.target.value); setOfficePage(1); }}>
          <option value="">All statuses</option>{["confirmed", "in_progress", "completed", "held", "expired", "cancelled", "needs_reschedule"].map(status => <option key={status} value={status}>{statusName[status]}</option>)}
        </select></label>}
      {compact && data && !officeRows.length && data.length > 0 && <p>No office bookings match this status.</p>}
      {rows?.map((booking) => (
        <article className="min-w-0 space-y-3 rounded-xl border border-slate-200 p-4 text-sm" key={booking._id}>
          <BookingContainer {...(dealerSetup && ["confirmed", "in_progress"].includes(booking.status) && { open: true })} className={collapsible ? "group/accordion" : "space-y-3"}>
          {collapsible && <AccordionSummary>{[booking.customer?.name || booking.contact?.name || "Customer", booking.vehicle?.make, booking.vehicle?.model, bookingTime(booking.startsAt), bookingStatus(booking)].filter(Boolean).join(" · ")}</AccordionSummary>}
          <div className={collapsible ? "space-y-3 pt-3" : "space-y-3"}>
          <div className="flex flex-wrap items-start justify-between gap-2"><p className="text-base font-semibold">{[booking.vehicle.year, booking.vehicle.make, booking.vehicle.model].filter(Boolean).join(" ")}</p>
            <span className={inspectionStatus(waiting(booking) ? "pending" : booking.status)}>{bookingStatus(booking)}</span></div>
          {nextStep(booking) && <p className="rounded-lg bg-slate-50 p-3 font-medium">{nextStep(booking)}</p>}
          <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
            {[["Time", bookingTime(booking.startsAt)], ["Inspection", booking.serviceName],
              ["Customer", [booking.contact?.name || booking.customer?.name, booking.contact?.phone, booking.customer?.email].filter(Boolean).join(" · ")],
              ["Customer’s address", booking.visitAddress], ["Number plate", booking.vehicle.registration], ["Customer’s message", booking.notes],
            ].filter(([, value]) => value).map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-slate-600">{label}</dt><dd className="whitespace-pre-wrap break-words font-medium">{value}</dd></div>)}
          </dl>
          <BookingEarnings booking={booking} office={office} />
          {booking.status === "cancelled" && booking.cancellation?.by && <p>Cancelled by {{ customer: "the customer", provider: "you", admin: "SELLO", no_show: "the customer, who said the inspection did not happen" }[booking.cancellation.by]}{booking.cancellation.reason && booking.cancellation.by !== "no_show" ? ` · ${booking.cancellation.reason}` : ""}</p>}
          {booking.status === "confirmed" && booking.providerDecision?.status === "pending" && (
            <div className="flex flex-wrap items-start gap-2">
              <button type="button" className={inspectionPrimary} disabled={deciding} onClick={() => {
                decide({ id: booking._id, action: "accepted" }).unwrap().then(() => toast.success("Booking accepted. We told the customer."))
                  .catch((error) => toast.error(error?.data?.message || "Could not accept the booking."));
              }}>Accept booking</button>
              <details><summary className={inspectionDanger + " cursor-pointer list-none [&::-webkit-details-marker]:hidden"}>I can’t do this booking</summary>
                <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={async (event) => {
                  event.preventDefault();
                  const reason = new FormData(event.currentTarget).get("reason");
                  try { await decide({ id: booking._id, action: "rejected", reason }).unwrap(); }
                  catch (error) { toast.error(error?.data?.message || "Could not decline the booking."); }
                }}>
                  <label className="grid gap-1">Reason (the customer will see this)<input name="reason" className={inspectionInput} required maxLength={500} /></label>
                  <button type="submit" className={inspectionDanger} disabled={deciding}>Decline booking</button>
                </form></details>
            </div>
          )}
          {booking.status === "confirmed" && booking.providerDecision?.status !== "pending" && (
            <button type="button" disabled={saving} className={inspectionPrimary} onClick={() => {
              update({ id: booking._id, status: "in_progress" }).unwrap().catch((error) => toast.error(error?.data?.message || "Could not start inspection."));
            }}>Start inspection</button>
          )}
          {booking.status === "confirmed" && booking.providerDecision?.status === "accepted" && <details className="group/accordion [&>summary]:min-h-11 [&>summary]:py-2 [&>summary:hover]:text-slate-950">
            <AccordionSummary>Ask for a different time</AccordionSummary>
            <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={async (event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              try {
                await propose({ id: booking._id, start: `${data.get("slot")}:00+05:00`, reason: data.get("reason") }).unwrap();
                toast.success("Sent. The booked time stays the same until the customer accepts.");
              } catch (error) {
                toast.error(error?.data?.message || "Could not send the new time.");
              }
            }}>
              <label className="grid gap-1">New date and time<input className={inspectionInput} name="slot" type="datetime-local" required /></label>
              <label className="grid gap-1">Reason<input className={inspectionInput} name="reason" required maxLength={500} /></label>
              <button className={inspectionSecondary} disabled={proposing}>Send to customer</button>
            </form>
          </details>}
          {booking.status === "in_progress" && <details open className="group/accordion"><AccordionSummary>Inspection form</AccordionSummary><div className="mt-3"><InspectionForm booking={booking} /></div></details>}
          {(booking.status === "in_progress" || (booking.status === "confirmed" && booking.providerDecision?.status !== "pending")) && <details className="group/accordion [&>summary]:min-h-11 [&>summary]:py-2">
            <AccordionSummary>Cancel this booking</AccordionSummary>
            <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={async (event) => {
              event.preventDefault();
              try {
                await cancel({ id: booking._id, reason: new FormData(event.currentTarget).get("reason") }).unwrap();
                toast.success("Booking cancelled. The customer can choose a refund or another provider.");
              } catch (error) { toast.error(error?.data?.message || "Could not cancel the booking."); }
            }}>
              <p className="w-full text-slate-600">The customer gets a full refund and you earn nothing for this booking. SELLO counts cancellations in your performance.</p>
              <label className="grid gap-1">Reason for cancelling<input className={inspectionInput} name="reason" required maxLength={500} /></label>
              <button className={inspectionDanger} disabled={cancelling}>Cancel booking</button>
            </form>
          </details>}
          {booking.status === "completed" && <DownloadInspectionReport id={booking._id} admin={office} />}
          </div>
          </BookingContainer>
        </article>
      ))}
      {compact && officeRows.length > 0 && <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span>Page {page} of {Math.max(1, Math.ceil(officeRows.length / 8))} · {officeRows.length} office bookings</span><div className="flex gap-2">
          <button type="button" className={inspectionSecondary} disabled={page === 1} onClick={() => setOfficePage(page - 1)}>Previous office bookings</button>
          <button type="button" className={inspectionSecondary} disabled={page * 8 >= officeRows.length} onClick={() => setOfficePage(page + 1)}>Next office bookings</button>
        </div>
      </div>}
    </section>
    </div>
  );
}
