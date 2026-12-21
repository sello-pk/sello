import { inspectionInput, inspectionPrimary, inspectionSecondary, inspectionDanger, inspectionCard, inspectionStatus } from "./inspectionStyles";
import InspectionLoading from "./InspectionLoading";
import { useRef, useState } from "react";
import toast from "react-hot-toast";
import { inspectionApi } from "../../../redux/services/inspectionApi";
import { DownloadInspectionReport, InspectionReportForm } from "./InspectionReport";
import AccordionSummary from "../../common/AccordionSummary";
import InspectionProviderForm from "../../../pages/admin/InspectionProviderForm";
import { inspectionProviderTemplate } from "./inspectionProviderDefaults";

const paisas = (amount) => Number.isFinite(amount)
  ? `PKR ${(amount / 100).toLocaleString("en-PK")}` : "Not available";

function InspectionProviderWallet() {
  const { data, isLoading, isError } = inspectionApi.useInspectionWalletQuery(undefined, { refetchOnMountOrArgChange: true });
  const [request, { isLoading: requesting }] = inspectionApi.useRequestInspectionWithdrawalMutation();
  const pending = useRef(null);
  return <section className={inspectionCard}>
    <h3 className="font-semibold">Inspection earnings</h3>
    {isLoading && <InspectionLoading>Loading earnings…</InspectionLoading>}
    {isError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">Could not load earnings.</p>}
    {data && <>
      <p>Available to withdraw · <strong>{paisas(data.availablePaisas)}</strong></p>
      <p>Pending inspection earnings · {paisas(data.pendingPaisas)}</p>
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
        <label className="grid gap-1">Bank or mobile wallet payout details<input className={inspectionInput} name="destination" maxLength={120} required /></label>
        <button className={inspectionSecondary} disabled={requesting}>Request withdrawal</button>
      </form>}
      <details className="group/accordion [&>summary]:min-h-11 [&>summary]:py-2 [&>summary:hover]:text-slate-950"><AccordionSummary>Inspection wallet transactions</AccordionSummary>
        {data.transactions.length === 0 && <p>No transactions yet.</p>}
        {data.transactions.map(row => <p key={row._id}>{row.description} · {paisas(Math.round(row.amount * 100))} · {row.inspectionPayout?.state || row.status}{row.inspectionPayout?.reason ? ` · ${row.inspectionPayout.reason}` : ""}</p>)}
      </details>
    </>}
  </section>;
}

