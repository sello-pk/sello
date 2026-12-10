import { useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FiArrowRight, FiCalendar, FiClock, FiEdit2, FiMapPin, FiPlus, FiSearch, FiTool } from "react-icons/fi";
import AdminLayout from "../../components/features/admin/AdminLayout";
import { inspectionApi } from "../../redux/services/inspectionApi";
import { DownloadInspectionReport } from "../../components/features/CarInspection/InspectionReport";
import InspectionProviderBookings from "../../components/features/CarInspection/InspectionProviderBookings";
import InspectionProviderForm from "./InspectionProviderForm";
import inspectionHero from "../../assets/images/vehicleInspection/vehicleInspectionHeroBanner.webp";

const template = {
  name: "", kind: "dealer", city: "", address: "", status: "pending",
  capacity: 1, holdMinutes: 15, slotMinutes: 15, bufferMinutes: 15, cancellationHours: 24,
  commissionBasisPoints: 0, taxBasisPoints: 0, blockedDates: [],
  reportTemplate: { instructions: "", requirePhotos: false },
  hours: [{ weekday: 1, opens: 540, closes: 1020 }],
  services: [{ name: "Vehicle inspection", durationMinutes: 60, pricePaisas: "", active: true, modes: ["onsite"] }],
};
const kindLabels = { okara_office: "SELLO office", dealer: "Dealer partner", garage: "Garage partner" };
const human = (value = "") => value.replaceAll("_", " ");
const money = (paisas = 0) => `PKR ${(paisas / 100).toLocaleString("en-PK")}`;
const panel = "rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900";
const action = "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 px-3 text-sm font-semibold hover:bg-slate-50 dark:border-slate-600 dark:hover:bg-slate-800";
const statusColors = {
  approved: "bg-emerald-100 text-emerald-900", confirmed: "bg-emerald-100 text-emerald-900",
  completed: "bg-blue-100 text-blue-900", in_progress: "bg-blue-100 text-blue-900",
  pending: "bg-amber-100 text-amber-950", held: "bg-amber-100 text-amber-950", needs_reschedule: "bg-amber-100 text-amber-950",
  suspended: "bg-rose-100 text-rose-900",
};
const badge = (status) => `inline-flex rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${statusColors[status] || "bg-slate-100 text-slate-700"}`;
const filterControl = "min-h-10 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-white";
const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const formatTime = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const muted = "text-sm text-slate-600 dark:text-slate-300";

function InspectionWithdrawals() {
  const [filters, setFilters] = useState({ state: "pending", page: 1 });
  const { currentData: data, isFetching, isError } = inspectionApi.useAdminInspectionWithdrawalsQuery(filters);
  const [review, { isLoading }] = inspectionApi.useReviewInspectionWithdrawalMutation();
  const [message, setMessage] = useState("");
  return <details className={panel + " space-y-3 p-4"}>
    <summary className="cursor-pointer text-lg font-semibold">Provider withdrawals</summary>
    {isFetching && <p role="status">Loading withdrawals…</p>}
    {isError && <p role="alert">Could not load withdrawals.</p>}
    {message && <p role="status">{message}</p>}
    <label>Withdrawal status <select className={filterControl} value={filters.state}
      onChange={(event) => setFilters({ state: event.target.value, page: 1 })}>
      <option value="pending">Pending</option><option value="paid">Paid</option>
      <option value="rejected">Rejected</option><option value="all">All</option>
    </select></label>
    {data?.rows.length === 0 && <p>No matching provider withdrawals.</p>}
    {data?.rows.map((row) => {
      const payout = row.inspectionPayout;
      if (!payout) return null;
      return <article key={row._id} className="space-y-2 border-t py-3">
        <p className="font-semibold">{row.user?.name || "Provider"} · {money(Math.round(-row.amount * 100))} · {payout.state}</p>
        <p className={muted}>{payout.destination}</p>
        {payout.reference && <p>External payout reference {payout.reference}</p>}
        {payout.reason && <p>{payout.reason}</p>}
        {["requested", "approved"].includes(payout.state) && <form className="grid gap-2 sm:max-w-lg" onSubmit={async (event) => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          try {
            await review({ id: row._id, action: values.get("action"), reason: values.get("reason") || "", reference: values.get("reference") || "" }).unwrap();
            setMessage("Withdrawal updated.");
          } catch (error) {
            setMessage(error?.data?.message || "Could not update the withdrawal.");
          }
        }}>
          <label>Decision<select className={filterControl} name="action">
            {payout.state === "requested" ? <option value="approved">Approve request</option> : <option value="paid">Record completed external payout</option>}
            <option value="rejected">Reject and restore earnings</option>
          </select></label>
          {payout.state === "approved" && <label>Actual bank or mobile wallet payout reference<input name="reference" maxLength={120} className={filterControl} /></label>}
          <label>Reason if rejected<input name="reason" maxLength={500} className={filterControl} /></label>
          <button className={action} disabled={isLoading}>Save decision</button>
        </form>}
      </article>;
    })}
    {data && <div className="flex gap-3">
      <button type="button" className={action} disabled={filters.page === 1} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>Previous</button>
      <span>Page {filters.page}</span>
      <button type="button" className={action} disabled={filters.page * 25 >= data.total} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>Next</button>
    </div>}
  </details>;
}

