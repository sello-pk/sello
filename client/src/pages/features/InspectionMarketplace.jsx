import toast from "react-hot-toast";
import { inspectionInput as input, inspectionPrimary as button, inspectionSecondary as secondary, inspectionStatus } from "../../components/features/CarInspection/inspectionStyles";
import InspectionLoading from "../../components/features/CarInspection/InspectionLoading";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams, useLocation } from "react-router-dom";
import { ProviderDetails } from "./BusinessMembership";
import PaymentOptions, { openSafepay } from "../../components/payments/PaymentOptions";
import {
  FiArrowRight,
  FiArrowLeft,
  FiCheck,
  FiCheckCircle,
  FiClock,
  FiMapPin,
  FiNavigation,
  FiSearch,
  FiShield,
  FiTool,
} from "react-icons/fi";
import { inspectionApi } from "../../redux/services/inspectionApi";
import { useGetMeQuery, useGetMyCarsQuery } from "../../redux/services/api";
import { getAccessToken } from "../../utils/tokenRefresh";
import { DownloadInspectionReport } from "../../components/features/CarInspection/InspectionReport";
import SearchableSelect from "../../components/common/SearchableSelect";
import { useCarCategories } from "../../hooks/useCarCategories";
import { capitalize } from "../../utils/formatters";
import { inspectionDistanceKm, pakistanCityPoints } from "../../utils/inspectionDistance";
import InspectionLocationMap, { InspectionProvidersMap } from "../../components/features/CarInspection/InspectionLocationMap";
import SEO from "../../components/common/SEO";
import FaqAccordion from "../../components/common/FaqAccordion";

const draftKey = "inspection-booking";
const bookingSteps = [
  { title: "Vehicle", heading: "Tell us about your vehicle", description: "We use this to find the right inspector." },
  { title: "City", heading: "Where is the vehicle?", description: "We show the inspectors near this place." },
  { title: "Inspector", heading: "Choose an inspector near you", description: "Tap a pin on the map or a card in the list." },
  { title: "Time", heading: "Choose a time", description: "Pick a day, a free time and a place." },
  { title: "Pay", heading: "Check your booking and pay", description: "Make sure everything is correct." },
];
const nearbyKm = 50;
const fresh = {
  providerId: "",
  serviceId: "",
  mode: "",
  start: "",
  listingId: "",
  vehicle: { make: "", model: "", variant: "", year: "" },
  visitAddress: "",
  city: "",
  searchPoint: null,
  mapOrigin: null,
};
const readDraft = () => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(draftKey)) || {};
    const step = Number.isInteger(saved.step) && saved.step >= 0 && saved.step < bookingSteps.length ? saved.step : 0;
    return { ...fresh, ...saved, vehicle: { ...fresh.vehicle, ...saved.vehicle }, step: step > 2 && !saved.providerId ? 2 : step };
  } catch {
    return { ...fresh, step: 0 };
  }
};
// Free within two days, free later, or no free time in the next 14 days.
const availability = (next) => !next ? { label: "Unavailable", style: "bg-slate-200 text-slate-700" }
  : new Date(next) - Date.now() < 48 * 3600000 ? { label: "Available", style: "bg-emerald-100 text-emerald-800" }
    : { label: "Busy", style: "bg-amber-100 text-amber-800" };
/** The first letter only. A garage's logo belongs on its finished report, not on booking pages. */
const Logo = ({ item, size = "size-14" }) => <span aria-hidden className={`${size} grid shrink-0 place-items-center rounded-full bg-primary-50 text-lg font-bold text-[#0B1736]`}>{item.name.trim().charAt(0).toUpperCase()}</span>;
const money = (amount) =>
  amount ? `PKR ${(amount / 100).toLocaleString("en-PK")}` : "Free";
const inspectionTime = (date) =>
  new Date(date).toLocaleString("en-GB", {
    timeZone: "Asia/Karachi", weekday: "short", day: "numeric", month: "short",
    ...(new Date(date).getFullYear() !== new Date().getFullYear() && { year: "numeric" }),
    hour: "numeric", minute: "2-digit", hour12: true,
  });
const choice = (selected) =>
  `flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border p-3 ${selected ? "border-primary-500 bg-primary-50" : "border-slate-200 hover:bg-slate-50"}`;
const locationName = (mode) =>
  mode === "onsite" ? "At the inspector’s place" : "At your address";
const zone = { timeZone: "Asia/Karachi" };
const dateLabel = (value) =>
  new Date(value).toLocaleDateString("en-PK", { ...zone, dateStyle: "full" });
const timeLabel = (value) =>
  new Date(value).toLocaleTimeString("en-PK", { ...zone, timeStyle: "short" });
const dayParts = [["Morning", 0, 12], ["Afternoon", 12, 17], ["Evening", 17, 24]];
const karachiHour = (value) => Number(new Date(value).toLocaleString("en-GB", { ...zone, hour: "2-digit", hourCycle: "h23" }));
const howItWorks = [
  ["Tell us your vehicle and city", "It takes less than a minute."],
  ["Choose an inspector on the map", "Compare distance, price and free times near you."],
  ["Book, pay and get your report", "Pay online with Safepay. If the inspector cancels, you can get a full refund."],
];
const inspectionFaqs = [
  { q: "What does the inspector check?", a: "The mechanical parts, body, tyres, electrical system and interior. The report describes the vehicle on that day. It does not promise that the vehicle will not have a fault later." },
  { q: "Do I have to take the vehicle somewhere?", a: "You can take it to the inspector. Some inspectors also come to your address if you are in their area." },
  { q: "When is my booking confirmed?", a: "After your payment is received. The inspector then accepts the booking. If they decline, you can get a full refund or book another inspector." },
  { q: "Does the report prove ownership?", a: "No. It is only about the vehicle’s condition. It is not a government verification, transfer, fitness or emissions record." },
];
const visitStatus = {
  held: "Payment needed",
  confirmed: "Confirmed",
  in_progress: "Being inspected",
  completed: "Report ready",
  cancelled: "Cancelled",
  expired: "Not paid in time",
  needs_reschedule: "New time needed",
};
/** One plain sentence that tells the customer what happens next. */
const visitNextStep = (visit) => {
  if (visit.paymentStatus === "manual_review") return "We received your receipt. SELLO is checking the money. Please do not pay again.";
  if (visit.status === "held") return `Pay before ${timeLabel(visit.holdUntil)} to keep this time.`;
  if (visit.paymentStatus === "rejected") return `We could not confirm your payment. ${visit.paymentNote || ""} Please book again and add the correct receipt.`;
  if (visit.status === "expired") return "The payment was not completed in time, so this inspection was not booked.";
  if (visit.status === "needs_reschedule") return "We received your payment, but this time is no longer free. Choose another time, or cancel and get a full refund.";
  if (visit.status === "in_progress") return "The inspector is working on your vehicle. Your report will appear here.";
  if (visit.status === "completed") return "Your inspection is finished. Open your report below.";
  if (visit.status !== "confirmed") return "";
  if (visit.providerDecision?.status === "pending") return "You are booked. The inspector will accept or decline soon, and we will notify you.";
  return visit.mode === "mobile" ? "The inspector will come to your address at this time. Keep the vehicle ready." : "Take the vehicle to the inspector at this time.";
};
const needsCustomer = (visit) => visit.paymentStatus === "manual_review" || ["held", "needs_reschedule"].includes(visit.status) || (visit.status === "cancelled" && !visit.cancellation?.choice) || Boolean(visit.rescheduleProposal?.startsAt);
const isOldVisit = (visit) => (visit.status === "expired" && visit.paymentStatus !== "manual_review") || (visit.status === "cancelled" && !visit.refundRequired);

const inspectionPageSeo = {
  title: "Car Inspection Services in Pakistan | SELLO",
  description: "Find eligible inspection providers in the locations they serve. Compare available services, prices and appointments, then book a car inspection online with SELLO.",
  canonical: "https://sello.pk/car-inspection",
};

const inspectionStructuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": "https://sello.pk/car-inspection#organization",
      name: "SELLO",
      url: "https://sello.pk",
    },
    {
      "@type": "WebPage",
      "@id": "https://sello.pk/car-inspection#webpage",
      url: "https://sello.pk/car-inspection",
      name: inspectionPageSeo.title,
      description: inspectionPageSeo.description,
      breadcrumb: { "@id": "https://sello.pk/car-inspection#breadcrumb" },
      mainEntity: { "@id": "https://sello.pk/car-inspection#service" },
      publisher: { "@id": "https://sello.pk/car-inspection#organization" },
    },
    {
      "@type": "BreadcrumbList",
      "@id": "https://sello.pk/car-inspection#breadcrumb",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: "https://sello.pk/" },
        { "@type": "ListItem", position: 2, name: "Car Inspection", item: inspectionPageSeo.canonical },
      ],
    },
    {
      "@type": "Service",
      "@id": "https://sello.pk/car-inspection#service",
      name: "Private vehicle-condition inspection booking",
      serviceType: "Vehicle condition inspection",
      description: "Find eligible providers, available services and appointment times in the locations they serve.",
      provider: { "@id": "https://sello.pk/car-inspection#organization" },
      url: inspectionPageSeo.canonical,
    },
  ],
};

const providerLabel = (item) => item.kind === "okara_office" ? "SELLO office"
  : item.professional ? "Professional inspector" : item.kind === "garage" ? "Garage / Workshop" : "Showroom / Dealer";
