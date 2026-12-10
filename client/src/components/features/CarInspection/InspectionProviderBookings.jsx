import { useRef } from "react";
import toast from "react-hot-toast";
import { inspectionApi } from "../../../redux/services/inspectionApi";
import { DownloadInspectionReport, InspectionReportForm } from "./InspectionReport";
import AccordionSummary from "../../common/AccordionSummary";

const paisas = (amount) => `PKR ${(amount / 100).toLocaleString("en-PK")}`;

function InspectionProviderWallet() {
  const { data, isLoading, isError } = inspectionApi.useInspectionWalletQuery(undefined, { refetchOnMountOrArgChange: true });
  const [request, { isLoading: requesting }] = inspectionApi.useRequestInspectionWithdrawalMutation();
  const pending = useRef(null);
  return <section className="space-y-3 rounded-xl border p-4">
    <h3 className="font-semibold">Inspection earnings</h3>
    {isLoading && <p role="status">Loading earnings…</p>}
    {isError && <p role="alert">Could not load earnings.</p>}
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
        <label className="grid gap-1">Amount (PKR)<input className="rounded border p-2" name="amount" type="number" min="0.01" step="0.01" max={data.availablePaisas / 100} required /></label>
        <label className="grid gap-1">Bank or mobile wallet payout details<input className="rounded border p-2" name="destination" maxLength={120} required /></label>
        <button className="rounded border px-3 py-2" disabled={requesting}>Request withdrawal</button>
      </form>}
      <details className="group/accordion"><AccordionSummary>Inspection wallet transactions</AccordionSummary>
        {data.transactions.length === 0 && <p>No transactions yet.</p>}
        {data.transactions.map(row => <p key={row._id}>{row.description} · {paisas(Math.round(row.amount * 100))} · {row.inspectionPayout?.state || row.status}{row.inspectionPayout?.reason ? ` · ${row.inspectionPayout.reason}` : ""}</p>)}
      </details>
    </>}
  </section>;
}

export default function InspectionProviderBookings({ office = false }) {
  const { data, isLoading, isError } = inspectionApi.useInspectionProviderBookingsQuery(undefined, { refetchOnMountOrArgChange: true });
  const [update, { isLoading: saving }] = inspectionApi.useUpdateInspectionProgressMutation();
  const [decide, { isLoading: deciding }] = inspectionApi.useDecideInspectionBookingMutation();
  const [propose, { isLoading: proposing }] = inspectionApi.useProposeInspectionRescheduleMutation();
  return (
    <section className="space-y-3 rounded-xl border bg-white p-4">
      <h2 className="text-lg font-semibold">{office ? "Okara office inspections" : "Inspection bookings"}</h2>
      {!office && <InspectionProviderWallet />}
      {isLoading && <p role="status">Loading bookings…</p>}
      {isError && <p role="alert">Could not load bookings.</p>}
      {data?.length === 0 && <p>No inspection bookings.</p>}
      {data?.map((booking) => (
        <article className="space-y-2 rounded-lg border p-3" key={booking._id}>
          <p className="font-semibold">{booking.serviceName} · {booking.vehicle.make} {booking.vehicle.model}</p>
          <p>{booking.customer?.name} · {booking.customer?.email}</p>
          {(booking.contact?.name || booking.contact?.phone) && <p>{[booking.contact.name, booking.contact.phone].filter(Boolean).join(" · ")}</p>}
          {booking.notes && <p className="whitespace-pre-wrap break-words text-sm">Customer notes · {booking.notes}</p>}
          <p>{new Date(booking.startsAt).toLocaleString("en-PK", { timeZone: "Asia/Karachi" })} PKT · {booking.status.replaceAll("_", " ")}</p>
          {booking.visitAddress && <p>{booking.visitAddress}</p>}
          <p>Provider payable · PKR {(booking.providerPayablePaisas / 100).toLocaleString()}</p>
          {booking.status === "confirmed" && booking.providerDecision?.status === "pending" && (
            <form className="flex flex-wrap items-end gap-2" onSubmit={async (event) => {
              event.preventDefault();
              const reason = new FormData(event.currentTarget).get("reason");
              try { await decide({ id: booking._id, action: "rejected", reason }).unwrap(); }
              catch (error) { toast.error(error?.data?.message || "Could not decline the appointment."); }
            }}>
              <button type="button" className="rounded-lg border px-3 py-2" disabled={deciding} onClick={() => {
                decide({ id: booking._id, action: "accepted" }).unwrap().catch((error) => toast.error(error?.data?.message || "Could not accept the appointment."));
              }}>Accept booking</button>
              <label className="grid gap-1">Reason for declining<input name="reason" className="rounded-lg border p-2" required maxLength={500} /></label>
              <button type="submit" className="rounded-lg border px-3 py-2" disabled={deciding}>Decline booking</button>
            </form>
          )}
          {booking.status === "confirmed" && booking.providerDecision?.status !== "pending" && (
            <button type="button" disabled={saving} className="rounded-lg border px-3 py-2" onClick={() => {
              update({ id: booking._id, status: "in_progress" }).unwrap().catch((error) => toast.error(error?.data?.message || "Could not start inspection."));
            }}>Start inspection</button>
          )}
          {booking.status === "confirmed" && booking.providerDecision?.status === "accepted" && <details className="group/accordion">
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
              <label className="grid gap-1">Proposed date and time (PKT)<input className="rounded-lg border p-2" name="slot" type="datetime-local" required /></label>
              <label className="grid gap-1">Reason<input className="rounded-lg border p-2" name="reason" required maxLength={500} /></label>
              <button className="rounded-lg border px-3 py-2" disabled={proposing}>Send proposal</button>
            </form>
          </details>}
          {booking.status === "in_progress" && <InspectionReportForm id={booking._id} template={booking.provider?.reportTemplate} />}
          {booking.status === "completed" && <DownloadInspectionReport id={booking._id} admin={office} />}
        </article>
      ))}
    </section>
  );
}
