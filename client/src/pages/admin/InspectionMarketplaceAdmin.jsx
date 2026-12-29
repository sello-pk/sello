import toast from "react-hot-toast";
import { useGetInspectionBookingsQuery, useUpdateInspectionBookingMutation } from "../../redux/services/adminApi";
import { useRef, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { FiArrowRight, FiCalendar, FiClock, FiEdit2, FiMapPin, FiPlus, FiSearch, FiTool, FiRefreshCw, FiX, FiCreditCard, FiSliders } from "react-icons/fi";
import { ChevronDown } from "lucide-react";
import { tabInAddress, useConfirm } from "../../components/features/admin/AdminUI";
import AdminLayout from "../../components/features/admin/AdminLayout";
import { inspectionApi } from "../../redux/services/inspectionApi";
import { DownloadInspectionReport } from "../../components/features/CarInspection/InspectionReport";
import InspectionProviderBookings from "../../components/features/CarInspection/InspectionProviderBookings";
import InspectionProviderForm from "./InspectionProviderForm";
import InspectionProviderGaps from "./InspectionProviderGaps";
import InspectionSettings from "./InspectionSettings";
import { inspectionProviderTemplate as template, inspectionStartingRows } from "../../components/features/CarInspection/inspectionProviderDefaults";
import { inspectionPrimary, inspectionSecondary, inspectionInput, inspectionStatus } from "../../components/features/CarInspection/inspectionStyles";
import InspectionLoading from "../../components/features/CarInspection/InspectionLoading";

const kindLabels = { okara_office: "SELLO office", dealer: "Dealer partner", garage: "Garage partner" };
const human = (value = "") => value.replaceAll("_", " ");
const money = (paisas = 0) => `PKR ${(paisas / 100).toLocaleString("en-PK")}`;
const panel = "rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900";
const action = inspectionSecondary;
const badge = (status) => inspectionStatus(status) + " capitalize";
const filterControl = inspectionInput;
const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const formatTime = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const muted = "text-sm text-slate-600 dark:text-slate-300";

export function InspectionWithdrawals() {
  const [filters, setFilters] = useState({ state: "pending", page: 1 });
  const { currentData: data, isFetching, isError } = inspectionApi.useAdminInspectionWithdrawalsQuery(filters);
  const [review, { isLoading }] = inspectionApi.useReviewInspectionWithdrawalMutation();
  const [message, setMessage] = useState("");
  return <section className={panel + " space-y-4 p-4 sm:p-6"}>
    <h2 className="text-lg font-semibold">Provider withdrawals</h2>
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
  </section>;
}

function BookingActions({ booking }) {
  const [manage, { isLoading }] = inspectionApi.useManageInspectionBookingMutation();
  const [message, setMessage] = useState("");
  const open = booking.complaints?.find((row) => !row.resolvedAt);
  const run = (body, done) => async (event) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    try {
      await manage({ id: booking._id, reason: values.get("reason"), ...body, ...(values.get("start") && { start: `${values.get("start")}:00+05:00` }) }).unwrap();
      setMessage(done);
    } catch (error) { setMessage(error?.data?.message || "Could not update the booking."); }
  };
  const canMove = ["confirmed", "needs_reschedule"].includes(booking.status);
  return <div className="space-y-3 text-sm">
    {booking.cancellation?.by && booking.status === "cancelled" && <p>Cancelled by {{ customer: "customer", provider: "provider", admin: "SELLO", no_show: "customer: not delivered" }[booking.cancellation.by]}
      {booking.cancellation.reason ? ` · ${booking.cancellation.reason}` : ""} · {booking.cancellation.choice === "rebook" ? "Customer chose a new booking" : booking.cancellation.choice === "refund" ? "Customer chose a full refund" : booking.cancellation.refundRequired ? "Waiting for the customer to choose refund or new booking" : "No payment to refund"}
      {booking.cancellation.replacement ? ` · New booking ${booking.cancellation.replacement}` : ""}</p>}
    {booking.replaces && <p>Replaces cancelled booking {booking.replaces}. It has its own payment.</p>}
    {booking.complaints?.map((row, index) => <div key={index} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700"><p className="font-semibold">Complaint {row.resolvedAt ? "· Resolved" : "· Open"}</p>
      <p className="whitespace-pre-wrap break-words">{row.message}</p>{row.response && <p className="mt-1 whitespace-pre-wrap break-words">SELLO reply: {row.response}</p>}</div>)}
    {open && <form className="flex flex-wrap items-end gap-2" onSubmit={run({ action: "resolve_complaint" }, "Complaint resolved.")}>
      <label className="grid min-w-0 flex-1 basis-60 gap-1.5 font-medium">Reply to the customer<textarea className={filterControl} name="reason" rows={2} required maxLength={1000} /></label>
      <button className={action} disabled={isLoading}>Resolve complaint</button></form>}
    {(canMove || booking.status === "in_progress") && <details><summary className="min-h-11 cursor-pointer py-2 font-semibold">Change or cancel this booking</summary>
      {canMove && <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={run({ action: "reschedule" }, "Appointment moved.")}>
        <label className="grid gap-1.5 font-medium">New date and time (PKT)<input className={filterControl} name="start" type="datetime-local" required /></label>
        <label className="grid gap-1.5 font-medium">Reason<input className={filterControl} name="reason" required maxLength={500} /></label>
        <button className={action} disabled={isLoading}>Move appointment</button></form>}
      <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={run({ action: "cancel" }, "Booking cancelled. The customer can choose a refund or a new booking.")}>
        <label className="grid gap-1.5 font-medium">Cancellation reason (customer sees this)<input className={filterControl} name="reason" required maxLength={500} /></label>
        <button className={action} disabled={isLoading}>Cancel booking</button></form>
    </details>}
    {message && <p role="status">{message}</p>}
  </div>;
}