const refundText = (visit) => visit.refundStatus === "completed" ? "Your full refund is complete."
  : visit.refundStatus === "pending" ? "Your full refund was sent to Safepay. Your bank decides how long it takes to arrive."
    : "SELLO received your refund request and is processing the full amount.";

/** After any cancellation: a full refund or a new booking, on the same screen. */
const CancellationOptions = ({ visit, findNew, onError }) => {
  const [resolve, { isLoading }] = inspectionApi.useResolveInspectionCancellationMutation();
  const { by, reason, choice: chosen, replacement } = visit.cancellation;
  const choose = async (option) => {
    try {
      await resolve({ id: visit.id, choice: option }).unwrap();
      if (option === "rebook") findNew(visit);
    } catch (failure) { onError(failure?.data?.message || "Could not save your choice. Please try again."); }
  };
  return <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-slate-900">
    <p className="font-semibold">{{ provider: "The inspector cancelled this booking.", admin: "SELLO cancelled this booking.", no_show: "You told us this inspection did not happen." }[by] || "This booking is cancelled."}</p>
    {reason && by !== "no_show" && <p>Reason: {reason}</p>}
    {visit.refundRequired && !chosen && <p>You paid {money(visit.totalPaisas)}. You get the full amount back with either option. You pay for a new booking separately.</p>}
    {(chosen || visit.refundStatus) && visit.totalPaisas > 0 && <p role="status">{refundText(visit)}</p>}
    {replacement ? <p>You booked a new inspection for this one.</p> : <div className="flex flex-wrap gap-2">
      {visit.refundRequired && !chosen && <button type="button" className={button} disabled={isLoading} onClick={() => choose("refund")}>Get Full Refund</button>}
      <button type="button" className={visit.refundRequired && !chosen ? button : secondary} disabled={isLoading}
        onClick={() => visit.refundRequired && !chosen ? choose("rebook") : findNew(visit)}>Find New Booking</button>
    </div>}
  </div>;
};

const InspectionComplaint = ({ visit }) => {
  const [send, { isLoading }] = inspectionApi.useSendInspectionComplaintMutation();
  const open = visit.complaints?.some((row) => !row.resolvedAt);
  return <div className="space-y-2 text-sm">
    {visit.complaints?.map((row, index) => <div key={index} className="rounded-lg border border-slate-200 p-3">
      <p className="font-semibold">Your complaint · {row.resolvedAt ? "Answered" : "SELLO is reviewing it"}</p>
      <p className="whitespace-pre-wrap break-words">{row.message}</p>
      {row.response && <p className="mt-1 whitespace-pre-wrap break-words">SELLO: {row.response}</p>}
    </div>)}
    {!open && (visit.complaints?.length || 0) < 5 && <details><summary className="min-h-11 cursor-pointer py-2 font-semibold underline underline-offset-4">Report a problem</summary>
      <form className="mt-2 grid gap-2" onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        try { await send({ id: visit.id, message: new FormData(form).get("message") }).unwrap(); toast.success("SELLO received your complaint."); }
        catch (failure) { toast.error(failure?.data?.message || "Could not send your complaint."); }
      }}>
        <label className="grid gap-1.5 font-medium">What went wrong?<textarea name="message" className={input} rows={3} required maxLength={1000} /></label>
        <div><button className={secondary} disabled={isLoading}>Send complaint</button></div>
      </form></details>}
  </div>;
};

const CompareProviders = ({ rows, remove, choose }) => {
  const facts = [
    ["Type", ({ item }) => providerLabel(item)],
    ["Verified", ({ item }) => item.verifiedBusiness || item.kind === "okara_office" ? "Yes" : "No"],
    ["Price from", ({ price }) => money(price)],
    ["Services", ({ offers }) => offers.map((offer) => `${offer.name}: ${money(Math.min(...offer.options.map((option) => option.totalPaisas)))}`).join(", ")],
    ["Next free time", ({ next }) => next ? inspectionTime(next) : "None in the next 14 days"],
    ["Comes to you", ({ offers }) => offers.some((offer) => offer.options.some(({ mode }) => mode === "mobile")) ? "Yes" : "No"],
    ["Vehicles", ({ item }) => item.vehicleCategories?.join(", ")],
    ["Location", ({ item }) => `${item.city}${item.distanceKm != null ? ` · ${item.distanceKm} km away` : ""}`],
    ["Rating", ({ item }) => item.sellerRating ? `${item.sellerRating} (${item.sellerReviewCount} reviews)` : "No reviews yet"],
  ];
  return <section aria-label="Compare inspectors" className="min-w-0 rounded-2xl border border-primary-200 bg-white p-4 shadow-sm">
    <h3 className="text-lg font-semibold">Compare inspectors</h3>
    {rows.length < 2 && <p className="text-sm text-slate-600">Tick one more inspector to compare. You can compare up to three.</p>}
    <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[32rem] table-fixed text-left text-sm">
      <thead><tr><td className="w-28" />{rows.map(({ item }) => <th key={item.id} scope="col" className="break-words p-2 align-top font-semibold">{item.name}</th>)}</tr></thead>
      <tbody>{facts.map(([label, value]) => <tr key={label} className="border-t border-slate-200"><th scope="row" className="p-2 pl-0 align-top font-medium text-slate-600">{label}</th>
        {rows.map((row) => <td key={row.item.id} className="break-words p-2 align-top">{value(row)}</td>)}</tr>)}</tbody>
      <tfoot><tr><td />{rows.map(({ item }) => <td key={item.id} className="p-2 align-top"><div className="flex flex-wrap gap-2">
        <button type="button" className={button} onClick={() => choose(item)}>Book</button><button type="button" className={secondary} aria-label={`Remove ${item.name} from comparison`} onClick={() => remove(item.id)}>Remove</button></div></td>)}</tr></tfoot>
    </table></div>
  </section>;
};