function ProviderDetails({ provider, edit, showBookings }) {
  if (!provider) return null;
  return <aside className="min-w-0 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700" aria-label="Provider details">
    <header className="space-y-3 bg-slate-950 p-4 text-white sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-slate-300">
        <span>{kindLabels[provider.kind] || "Provider"}</span><span className={badge(provider.status)}>{human(provider.status)}</span>
      </div>
      <h3 className="break-words text-xl font-bold tracking-tight">{provider.name}</h3>
      <p className="flex items-start gap-2 text-sm text-slate-300"><FiMapPin className="mt-0.5 shrink-0" aria-hidden /> <span>{[provider.address, provider.city].filter(Boolean).join(", ")}</span></p>
    </header>
    <div className="space-y-5 p-4 sm:p-5">
      <section aria-label="Provider services">
        <h4 className="mb-2 font-semibold">Services</h4>
        {!provider.services?.length && <p className={muted}>No services configured.</p>}
        <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 px-3 dark:divide-slate-700 dark:border-slate-700">
          {provider.services?.map((service) => <li className="flex flex-wrap items-start justify-between gap-2 py-2.5 text-sm" key={service._id || service.name}>
            <div className="min-w-0"><p className="break-words font-medium">{service.name}</p>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">{service.durationMinutes} min · {service.active ? "Active" : "Inactive"}</p></div>
            <span className="font-semibold">{provider.kind === "okara_office" ? "Free" : `${money(service.pricePaisas)} base`}</span>
          </li>)}
        </ul>
      </section>
      <section aria-label="Provider working hours">
        <h4 className="mb-2 flex flex-wrap items-center gap-2 font-semibold"><FiClock aria-hidden /> Working hours <span className="text-xs font-normal text-slate-600 dark:text-slate-300">PKT</span></h4>
        {!provider.hours?.length && <p className={muted}>No hours configured.</p>}
        <dl className="space-y-1 text-sm">
          {[...(provider.hours || [])].sort((a, b) => a.weekday - b.weekday).map((day) => <div key={day.weekday} className="flex justify-between gap-2">
            <dt>{weekdays[day.weekday]}</dt><dd className="tabular-nums">{formatTime(day.opens)} – {formatTime(day.closes)}</dd>
          </div>)}
        </dl>
      </section>
      <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-3 dark:border-slate-700">
        <button type="button" className={action} onClick={() => edit(provider)}><FiEdit2 aria-hidden /> Edit setup</button>
        <button type="button" className={action} onClick={() => showBookings(provider._id)}>View bookings <FiArrowRight aria-hidden /></button>
      </div>
    </div>
  </aside>;
}