function ProviderDetails({ provider, performance, edit, showBookings }) {
  if (!provider) return null;
  return <aside className="min-w-0 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700" aria-label="Provider details">
    <header className="space-y-3 bg-[#0B1736] p-4 text-white sm:p-5">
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
            <span className="font-semibold">{service.pricePaisas ? money(service.pricePaisas) : "Price not set"}</span>
          </li>)}
        </ul>
      </section>
      <section aria-label="Provider performance">
        <h4 className="mb-2 font-semibold">Performance</h4>
        <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">{[["Bookings", "bookings"], ["Completed", "completed"], ["Declined", "declined"], ["Cancelled by provider", "cancelled"], ["Not delivered", "missed"], ["Complaints", "complaints"]].map(([text, key]) =>
          <div key={key} className="rounded-lg bg-slate-50 p-2 dark:bg-slate-800"><dt className="text-xs text-slate-600 dark:text-slate-300">{text}</dt><dd className="font-semibold">{performance?.[key] ?? 0}</dd></div>)}</dl>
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

/** Yard visits from the old auction booking form. Nothing new arrives here; open ones can still be finished. */
function OldYardVisits({ rows }) {
  const [update, { isLoading }] = useUpdateInspectionBookingMutation();
  const [message, setMessage] = useState("");
  const next = { pending: ["confirmed", "Confirm"], confirmed: ["completed", "Mark as done"] };
  return <section className={panel}>
    {message && <p role="status" className="p-4 text-sm">{message}</p>}
    <ul className="divide-y divide-slate-200 px-4 dark:divide-slate-700">{rows.map((row) => <li key={row._id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
      <span><strong>{row.car?.title || [row.car?.make, row.car?.model].filter(Boolean).join(" ") || "Vehicle removed"}</strong><span className="block text-slate-600 dark:text-slate-300">{row.user?.name || "Deleted account"}{row.user?.email && `, ${row.user.email}`}</span></span>
      <span className="flex flex-wrap items-center gap-3">{new Date(row.inspectionDate).toLocaleDateString("en-GB", { timeZone: "Asia/Karachi", dateStyle: "medium" })}, {row.timeSlot} <span className={badge(row.status)}>{human(row.status)}</span>
        {next[row.status] && <button type="button" className={action} disabled={isLoading} onClick={async () => {
          try { await update({ id: row._id, status: next[row.status][0] }).unwrap(); setMessage("Saved."); } catch (error) { setMessage(error?.data?.message || "Could not save."); }
        }}>{next[row.status][1]}</button>}</span></li>)}</ul>
  </section>;
}

export default function InspectionMarketplaceAdmin() {
  const [searchParams] = useSearchParams();
  const sections = ["bookings", "providers", "settings", "office", "withdrawals", "old"];
  const [section, showSection] = useState(sections.includes(searchParams.get("tab")) ? searchParams.get("tab") : searchParams.get("owner") ? "providers" : "bookings");
  const setSection = (tab) => { showSection(tab); tabInAddress(tab, "bookings"); };
  const { data: oldBookings = [] } = useGetInspectionBookingsQuery();
  const [filters, setFilters] = useState({ provider: "", status: ["confirmed", "in_progress", "completed"].includes(searchParams.get("status")) ? searchParams.get("status") : "", q: "", page: 1, limit: 10 });
  const [bookingSearch, setBookingSearch] = useState("");
  const [providerPage, setProviderPage] = useState(1);
  const { currentData: data, isLoading, isError, isFetching, refetch } = inspectionApi.useInspectionAdminRecordsQuery(filters, {
    refetchOnMountOrArgChange: true, skipPollingIfUnfocused: true, pollingInterval: section === "bookings" ? 15000 : 0,
  });
  const { data: rules } = inspectionApi.useInspectionSettingsQuery();
  const [save, { isLoading: saving }] = inspectionApi.useSaveInspectionProviderMutation();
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
  const selectedProvider = providers.find((provider) => provider._id === selectedId);
  const providerPages = Math.max(1, Math.ceil(providers.length / 8));
  const currentProviderPage = Math.min(providerPage, providerPages);
  const visibleProviders = providers.slice((currentProviderPage - 1) * 8, currentProviderPage * 8);
  const tabs = [
    { id: "bookings", label: "Bookings", icon: <FiCalendar aria-hidden /> },
    { id: "providers", label: "Providers", icon: <FiTool aria-hidden /> },
    { id: "settings", label: "Pricing & rules", icon: <FiSliders aria-hidden /> },
    { id: "office", label: "Office desk", icon: <FiMapPin aria-hidden /> },
    { id: "withdrawals", label: "Withdrawals", icon: <FiCreditCard aria-hidden /> },
    ...(oldBookings.length ? [{ id: "old", label: "Old yard visits", icon: <FiCalendar aria-hidden /> }] : []),
  ];
  const showBookings = (provider) => {
    setFilters({ provider, status: "", q: "", page: 1, limit: 10 });
    setBookingSearch("");
    setSection("bookings");
    requestAnimationFrame(() => bookingsHeading.current?.focus());
  };
  const edit = (provider) => {
    setSection("providers");
    setNotice("");
    requestAnimationFrame(() => editor.current?.focus());
    if (!provider) return setDraft(template);
    const { _id, createdAt: _created, updatedAt: _updated, __v, scheduleVersion: _scheduleVersion, ...fields } = provider;
    fields.reportTemplate = { instructions: "", requirePhotos: false, ...fields.reportTemplate };
    setDraft({ ...template, ...fields, ...inspectionStartingRows(fields), id: _id });
  };
  const saveProvider = async (event) => {
    event.preventDefault();
    setNotice("");
    if (draft.hours.some(({ opens, closes }) => closes <= opens)) return setNotice("Closing time must be after opening time.");
    if (draft.services.some(({ modes }) => !modes.length)) return setNotice("Choose at least one visit option for every service.");
    const services = draft.services.map(({ pricePKR, ...service }) => ({
      ...service,
      pricePaisas: pricePKR === undefined ? service.pricePaisas : Math.round(Number(pricePKR) * 100),
    }));
    if (services.some(({ pricePaisas }) => !Number.isSafeInteger(pricePaisas) || pricePaisas < 1 || pricePaisas > 100000000)) {
      return setNotice("Enter a price between PKR 0.01 and PKR 1,000,000 for each service.");
    }
    const payload = { ...draft, services };
    if (payload.commissionMode !== "fixed") payload.commissionFixedPaisas = null;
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
      <main className="mx-auto min-w-0 max-w-7xl space-y-5 px-4 py-5 text-slate-900 sm:px-6 sm:py-8 dark:text-slate-100">
        <header className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold">Vehicle Inspections</h1>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">Bookings are customer appointments. Providers control services, areas and availability. Office desk is for SELLO office appointments; partner dealers and garages manage their own bookings.</p>
            </div>
            <button className={inspectionPrimary + " !bg-[#0B1736] !text-white"} type="button" onClick={() => edit(null)}>
              <FiPlus aria-hidden /> Add provider
            </button>
        </header>
        <nav aria-label="Inspection sections" className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-white p-2 sm:flex dark:border-slate-700 dark:bg-slate-900">
          {tabs.map(({ id, label, icon }) => <button key={id} type="button" aria-current={section === id ? "page" : undefined}
            className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 ${section === id ? "bg-[#0B1736] text-white ring-1 ring-inset ring-primary-500" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"}`}
            onClick={() => { setSection(id); setNotice(""); }}>{icon}{label}</button>)}
        </nav>
        <p className={muted}>
          {section === "providers" ? "Add or edit an inspection provider here. A dealer or garage also needs approved verification and inspection access in Dealer Management." :
            section === "settings" ? "Set commission, price limits, offers, checklists and vehicle categories for the whole marketplace." :
            section === "bookings" ? "Review appointment status and open a booking to handle its payment, refund or settlement in Payments." :
              section === "old" ? "Yard visits booked before December 2026 in the old auction system. New bookings from an auction arrive under Bookings." : section === "office" ? "Manage appointments assigned to the SELLO office provider." : "Provider withdrawals are reviewed in the Payments section."}
        </p>
        {notice && <p role="status" className={panel + " px-4 py-3 text-sm"}>{notice}</p>}
        {isError && <div role="alert" className={panel + " flex flex-wrap items-center justify-between gap-3 p-4"}>
          <p>Could not load marketplace records.</p><button type="button" className={action} onClick={refetch}>Try again</button>
        </div>}
        {section === "old" && <OldYardVisits rows={oldBookings} />}
        {section === "settings" && <InspectionSettings providers={data?.providers} />}
        {section === "providers" && <InspectionProviderGaps />}
        {section === "providers" && <section className={panel} aria-label="Provider management">
          {draft ? <div ref={editor} tabIndex={-1} className="scroll-mt-4 p-4 outline-none sm:p-6">
            <InspectionProviderForm rules={rules && { vehicleCategories: rules.vehicleCategories, services: rules.services.filter((row) => row.active) }} draft={draft} update={setDraft} save={saveProvider}
              cancel={() => { setDraft(null); setNotice(""); }} saving={saving} />
          </div> : <>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4 dark:border-slate-700">
              <div><h2 className="font-semibold">Inspection providers <span className={muted}>({data?.providers.length ?? 0})</span></h2>
                <p className={muted}>Select a provider to see services, availability or bookings.</p></div>
              <label className="relative w-full sm:max-w-xs"><span className="sr-only">Find providers</span>
                <FiSearch className="pointer-events-none absolute left-3 top-3.5 text-slate-500" aria-hidden />
                <input type="search" placeholder="Search name or city" className={filterControl + " pl-9"} value={search}
                  onChange={(event) => { setSearch(event.target.value); setProviderPage(1); }} /></label>
            </div>
            {isLoading && <InspectionLoading>Loading providers…</InspectionLoading>}
            <div className={`grid items-start gap-4 p-4 ${selectedProvider ? "xl:grid-cols-[minmax(0,1fr)_minmax(18rem,0.8fr)]" : ""}`}>
              <div className="min-w-0">
                {data && !providers.length && <p className="p-6 text-center text-sm text-slate-500">{query ? "No providers match your search." : "No inspection providers configured."}</p>}
                <div className="divide-y divide-slate-200 dark:divide-slate-700">
                  {visibleProviders.map((provider) => <article key={provider._id} className={`flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-lg px-3 py-3 ${selectedId === provider._id ? "bg-primary-50 ring-1 ring-inset ring-primary-200 dark:bg-slate-800" : ""}`}>
                    <div className="min-w-0 flex-1"><h3 className="break-words text-sm font-semibold">{provider.name}</h3>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{kindLabels[provider.kind] || "Provider"} · {provider.city} · {provider.services?.filter(service => service.active).length ?? 0} active services</p>
                    </div>
                    <span className={badge(provider.status)}>{human(provider.status)}</span>
                    <button type="button" className={action + " text-xs"} aria-label={`View details for ${provider.name}`} aria-pressed={selectedProvider?._id === provider._id}
                      onClick={() => { setSelectedId(provider._id); requestAnimationFrame(() => providerDetails.current?.focus()); }}>View details <FiArrowRight aria-hidden /></button>
                    <ProviderCategories provider={provider} offered={rules?.vehicleCategories} />
                  </article>)}
                </div>
                {providers.length > 0 && <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 text-sm dark:border-slate-700">
                  <span>Page {currentProviderPage} of {providerPages} · {providers.length} providers</span><div className="flex gap-2">
                    <button type="button" className={action} disabled={currentProviderPage === 1} onClick={() => setProviderPage(currentProviderPage - 1)}>Previous providers</button>
                    <button type="button" className={action} disabled={currentProviderPage === providerPages} onClick={() => setProviderPage(currentProviderPage + 1)}>Next providers</button>
                  </div>
                </div>}
              </div>
              {selectedProvider && <div ref={providerDetails} tabIndex={-1} className="min-w-0 scroll-mt-4 outline-none">
                <button type="button" className={action + " mb-3"} onClick={() => setSelectedId("")}><FiX aria-hidden /> Close details</button>
                <ProviderDetails provider={selectedProvider} performance={data?.performance?.find((row) => row._id === selectedProvider._id)} edit={edit} showBookings={showBookings} />
              </div>}
            </div>
          </>}
        </section>}
        {section === "bookings" && <>
        <section className={panel + " space-y-4 p-4 sm:p-6"}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><h2 ref={bookingsHeading} tabIndex={-1} className="scroll-mt-4 text-lg font-semibold outline-none">Incoming bookings</h2>
              <p className={muted}>Newest bookings first. Open a row for payment, report and refund actions.</p></div>
            {(data?.openComplaints > 0 || filters.complaint) && <button type="button" className={action} aria-pressed={Boolean(filters.complaint)} onClick={() => setFilters({ ...filters, complaint: filters.complaint ? undefined : "open", page: 1 })}>
              {filters.complaint ? "Show all bookings" : `Open complaints (${data.openComplaints})`}</button>}
            <button type="button" className={action} disabled={isFetching} onClick={refetch}><FiRefreshCw aria-hidden className={isFetching ? "animate-spin" : ""} /> Refresh bookings</button>
          </div>
          <form className="grid grid-cols-2 items-end gap-3 rounded-xl bg-slate-50 p-3 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] dark:bg-slate-800/50" onSubmit={(event) => { event.preventDefault(); setFilters({ ...filters, q: bookingSearch.trim(), page: 1 }); }}>
            <label className="col-span-2 grid min-w-0 gap-1.5 text-sm font-medium xl:col-span-1">Find a booking
              <input type="search" maxLength={100} placeholder="Customer, email, vehicle or booking ID" className={filterControl} value={bookingSearch} onChange={event => setBookingSearch(event.target.value)} /></label>
            <label className="grid gap-1.5 text-sm font-medium">Provider <select className={filterControl} value={filters.provider} onChange={(event) => setFilters({ ...filters, provider: event.target.value, page: 1 })}>
              <option value="">All providers</option>
              {data?.providers.map((provider) => <option key={provider._id} value={provider._id}>{provider.name}</option>)}
            </select></label>
            <label className="grid gap-1.5 text-sm font-medium">Source <select className={filterControl} value={filters.source || ""} onChange={(event) => setFilters({ ...filters, source: event.target.value, page: 1 })}>
              <option value="">All</option><option value="booking">SELLO bookings</option><option value="direct">Dealer Direct</option></select></label>
            <label className="grid gap-1.5 text-sm font-medium">Status <select className={filterControl + " capitalize"} value={filters.status} onChange={(event) => setFilters({ ...filters, status: event.target.value, page: 1 })}>
              <option value="">All statuses</option>
              {["held", "expired", "confirmed", "in_progress", "completed", "needs_reschedule", "cancelled"].map((status) =>
                <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}
            </select></label>
            <button type="submit" className={action + " col-span-2 w-full xl:col-span-1 xl:w-auto"}><FiSearch aria-hidden /> Search bookings</button>
          </form>
          {(filters.q || filters.provider || filters.status || filters.source) && <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <div className="min-w-0 flex-1">
              <p>{data?.totalBookings ?? "…"} matching bookings</p>
              {filters.q && <p className="truncate text-xs text-slate-600 dark:text-slate-300" title={filters.q}>Search: {filters.q}</p>}
            </div>
            <button type="button" className={action} onClick={() => { setBookingSearch(""); setFilters({ provider: "", status: "", q: "", page: 1, limit: 10 }); }}>Clear filters</button>
          </div>}
          {isFetching && <p role="status">Loading bookings…</p>}
          {!isFetching && data?.bookings.length === 0 && <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center">
            <p className="font-medium">No bookings match these filters.</p><p className={muted}>Clear the filters or refresh to check for new appointments.</p></div>}
          {data?.bookings.map((booking) => (
            <details className="group/booking rounded-xl border border-slate-200 dark:border-slate-700" key={booking._id}>
              <summary className="flex min-w-0 cursor-pointer list-none items-center gap-3 rounded-xl p-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 [&::-webkit-details-marker]:hidden">
                <span className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center">
                  <span className="min-w-0"><span className="block break-words text-sm font-semibold">{booking.directCustomer?.name || booking.customer?.name || booking.contact?.name || "Customer"}</span>
                    <span className="block break-all text-xs text-slate-600 dark:text-slate-300">{booking.directCustomer?.phone || booking.customer?.email || `Booking ${booking._id.slice(-8)}`}</span></span>
                  <span className="min-w-0"><span className="block text-sm font-medium">{[booking.vehicle?.make, booking.vehicle?.model, booking.vehicle?.year].filter(Boolean).join(" ") || booking.serviceName}</span>
                    <span className="block break-words text-xs text-slate-600 dark:text-slate-300">{booking.startsAt && new Date(booking.startsAt).toLocaleString("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" })} PKT</span></span>
                  <span className="flex flex-wrap items-center gap-2">{booking.source === "direct" ? <span className="rounded-full bg-[#EEEDFE] px-2.5 py-1 text-xs font-semibold text-[#0B1736]">Dealer Direct</span> : booking.vehicle?.auctionCar && <span className="rounded-full bg-[#EEEDFE] px-2.5 py-1 text-xs font-semibold text-[#0B1736]">From an auction</span>}<span className={badge(booking.status)}>{human(booking.status)}</span>{booking.source !== "direct" && <span className="text-xs font-semibold">{money(booking.totalPaisas)}</span>}</span>
                </span>
                <ChevronDown aria-hidden className="size-4 shrink-0 transition-transform group-open/booking:rotate-180 motion-reduce:transition-none" />
              </summary>
              <div className="space-y-3 border-t border-slate-200 p-4 dark:border-slate-700">
                <p className="font-semibold">{booking.serviceName}</p>
                <p className={muted}>{data.providers.find(provider => provider._id === booking.provider)?.name || "Provider unavailable"} · Booking {booking._id}</p>
                {booking.status === "held" && <p className={muted}>Awaiting payment. This slot is held until {new Date(booking.holdUntil).toLocaleTimeString("en-PK", { timeZone: "Asia/Karachi" })} PKT.</p>}
                {booking.status === "expired" && <p className={muted}>The payment hold expired. The customer must choose a new appointment; this is not a confirmed booking.</p>}
              {booking.source === "direct" ? <p className={muted}>The dealer did this inspection for an own customer. It is not a SELLO booking, and SELLO took no payment for it.</p> : <dl className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 px-3 py-2.5 text-sm sm:grid-cols-3 dark:bg-slate-800">
                <div><dt className="text-slate-600 dark:text-slate-300">Payment</dt><dd className="font-semibold capitalize">{human(booking.order?.status || (booking.totalPaisas ? "No order" : "Free booking"))}</dd></div>
                <div><dt className="text-slate-600 dark:text-slate-300">Booking total</dt><dd className="font-semibold">{money(booking.totalPaisas)}</dd></div>
                <div><dt className="text-slate-600 dark:text-slate-300">SELLO commission</dt><dd className="font-semibold">{money(booking.commissionPaisas)}</dd></div>
                {booking.serviceChargePaisas > 0 && <div><dt className="text-slate-600 dark:text-slate-300">SELLO service charge</dt><dd className="font-semibold">{money(booking.serviceChargePaisas)}</dd></div>}
                <div><dt className="text-slate-600 dark:text-slate-300">Provider payable</dt><dd className="font-semibold">{money(booking.providerPayablePaisas)}</dd></div>
              </dl>}
              {booking.offerName && <p className={muted}>Offer · {booking.offerName}</p>}
              {booking.source !== "direct" && <BookingActions booking={booking} />}
              {booking.order?.adjustment?.state && <p>Payment adjustment · {booking.order.adjustment.state.replaceAll("_", " ")}</p>}
              {booking.order?.inspectionRefund?.manualReviewedAt && <p>External refund verified · {booking.order.inspectionRefund.manualReference}</p>}
              {booking.order && <Link className={action} to={`/admin/payments?booking=${booking._id}`}>Manage inspection payment, refund or payout</Link>}
              {booking.status === "completed" && <DownloadInspectionReport id={booking._id} admin />}
              </div>
            </details>
          ))}
        </section>
        {data && <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <button type="button" className={action} disabled={isFetching || filters.page === 1} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>Previous bookings</button>
          <span>Page {filters.page} of {Math.max(1, Math.ceil(data.totalBookings / filters.limit))} · {data.totalBookings} bookings</span>
          <button type="button" className={action} disabled={isFetching || filters.page * filters.limit >= data.totalBookings} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>Next bookings</button>
        </div>}
        </>}
        {section === "office" && <>
          <p className={muted}>Start and complete SELLO office appointments here. Partner dealers manage their own inspections from Vehicle Inspections.</p>
          <InspectionProviderBookings office compact />
        </>}
        {section === "withdrawals" && <Navigate to="/admin/payments?tab=provider-withdrawals" replace />}
      </main>
    </AdminLayout>
  );
}

/** Admin decides on each vehicle category for each provider. Bookings that already exist stay as they are. */
function ProviderCategories({ provider, offered }) {
  const [save, { isLoading }] = inspectionApi.useSetProviderCategoriesMutation();
  const [ask, dialog] = useConfirm();
  const requested = provider.vehicleCategories?.length ? provider.vehicleCategories : ["Car"];
  const approved = Array.isArray(provider.approvedCategories) ? provider.approvedCategories : requested;
  const waiting = requested.filter((name) => !approved.includes(name));
  const change = async (name) => {
    const stop = approved.includes(name);
    if (!await ask({ title: `${stop ? "Stop" : "Allow"} ${name} for ${provider.name}?`, danger: stop, message: stop ? "Customers can no longer book this vehicle type here. Bookings that already exist continue." : "Customers can book this vehicle type with this provider.", confirmText: stop ? "Stop" : "Allow" })) return;
    try { await save({ id: provider._id, approved: stop ? approved.filter((value) => value !== name) : [...approved, name] }).unwrap(); toast.success("Vehicle categories saved."); }
    catch (failure) { toast.error(failure?.data?.message || "Could not save the vehicle categories."); }
  };
  return <div className="basis-full">{dialog}{waiting.length > 0 && <p className="mb-2 rounded-lg bg-amber-50 p-2 text-sm font-semibold text-amber-950">Asks to inspect: {waiting.join(", ")}</p>}
    <div className="flex flex-wrap items-center gap-2 text-xs"><span className={muted}>Vehicle categories:</span>{[...new Set([...requested, ...approved])].map((name) => <button key={name} type="button" disabled={isLoading} aria-pressed={approved.includes(name)} onClick={() => change(name)}
      className={`min-h-9 rounded-full border px-3 font-semibold ${approved.includes(name) ? "border-emerald-300 bg-emerald-50 text-emerald-900" : "border-slate-300 bg-white text-slate-700"}`}>{name}: {approved.includes(name) ? "allowed" : "allow"}{offered && !offered.includes(name) ? " (closed on SELLO)" : ""}</button>)}</div></div>;
}

export function InspectionBookingFinance({ booking }) {
  const [recordSettlement, { isLoading: recording }] = inspectionApi.useRecordInspectionSettlementMutation();
  const [refreshRefund, { isLoading: refreshing }] = inspectionApi.useRefreshInspectionRefundMutation();
  const [requestRefund, { isLoading: requesting }] = inspectionApi.useRequestInspectionRefundMutation();
  const [manualRefund, { isLoading: reviewingManual }] = inspectionApi.useReviewManualInspectionRefundMutation();
  const [notice, setNotice] = useState("");
  const [ask, dialog] = useConfirm();
  return <section className="space-y-3 rounded-xl border bg-white p-4 dark:bg-slate-900"><h3 className="text-lg font-semibold">Inspection payment review</h3><p>{booking.serviceName} · {booking.status} · {booking._id}</p>
              {booking.cancellation?.refundRequired && <>
                <p>Refund review required</p>
                {booking.order?.manualPayment?.method && <p>Paid by {booking.order.manualPayment.method.replace("_", " ")} (transaction {booking.order.manualPayment.reference}). Send the money back, then record the transfer below. A second Admin confirms it.</p>}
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
                      <input className={filterControl} name="reference" required maxLength={120} />
                    </label>
                    <button className={action} disabled={reviewingManual}>Record for review</button>
                  </form>}
                {booking.order?.inspectionRefund?.manualReference && booking.order.inspectionRefund.status === "needs_review" &&
                  <button className={action} disabled={reviewingManual} onClick={async () => {
                    if (!await ask({ title: "Did you check this refund transfer yourself?", message: "Confirm only after you have seen the money leave the account.", confirmText: "Yes, checked" })) return;
                    try {
                      await manualRefund({ id: booking._id, action: "verify" }).unwrap();
                      setNotice("External refund verified.");
                    } catch (failure) {
                      setNotice(failure?.data?.message || "Could not verify the external refund.");
                    }
                  }}>Verify external refund · {booking.order.inspectionRefund.manualReference}</button>}
                {booking.order?.status === "paid" && !booking.order.manualPayment?.method && !booking.order.adjustment?.state && !booking.order.inspectionRefund?.status &&
                  <button className={action} disabled={requesting} onClick={async () => {
                    if (!await ask({ title: "Request a full refund through Safepay?", message: "The customer gets the full amount back.", confirmText: "Request refund" })) return;
                    try {
                      const result = await requestRefund(booking._id).unwrap();
                      setNotice(result?.data?.message || "Refund requested. Check Safepay status to confirm the outcome.");
                    } catch (failure) {
                      setNotice(failure?.data?.message || "Could not request the refund.");
                    }
                  }}>Request Safepay refund</button>}
                {!booking.order?.manualPayment?.method && <button className={action} disabled={refreshing} onClick={async () => {
                  try {
                    const result = await refreshRefund(booking._id).unwrap();
                    setNotice(result.data.status === "refunded" ? "Safepay confirmed the refund." : "Safepay payment status refreshed.");
                  } catch (failure) {
                    setNotice(failure?.data?.message || "Could not refresh refund status.");
                  }
                }}>Check Safepay refund status</button>}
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
                      <input className={filterControl} name="reference" required maxLength={120} />
                    </label>
                    <button className={action} disabled={recording}>Record payout</button>
                  </form>
                )}
    {notice && <p role="status">{notice}</p>}
    {dialog}
  </section>;
}