const RescheduleInspection = ({ visit, tooLate, onError }) => {
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState("");
  const [newDay, setNewDay] = useState("");
  const { currentData: slots } = inspectionApi.useInspectionSlotsQuery(
    { provider: visit.provider, service: visit.service },
    { skip: !open },
  );
  const [reschedule, { isLoading }] =
    inspectionApi.useRescheduleInspectionVisitMutation();
  const proposed = visit.rescheduleProposal?.startsAt;
  const save = async (appointment) => {
    try {
      await reschedule({ id: visit.id, start: appointment }).unwrap();
      setOpen(false);
    } catch (error) {
      onError(error?.data?.message || "Could not reschedule the appointment.");
    }
  };
  if (!open)
    return <>
      {visit.status === "confirmed" && proposed && <div className="w-full space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
        <p><strong>The inspector asked to change the time to {inspectionTime(proposed)}.</strong> Reason: {visit.rescheduleProposal.reason}</p>
        <button type="button" disabled={isLoading} className={button} onClick={() => save(proposed)}>Accept new time</button>
      </div>}
      {!tooLate && <button type="button" className={secondary} onClick={() => setOpen(true)}>Change time</button>}
    </>;
  return (
    <form
      className="flex w-full flex-wrap items-end gap-2"
      onSubmit={async (event) => {
        event.preventDefault();
        await save(start);
      }}
    >
      <label className="grid gap-1 text-sm font-medium">New day
        <select required className={input} value={newDay} onChange={(event) => { setNewDay(event.target.value); setStart(""); }}>
          <option value="">{slots ? "Choose a day" : "Loading…"}</option>
          {[...new Set(slots?.map((slot) => dateLabel(slot.startsAt)))].map((date) => <option key={date} value={date}>{date}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-sm font-medium">New time
        <select required className={input} disabled={!newDay} value={start} onChange={(event) => setStart(event.target.value)}>
          <option value="">Choose a time</option>
          {slots?.filter((slot) => dateLabel(slot.startsAt) === newDay).map((slot) => <option key={slot.startsAt} value={slot.startsAt}>{timeLabel(slot.startsAt)}</option>)}
        </select>
      </label>
      <button type="submit" className={button} disabled={!start || isLoading}>
        Save new time
      </button>
      <button
        type="button"
        onClick={() => setOpen(false)}
        className={secondary}
      >
        Back
      </button>
    </form>
  );
};

const InspectionMarketplace = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const returnedOrder = searchParams.get("checkout") === "returned" ? searchParams.get("orderId") : null;
  const { state: fromPage } = useLocation();
  const [draft, setDraft] = useState(() => fromPage?.auctionCar?.id ? { ...fresh, step: 0, auctionCar: fromPage.auctionCar } : readDraft());
  const [bookingStep, setBookingStep] = useState(draft.step);
  const [visitType, setVisitType] = useState("");
  const [sort, setSort] = useState("");
  const [compared, setCompared] = useState([]);
  const [availableOnly, setAvailableOnly] = useState(false);
  const [openFaq, setOpenFaq] = useState(0);
  const [showFilters, setShowFilters] = useState(false);
  const [showFar, setShowFar] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmation, setConfirmation] = useState(null);
  const [payingVisit, setPayingVisit] = useState("");
  const [sendReceipt] = inspectionApi.useSendInspectionReceiptMutation();
  const confirmationHeading = useRef(null);
  const [error, setError] = useState("");
  const cards = useRef(new Map());
  const key = useRef(null);
  const bookingPanel = useRef(null);
  const stepHeading = useRef(null);
  const submitting = useRef(false);
  const authenticated = Boolean(getAccessToken());
  const { data: allProviders = [] } = inspectionApi.useInspectionProvidersQuery({});
  // Keeps the last list while distances refresh, so the chosen inspector never disappears.
  const {
    data: providers = [],
    isFetching,
    isError,
    refetch: retryProviders,
  } = inspectionApi.useInspectionProvidersQuery(draft.searchPoint
    ? { latitude: draft.searchPoint[0], longitude: draft.searchPoint[1] } : {});
  const provider = providers.find((item) => item.id === draft.providerId) || allProviders.find((item) => item.id === draft.providerId);
  const service = provider?.services.find(
    (item) => item.id === draft.serviceId,
  );
  const option = service?.options.find((item) => item.mode === draft.mode);
  const servicePrices = [...new Set(service?.options.map((item) => item.totalPaisas))];
  const allCategories = [...new Set(allProviders.flatMap((item) => item.vehicleCategories || []))];
  const category = draft.vehicle.category || (allCategories.length && !allCategories.includes("Car") ? allCategories[0] : "Car");
  const {
    currentData: slots = [],
    isFetching: loadingSlots,
    isError: slotsError,
    refetch: retrySlots,
  } = inspectionApi.useInspectionSlotsQuery(
    { provider: draft.providerId, service: draft.serviceId },
    { skip: !service },
  );
  const { data: profile } = useGetMeQuery(undefined, { skip: !authenticated });
  const { data: cars } = useGetMyCarsQuery(undefined, { skip: !authenticated });
  const {
    makes,
    years,
    cities,
    getModelsByMake,
    carCategoriesQuery,
    yearCategoriesQuery,
  } = useCarCategories(category);
  const { data: visits = [], isFetching: visitsFetching, isError: visitsError, refetch } =
    inspectionApi.useMyInspectionVisitsQuery(undefined, {
      skip: !authenticated,
      refetchOnMountOrArgChange: true,
    });
  const [reserve, { isLoading: reserving }] =
    inspectionApi.useBookInspectionVisitMutation();
  const [checkout, { isLoading: paying }] =
    inspectionApi.useStartInspectionCheckoutMutation();
  const [cancel, { isLoading: cancelling }] =
    inspectionApi.useCancelInspectionVisitMutation();
  const [reportMissed, { isLoading: reportingMissed }] = inspectionApi.useReportInspectionNotDeliveredMutation();
  const returnedBooking = returnedOrder && visits.find((visit) => visit.order === returnedOrder);
  const booked = visits.find(visit => visit.id === searchParams.get("booking") &&
    ["confirmed", "in_progress", "completed"].includes(visit.status) && (!visit.totalPaisas || visit.paymentStatus === "paid"));
  const confirmedBooking = confirmation || booked || (returnedBooking?.paymentStatus === "paid" &&
    ["confirmed", "in_progress", "completed"].includes(returnedBooking.status) ? returnedBooking : null);
  const confirmedProvider = confirmedBooking && providers.find((item) => item.id === confirmedBooking.provider);
  const awaitingReturn = Boolean(returnedOrder && (!returnedBooking || returnedBooking.status === "held"));
  useEffect(() => {
    if (!authenticated || !awaitingReturn) return;
    const interval = setInterval(refetch, 5000);
    const timeout = setTimeout(() => clearInterval(interval), 60000);
    return () => { clearInterval(interval); clearTimeout(timeout); };
  }, [authenticated, returnedOrder, awaitingReturn, refetch]);

  // The chosen visit goes last, so it wins when the same vehicle was booked before.
  const savedVehicles = [...new Map([...visits].sort((a, b) => (a.id === draft.savedBookingId) - (b.id === draft.savedBookingId)).filter(({ vehicle }) => vehicle?.make && vehicle.model && vehicle.year)
    .map((visit) => [JSON.stringify([visit.vehicle.make, visit.vehicle.model, visit.vehicle.variant, visit.vehicle.year, visit.vehicle.registration]), visit])).values()];
  const myCars = (cars?.cars || []);
  const savedVehicle = savedVehicles.find((visit) => visit.id === draft.savedBookingId)?.vehicle;
  const savedBookingId = savedVehicle ? draft.savedBookingId : "";
  const listingId = myCars.some((car) => car._id === draft.listingId) ? draft.listingId : "";
  const auctionCar = draft.auctionCar?.id ? draft.auctionCar : null;
  const vehicleName = auctionCar ? auctionCar.name : listingId
    ? myCars.find((car) => car._id === draft.listingId)?.title
    : [savedVehicle || draft.vehicle].flatMap(({ year, make, model, variant }) => [year, make, model, variant])
        .filter(Boolean)
        .join(" ");
  const vehicleCategory = auctionCar ? auctionCar.category || "Car" : listingId ? myCars.find((car) => car._id === listingId)?.vehicleType || "Car" : savedVehicle ? savedVehicle.category || "Car" : category;
  const visibleProviders = providers.flatMap((item) => {
    if (!(item.vehicleCategories?.length ? item.vehicleCategories : ["Car"]).includes(vehicleCategory)) return [];
    const offers = item.services
      .map((offer) => ({
        ...offer,
        options: offer.options.filter(
          (option) => !visitType || option.mode === visitType,
        ),
      }))
      .filter(
        (offer) =>
          offer.options.length && (!availableOnly || offer.nextAppointment),
      );
    if (!offers.length) return [];
    const price = Math.min(
      ...offers.flatMap((offer) =>
        offer.options.map((option) => option.totalPaisas),
      ),
    );
    const next = offers
      .map((offer) => offer.nextAppointment?.startsAt)
      .filter(Boolean)
      .sort()[0];
    return [{ item, offers, price, next }];
  });
  if (sort === "price") visibleProviders.sort((a, b) => a.price - b.price);
  if (sort === "appointment")
    visibleProviders.sort((a, b) =>
      (a.next || "~").localeCompare(b.next || "~"),
    );
  const isNear = ({ item }) => item.distanceKm != null ? item.distanceKm <= nearbyKm
    : !draft.city || item.city?.trim().toLowerCase() === draft.city.trim().toLowerCase();
  const nearby = visibleProviders.filter(isNear);
  const listed = showFar || !nearby.length ? visibleProviders : nearby;
  const currentVisits = visits.filter((visit) => !isOldVisit(visit)).sort((a, b) => needsCustomer(b) - needsCustomer(a));
  const oldVisits = visits.filter(isOldVisit);
  const comparedRows = listed.filter(({ item }) => compared.includes(item.id));
  const groupedSlots = new Map();
  for (const slot of slots) {
    const date = dateLabel(slot.startsAt);
    if (!groupedSlots.has(date)) groupedSlots.set(date, []);
    groupedSlots.get(date).push(slot);
  }
  const days = [...groupedSlots];
  const selectedDay = groupedSlots.has(draft.selectedDate)
    ? draft.selectedDate
    : draft.start && groupedSlots.has(dateLabel(draft.start))
      ? dateLabel(draft.start)
      : days[0]?.[0];
  const shownSlots = groupedSlots.get(selectedDay) || [];
  const selectedMake = makes.find((make) => make.name === draft.vehicle.make);
  const models = selectedMake ? getModelsByMake[selectedMake._id] || [] : [];
  const catalogLoading =
    carCategoriesQuery.isLoading || yearCategoriesQuery.isLoading;
  const catalogError =
    carCategoriesQuery.isError || yearCategoriesQuery.isError;
  const hasVehicle = auctionCar || listingId || savedBookingId
    ? true
    : Boolean(
        selectedMake &&
        models.some((model) => model.name === draft.vehicle.model) &&
        years.some((year) => year.name === draft.vehicle.year),
      );
  const origin = draft.mapOrigin;
  const visitDistance = inspectionDistanceKm(origin, [provider?.latitude, provider?.longitude]);
  const mobileAvailable = visitDistance != null && visitDistance <= (provider?.mobileRadiusKm || 0) && Boolean(provider?.mobileRadiusKm);
  const ready =
    hasVehicle &&
    option &&
    (draft.mode !== "mobile" || (mobileAvailable && draft.visitAddress.trim())) &&
    !loadingSlots &&
    !slotsError &&
    slots.some((slot) => slot.startsAt === draft.start);

  const stepIssue = (index) => {
    if (index === 0 && !hasVehicle) return "Choose your vehicle’s make, model and year.";
    if (index === 1 && !draft.searchPoint && !draft.city.trim()) return "Enter your city or use your location.";
    if (index === 2 && !provider) return "Choose an inspector on the map or in the list.";
    if (index === 2 && !service) return "This inspector has no inspection to book. Choose another inspector.";
    if (index === 3 && !service) return "Choose the inspection you want.";
    if (index === 3 && (loadingSlots || slotsError)) return "Free times are still loading. Please wait or try again.";
    if (index === 3 && !slots.some((slot) => slot.startsAt === draft.start)) return "Choose a time to continue.";
    if (index === 3 && !option) return "Choose where we should inspect the vehicle.";
    if (index === 3 && draft.mode === "mobile" && !origin) return "Tap the map to show where the vehicle is.";
    if (index === 3 && draft.mode === "mobile" && !mobileAvailable) return "This inspector does not travel to that place. Take the vehicle to them, or choose another inspector.";
    if (index === 3 && draft.mode === "mobile" && !draft.visitAddress.trim()) return "Enter the full address for the visit.";
    return "";
  };
  const focusBooking = () => requestAnimationFrame(() => {
    stepHeading.current?.focus({ preventScroll: true });
    bookingPanel.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  });
  const goToStep = (next) => {
    for (let index = 0; next > bookingStep && index < next; index += 1) {
      const issue = stepIssue(index);
      if (issue) {
        setBookingStep(index);
        setError(issue);
        focusBooking();
        return;
      }
    }
    setError("");
    setBookingStep(next);
    focusBooking();
  };
  const cityNames = [...new Set([...Object.keys(pakistanCityPoints), ...allProviders.map((item) => item.city?.trim()), ...cities.map(({ name }) => capitalize(name))].filter(Boolean))].sort();
  // A known city opens the map at once. Otherwise use the place of an inspector in that city.
  const findCity = () => {
    const name = draft.city.trim().toLowerCase();
    const known = Object.keys(pakistanCityPoints).find((city) => city.toLowerCase() === name);
    if (known) return { point: pakistanCityPoints[known], city: known };
    const local = allProviders.find((item) => item.city?.trim().toLowerCase() === name && Number.isFinite(item.latitude) && Number.isFinite(item.longitude));
    if (local) return { point: [local.latitude, local.longitude], city: local.city.trim() };
    const listedCity = cityNames.find((city) => city.toLowerCase() === name);
    return listedCity ? { point: null, city: listedCity } : null;
  };
  const next = () => {
    if (bookingStep === 1 && !draft.searchPoint && draft.city.trim()) {
      const found = findCity();
      if (!found) return setError("We could not find that city. Check the spelling, choose a city from the list, or use your location.");
      update({ city: found.city, searchPoint: found.point, mapOrigin: null });
      setShowFar(false);
      setBookingStep(2);
      return focusBooking();
    }
    goToStep(bookingStep + 1);
  };
  const locateMe = () => {
    setLocationError("");
    if (!navigator.geolocation) return setLocationError("Your location is not available. Type your city instead.");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      const point = [coords.latitude, coords.longitude];
      setLocating(false);
      setShowFar(false);
      update({ searchPoint: point, mapOrigin: point, city: "" });
      setBookingStep(2);
      focusBooking();
    }, () => {
      setLocating(false);
      setLocationError("We could not get your location. Type your city instead.");
    }, { timeout: 10000, maximumAge: 300000 });
  };

  // Start a replacement booking with the same vehicle. It is paid separately.
  const findNew = (visit) => {
    setConfirmation(null);
    key.current = null;
    setDraft((old) => ({ ...fresh, city: old.city, searchPoint: old.searchPoint, mapOrigin: old.mapOrigin, replacesBookingId: visit.id, savedBookingId: visit.id,
      vehicle: { ...fresh.vehicle, category: visit.vehicle?.category, registration: visit.vehicle?.registration || "" } }));
    setBookingStep(draft.searchPoint ? 2 : 1);
    setError("");
    setNotice("Choose another inspector. You pay for the new booking separately from your refund.");
    focusBooking();
  };

  // The map pins and the cards call the same function, so they always show the same choice.
  const selectProvider = (item, fromMap = false) => {
    if (item.id !== draft.providerId) {
      const first = item.services.find((offer) => offer.nextAppointment) || item.services[0];
      update({ providerId: item.id, serviceId: first?.id || "", mode: first?.options[0]?.mode || "", start: "", selectedDate: "" });
    }
    setError("");
    if (fromMap) cards.current.get(item.id)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };
  const bookProvider = (item) => {
    selectProvider(item);
    setBookingStep(3);
    focusBooking();
  };

  useEffect(() => {
    if (bookingStep || draft.vehicle.make || draft.savedBookingId || draft.listingId) {
      sessionStorage.setItem(draftKey, JSON.stringify({ ...draft, step: bookingStep }));
    } else {
      sessionStorage.removeItem(draftKey);
    }
  }, [draft, bookingStep]);

  const persistBooking = () => sessionStorage.setItem(draftKey, JSON.stringify({ ...draft, step: bookingStep }));

  const update = (patch) => {
    key.current = null;
    setError("");
    setDraft((old) => ({ ...old, ...patch }));
  };
  const selectDate = (selectedDate) => {
    update({ selectedDate, start: "" });
  };
  const startPayment = async (id) => openSafepay((await checkout(id).unwrap()).url);
  const payByReceipt = async (id, { method, reference, receipt }) => {
    const body = new FormData();
    body.append("method", method);
    body.append("reference", reference);
    body.append("receipt", receipt);
    await sendReceipt({ id, body }).unwrap();
    setPayingVisit("");
    toast.success("Receipt sent. SELLO will check the money and notify you.");
  };
  const choosePayment = (id) => {
    setPayingVisit(id);
    let tries = 0;
    const show = () => {
      const card = document.getElementById(`inspection-${id}`);
      if (card) card.scrollIntoView({ block: "start", behavior: "smooth" });
      else if ((tries += 1) < 30) setTimeout(show, 200);
    };
    requestAnimationFrame(show);
  };
  const submit = async (event) => {
    event.preventDefault();
    if (submitting.current) return;
    if (bookingStep < bookingSteps.length - 1) return next();
    if (!ready) {
      for (let index = 0; index < 4; index += 1) {
        const issue = stepIssue(index);
        if (issue) { setBookingStep(index); setError(issue); focusBooking(); return; }
      }
    }
    if (!ready)
      return setError(
        "Check your vehicle, time and place before booking.",
      );
    setError("");
    if (!authenticated) {
      persistBooking();
      navigate("/login", { state: { inspectionBooking: true } });
      return;
    }
    submitting.current = true;
    try {
      key.current ||= crypto.randomUUID();
      const booking = await reserve({
        ...draft,
        savedBookingId, listingId, auctionCarId: auctionCar?.id, auctionCar: undefined,
        vehicle: { ...draft.vehicle, category: vehicleCategory },
        expectedTotalPaisas: option.totalPaisas,
        visitCoordinates: origin && draft.mode === "mobile" ? { latitude: origin[0], longitude: origin[1] } : undefined,
        contact: { name: draft.contactName ?? profile?.name ?? "", phone: draft.contactPhone ?? profile?.phone ?? "" },
        key: key.current,
      }).unwrap();
      sessionStorage.removeItem(draftKey);
      if (booking.status === "confirmed") {
        setConfirmation({
          ...booking,
          providerName: provider.name,
          vehicleName,
          location: draft.mode === "mobile" ? draft.visitAddress : [provider.address, provider.city].filter(Boolean).join(", "),
        });
        requestAnimationFrame(() => confirmationHeading.current?.focus());
        setDraft(fresh);
        setBookingStep(0);
        key.current = null;
        toast.success("Inspection booked successfully. Your booking is confirmed.");
        navigate(`/car-inspection?booking=${booking.id}#my-inspections`, { replace: true });
        requestAnimationFrame(() => document.getElementById("my-inspections")?.scrollIntoView({ behavior: "smooth" }));
      } else if (booking.status === "held") {
        setNotice("We are keeping this time for you. Choose how to pay below.");
        setDraft(fresh);
        setBookingStep(0);
        key.current = null;
        choosePayment(booking.id);
      } else {
        key.current = null;
        setError(
          "The payment time ran out. Choose a time again.",
        );
      }
    } catch (failure) {
      if (failure?.status === 409 && /appointment|slot/i.test(failure?.data?.message || "")) {
        update({ start: "" });
        setBookingStep(3);
        focusBooking();
        retrySlots();
      }
      if (failure?.status === 409 && /price/i.test(failure?.data?.message || "")) { key.current = null; retryProviders(); }
      setError(failure?.data?.message || "Could not complete the booking.");
    } finally {
      submitting.current = false;
    }
  };

  const renderVisit = (visit) => {
    const tooLate = visit.status === "confirmed" && new Date(visit.startsAt) - Date.now() < (visit.cancellationHours || 0) * 3600000;
    const canCancel = (visit.status === "held" && visit.canCancelHold) || visit.status === "needs_reschedule" || (visit.status === "confirmed" && !tooLate);
    const missed = visit.missedFrom && new Date(visit.missedFrom) <= new Date();
    return <article key={visit.id} id={`inspection-${visit.id}`} className="scroll-mt-28 space-y-3 rounded-xl border bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="text-lg font-semibold">{[visit.vehicle?.year, visit.vehicle?.make, visit.vehicle?.model].filter(Boolean).join(" ")}</h3>
        <span className={inspectionStatus(visit.status === "confirmed" && visit.providerDecision?.status === "pending" ? "pending" : visit.status)}>{visit.status === "confirmed" && visit.providerDecision?.status === "pending" ? "Waiting for inspector" : visit.paymentStatus === "manual_review" ? "Checking payment" : visitStatus[visit.status] || visit.status}</span>
      </div>
      {visitNextStep(visit) && <p className="rounded-lg bg-slate-50 p-3 text-sm font-medium">{visitNextStep(visit)}</p>}
      <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
        {[["Time", inspectionTime(visit.startsAt)], ["Inspection", `${visit.serviceName} · ${money(visit.totalPaisas)}`],
          ["Inspector", [visit.acceptedProvider?.name, visit.acceptedProvider?.contact].filter(Boolean).join(" · ")],
          ["Place", visit.location]].filter(([, value]) => value).map(([label, value]) =>
          <div key={label} className="min-w-0"><dt className="text-slate-600">{label}</dt><dd className="break-words font-medium">{value}</dd></div>)}
      </dl>
      {visit.status === "cancelled" && visit.cancellation && <CancellationOptions visit={visit} findNew={findNew} onError={setError} />}
      {visit.status === "completed" && <DownloadInspectionReport id={visit.id} share />}
      {visit.status === "held" && visit.paymentStatus !== "manual_review" && payingVisit === visit.id && <div className="rounded-xl border border-primary-200 p-3 sm:p-4">
        <PaymentOptions amountText={money(visit.totalPaisas)} onSafepay={() => startPayment(visit.id)} onManual={(payment) => payByReceipt(visit.id, payment)} /></div>}
      <div className="flex flex-wrap items-start gap-2 empty:hidden">
        {visit.status === "held" && visit.paymentStatus !== "manual_review" && payingVisit !== visit.id && <button type="button" className={button} disabled={paying} onClick={() => setPayingVisit(visit.id)}>Pay now</button>}
        {missed && <button type="button" className={button} disabled={reportingMissed} onClick={() => {
          if (window.confirm("Did this inspection not happen? We will cancel the booking and you can choose a full refund or a new booking."))
            reportMissed(visit.id).unwrap().catch((failure) => setError(failure?.data?.message || "Could not report this booking."));
        }}>Inspection did not happen</button>}
        {["confirmed", "needs_reschedule"].includes(visit.status) && !missed && <RescheduleInspection visit={visit} tooLate={tooLate} onError={setError} />}
        {canCancel && <button type="button" className={secondary} disabled={cancelling} onClick={() => {
          if (window.confirm(visit.status === "held" || !visit.totalPaisas ? "Cancel this booking?" : "Cancel this booking? You can then choose a full refund or a new booking."))
            cancel(visit.id).unwrap().catch((failure) => setError(failure?.data?.message || "Could not cancel the booking."));
        }}>Cancel booking</button>}
      </div>
      {tooLate && !missed && <p className="text-sm text-slate-600">{new Date(visit.startsAt) > new Date() ? `Less than ${visit.cancellationHours} hours are left, so you cannot change or cancel this booking here.` : "The booked time has started."} If something is wrong, tell us below.</p>}
      {!["held", "expired"].includes(visit.status) && <InspectionComplaint visit={visit} />}
    </article>;
  };

  const choosing = bookingStep === 2;

  return (
    <main className="bg-slate-50 text-slate-900">
      <SEO {...inspectionPageSeo} exactTitle robots="noindex, follow" keywords="" />
      <script type="application/ld+json">{JSON.stringify(inspectionStructuredData)}</script>
      {bookingStep === 0 && <header className="bg-[#0B1736] px-4 pb-16 pt-8 text-center text-white sm:pb-20 sm:pt-12">
        <h1 className="text-balance text-2xl font-bold tracking-tight sm:text-4xl">Get your vehicle checked by an expert</h1>
        <p className="mx-auto mt-2 max-w-xl text-pretty text-sm text-slate-200 sm:text-base">Tell us your vehicle, choose an inspector near you, and get a clear report.</p>
      </header>}
      <div className={`mx-auto max-w-5xl space-y-6 px-3 pb-12 sm:px-6 ${bookingStep === 0 ? "-mt-10 sm:-mt-12" : "pt-4 sm:pt-8"}`}>
        {bookingStep === 0 && confirmedBooking && (
          <section className="relative mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8" aria-labelledby="inspection-confirmation">
            <div className="text-center" role="status">
              <span className="mx-auto mb-3 grid size-12 place-items-center rounded-full bg-emerald-100 text-emerald-800"><FiCheckCircle size={26} aria-hidden /></span>
              <h2 id="inspection-confirmation" ref={confirmationHeading} tabIndex={-1} className="scroll-mt-28 text-2xl font-bold outline-none">{confirmedBooking.providerDecision?.status === "pending" ? "Booking received" : "Booking Confirmed!"}</h2>
              <p className="mt-1 text-sm text-slate-600">{confirmedBooking.providerDecision?.status === "pending" ? "The inspector will accept or decline soon. We will notify you." : "Your inspection is scheduled."}</p>
            </div>
            <dl className="mt-5 divide-y divide-slate-200 rounded-xl border border-slate-200 px-4 text-sm">
              {[
                ["Booking reference", confirmedBooking.id], ["Inspector", confirmedBooking.providerName || confirmedProvider?.name],
                ["Vehicle", confirmedBooking.vehicleName || [confirmedBooking.vehicle?.year, confirmedBooking.vehicle?.make, confirmedBooking.vehicle?.model].filter(Boolean).join(" ")], ["Inspection", confirmedBooking.serviceName],
                ["Date", dateLabel(confirmedBooking.startsAt)], ["Time", timeLabel(confirmedBooking.startsAt)],
                ["Place", confirmedBooking.location || (confirmedProvider ? [confirmedProvider.address, confirmedProvider.city].filter(Boolean).join(", ") : locationName(confirmedBooking.mode))],
                ["Total", money(confirmedBooking.totalPaisas)], ["Payment", confirmedBooking.totalPaisas ? `Paid with ${({ jazzcash: "JazzCash", easypaisa: "Easypaisa", bank_transfer: "bank transfer" })[confirmedBooking.paymentMethod] || "Safepay"}` : "Free booking"],
              ].map(([label, value]) => <div key={label} className="grid gap-1 py-3 sm:grid-cols-[9rem_1fr]">
                <dt className="text-slate-600">{label}</dt><dd className="break-words font-semibold">{value}</dd>
              </div>)}
            </dl>
            <h3 className="mt-5 font-semibold">What’s next?</h3>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-slate-600">
              <li>{confirmedBooking.mode === "mobile" ? "Keep the vehicle ready at your address." : "Take the vehicle to the inspector at the booked time."}</li>
              <li>See any changes in My inspections below.</li>
              <li>Your report appears there when the inspection is finished.</li>
            </ol>
            <div className="mt-5 grid gap-2 sm:flex">
              <a href="#my-inspections" className={button}>View my inspections <FiArrowRight aria-hidden /></a>
              <Link to="/" className={secondary}>Back to home</Link>
            </div>
          </section>
        )}
        {bookingStep === 0 && authenticated && searchParams.get("checkout") === "cancelled" && (
          <p role="status" className="relative rounded-xl border border-primary-200 bg-primary-50 p-4">
            You closed the payment page. If you have not paid yet, press Pay now under My inspections.
          </p>
        )}
        {bookingStep === 0 && authenticated && searchParams.get("checkout") === "returned" && (
          <p role="status" className="relative rounded-xl border border-slate-200 bg-white p-4">
            {awaitingReturn ? "We are checking your payment. This can take a minute." : "Your booking status is updated under My inspections."}
          </p>
        )}
        {notice && <p role="status" className="relative rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900">{notice}</p>}
        <section ref={bookingPanel} aria-label="Book an inspection" className="relative scroll-mt-24 rounded-2xl border border-slate-200 bg-white shadow-sm">
          <header className="space-y-3 rounded-t-2xl border-b border-slate-200 p-4 sm:px-6 sm:py-5">
            <nav aria-label="Booking progress"><ol className="flex items-center gap-1.5">
              {bookingSteps.map(({ title }, index) => <li key={title} className="min-w-0 flex-1">
                <button type="button" aria-current={bookingStep === index ? "step" : undefined} disabled={index > bookingStep || reserving || paying} onClick={() => goToStep(index)}
                  className="grid min-h-11 w-full content-center gap-1.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500">
                  <span className={`h-1.5 rounded-full ${index <= bookingStep ? "bg-primary-500" : "bg-slate-200"}`} />
                  <span className={`truncate text-xs ${index === bookingStep ? "font-bold text-[#0B1736]" : "text-slate-600"}`}>{index < bookingStep && <FiCheck className="mr-0.5 inline" aria-label="Done" />}{title}</span>
                </button></li>)}
            </ol></nav>
            <div><h2 ref={stepHeading} tabIndex={-1} className="text-2xl font-bold tracking-tight text-[#0B1736] outline-none">{bookingSteps[bookingStep].heading}</h2>
              <p className="mt-1 text-sm text-slate-600">{bookingSteps[bookingStep].description}</p></div>
            {bookingStep === 2 && <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm"><span className="font-medium">{vehicleName}</span>
              <button type="button" className="min-h-11 font-semibold underline underline-offset-4" onClick={() => goToStep(1)}><FiMapPin className="mr-1 inline" aria-hidden />{draft.city.trim() || "Near you"} · Change</button></p>}
          </header>
          <form noValidate onSubmit={submit} className="accent-primary-500 space-y-5 p-4 sm:p-6 [&_[role=combobox]]:min-h-11 [&_[role=option]]:min-h-11 [&_[role=combobox]_button]:min-h-11 [&_[role=combobox]_button]:min-w-11">
            {bookingStep === 0 && (
                <div className="space-y-4">
                  {auctionCar && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#EEEDFE] p-4 text-sm text-[#0B1736]"><p><strong>{auctionCar.name}</strong><br />This vehicle is in a SELLO auction. The details are filled in for you.</p>
                    <button type="button" className="min-h-11 font-semibold underline" onClick={() => update({ auctionCar: null })}>Choose another vehicle</button></div>}
                  {!auctionCar && !listingId && !savedBookingId && allCategories.length > 1 && <label className="grid gap-1.5 text-sm font-medium">Type of vehicle
                    <select className={input} value={category} onChange={(event) => update({ vehicle: { ...fresh.vehicle, category: event.target.value } })}>
                      {allCategories.map((name) => <option key={name} value={name}>{name}</option>)}
                    </select></label>}
                  {!auctionCar && authenticated && Boolean(myCars.length || savedVehicles.length) && (
                    <label className="grid gap-1.5 text-sm font-medium">
                      Use a vehicle you added before
                      <select
                        className={input}
                        value={savedBookingId ? `saved:${savedBookingId}` : listingId}
                        onChange={(event) => {
                          const selection = event.target.value;
                          const savedBookingId = selection.startsWith("saved:") ? selection.slice(6) : "";
                          const record = visits.find((visit) => visit.id === savedBookingId);
                          update({ savedBookingId, listingId: savedBookingId ? "" : selection,
                            vehicle: { ...draft.vehicle, registration: record?.vehicle?.registration || "" } });
                        }}
                      >
                        <option value="">Enter a different vehicle</option>
                        {myCars.map((car) => (
                          <option value={car._id} key={car._id}>
                            {car.title}
                          </option>
                        ))}
                        {savedVehicles.map(({ id, vehicle }) => <option key={id} value={`saved:${id}`}>
                          {vehicle.year} {vehicle.make} {vehicle.model} {vehicle.variant}
                        </option>)}
                      </select>
                    </label>
                  )}
                  {!auctionCar && !listingId && !savedBookingId && (
                    <>
                      {catalogError && (
                        <p role="alert" className="text-sm text-red-700">
                          We could not load the vehicle list.{" "}
                          <button
                            type="button"
                            className="underline"
                            onClick={() => {
                              if (carCategoriesQuery.isError)
                                carCategoriesQuery.refetch();
                              if (yearCategoriesQuery.isError)
                                yearCategoriesQuery.refetch();
                            }}
                          >
                            Try again
                          </button>
                        </p>
                      )}
                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        <SearchableSelect
                          label="Make"
                          value={draft.vehicle.make}
                          options={makes.map(({ name }) => ({
                            value: name,
                            label: capitalize(name),
                          }))}
                          placeholder={
                            makes.length ? "Select make" : "No makes available"
                          }
                          isLoading={carCategoriesQuery.isLoading}
                          disabled={catalogLoading || catalogError}
                          required
                          onChange={(make) =>
                            update({
                              vehicle: { ...draft.vehicle, make, model: "", variant: "" },
                            })
                          }
                        />
                        <SearchableSelect
                          label="Model"
                          value={draft.vehicle.model}
                          options={models.map(({ name }) => ({
                            value: name,
                            label: capitalize(name),
                          }))}
                          placeholder={
                            !selectedMake
                              ? "Select make first"
                              : models.length
                                ? "Select model"
                                : "No models for this make"
                          }
                          isLoading={carCategoriesQuery.isLoading}
                          disabled={
                            catalogLoading || catalogError || !selectedMake
                          }
                          required
                          onChange={(model) =>
                            update({ vehicle: { ...draft.vehicle, model, variant: "" } })
                          }
                        />
                        <SearchableSelect
                          label="Year"
                          value={draft.vehicle.year}
                          options={years.map(({ name }) => ({
                            value: name,
                            label: name,
                          }))}
                          placeholder={
                            years.length ? "Select year" : "No years available"
                          }
                          isLoading={yearCategoriesQuery.isLoading}
                          disabled={catalogLoading || catalogError}
                          required
                          onChange={(year) =>
                            update({ vehicle: { ...draft.vehicle, year } })
                          }
                        />
                        <label className="grid gap-1.5 text-sm font-medium">Variant (optional)
                          <input className={input} maxLength={100} placeholder="For example, GLi" value={draft.vehicle.variant || ""}
                            onChange={(event) => update({ vehicle: { ...draft.vehicle, variant: event.target.value } })} />
                        </label>
                      </div>
                    </>
                  )}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="grid gap-1.5 text-sm font-medium">Number plate (optional)
                      <input className={input} maxLength={40} placeholder="For example, LEB-1234" value={draft.vehicle.registration || ""} onChange={(event) => update({ vehicle: { ...draft.vehicle, registration: event.target.value } })} />
                    </label>
                    {!auctionCar && !listingId && !savedBookingId && <label className="grid gap-1.5 text-sm font-medium">{vehicleCategory === "Farm" ? "Working hours (optional)" : "Kilometres driven (optional)"}
                      <input className={input} inputMode="numeric" maxLength={7} placeholder="For example, 45000" value={draft.vehicle.mileage || ""} onChange={(event) => update({ vehicle: { ...draft.vehicle, mileage: event.target.value.replace(/\D/g, "") } })} />
                    </label>}
                  </div>
                </div>
            )}
            {bookingStep === 1 && <div className="space-y-5">
              <button type="button" className={secondary + " w-full"} disabled={locating} onClick={locateMe}><FiNavigation aria-hidden /> {locating ? "Please wait…" : "Use my current location"}</button>
              <p className="flex items-center gap-3 text-sm text-slate-600 before:h-px before:flex-1 before:bg-slate-200 after:h-px after:flex-1 after:bg-slate-200">or</p>
              <label className="grid gap-1.5 text-sm font-medium">City
                <span className="relative"><FiSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden />
                  <input className={input + " !pl-10 !text-base"} list="inspection-cities" autoComplete="address-level2" maxLength={100} placeholder="Type your city" value={draft.city}
                    onChange={(event) => update({ city: event.target.value, searchPoint: null, mapOrigin: null })} /></span>
                <datalist id="inspection-cities">{cityNames.map((name) => <option key={name} value={name} />)}</datalist>
              </label>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Popular cities">{["Lahore", "Karachi", "Islamabad", "Rawalpindi", "Faisalabad", "Okara"].map((name) =>
                <button key={name} type="button" aria-pressed={draft.city === name} onClick={() => update({ city: name, searchPoint: pakistanCityPoints[name], mapOrigin: null })}
                  className={`min-h-11 rounded-full border px-4 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 ${draft.city === name ? "border-primary-500 bg-primary-50" : "border-slate-300 hover:bg-slate-50"}`}>{name}</button>)}</div>
              {locationError && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{locationError}</p>}
            </div>}
            {choosing && <div className="space-y-4">
              <div className="sticky top-12 z-10 -mx-4 bg-white px-4 pb-3 pt-2 sm:-mx-6 sm:px-6">
              <InspectionProvidersMap className="relative h-[36vh] min-h-56 max-h-[26rem]" providers={listed.map(({ item }) => item)} origin={draft.searchPoint} selectedId={draft.providerId}
                isBusy={(item) => !listed.find((row) => row.item.id === item.id)?.next}
                onSelect={(id) => { const row = listed.find(({ item }) => item.id === id); if (row) selectProvider(row.item, true); }}>
                <button type="button" onClick={locateMe} disabled={locating} aria-label="Use my current location" className={secondary + " absolute bottom-6 right-3 z-[500] shadow-md"}><FiNavigation aria-hidden /></button>
              </InspectionProvidersMap></div>
              {locationError && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{locationError}</p>}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-lg font-semibold">{isFetching && !providers.length ? "Finding inspectors…" : nearby.length ? `${nearby.length} ${nearby.length === 1 ? "inspector" : "inspectors"} near ${draft.city.trim() || "you"}` : "Inspectors"}</h3>
                <button type="button" className={secondary} aria-expanded={showFilters} onClick={() => setShowFilters((visible) => !visible)}>{showFilters ? "Hide filters" : "Filter and sort"}</button>
              </div>
          {showFilters && <div className="grid items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 text-sm font-medium sm:grid-cols-3">
            <label className="grid min-w-0 gap-1">Where
              <select className={input} value={visitType} onChange={(event) => setVisitType(event.target.value)}>
                <option value="">Any place</option>
                <option value="onsite">I take the vehicle to them</option>
                <option value="mobile">They come to me</option>
              </select>
            </label>
            <label className="grid min-w-0 gap-1">Show first
              <select className={input} value={sort} onChange={(event) => setSort(event.target.value)}>
                <option value="">Nearest</option>
                <option value="price">Lowest price</option>
                <option value="appointment">Earliest free time</option>
              </select>
            </label>
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" checked={availableOnly} onChange={(event) => setAvailableOnly(event.target.checked)} /> Only with free times
            </label>
          </div>}
              {isFetching && !providers.length && <InspectionLoading>Finding inspectors…</InspectionLoading>}
          {isError && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-white p-5"
            >
              <p>We could not load the inspectors.</p>
              <p className="mt-2 text-sm text-slate-600">Please try again, or contact SELLO for help.</p>
              <Link className={secondary + " my-3 mr-2"} to="/contact">Contact SELLO</Link>
              <button
                type="button"
                className={secondary}
                onClick={retryProviders}
              >
                Try again
              </button>
            </div>
          )}
              {!isFetching && !isError && !nearby.length && <div className="rounded-xl border border-dashed border-slate-300 p-4 text-sm">
                <p className="font-semibold">{visibleProviders.length ? draft.searchPoint ? `No inspectors within ${nearbyKm} km of ${draft.city.trim() || "you"} yet. These are the nearest ones.` : `No inspectors in ${draft.city.trim()} yet. Use your location on the map to see the nearest ones first.` : "No inspectors match your vehicle and filters yet."}</p>
                {!visibleProviders.length && <div className="mt-3 flex flex-wrap gap-2">{(visitType || availableOnly) && <button type="button" className={secondary} onClick={() => { setVisitType(""); setAvailableOnly(false); }}>Clear filters</button>}
                  <Link className={secondary} to="/contact">Contact SELLO</Link></div>}
              </div>}
              {comparedRows.length > 0 && <CompareProviders rows={comparedRows} choose={bookProvider} remove={(id) => setCompared((old) => old.filter((value) => value !== id))} />}
              <ul className="grid gap-3 md:grid-cols-2">{listed.map(({ item, offers, price, next: nextTime }) => {
                const status = availability(nextTime);
                const selected = item.id === draft.providerId;
                const offer = offers.find((row) => row.options.some((choiceRow) => choiceRow.totalPaisas === price));
                const deal = offer?.options.find((row) => row.totalPaisas === price);
                return <li key={item.id} ref={(element) => { if (element) cards.current.set(item.id, element); else cards.current.delete(item.id); }}
                  className={`scroll-mb-24 scroll-mt-[calc(max(36vh,14rem)+5rem)] rounded-2xl border-2 bg-white transition-shadow ${selected ? "border-primary-500 shadow-md" : "border-slate-200 hover:border-slate-300"}`}>
                  <button type="button" aria-pressed={selected} onClick={() => selectProvider(item)} className="w-full space-y-3 rounded-2xl p-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500">
                    <span className="flex items-start gap-3"><Logo item={item} />
                      <span className="min-w-0 flex-1"><strong className="block break-words text-base leading-snug">{item.name}</strong>
                        <span className="block text-sm text-slate-600">{providerLabel(item)}</span>
                        {item.verifiedBusiness && <span className="mt-0.5 flex items-center gap-1 text-xs font-medium text-emerald-800"><FiCheckCircle aria-hidden /> Checked by SELLO</span>}</span>
                      <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${status.style}`}>{status.label}</span></span>
                    <span className="grid gap-1.5 text-sm text-slate-700">
                      <span className="flex items-start gap-2"><FiMapPin className="mt-0.5 shrink-0" aria-hidden /><span>{item.distanceKm != null && <strong>{item.distanceKm} km away · </strong>}{item.address}, {item.city}</span></span>
                      <span className="flex items-start gap-2"><FiClock className="mt-0.5 shrink-0" aria-hidden /><span>{nextTime ? <>Next free time: <strong>{inspectionTime(nextTime)}</strong></> : "No free times in the next 14 days"}</span></span>
                      <span className="flex items-start gap-2"><FiTool className="mt-0.5 shrink-0" aria-hidden /><span className="min-w-0 break-words">{offers.map(({ name }) => name).join(", ")}</span></span>
                    </span>
                    <span className="flex flex-wrap items-baseline gap-x-2 border-t border-slate-100 pt-3"><span className="text-sm text-slate-600">{offers.length > 1 ? "From" : "Price"}</span><strong className="text-xl">{money(price)}</strong>
                      {deal?.offerName && <><del className="text-sm text-slate-500">{money(deal.listPaisas)}</del><span className="text-sm font-semibold text-emerald-800">{deal.offerName}</span></>}</span>
                  </button>
                  {listed.length > 1 && <label className="flex min-h-11 items-center gap-2 border-t border-slate-100 px-4 text-sm"><input type="checkbox" checked={compared.includes(item.id)} disabled={!compared.includes(item.id) && comparedRows.length >= 3}
                    onChange={(event) => setCompared((old) => event.target.checked ? [...old, item.id] : old.filter((id) => id !== item.id))} /> Compare</label>}
                </li>;
              })}</ul>
              {nearby.length > 0 && visibleProviders.length > nearby.length && <button type="button" className={secondary + " w-full"} onClick={() => setShowFar((visible) => !visible)}>{showFar ? "Show only nearby inspectors" : `Show ${visibleProviders.length - nearby.length} more further away`}</button>}
            </div>}
            {bookingStep >= 3 && !provider && <p role="status" className="text-sm text-slate-600">{isFetching ? "Loading your inspector…" : "This inspector is not available now. Go back and choose another one."}</p>}
            {bookingStep === 3 && provider && <div className="space-y-5">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex items-center gap-3 rounded-xl border border-slate-200 p-4"><Logo item={provider} />
                  <div className="min-w-0"><p className="break-words font-semibold">{provider.name}</p>
                    <p className="break-words text-sm text-slate-600">{provider.distanceKm != null && `${provider.distanceKm} km away · `}{[provider.address, provider.city].filter(Boolean).join(", ")}</p>
                    <button type="button" className="min-h-11 text-sm font-semibold underline underline-offset-4" onClick={() => goToStep(2)}>Change inspector</button></div></div>
                <div className="rounded-xl border border-slate-200 p-4"><p className="text-sm text-slate-600">Your vehicle</p><p className="break-words font-semibold">{vehicleName}</p>
                  {draft.vehicle.registration && <p className="text-sm text-slate-600">{draft.vehicle.registration}</p>}
                  <button type="button" className="min-h-11 text-sm font-semibold underline underline-offset-4" onClick={() => goToStep(0)}>Change vehicle</button></div>
              </div>
<ProviderDetails item={provider} className="rounded-xl border border-slate-200 p-4 empty:hidden" />
{provider.services.length > 1 && <section className="rounded-xl border border-slate-200 p-4 sm:p-5">
                <fieldset className="grid gap-3">
                  <legend className="mb-3 text-lg font-semibold">Which inspection do you want?</legend>
                  {provider.services.map((offer) => (
                    <label
                      key={offer.id}
                      className={choice(draft.serviceId === offer.id)}
                    >
                      <input
                        type="radio"
                        name="service"
                        required
                        checked={draft.serviceId === offer.id}
                        onChange={() =>
                          update({ serviceId: offer.id, start: "", mode: offer.options.some(({ mode }) => mode === draft.mode) ? draft.mode : offer.options[0]?.mode || "" })
                        }
                      />
                      <span className="min-w-0 flex-1 break-words">
                        <strong className="block">{offer.name} · {money(Math.min(...offer.options.map((item) => item.totalPaisas)))}</strong>
                        <span className="block text-sm text-slate-600">Takes about {offer.durationMinutes} minutes{offer.options[0].offerName ? ` · ${offer.options[0].offerName}` : ""}</span>
                        {offer.description && (
                          <span className="block text-sm text-slate-600">
                            {offer.description}
                          </span>
                        )}
                      </span>
                    </label>
                  ))}
                </fieldset>
</section>}
<section  className="space-y-4 rounded-xl border border-slate-200 p-4 sm:p-5">
              {service ? (
                <div className="grid gap-4 ">
                  <div className="min-w-0 space-y-3">
                  {loadingSlots && <div role="status" className="space-y-2">
                    <p className="text-sm text-slate-600">Loading free times…</p>
                    <div aria-hidden className="grid grid-cols-3 gap-2 motion-safe:animate-pulse">{Array.from({ length: 6 }, (_, index) => <span key={index} className="h-10 rounded-lg bg-slate-100" />)}</div>
                  </div>}
                  {slotsError && (
                    <button
                      type="button"
                      onClick={retrySlots}
                      className={secondary}
                    >
                      Could not load times. Try again
                    </button>
                  )}
                  {!loadingSlots && !slotsError && !slots.length && (
                    <p className="rounded-lg bg-primary-50 p-3">
                      This inspector has no free times in the next 14 days. Choose another inspector.
                    </p>
                  )}
                  {!loadingSlots && !slotsError && slots.length > 0 && (
                    <>
                      <div className="space-y-2"><h3 className="font-semibold">Day</h3>
                        <div className="flex gap-2 overflow-x-auto p-1 pb-2">{days.map(([date, daySlots]) => {
                          const [weekday, day, month] = ["weekday", "day", "month"].map((part) => new Date(daySlots[0].startsAt).toLocaleDateString("en-GB", { ...zone, [part]: part === "day" ? "numeric" : "short" }));
                          return <button key={date} type="button" aria-label={date} aria-pressed={selectedDay === date} onClick={() => selectDate(date)}
                            className={`grid min-w-16 shrink-0 place-items-center rounded-lg border px-3 py-2 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 ${selectedDay === date ? "border-primary-500 bg-primary-50 font-semibold" : "border-slate-200 hover:bg-slate-50"}`}>
                            <span>{weekday}</span><span className="text-lg font-bold">{day}</span><span>{month}</span></button>;
                        })}</div></div>
                      <fieldset className="min-w-0 space-y-3">
                        <legend className="font-semibold">Free times (Pakistan time)</legend>
                        {dayParts.map(([part, from, to]) => {
                          const times = shownSlots.filter(({ startsAt }) => karachiHour(startsAt) >= from && karachiHour(startsAt) < to);
                          return times.length > 0 && <div key={part}><p className="mb-1.5 text-sm text-slate-600">{part}</p>
                            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">{times.map(({ startsAt }) => <label key={startsAt}
                              className={`relative grid min-h-11 cursor-pointer place-items-center rounded-lg border p-2 text-sm font-medium focus-within:ring-2 focus-within:ring-primary-500 ${draft.start === startsAt ? "border-primary-500 bg-primary-500" : "border-slate-200 hover:bg-slate-50"}`}>
                              <input type="radio" name="time" className="absolute inset-0 cursor-pointer opacity-0" checked={draft.start === startsAt} onChange={() => update({ start: startsAt })} />
                              {timeLabel(startsAt)}</label>)}</div></div>;
                        })}
                      </fieldset>
                    </>
                  )}
                  </div>

                </div>
              ) : <p className="text-sm text-slate-600">Choose an inspection first to see free times.</p>}
</section>
<section id="inspection-location-options" className="space-y-4 rounded-xl border border-slate-200 p-4 sm:p-5">
              {(
                <fieldset className="grid gap-3">
                  <legend className="mb-3 text-lg font-semibold">Where should we inspect it?</legend>
                  {service?.options.map((item) => (
                    <label
                      key={item.mode}
                      className={choice(draft.mode === item.mode)}
                    >
                      <input
                        type="radio"
                        name="mode"
                        required
                        checked={draft.mode === item.mode}
                        onChange={() => update({ mode: item.mode })}
                      />
                      <span>
                        <strong className="block">{item.mode === "onsite" ? "I will take the vehicle to the inspector" : "The inspector should come to me"}{servicePrices.length > 1 && ` · ${money(item.totalPaisas)}`}</strong>
                        <span className="text-sm text-slate-600">{item.mode === "onsite" ? [provider.address, provider.city].filter(Boolean).join(", ")
                          : `Available within ${provider.mobileRadiusKm} km of ${provider.name}`}</span>
                      </span>
                    </label>
                  ))}
                  {draft.mode === "mobile" && (
                    <div className="space-y-3">
                      <InspectionLocationMap provider={provider} origin={origin} onOrigin={(mapOrigin) => update({ mapOrigin })} />
                      {origin && !mobileAvailable && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">This place is too far for this inspector. Move the pin, take the vehicle to them, or choose another inspector.</p>}
                      <label className="grid gap-1.5 text-sm font-medium">Full address
                        <input className={input} required maxLength={250} autoComplete="street-address" placeholder="House, street, area and city" value={draft.visitAddress} onChange={(event) => update({ visitAddress: event.target.value })} />
                      </label>
                    </div>
                  )}
                  {draft.mode === "onsite" && Number.isFinite(provider.latitude) && Number.isFinite(provider.longitude) && <a className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold underline underline-offset-4" target="_blank" rel="noreferrer"
                    href={`https://www.google.com/maps/search/?api=1&query=${provider.latitude},${provider.longitude}`}><FiMapPin aria-hidden /> See the place on Google Maps</a>}
                </fieldset>
              )}
              {<label className="grid gap-1.5 text-sm font-medium">
                <span id="inspection-booking-notes-label">Anything the inspector should know? (optional)</span>
                <textarea aria-labelledby="inspection-booking-notes-label" className={input} rows={3} maxLength={500} placeholder="For example, please check the gearbox"
                  value={draft.notes || ""} onChange={(event) => update({ notes: event.target.value })} />
              </label>}
</section>
            </div>}
            {bookingStep === 4 && provider && <div>
<section  className="space-y-4 rounded-xl border border-slate-200 p-4 sm:p-5"><h3 className="text-lg font-semibold">Your contact details</h3>
              {(
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="grid gap-1.5 text-sm font-medium">Your name
                      <input className={input} autoComplete="name" maxLength={120} value={draft.contactName ?? profile?.name ?? ""} onChange={(event) => update({ contactName: event.target.value })} />
                    </label>
                    <label className="grid gap-1.5 text-sm font-medium">Phone number
                      <input className={input} type="tel" autoComplete="tel" maxLength={40} value={draft.contactPhone ?? profile?.phone ?? ""} onChange={(event) => update({ contactPhone: event.target.value })} />
                    </label>
                  </div>
                  <h3 className="text-lg font-semibold">Your booking</h3>
                  <dl className="grid gap-4 rounded-xl border bg-slate-50 p-4 sm:grid-cols-2">
                    {[
                      ["Inspector", provider.name],
                      ["Vehicle", vehicleName],
                      ["Inspection", service?.name],
                      [
                        "Time",
                        draft.start && inspectionTime(draft.start),
                      ],
                      [
                        "Place",
                        draft.mode === "mobile"
                          ? draft.visitAddress
                          : `${provider.address}, ${provider.city}`,
                      ],
                    ].map(([label, value]) => (
                      <div key={label}>
                        <dt className="text-sm text-slate-600">{label}</dt>
                        <dd className="break-words font-semibold">{value}</dd>
                      </div>
                    ))}
                  </dl>
                  {option && (
                    <div className="space-y-3 rounded-xl border border-primary-200 bg-primary-50 p-4 text-slate-950">
                      {option.offerName && <p className="flex justify-between gap-3 text-sm"><span>{option.offerName}: you save {money(option.listPaisas - option.totalPaisas)}</span><del>{money(option.listPaisas)}</del></p>}
                      <p className="flex flex-wrap items-center justify-between gap-3"><span className="font-semibold">{option.totalPaisas ? "You pay" : "Nothing to pay"}</span><strong className="text-2xl">{money(option.totalPaisas)}</strong></p>
                      {option.totalPaisas > 0 && <p className="text-sm">No other charges. Next, choose card, JazzCash, Easypaisa or bank transfer.</p>}
                    </div>
                  )}
                  <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600">
                    {provider.cancellationHours != null && <li>{provider.cancellationHours ? `You can cancel up to ${provider.cancellationHours} hours before the inspection.` : "You can cancel any time before the inspection."}</li>}
                    {option?.totalPaisas > 0 && <li>If the inspector cancels or the inspection does not happen, you can get a full refund.</li>}
                  </ul>
                </div>
              )}
</section>
            </div>}
            {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
            <div className={`-mx-4 -mb-4 flex items-center justify-between gap-3 rounded-b-2xl border-t border-slate-200 bg-white p-4 sm:-mx-6 sm:-mb-6 sm:px-6 ${choosing && provider ? "sticky bottom-0 z-20 pr-20 shadow-[0_-6px_16px_rgba(5,11,32,.08)] sm:pr-40 xl:pr-6" : ""}`}>
              {bookingStep > 0 && <button type="button" className={secondary} disabled={reserving || paying} onClick={() => goToStep(bookingStep - 1)}><FiArrowLeft aria-hidden /> Back</button>}
              {choosing && provider && <span className="min-w-0 flex-1 truncate text-right text-sm font-semibold">{provider.name}</span>}
              {bookingStep < bookingSteps.length - 1 ? (
                <button key="next-step" type="button" className={button + (bookingStep === 0 ? " w-full" : "")} disabled={locating || (choosing && Boolean(provider) && !provider.services.some((offer) => offer.nextAppointment))} onClick={next}>
                  {choosing ? "Next" : "Continue"} <FiArrowRight aria-hidden />
                </button>
              ) : (
                <button key="confirm-booking" type="submit" className={button} disabled={reserving || paying || loadingSlots || !provider}>
                  {reserving || paying ? "Please wait…" : loadingSlots ? "Checking the time…" : !authenticated ? "Sign in to book" : option?.totalPaisas ? "Continue to payment" : "Confirm free booking"}
                  <FiArrowRight aria-hidden />
                </button>
              )}
            </div>
            {bookingStep === 4 && !authenticated && <Link to="/sign-up" state={{ inspectionBooking: true }} className="block pt-4 text-sm underline" onClick={persistBooking}>New to SELLO? Create an account</Link>}
          </form>
        </section>
        {bookingStep === 0 && currentVisits.length > 0 && <a href="#my-inspections" className="flex min-h-11 flex-wrap items-center justify-between gap-2 rounded-2xl border border-primary-200 bg-primary-50 px-4 py-3 text-sm font-semibold">
          <span>You have {currentVisits.length} {currentVisits.length === 1 ? "inspection" : "inspections"} to follow</span>
          <span className="inline-flex items-center gap-1 underline underline-offset-4">See my inspections <FiArrowRight aria-hidden /></span>
        </a>}
        {bookingStep === 0 && <ol aria-label="How it works" className="grid gap-3 sm:grid-cols-3">
          {howItWorks.map(([title, text], index) => <li key={title} className="flex gap-3 rounded-2xl border border-slate-200 bg-white p-4">
            <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-primary-500 font-bold text-[#0B1736]">{index + 1}</span>
            <div className="min-w-0"><h2 className="font-semibold">{title}</h2><p className="mt-0.5 text-sm text-slate-600">{text}</p></div>
          </li>)}
        </ol>}
        {authenticated && bookingStep === 0 && (
          <section id="my-inspections" className="scroll-mt-28 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-semibold">My inspections</h2>
              <button type="button" onClick={refetch} disabled={visitsFetching} className={secondary}>
                Refresh
              </button>
            </div>
            {visitsFetching && <p role="status">Checking your inspections…</p>}
            {visitsError && <p role="alert">We could not load your inspections. Press Refresh to try again.</p>}
            {!visitsFetching && !visitsError && visits.length === 0 && <p>You have not booked an inspection yet.</p>}
            {currentVisits.map(renderVisit)}
            {oldVisits.length > 0 && <details className="space-y-4"><summary className="min-h-11 cursor-pointer py-2 font-semibold underline underline-offset-4">Cancelled and unpaid bookings ({oldVisits.length})</summary>
              <div className="mt-2 space-y-4">{oldVisits.map(renderVisit)}</div></details>}
          </section>
        )}
        {bookingStep === 0 && <section aria-labelledby="inspection-information" className="pb-4 pt-6 sm:pt-10">
          <h2 id="inspection-information" className="mb-6 text-2xl font-bold tracking-tight text-slate-900 sm:mb-8 sm:text-3xl">Frequently Asked Questions</h2>
          <FaqAccordion items={inspectionFaqs} openIndex={openFaq} onToggle={(index) => setOpenFaq((current) => current === index ? null : index)} />
        </section>}
      </div>
    </main>
  );
};

export default InspectionMarketplace;