function DealerInspectionSetup() {
  const { data: provider, isLoading, isError } = inspectionApi.useDealerInspectionSettingsQuery();
  const [save, { isLoading: saving }] = inspectionApi.useSaveDealerInspectionSettingsMutation();
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState("");
  if (isLoading) return <InspectionLoading>Loading inspection settings…</InspectionLoading>;
  if (isError) return <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">Could not load your inspection settings.</p>;
  if (["suspended", "revoked"].includes(provider?.status)) return <p role="status">Admin has restricted this provider. {provider.statusReason}</p>;
  if (!draft) return <div className="space-y-2">
    {!provider && <p>Set your services, prices and availability so customers can book your inspections.</p>}
    <button type="button" className={inspectionSecondary} onClick={() => setDraft({
      ...inspectionProviderTemplate, ...provider, id: provider?._id,
      reportTemplate: { ...inspectionProviderTemplate.reportTemplate, ...provider?.reportTemplate },
    })}>{provider ? "Edit inspection services" : "Set up inspection services"}</button>
  </div>;
  return <>
    {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">{error}</p>}
    <InspectionProviderForm selfService draft={draft} update={setDraft} saving={saving}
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

export default function InspectionProviderBookings({ office = false, dealerSetup = false, compact = false }) {
  const { data, isLoading, isError } = inspectionApi.useInspectionProviderBookingsQuery(undefined, { refetchOnMountOrArgChange: true });
  const [officePage, setOfficePage] = useState(1);
  const [officeStatus, setOfficeStatus] = useState("");
  const officeRows = (data || []).filter(booking => !officeStatus || booking.status === officeStatus);
  const page = Math.min(officePage, Math.max(1, Math.ceil(officeRows.length / 8)));
  const rows = compact ? officeRows.slice((page - 1) * 8, page * 8) : data;
  const collapsible = compact || dealerSetup;
  const BookingContainer = collapsible ? "details" : "div";
  const [update, { isLoading: saving }] = inspectionApi.useUpdateInspectionProgressMutation();
  const [decide, { isLoading: deciding }] = inspectionApi.useDecideInspectionBookingMutation();
  const [propose, { isLoading: proposing }] = inspectionApi.useProposeInspectionRescheduleMutation();
  return (
    <section className={inspectionCard}>
      <h2 className="text-lg font-semibold">{office ? "Okara office inspections" : "Inspection bookings"}</h2>
      {dealerSetup && <DealerInspectionSetup />}
      {!office && (dealerSetup ? <details className="group/accordion rounded-xl border border-slate-200 p-4"><AccordionSummary>Inspection earnings</AccordionSummary><div className="mt-3"><InspectionProviderWallet /></div></details> : <InspectionProviderWallet />)}
      {isLoading && <InspectionLoading>Loading bookings…</InspectionLoading>}
      {isError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">Could not load bookings.</p>}
      {data?.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-sm text-slate-600">No inspection bookings.</p>}
      {compact && <label className="grid max-w-xs gap-1.5 text-sm font-medium">Office booking status
        <select className={inspectionInput} value={officeStatus} onChange={event => { setOfficeStatus(event.target.value); setOfficePage(1); }}>
          <option value="">All statuses</option>{["confirmed", "in_progress", "completed", "held", "expired", "cancelled", "needs_reschedule"].map(status => <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}
        </select></label>}
      {compact && data && !officeRows.length && data.length > 0 && <p>No office bookings match this status.</p>}
      {rows?.map((booking) => (
        <article className="min-w-0 space-y-3 rounded-xl border border-slate-200 p-4 text-sm" key={booking._id}>
          <BookingContainer className={collapsible ? "group/accordion" : "space-y-3"}>
          {collapsible && <AccordionSummary>{[booking.customer?.name || booking.contact?.name || "Customer", booking.vehicle?.make, booking.vehicle?.model, booking.status.replaceAll("_", " ")].filter(Boolean).join(" · ")}</AccordionSummary>}
          <div className={collapsible ? "space-y-3 pt-3" : "space-y-3"}>
          <p className="font-semibold">{booking.serviceName} · {booking.vehicle.make} {booking.vehicle.model}</p>
          <p className="break-words">{booking.customer?.name} · {booking.customer?.email}</p>
          {(booking.contact?.name || booking.contact?.phone) && <p>{[booking.contact.name, booking.contact.phone].filter(Boolean).join(" · ")}</p>}
          {booking.notes && <p className="whitespace-pre-wrap break-words text-sm">Customer notes · {booking.notes}</p>}
          <p>{new Date(booking.startsAt).toLocaleString("en-PK", { timeZone: "Asia/Karachi" })} PKT · <span className={inspectionStatus(booking.status)}>{booking.status.replaceAll("_", " ")}</span></p>
          {booking.visitAddress && <p>{booking.visitAddress}</p>}
          <p>Provider payable · {paisas(booking.providerPayablePaisas)}</p>
          {booking.status === "confirmed" && booking.providerDecision?.status === "pending" && (
            <form className="flex flex-wrap items-end gap-2" onSubmit={async (event) => {
              event.preventDefault();
              const reason = new FormData(event.currentTarget).get("reason");
              try { await decide({ id: booking._id, action: "rejected", reason }).unwrap(); }
              catch (error) { toast.error(error?.data?.message || "Could not decline the appointment."); }
            }}>
              <button type="button" className={inspectionPrimary} disabled={deciding} onClick={() => {
                decide({ id: booking._id, action: "accepted" }).unwrap().catch((error) => toast.error(error?.data?.message || "Could not accept the appointment."));
              }}>Accept booking</button>
              <label className="grid gap-1">Reason for declining<input name="reason" className={inspectionInput} required maxLength={500} /></label>
              <button type="submit" className={inspectionDanger} disabled={deciding}>Decline booking</button>
            </form>
          )}
          {booking.status === "confirmed" && booking.providerDecision?.status !== "pending" && (
            <button type="button" disabled={saving} className={inspectionPrimary} onClick={() => {
              update({ id: booking._id, status: "in_progress" }).unwrap().catch((error) => toast.error(error?.data?.message || "Could not start inspection."));
            }}>Start inspection</button>
          )}
          {booking.status === "confirmed" && booking.providerDecision?.status === "accepted" && <details className="group/accordion [&>summary]:min-h-11 [&>summary]:py-2 [&>summary:hover]:text-slate-950">
            <AccordionSummary>Propose a new appointment</AccordionSummary>
            <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={async (event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              try {
                await propose({ id: booking._id, start: `${data.get("slot")}:00+05:00`, reason: data.get("reason") }).unwrap();
                toast.success("New appointment proposed. The current booking remains in place until the customer accepts.");
              } catch (error) {
                toast.error(error?.data?.message || "Could not propose a new appointment.");
              }
            }}>
              <label className="grid gap-1">Proposed date and time (PKT)<input className={inspectionInput} name="slot" type="datetime-local" required /></label>
              <label className="grid gap-1">Reason<input className={inspectionInput} name="reason" required maxLength={500} /></label>
              <button className={inspectionSecondary} disabled={proposing}>Send proposal</button>
            </form>
          </details>}
          {booking.status === "in_progress" && <InspectionReportForm id={booking._id} template={booking.provider?.reportTemplate} />}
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
  );
}