export default function InspectionMarketplaceAdmin() {
  const [filters, setFilters] = useState({ provider: "", status: "", page: 1 });
  const { data, isLoading, isError, isFetching } = inspectionApi.useInspectionAdminRecordsQuery(filters);
  const [save, { isLoading: saving }] = inspectionApi.useSaveInspectionProviderMutation();
  const [recordSettlement, { isLoading: recording }] = inspectionApi.useRecordInspectionSettlementMutation();
  const [refreshRefund, { isLoading: refreshing }] = inspectionApi.useRefreshInspectionRefundMutation();
  const [requestRefund, { isLoading: requesting }] = inspectionApi.useRequestInspectionRefundMutation();
  const [manualRefund, { isLoading: reviewingManual }] = inspectionApi.useReviewManualInspectionRefundMutation();
  const [searchParams] = useSearchParams();
  const [draft, setDraft] = useState(() => {
    const owner = searchParams.get("owner");
    const kind = searchParams.get("kind");
    return /^[a-f0-9]{24}$/i.test(owner || "") && ["garage", "dealer"].includes(kind)
      ? { ...template, owner, kind }
      : null;
  });
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const editor = useRef(null);
  const providerDetails = useRef(null);
  const bookingsHeading = useRef(null);
  const query = search.trim().toLowerCase();
  const providers = (data?.providers || []).filter((provider) =>
    [provider.name, provider.city, kindLabels[provider.kind]].some((value) => value?.toLowerCase().includes(query)));
  const selectedProvider = providers.find((provider) => provider._id === selectedId) || providers[0];
  const showBookings = (provider) => {
    setFilters({ provider, status: "", page: 1 });
    bookingsHeading.current?.focus();
  };
  const edit = (provider) => {
    setNotice("");
    requestAnimationFrame(() => editor.current?.focus());
    if (!provider) return setDraft(template);
    const { _id, createdAt: _created, updatedAt: _updated, __v, scheduleVersion: _scheduleVersion, ...fields } = provider;
    fields.reportTemplate = { instructions: "", requirePhotos: false, ...fields.reportTemplate };
    setDraft({ ...template, ...fields, id: _id });
  };
  const saveProvider = async (event) => {
    event.preventDefault();
    setNotice("");
    if (draft.hours.some(({ opens, closes }) => closes <= opens)) return setNotice("Closing time must be after opening time.");
    const office = draft.kind === "okara_office";
    if (!office && draft.services.some(({ modes }) => !modes.length)) return setNotice("Choose at least one visit option for every service.");
    const services = draft.services.map(({ pricePKR, ...service }) => ({
      ...service,
      pricePaisas: office ? 0 : pricePKR === undefined ? service.pricePaisas : Math.round(Number(pricePKR) * 100),
      modes: office ? ["onsite"] : service.modes,
    }));
    if (!office && services.some(({ pricePaisas }) => !Number.isSafeInteger(pricePaisas) || pricePaisas < 1 || pricePaisas > 100000000)) {
      return setNotice("Enter a price between PKR 0.01 and PKR 1,000,000 for each partner service.");
    }
    const payload = { ...draft, services };
    for (const key of ["latitude", "longitude", "mobileRadiusKm", "commissionFixedPaisas"]) {
      if (payload[key] === "") payload[key] = null;
    }
    try {
      await save(payload).unwrap();
      setDraft(null);
      setNotice("Provider saved.");
    } catch (error) {
      setNotice(error?.data?.message || "Could not save provider.");
    }
  };
  return (
    <AdminLayout>
      <main className="mx-auto max-w-7xl space-y-6 px-4 py-5 text-slate-900 sm:px-6 sm:py-8 dark:text-slate-100">
        <header className="relative isolate overflow-hidden rounded-2xl bg-slate-950 p-4 text-white sm:p-7">
          <img src={inspectionHero} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover object-center" />
          <div className="absolute inset-0 -z-10 bg-slate-950/70" aria-hidden />
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/20 bg-white/10 p-4 shadow-sm backdrop-blur-md sm:p-6">
            <div>
              <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Inspection Marketplace</h1>
              <p className="mt-2 text-sm text-slate-100">Manage providers, inspection services, and customer bookings.</p>
            </div>
            <button className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary-500 px-4 text-sm font-bold text-slate-950 hover:bg-amber-400" type="button" onClick={() => edit(null)}>
              <FiPlus aria-hidden /> Add provider
            </button>
          </div>
        </header>
        {isLoading && <p>Loading marketplace records…</p>}
        {isError && <p role="alert">Could not load marketplace records.</p>}
        <section className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-4 sm:px-6 dark:border-slate-700">
            <h2 className="flex items-center gap-2 text-lg font-semibold"><FiTool aria-hidden /> Providers</h2>
            <label className="relative w-full sm:max-w-xs">
              <span className="sr-only">Find providers</span>
              <FiSearch className="pointer-events-none absolute left-3 top-3 text-slate-500" aria-hidden />
              <input type="search" placeholder="Search name or city" className={filterControl + " pl-9"} value={search} onChange={(event) => setSearch(event.target.value)} />
            </label>
          </div>
          <div className="grid items-start gap-4 p-4 sm:p-6 xl:grid-cols-[minmax(0,1fr)_minmax(20rem,0.85fr)]">
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          {data && !providers.length && <p className={muted}>{query ? "No providers match your search." : "No inspection providers configured."}</p>}
          {providers.map((provider) => (
            <article key={provider._id} className={`flex min-w-0 flex-col gap-3 rounded-xl border p-4 ${selectedProvider?._id === provider._id ? "border-amber-400 bg-amber-50 dark:bg-amber-950/30" : "border-slate-200 dark:border-slate-700"}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">{kindLabels[provider.kind] || "Provider"}</span>
                <span className={badge(provider.status)}>{human(provider.status)}</span>
              </div>
              <div className="grow">
                <h3 className="break-words font-semibold">{provider.name}</h3>
                <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-300"><FiMapPin aria-hidden /> {provider.city}</p>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{provider.services?.filter((service) => service.active).length ?? 0} active services</p>
              </div>
              <button type="button" className={action + " self-start"} aria-label={`View details for ${provider.name}`} aria-pressed={selectedProvider?._id === provider._id} onClick={() => {
                setSelectedId(provider._id);
                requestAnimationFrame(() => providerDetails.current?.focus());
              }}>
                View details <FiArrowRight aria-hidden />
              </button>
            </article>
          ))}
          </div>
          {selectedProvider && <div ref={providerDetails} tabIndex={-1} className="min-w-0 scroll-mt-4 outline-none">
            <ProviderDetails provider={selectedProvider} edit={edit} showBookings={showBookings} />
          </div>}
          </div>
          {draft && <div ref={editor} tabIndex={-1} className="scroll-mt-4 border-t border-slate-200 p-4 outline-none sm:p-6 dark:border-slate-700">
            <InspectionProviderForm draft={draft} update={setDraft} save={saveProvider}
              cancel={() => { setDraft(null); setNotice(""); }} saving={saving} />
          </div>}
        </section>
        {notice && <p role="status" className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm dark:border-slate-700 dark:bg-slate-900">{notice}</p>}
        <section className={panel + " space-y-4 p-4 sm:p-6"}>
          <h2 ref={bookingsHeading} tabIndex={-1} className="flex scroll-mt-4 items-center gap-2 text-lg font-semibold outline-none"><FiCalendar aria-hidden /> Recent bookings</h2>
          <div className="grid max-w-xl gap-3 sm:grid-cols-2">
            <label className="grid gap-1.5 text-sm font-medium">Provider <select className={filterControl} value={filters.provider} onChange={(event) => setFilters({ ...filters, provider: event.target.value, page: 1 })}>
              <option value="">All providers</option>
              {data?.providers.map((provider) => <option key={provider._id} value={provider._id}>{provider.name}</option>)}
            </select></label>
            <label className="grid gap-1.5 text-sm font-medium">Status <select className={filterControl + " capitalize"} value={filters.status} onChange={(event) => setFilters({ ...filters, status: event.target.value, page: 1 })}>
              <option value="">All statuses</option>
              {["held", "expired", "confirmed", "in_progress", "completed", "needs_reschedule", "cancelled"].map((status) =>
                <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}
            </select></label>
          </div>
          {isFetching && <p role="status">Loading bookings…</p>}
          {!isFetching && data?.bookings.length === 0 && <p>No bookings match these filters.</p>}
          {data?.bookings.map((booking) => (
            <article className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700" key={booking._id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><h3 className="font-semibold">{booking.serviceName}</h3>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                    {[data.providers.find((provider) => provider._id === booking.provider)?.name,
                      booking.startsAt && new Date(booking.startsAt).toLocaleString("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" })].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <span className={badge(booking.status)}>{human(booking.status)}</span>
              </div>
              <dl className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 px-3 py-2.5 text-sm sm:grid-cols-3 dark:bg-slate-800">
                <div><dt className="text-slate-600 dark:text-slate-300">Payment</dt><dd className="font-semibold capitalize">{human(booking.order?.status || (booking.totalPaisas ? "No order" : "Free booking"))}</dd></div>
                <div><dt className="text-slate-600 dark:text-slate-300">Booking total</dt><dd className="font-semibold">{money(booking.totalPaisas)}</dd></div>
                <div><dt className="text-slate-600 dark:text-slate-300">Provider payable</dt><dd className="font-semibold">{money(booking.providerPayablePaisas)}</dd></div>
              </dl>
              {booking.order?.adjustment?.state && <p>Payment adjustment · {booking.order.adjustment.state.replaceAll("_", " ")}</p>}
              {booking.order?.inspectionRefund?.manualReviewedAt && <p>External refund verified · {booking.order.inspectionRefund.manualReference}</p>}
              {booking.cancellation?.refundRequired && <>
                <p>Refund review required</p>
                {booking.order?.inspectionRefund?.status && <p>Refund request · {booking.order.inspectionRefund.status.replaceAll("_", " ")}</p>}
                {booking.order?.status === "paid" && !booking.order.adjustment?.state && !booking.order.inspectionRefund?.status &&
                  <form className="flex flex-wrap items-end gap-2" onSubmit={async (event) => {
                    event.preventDefault();
                    const form = event.currentTarget;
                    const reference = new FormData(form).get("reference");
                    try {
                      await manualRefund({ id: booking._id, action: "record", reference }).unwrap();
                      form.reset();
                      setNotice("External refund recorded for independent review.");
                    } catch (failure) {
                      setNotice(failure?.data?.message || "Could not record the external refund.");
                    }
                  }}>
                    <label className="grid gap-1">External refund transfer reference
                      <input className="rounded border px-2 py-1" name="reference" required maxLength={120} />
                    </label>
                    <button className="rounded border px-3 py-1" disabled={reviewingManual}>Record for review</button>
                  </form>}
                {booking.order?.inspectionRefund?.manualReference && booking.order.inspectionRefund.status === "needs_review" &&
                  <button className="rounded border px-3 py-1" disabled={reviewingManual} onClick={async () => {
                    if (!window.confirm("Have you independently verified this external refund transfer?")) return;
                    try {
                      await manualRefund({ id: booking._id, action: "verify" }).unwrap();
                      setNotice("External refund verified.");
                    } catch (failure) {
                      setNotice(failure?.data?.message || "Could not verify the external refund.");
                    }
                  }}>Verify external refund · {booking.order.inspectionRefund.manualReference}</button>}
                {booking.order?.status === "paid" && !booking.order.adjustment?.state && !booking.order.inspectionRefund?.status &&
                  <button className="rounded border px-3 py-1" disabled={requesting} onClick={async () => {
                    if (!window.confirm("Request a full refund through Safepay?")) return;
                    try {
                      await requestRefund(booking._id).unwrap();
                      setNotice("Refund requested. Check Safepay status to confirm the outcome.");
                    } catch (failure) {
                      setNotice(failure?.data?.message || "Could not request the refund.");
                    }
                  }}>Request Safepay refund</button>}
                <button className="rounded border px-3 py-1" disabled={refreshing} onClick={async () => {
                  try {
                    const result = await refreshRefund(booking._id).unwrap();
                    setNotice(result.data.status === "refunded" ? "Safepay confirmed the refund." : "Safepay payment status refreshed.");
                  } catch (failure) {
                    setNotice(failure?.data?.message || "Could not refresh refund status.");
                  }
                }}>Check Safepay refund status</button>
              </>}
              {booking.settlement?.reference && <p>Payout recorded · {booking.settlement.reference} · PKR {booking.settlement.amountPaisas / 100}</p>}
              {booking.status === "completed" && booking.providerPayablePaisas > 0 && booking.order?.status === "paid" &&
                !booking.order?.adjustment?.state && !booking.cancellation?.refundRequired && !booking.settlement?.reference && !booking.walletCredit?.creditedAt && (
                  <form className="flex flex-wrap items-end gap-2" onSubmit={async (event) => {
                    event.preventDefault();
                    const form = event.currentTarget;
                    const reference = new FormData(form).get("reference");
                    try {
                      await recordSettlement({ id: booking._id, reference }).unwrap();
                      form.reset();
                      setNotice("Provider payout recorded.");
                    } catch (failure) {
                      setNotice(failure?.data?.message || "Could not record the payout.");
                    }
                  }}>
                    <label className="grid gap-1">
                      Completed payout reference
                      <input className="rounded border px-2 py-1" name="reference" required maxLength={120} />
                    </label>
                    <button className="rounded border px-3 py-1" disabled={recording}>Record payout</button>
                  </form>
                )}
              {booking.status === "completed" && <DownloadInspectionReport id={booking._id} admin />}
            </article>
          ))}
        </section>
        {data && <div className="flex gap-3">
          <button type="button" className={action} disabled={isFetching || filters.page === 1} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>Previous bookings</button>
          <span>Page {filters.page}</span>
          <button type="button" className={action} disabled={isFetching || filters.page * 25 >= data.totalBookings} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>Next bookings</button>
        </div>}
        <InspectionProviderBookings office />
        <InspectionWithdrawals />
      </main>
    </AdminLayout>
  );
}
