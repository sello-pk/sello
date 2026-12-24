import toast from "react-hot-toast";
import { inspectionInput as input, inspectionPrimary as button, inspectionSecondary as secondary, inspectionStatus } from "../../components/features/CarInspection/inspectionStyles";
import InspectionLoading from "../../components/features/CarInspection/InspectionLoading";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  FiArrowRight,
  FiArrowLeft,
  FiCheck,
  FiCheckCircle,
  FiClock,
  FiMapPin,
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
import { inspectionDistanceKm } from "../../utils/inspectionDistance";
import InspectionLocationMap from "../../components/features/CarInspection/InspectionLocationMap";
import SEO from "../../components/common/SEO";

// Images Import
import vehicleInspectionHeroBanner from "../../assets/images/vehicleInspection/vehicleInspectionHeroBanner.webp";
import PageHero from "../../components/common/PageHero";

const draftKey = "inspection-booking-draft";
const filtersKey = "inspection-booking-filters";
const bookingSteps = [
  { title: "Service & vehicle", description: "Choose your inspection and vehicle" },
  { title: "Schedule", description: "Choose an available date and time" },
  { title: "Location", description: "Confirm where we’ll inspect your vehicle" },
  { title: "Review & payment", description: "Check your details before booking" },
];
const fresh = {
  providerId: "",
  serviceId: "",
  mode: "",
  start: "",
  listingId: "",
  vehicle: { make: "", model: "", variant: "", year: "" },
  visitAddress: "",
};
const readDraft = () => {
  try {
    return JSON.parse(sessionStorage.getItem(draftKey)) || fresh;
  } catch {
    return fresh;
  }
};
const readFilters = () => {
  try {
    return JSON.parse(sessionStorage.getItem(filtersKey)) || {};
  } catch {
    return {};
  }
};
const money = (amount) =>
  amount ? `PKR ${(amount / 100).toLocaleString("en-PK")}` : "Free";
const inspectionTime = (date) =>
  new Date(date).toLocaleString("en-PK", {
    timeZone: "Asia/Karachi",
    dateStyle: "medium",
    timeStyle: "short",
  });
const choice = (selected) =>
  `flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border p-3 ${selected ? "border-primary-500 bg-primary-50" : "border-slate-200 hover:bg-slate-50"}`;
const locationName = (mode) =>
  mode === "onsite" ? "Provider location" : "Home visit";
const zone = { timeZone: "Asia/Karachi" };
const dateLabel = (value) =>
  new Date(value).toLocaleDateString("en-PK", { ...zone, dateStyle: "full" });
const timeLabel = (value) =>
  new Date(value).toLocaleTimeString("en-PK", { ...zone, timeStyle: "short" });
const visitStatus = {
  held: "Awaiting payment",
  confirmed: "Confirmed",
  in_progress: "Inspection in progress",
  completed: "Report ready",
  cancelled: "Cancelled",
  expired: "Payment hold expired",
  needs_reschedule: "New appointment needed",
};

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

const RescheduleInspection = ({ visit, onError }) => {
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState("");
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
    return (
      <div className="space-y-2">
        {visit.status === "confirmed" && proposed && <div className="rounded-lg border p-3">
          <p>Provider proposed {inspectionTime(proposed)} PKT</p>
          <p className="text-sm text-slate-600">{visit.rescheduleProposal.reason}</p>
          <button type="button" disabled={isLoading} className={secondary} onClick={() => save(proposed)}>Accept proposed appointment</button>
        </div>}
        <button
        type="button"
        className={secondary + " ml-2"}
        onClick={() => setOpen(true)}
      >
        Choose another appointment
        </button>
      </div>
    );
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={async (event) => {
        event.preventDefault();
        await save(start);
      }}
    >
      <label>
        New appointment (PKT)
        <select
          required
          className={input}
          value={start}
          onChange={(event) => setStart(event.target.value)}
        >
          <option value="">Select an appointment</option>
          {slots?.map((slot) => (
            <option key={slot.startsAt} value={slot.startsAt}>
              {inspectionTime(slot.startsAt)}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className={button} disabled={!start || isLoading}>
        Confirm new appointment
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
  const [draft, setDraft] = useState(readDraft);
  const [bookingStep, setBookingStep] = useState(() => {
    const saved = Number(readDraft().step);
    return Number.isInteger(saved) && saved >= 0 && saved < bookingSteps.length ? saved : 0;
  });
  const [visitType, setVisitType] = useState("");
  const [sort, setSort] = useState("");
  const [availableOnly, setAvailableOnly] = useState(false);
  const [showProviderMap, setShowProviderMap] = useState(false);
  const [locationError, setLocationError] = useState("");
  const [city, setCity] = useState(() => readFilters().location || readFilters().city || "");
  const [filters, setFilters] = useState(readFilters);
  const [notice, setNotice] = useState("");
  const [confirmation, setConfirmation] = useState(null);
  const confirmationHeading = useRef(null);
  const [error, setError] = useState("");
  const autoLocationRequested = useRef(false);
  const manualLocationSelected = useRef(false);
  const key = useRef(null);
  const bookingPanel = useRef(null);
  const stepHeading = useRef(null);
  const submitting = useRef(false);
  const authenticated = Boolean(getAccessToken());
  const {
    currentData: providers = [],
    isFetching,
    isError,
    refetch: retryProviders,
  } = inspectionApi.useInspectionProvidersQuery(filters);
  const { currentData: bookingProviders = [] } =
    inspectionApi.useInspectionProvidersQuery(
      {},
      { skip: !draft.providerId || !Object.keys(filters).length },
    );
  const provider =
    providers.find((item) => item.id === draft.providerId) ||
    bookingProviders.find((item) => item.id === draft.providerId);
  const service = provider?.services.find(
    (item) => item.id === draft.serviceId,
  );
  const option = service?.options.find((item) => item.mode === draft.mode);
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
    getModelsByMake,
    carCategoriesQuery,
    yearCategoriesQuery,
  } = useCarCategories("Car");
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
  const returnedBooking = returnedOrder && visits.find((visit) => visit.order === returnedOrder);
  const booked = visits.find(visit => visit.id === searchParams.get("booking") &&
    ["confirmed", "in_progress", "completed"].includes(visit.status) && (!visit.totalPaisas || visit.paymentStatus === "paid"));
  const confirmedBooking = confirmation || booked || (returnedBooking?.paymentStatus === "paid" &&
    ["confirmed", "in_progress", "completed"].includes(returnedBooking.status) ? returnedBooking : null);
  const confirmedProvider = confirmedBooking && providers.find((item) => item.id === confirmedBooking.provider);
  const awaitingReturn = Boolean(returnedOrder && (!returnedBooking || returnedBooking.status === "held"));
  useEffect(() => {
    if (autoLocationRequested.current || (Number.isFinite(filters.latitude) && Number.isFinite(filters.longitude))) return;
    autoLocationRequested.current = true;
    if (!navigator.geolocation) {
      setLocationError("Location isn’t available. Search by city or address instead.");
      return;
    }
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (manualLocationSelected.current) return;
      setLocationError("");
      setFilters((current) => current.location ? current : {
        latitude: coords.latitude,
        longitude: coords.longitude,
      });
    }, () => {
      if (!manualLocationSelected.current) setLocationError("Location permission was not granted. Search by city or address instead.");
    }, { timeout: 10000, maximumAge: 300000 });
  }, [filters.latitude, filters.longitude]);
  useEffect(() => {
    if (!authenticated || !awaitingReturn) return;
    const interval = setInterval(refetch, 5000);
    const timeout = setTimeout(() => clearInterval(interval), 60000);
    return () => { clearInterval(interval); clearTimeout(timeout); };
  }, [authenticated, returnedOrder, awaitingReturn, refetch]);

  const visibleProviders = providers.flatMap((item) => {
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
  const savedVehicles = [...new Map(visits.filter(({ vehicle }) => vehicle?.make && vehicle.model && vehicle.year)
    .map((visit) => [JSON.stringify([visit.vehicle.make, visit.vehicle.model, visit.vehicle.variant, visit.vehicle.year, visit.vehicle.registration]), visit])).values()];
  const savedVehicle = visits.find((visit) => visit.id === draft.savedBookingId)?.vehicle;
  const vehicleName = draft.listingId
    ? cars?.cars?.find((car) => car._id === draft.listingId)?.title
    : [savedVehicle || draft.vehicle].flatMap(({ year, make, model, variant }) => [year, make, model, variant])
        .filter(Boolean)
        .join(" ");
  const selectedMake = makes.find((make) => make.name === draft.vehicle.make);
  const models = selectedMake ? getModelsByMake[selectedMake._id] || [] : [];
  const catalogLoading =
    carCategoriesQuery.isLoading || yearCategoriesQuery.isLoading;
  const catalogError =
    carCategoriesQuery.isError || yearCategoriesQuery.isError;
  const hasVehicle = draft.listingId || draft.savedBookingId
    ? Boolean(draft.listingId ? vehicleName : savedVehicle)
    : Boolean(
        selectedMake &&
        models.some((model) => model.name === draft.vehicle.model) &&
        years.some((year) => year.name === draft.vehicle.year),
      );
  const origin = draft.mapOrigin || (Number.isFinite(filters.latitude) && Number.isFinite(filters.longitude)
    ? [filters.latitude, filters.longitude] : null);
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
    if (index === 0 && !service) return "Choose an inspection service to continue.";
    if (index === 0 && !hasVehicle) return "Select a vehicle make, model and year, or choose a saved vehicle.";
    if (index === 1 && (loadingSlots || slotsError)) return "Wait for available appointments to load, or retry availability.";
    if (index === 1 && !slots.some((slot) => slot.startsAt === draft.start)) return "Select an available appointment to continue.";
    if (index === 2 && !option) return "Choose where the inspection will take place.";
    if (index === 2 && draft.mode === "mobile" && (!mobileAvailable || !draft.visitAddress.trim()))
      return "Pin a location within the provider’s service area and enter your visit address.";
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
  const changeProvider = () => {
    update({ providerId: "", serviceId: "", mode: "", start: "", selectedDate: "" });
    setBookingStep(0);
    setError("");
    requestAnimationFrame(() => document.getElementById("providers-heading")?.scrollIntoView({ block: "start" }));
  };

  const selectProvider = (item) => {
    setConfirmation(null);
    setNotice("");
    setBookingStep(0);
    if (item.id !== draft.providerId) {
      update({ providerId: item.id, serviceId: "", mode: "", start: "" });
    }
    setError("");
    requestAnimationFrame(() => stepHeading.current?.focus());
    requestAnimationFrame(() =>
      bookingPanel.current?.scrollIntoView({ block: "start" }),
    );
  };

  useEffect(() => {
    if (draft.providerId) {
      sessionStorage.setItem(draftKey, JSON.stringify({ ...draft, step: bookingStep }));
      sessionStorage.setItem(filtersKey, JSON.stringify(filters));
    } else {
      sessionStorage.removeItem(draftKey);
    }
  }, [draft, filters, bookingStep]);

  const persistBooking = () => {
    sessionStorage.setItem(draftKey, JSON.stringify({ ...draft, step: bookingStep }));
    sessionStorage.setItem(filtersKey, JSON.stringify(filters));
  };

  const update = (patch) => {
    key.current = null;
    setError("");
    setDraft((old) => ({ ...old, ...patch }));
  };
  const selectDate = (selectedDate) => {
    sessionStorage.setItem(draftKey, JSON.stringify({ ...draft, selectedDate, start: "", step: bookingStep }));
    update({ selectedDate, start: "" });
  };
  const mapProviders = [...new Map([...bookingProviders, ...providers, ...(provider ? [provider] : [])].map((item) => [item.id, item])).values()];
  const startPayment = async (id) => {
    const { url } = await checkout(id).unwrap();
    const checkoutUrl = new URL(url);
    if (
      ![
        "https://sandbox.api.getsafepay.com",
        "https://api.getsafepay.com",
      ].includes(checkoutUrl.origin)
    )
      throw Error("Invalid checkout URL.");
    window.location.assign(checkoutUrl.href);
  };
  const submit = async (event) => {
    event.preventDefault();
    if (submitting.current) return;
    if (bookingStep < bookingSteps.length - 1) return goToStep(bookingStep + 1);
    if (!ready) {
      for (let index = 0; index < 3; index += 1) {
        const issue = stepIssue(index);
        if (issue) { setBookingStep(index); setError(issue); focusBooking(); return; }
      }
    }
    if (!ready)
      return setError(
        "Review your vehicle, appointment and inspection location before booking.",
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
        visitCoordinates: origin && draft.mode === "mobile" ? { latitude: origin[0], longitude: origin[1] } : undefined,
        contact: { name: draft.contactName ?? profile?.name ?? "", phone: draft.contactPhone ?? profile?.phone ?? "" },
        key: key.current,
      }).unwrap();
      sessionStorage.removeItem(draftKey);
      sessionStorage.removeItem(filtersKey);
      if (booking.status === "confirmed") {
        setConfirmation({
          ...booking,
          providerName: provider.name,
          vehicleName,
          location: draft.mode === "mobile" ? draft.visitAddress : [provider.address, provider.city].filter(Boolean).join(", "),
        });
        requestAnimationFrame(() => confirmationHeading.current?.focus());
        setDraft(fresh);
        key.current = null;
        toast.success("Inspection booked successfully. Your booking is confirmed.");
        navigate(`/car-inspection?booking=${booking.id}#my-inspections`, { replace: true });
        requestAnimationFrame(() => document.getElementById("my-inspections")?.scrollIntoView({ behavior: "smooth" }));
      } else if (booking.status === "held") {
        setNotice("Your appointment is held while you pay.");
        await startPayment(booking.id);
      } else {
        key.current = null;
        setError(
          "That payment hold has expired. Choose an available appointment.",
        );
      }
    } catch (failure) {
      if (failure?.status === 409 && /appointment|slot/i.test(failure?.data?.message || "")) {
        update({ start: "" });
        setBookingStep(1);
        focusBooking();
        retrySlots();
      }
      setError(failure?.data?.message || "Could not complete the booking.");
    } finally {
      submitting.current = false;
    }
  };

  const numberPlateField = <label className="grid gap-1.5 text-sm font-medium">Number plate (optional)
                  <input className={input} maxLength={40} value={draft.vehicle.registration || ""} onChange={(event) => update({ vehicle: { ...draft.vehicle, registration: event.target.value } })} />
                </label>;

  return (
    <main className="bg-slate-50 text-slate-900">
      <SEO {...inspectionPageSeo} exactTitle robots="noindex, follow" keywords="" />
      <script type="application/ld+json">{JSON.stringify(inspectionStructuredData)}</script>
      {!provider && <PageHero
        backgroundImage={vehicleInspectionHeroBanner}
        title="Book a vehicle inspection"
        description="Compare approved inspection providers, choose a time, and access your report from your SELLO account."
      >
          <form
            className="mt-7 rounded-2xl border border-white/25 bg-white/10 p-4 shadow-lg backdrop-blur-md sm:p-5"
            onSubmit={(event) => {
              event.preventDefault();
              manualLocationSelected.current = true;
              setLocationError("");
              setFilters(city.trim() ? { location: city.trim() } : {});
            }}
          >
            <div className="flex w-full flex-wrap items-end gap-3 sm:flex-nowrap">
              <label className="grid min-w-0 flex-1 basis-full gap-1.5 text-sm font-medium sm:basis-48">
                City or provider address
                <input
                  placeholder="Search city or provider address"
                  value={city}
                  onChange={(event) => { manualLocationSelected.current = true; setCity(event.target.value); }}
                  className={input}
                  maxLength={100}
                />
              </label>
              <button type="submit" className={button}>
                <FiSearch aria-hidden /> Search
              </button>
              <button
                type="button"
                className={secondary + " text-slate-900"}
                onClick={() => {
                  setLocationError("");
                  manualLocationSelected.current = false;
                  if (!navigator.geolocation)
                    return setLocationError(
                      "Location isn’t available. Search by city.",
                    );
                  navigator.geolocation.getCurrentPosition(
                    ({ coords }) =>
                      setFilters({
                        latitude: coords.latitude,
                        longitude: coords.longitude,
                      }),
                    () =>
                      setLocationError(
                        "Could not access your location. Search by city.",
                      ),
                  );
                }}
              >
                <FiMapPin aria-hidden /> Use my location
              </button>
            </div>
            {locationError && (
              <p className="mt-3 rounded-lg bg-slate-950/70 px-3 py-2 text-sm text-rose-100" role="alert">
                {locationError}
              </p>
            )}
          </form>
      </PageHero>}
      <div className="mx-auto max-w-6xl space-y-8 px-4 pb-12 pt-7 sm:px-8 sm:pt-10">
        <section hidden={Boolean(provider)} aria-labelledby="providers-heading" className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2
                id="providers-heading"
                className="text-2xl font-bold tracking-tight"
              >
                Inspection providers
              </h2>
              {!isFetching && !isError && (
                <p className="text-sm text-slate-600">
                  {visibleProviders.length}{" "}
                  {visibleProviders.length === 1 ? "provider" : "providers"}
                  {filters.city ? ` in ${filters.city}` : ""}
                </p>
              )}
            </div>
            <div className="grid w-full grid-cols-2 gap-x-3 gap-y-2 text-sm sm:flex sm:w-auto sm:flex-wrap sm:items-end">
              <label className="grid min-w-0 gap-1">
                Visit type
                <select
                  className="min-h-11 min-w-0 rounded-lg border bg-white px-2"
                  value={visitType}
                  onChange={(event) => setVisitType(event.target.value)}
                >
                  <option value="">All visit types</option>
                  <option value="onsite">Provider location</option>
                  <option value="mobile">Home visit</option>
                </select>
              </label>
              <label className="grid min-w-0 gap-1">
                Sort
                <select
                  className="min-h-11 min-w-0 rounded-lg border bg-white px-2"
                  value={sort}
                  onChange={(event) => setSort(event.target.value)}
                >
                  <option value="">Recommended</option>
                  <option value="price">Lowest price</option>
                  <option value="appointment">Earliest appointment</option>
                </select>
              </label>
              <label className="col-span-2 flex min-h-11 items-center gap-2">
                <input
                  type="checkbox"
                  checked={availableOnly}
                  onChange={(event) => setAvailableOnly(event.target.checked)}
                />{" "}
                Available slots only
              </label>
            </div>
          </div>
          {isFetching && (
            <InspectionLoading>Finding inspection providers…</InspectionLoading>
          )}
          {isError && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-white p-5"
            >
              <p>Could not load inspection providers.</p>
              <p className="mt-2 text-sm text-slate-600">Please try again, or contact SELLO for inspection availability.</p>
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
          {!isFetching && !isError && !visibleProviders.length && (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6">
              <h3 className="font-semibold">{(providers.length || filters.location || filters.city || visitType || availableOnly) ? "No providers match this search" : "Inspection appointments are being updated"}</h3>
              <p className="mt-1 text-sm text-slate-600">
                {(providers.length || filters.location || filters.city || visitType || availableOnly) ? "Try a different city or clear your filters to see more options."
                  : "No approved providers are currently listed here. Contact SELLO to ask about office inspections and upcoming availability."}
              </p>
              <Link className={button + " mt-3 mr-2"} to="/contact">Contact SELLO</Link>
              <button
                type="button"
                className={secondary + " mt-3"}
                onClick={() => {
                  setCity("");
                  setFilters({});
                  setVisitType("");
                  setAvailableOnly(false);
                }}
              >
                Clear filters
              </button>
            </div>
          )}
          {!isError && visibleProviders.length > 0 && <button type="button" className={secondary}
            aria-expanded={showProviderMap} onClick={() => setShowProviderMap((visible) => !visible)}>
            <FiMapPin aria-hidden /> {showProviderMap ? "Hide provider map" : "View providers on map"}
          </button>}
          {!provider && showProviderMap && !isError && <InspectionLocationMap
            providers={visibleProviders.map(({ item }) => item)}
            origin={origin}
            onOrigin={([latitude, longitude]) => { manualLocationSelected.current = true; setFilters((current) => ({ ...current, latitude, longitude })); }}
            chooseProvider={selectProvider}
          />}
          <div
            className={`grid gap-4 sm:grid-cols-2 ${visibleProviders.length > 2 ? "lg:grid-cols-3" : ""}`}
          >
            {!isFetching &&
              !isError &&
              visibleProviders.map(({ item, offers, price, next }) => (
                <article
                  key={item.id}
                  className="flex min-w-0 flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-shadow hover:border-primary-300 hover:shadow-md"
                >
                  <div className="flex items-start gap-3">
                    {item.avatar ? (
                      <img
                        src={item.avatar}
                        alt=""
                        className="size-12 rounded-xl border object-cover"
                      />
                    ) : (
                      <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-primary-50 text-[#050B20]">
                        <FiTool size={22} aria-hidden />
                      </span>
                    )}
                    <div className="min-w-0">
                      <h3 className="break-words text-lg font-semibold">
                        {item.name}
                      </h3>
                      <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-emerald-800">
                        <FiCheckCircle aria-hidden />{" "}
                        {item.kind === "okara_office"
                          ? "SELLO office"
                          : item.kind === "garage" ? "Garage / Workshop" : "Showroom / Dealer"}
                      </p>
                      {item.verifiedBusiness && (
                        <p className="text-xs font-medium text-blue-700">
                          Verified Business
                        </p>
                      )}
                    </div>
                  </div>
                  <p className="mt-4 flex items-start gap-2 text-sm text-slate-600">
                    <FiMapPin className="mt-0.5 shrink-0" aria-hidden />{" "}
                    <span>
                      {item.address}, {item.city}
                      {item.distanceKm != null &&
                        ` · ${item.distanceKm} km straight-line distance`}
                    </span>
                  </p>
                  <ul className="mt-3 grow divide-y rounded-lg bg-slate-50 px-3 text-sm">
                    {offers.map((offer) => (
                      <li
                        className="flex flex-wrap items-baseline justify-between gap-x-2 py-2"
                        key={offer.id}
                      >
                        <div className="min-w-0">
                          <p className="font-medium">{offer.name}</p>
                          <p className="text-slate-600">{offer.description || `${offer.durationMinutes}-minute vehicle inspection`}</p>
                        </div>
                        <span className="text-slate-600">{money(Math.min(...offer.options.map((option) => option.totalPaisas)))}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-4 border-t pt-4">
                    <p className="text-xs font-medium text-slate-600">
                      Starting price
                    </p>
                    <p className="text-xl font-bold">{money(price)}</p>
                    {offers.some((offer) => offer.options.some(({ mode }) => mode === "mobile")) &&
                      <p className="text-sm text-slate-600">Home inspections available within the service area</p>}
                    <p className="mt-2 flex items-start gap-2 text-sm text-slate-600">
                      <FiClock className="mt-0.5 shrink-0" aria-hidden />{" "}
                      {next
                        ? `Next available ${inspectionTime(next)} PKT`
                        : "No slots in the next 14 days"}
                    </p>
                    <button
                      type="button"
                      className={button + " mt-4 w-full"}
                      onClick={() => selectProvider(item)}
                    >
                      Book inspection <FiArrowRight aria-hidden />
                    </button>
                  </div>
                </article>
              ))}
          </div>
        </section>
        {provider && (
          <section
            ref={bookingPanel}
            aria-label="Inspection booking"
            className="scroll-mt-28 rounded-2xl border border-slate-200 bg-white shadow-sm"
          >
            <header className="space-y-4 rounded-t-2xl border-b border-slate-200 p-4 sm:px-6 sm:py-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-500">Step {bookingStep + 1} of {bookingSteps.length}</p>
                  <h2 ref={stepHeading} tabIndex={-1} className="text-2xl font-bold tracking-tight text-[#050B20] outline-none">{bookingSteps[bookingStep].title}</h2>
                  <p className="mt-1 text-sm text-slate-600">{bookingSteps[bookingStep].description}</p>
                </div>
                <button type="button" className={secondary} disabled={reserving || paying} onClick={changeProvider}><FiArrowLeft aria-hidden /> Change provider</button>
              </div>
              <nav aria-label="Booking progress">
                <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
                  {bookingSteps.map(({ title }, index) => <li key={title}>
                    <button type="button" aria-current={bookingStep === index ? "step" : undefined}
                      disabled={index > bookingStep || reserving || paying} onClick={() => goToStep(index)}
                      className={`flex min-h-16 w-full min-w-0 flex-col items-center gap-2 rounded-lg p-2 text-center text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 sm:flex-row sm:text-left sm:text-sm ${index === bookingStep ? "bg-primary-50 text-[#050B20]" : "text-slate-500"}`}>
                      <span className={`grid size-8 shrink-0 place-items-center rounded-full border font-semibold ${index === bookingStep ? "border-primary-500 bg-primary-500 text-[#050B20]" : index < bookingStep ? "border-[#050B20] bg-[#050B20] text-white" : "border-slate-200 bg-white text-slate-500"}`}>
                        {index < bookingStep ? <FiCheck aria-label="Completed" /> : index + 1}
                      </span>
                      <span className="min-w-0 break-words">{title}</span>
                    </button>
                  </li>)}
                </ol>
              </nav>
            </header>
            <form noValidate onSubmit={submit} className="accent-primary-500 space-y-4 p-4 sm:p-6 [&_[role=combobox]]:min-h-11 [&_[role=option]]:min-h-11 [&_[role=combobox]_button]:min-h-11 [&_[role=combobox]_button]:min-w-11">
              <div className={`grid items-start gap-5 ${bookingStep < 3 ? "lg:grid-cols-[minmax(0,1fr)_17rem]" : ""}`}>
                <div className="min-w-0 space-y-5">
                  {bookingStep === 0 && <>

<section className="space-y-4 rounded-xl border border-slate-200 p-4 sm:p-5"><h3 className="text-lg font-semibold">Choose your inspection</h3>
              {(
                <fieldset className="grid gap-3">
                  <legend className="mb-2 text-sm text-slate-600">
                    Choose a service from this provider.
                  </legend>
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
                          update({ serviceId: offer.id, start: "", mode: "" })
                        }
                      />
                      <span className="min-w-0 flex-1 break-words">
                        <strong className="block">
                          {offer.name} · {offer.durationMinutes} min
                        </strong>
                        <span className="block text-sm text-slate-600">
                          {offer.options
                            .map(
                              (item) =>
                                `${locationName(item.mode)} ${money(item.totalPaisas)}`,
                            )
                            .join(" · ")}
                        </span>
                        {offer.description && (
                          <span className="block text-sm text-slate-600">
                            {offer.description}
                          </span>
                        )}
                      </span>
                    </label>
                  ))}
                </fieldset>
              )}
</section>
<section className="space-y-4 rounded-xl border border-slate-200 p-4 sm:p-5"><h3 className="text-lg font-semibold">Vehicle details</h3>
              {(
                <div className="space-y-4">
                  {authenticated && Boolean(cars?.cars?.length || savedVehicles.length) && (
                    <label className="grid gap-1">
                      Vehicle
                      <select
                        className={input}
                        value={draft.savedBookingId ? `saved:${draft.savedBookingId}` : draft.listingId}
                        onChange={(event) => {
                          const selection = event.target.value;
                          const savedBookingId = selection.startsWith("saved:") ? selection.slice(6) : "";
                          const record = visits.find((visit) => visit.id === savedBookingId);
                          update({ savedBookingId, listingId: savedBookingId ? "" : selection,
                            vehicle: { ...draft.vehicle, registration: record?.vehicle?.registration || "" } });
                        }}
                      >
                        <option value="">Select from vehicle catalog</option>
                        {cars?.cars?.map((car) => (
                          <option value={car._id} key={car._id}>
                            {car.title}
                          </option>
                        ))}
                        {savedVehicles.map(({ id, vehicle }) => <option key={id} value={`saved:${id}`}>
                          Previous inspection · {vehicle.year} {vehicle.make} {vehicle.model} {vehicle.variant}
                        </option>)}
                      </select>
                    </label>
                  )}
                  {!draft.listingId && !draft.savedBookingId && (
                    <>
                      {catalogError && (
                        <p role="alert" className="text-sm text-red-700">
                          Could not load the vehicle catalog.{" "}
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
                          <input className={input} maxLength={100} value={draft.vehicle.variant || ""}
                            onChange={(event) => update({ vehicle: { ...draft.vehicle, variant: event.target.value } })} />
                        </label>
                        {numberPlateField}
                      </div>
                    </>
                  )}
                </div>
              )}
              {(draft.listingId || draft.savedBookingId) && numberPlateField}
</section>
                  </>}
                  {bookingStep === 1 && <>

<section  className="space-y-4 rounded-xl border border-slate-200 p-4 sm:p-5"><h3 className="text-lg font-semibold">Appointment</h3>
              {service ? (
                <div className="grid gap-4 ">
                  <div className="min-w-0 space-y-3">
                  <p className="text-sm text-slate-600">
                    Pakistan time. Only available times can be selected.
                  </p>
                  {loadingSlots && <div role="status" className="space-y-2">
                    <p className="text-sm text-slate-600">Checking availability…</p>
                    <div aria-hidden className="grid grid-cols-3 gap-2 motion-safe:animate-pulse">{Array.from({ length: 6 }, (_, index) => <span key={index} className="h-10 rounded-lg bg-slate-100" />)}</div>
                  </div>}
                  {slotsError && (
                    <button
                      type="button"
                      onClick={retrySlots}
                      className={secondary}
                    >
                      Could not load times. Retry
                    </button>
                  )}
                  {!loadingSlots && !slotsError && !slots.length && (
                    <p className="rounded-lg bg-primary-50 p-3">
                      No appointments in the next 14 days. Choose another
                      service or provider.
                    </p>
                  )}
                  {!loadingSlots && !slotsError && slots.length > 0 && (
                    <>
                      <label className="grid max-w-sm gap-1">
                        Date
                        <select
                          className={input}
                          value={selectedDay}
                          onChange={(event) => {
                            selectDate(event.target.value);
                          }}
                        >
                          {days.map(([date, daySlots]) => (
                            <option key={date} value={date}>
                              {dateLabel(daySlots[0].startsAt)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <p className="text-sm text-slate-600">
                        Next available {inspectionTime(slots[0].startsAt)} PKT
                      </p>
                      <fieldset className="min-w-0">
                        <legend className="mb-2 font-medium">
                          Available times
                        </legend>
                        <div className="grid max-h-64 grid-cols-2 gap-2 overflow-y-auto p-1 sm:grid-cols-4">
                          {shownSlots.map(({ startsAt }) => (
                            <label
                              key={startsAt}
                              className={choice(draft.start === startsAt) + " justify-center text-center"}
                            >
                              <input
                                type="radio"
                                name="time"
                                checked={draft.start === startsAt}
                                onChange={() => update({ start: startsAt })}
                              />
                              <span className="text-sm font-medium">
                                {timeLabel(startsAt)}
                              </span>
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    </>
                  )}
                  </div>

                </div>
              ) : <p className="text-sm text-slate-600">Choose a service to see available appointments.</p>}
</section>
                  </>}
                  {bookingStep === 2 && <>
<section id="inspection-location-options" className="space-y-4 rounded-xl border border-slate-200 p-4 sm:p-5">
              {<div className="space-y-3">
                <InspectionLocationMap providers={mapProviders} provider={provider} origin={origin}
                  onOrigin={(mapOrigin) => update({ mapOrigin })} chooseProvider={selectProvider}
                  location={draft.mode === "mobile" ? draft.visitAddress : [provider.address, provider.city].filter(Boolean).join(", ")}
                  mode={draft.mode} totalPaisas={option?.totalPaisas} />
              </div>}
              {(
                <fieldset className="grid gap-3">
                  <legend className="mb-2 text-sm text-slate-600">
                    Choose where the inspection will take place.
                  </legend>
                  {service?.options.map((item) => (
                    <label
                      key={item.mode}
                      className={choice(draft.mode === item.mode)}
                    >
                      <input
                        type="radio"
                        name="mode"
                        required
                        disabled={item.mode === "mobile" && !mobileAvailable}
                        checked={draft.mode === item.mode}
                        onChange={() => update({ mode: item.mode })}
                      />
                      <span>
                        <strong className="block">
                          {locationName(item.mode)}
                        </strong>
                        <span className="text-sm text-slate-600">
                          {item.mode === "onsite"
                            ? `${provider.address} · `
                            : ""}
                          {money(item.totalPaisas)}
                        </span>
                        {item.mode === "mobile" && !mobileAvailable && <span className="block text-sm text-slate-600">
                          {origin ? "Outside the provider’s home inspection area" : "Pin your visit location on the map to check availability"}
                        </span>}
                      </span>
                    </label>
                  ))}
                  {draft.mode === "mobile" && (
                    <label className="grid gap-1">
                      Visit address
                      <input
                        className={input}
                        required
                        maxLength={250}
                        value={draft.visitAddress}
                        onChange={(event) =>
                          update({ visitAddress: event.target.value })
                        }
                      />
                    </label>
                  )}
                </fieldset>
              )}
              {<label className="grid gap-1.5 text-sm font-medium">
                <span id="inspection-booking-notes-label">Additional notes</span>
                <textarea aria-labelledby="inspection-booking-notes-label" className={input} rows={3} maxLength={500} placeholder="Any special requirements or instructions..."
                  value={draft.notes || ""} onChange={(event) => update({ notes: event.target.value })} />
              </label>}
</section>
                  </>}
                  {bookingStep === 3 && <>

<section  className="space-y-4 rounded-xl border border-slate-200 p-4 sm:p-5"><h3 className="text-lg font-semibold">Contact and payment</h3>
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
                  <p className="rounded-lg border p-3 text-sm"><strong>Payment method</strong> · {option?.totalPaisas ? "Safepay online checkout" : "Free booking"}</p>
                  <h3 className="font-semibold">Order summary</h3>
                  <dl className="grid gap-4 rounded-xl border bg-slate-50 p-4 sm:grid-cols-2">
                    {[
                      ["Provider", provider.name],
                      ["Vehicle", vehicleName],
                      ["Inspection", service?.name],
                      [
                        "Appointment",
                        draft.start && `${inspectionTime(draft.start)} PKT`,
                      ],
                      [
                        "Location",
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
                      <dl className="space-y-2 text-sm">
                        <div className="flex justify-between gap-3"><dt>Inspection fee</dt><dd>{`PKR ${(option.totalPaisas / 100).toLocaleString("en-PK")}`}</dd></div>
                        <div className="flex justify-between gap-3"><dt>{draft.mode === "mobile" ? "Separate home visit fee" : "Service location fee"}</dt><dd>PKR 0</dd></div>
                      </dl>
                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-primary-200 pt-3">
                      <div><p className="font-semibold">Estimated total</p>
                        <p className="text-sm text-slate-600">{option.totalPaisas ? "Secure checkout with Safepay" : "No payment required"}</p></div>
                      <strong className="text-xl">
                        {money(option.totalPaisas)}
                      </strong>
                      </div>
                    </div>
                  )}
                  {option?.totalPaisas > 0 && (
                    <p className="text-sm text-slate-600">
                      Your booking is confirmed after SELLO verifies payment.
                    </p>
                  )}
                </div>
              )}
</section>
                  </>}
                </div>
                {bookingStep < 3 && <aside className="hidden space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 lg:block lg:sticky lg:top-28" aria-label="Current booking selection">
                  <span className="inline-flex items-center gap-2 text-sm font-semibold"><FiShield aria-hidden /> Your inspection</span>
                  <h3 className="break-words text-lg font-bold text-[#050B20]">{provider.name}</h3>
                  <dl className="divide-y divide-slate-200 text-sm">
                    {[["Service", service?.name || "Choose a service"], ["Vehicle", hasVehicle ? vehicleName : "Select your vehicle"],
                      ["Appointment", draft.start ? `${inspectionTime(draft.start)} PKT` : "Choose a time"],
                      ["Location", option ? locationName(draft.mode) : "Choose a location"]].map(([label, value]) =>
                      <div key={label} className="space-y-1 py-3"><dt className="text-slate-600">{label}</dt><dd className="break-words font-medium">{value}</dd></div>)}
                  </dl>
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-primary-50 p-3">
                    <span className="text-sm font-medium">Total</span><strong className="text-lg">{option ? money(option.totalPaisas) : "—"}</strong>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-600">{option?.totalPaisas ? "Payment is completed securely through Safepay. Your booking is confirmed after payment verification." : "Review your selections before confirming. Available appointments are shown in Pakistan time."}</p>
                </aside>}
              </div>
              {error && (
                <p
                  role="alert"
                  className="rounded-lg bg-red-50 p-3 text-sm text-red-800"
                >
                  {error}
                </p>
              )}
              <div className="relative z-0 flex items-center justify-between gap-3 border-t border-slate-200 bg-white py-4">
                <button type="button" className={secondary} disabled={reserving || paying}
                  onClick={() => bookingStep ? goToStep(bookingStep - 1) : changeProvider()}>
                  <FiArrowLeft aria-hidden /> Back
                </button>
                {bookingStep < bookingSteps.length - 1 ? (
                  <button key="next-step" type="button" className={button} onClick={() => goToStep(bookingStep + 1)}>
                    Continue <FiArrowRight aria-hidden />
                  </button>
                ) : (
                  <button key="confirm-booking" type="submit" className={button} disabled={reserving || paying || loadingSlots}>
                    {reserving || paying ? "Preparing booking…" : loadingSlots ? "Checking availability…" : !authenticated ? "Sign in to book" : option?.totalPaisas ? "Continue to payment" : "Confirm free booking"}
                    <FiArrowRight aria-hidden />
                  </button>
                )}
              </div>
              {!authenticated && (
                <Link
                  to="/sign-up"
                  state={{ inspectionBooking: true }}
                  className="text-sm underline"
                  onClick={persistBooking}
                >
                  Create an account
                </Link>
              )}
            </form>
          </section>
        )}
        {confirmedBooking && (
          <section className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8" aria-labelledby="inspection-confirmation">
            <div className="text-center" role="status">
              <span className="mx-auto mb-3 grid size-12 place-items-center rounded-full bg-emerald-100 text-emerald-800"><FiCheckCircle size={26} aria-hidden /></span>
              <h2 id="inspection-confirmation" ref={confirmationHeading} tabIndex={-1} className="scroll-mt-28 text-2xl font-bold outline-none">{confirmedBooking.providerDecision?.status === "pending" ? "Booking received" : "Booking Confirmed!"}</h2>
              <p className="mt-1 text-sm text-slate-600">{confirmedBooking.providerDecision?.status === "pending" ? "Your provider needs to accept the appointment." : "Your inspection is scheduled."}</p>
            </div>
            <dl className="mt-5 divide-y divide-slate-200 rounded-xl border border-slate-200 px-4 text-sm">
              {[
                ["Booking reference", confirmedBooking.id], ["Provider", confirmedBooking.providerName || confirmedProvider?.name],
                ["Vehicle", confirmedBooking.vehicleName || [confirmedBooking.vehicle?.year, confirmedBooking.vehicle?.make, confirmedBooking.vehicle?.model].filter(Boolean).join(" ")], ["Inspection", confirmedBooking.serviceName],
                ["Date", dateLabel(confirmedBooking.startsAt)], ["Time", `${timeLabel(confirmedBooking.startsAt)} PKT`],
                ["Location", confirmedBooking.location || (confirmedProvider ? [confirmedProvider.address, confirmedProvider.city].filter(Boolean).join(", ") : locationName(confirmedBooking.mode))],
                ["Total", money(confirmedBooking.totalPaisas)], ["Payment", confirmedBooking.totalPaisas ? "Safepay · Verified" : "Free booking"],
              ].map(([label, value]) => <div key={label} className="grid gap-1 py-3 sm:grid-cols-[9rem_1fr]">
                <dt className="text-slate-600">{label}</dt><dd className="break-words font-semibold">{value}</dd>
              </div>)}
            </dl>
            <h3 className="mt-5 font-semibold">What’s next?</h3>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-slate-600">
              <li>Bring your vehicle to the provider or have it ready at the visit address.</li>
              <li>Check My inspections for appointment updates.</li>
              <li>Open your inspection report when its status is Report ready.</li>
            </ol>
            <div className="mt-5 grid gap-2 sm:flex">
              <a href="#my-inspections" className={button}>View my inspections <FiArrowRight aria-hidden /></a>
              <Link to="/" className={secondary}>Back to home</Link>
            </div>
          </section>
        )}
        {notice && (
          <p
            role="status"
            className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900"
          >
            {notice}
          </p>
        )}
        {error && !provider && (
          <p
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-800"
          >
            {error}
          </p>
        )}
        {authenticated && (
          <section id="my-inspections" className="scroll-mt-28 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-semibold">My inspections</h2>
              <button type="button" onClick={refetch} disabled={visitsFetching} className={secondary}>
                Refresh booking status
              </button>
            </div>
            {visitsFetching && <p role="status">Checking your inspections…</p>}
            {visitsError && <p role="alert">Your inspections could not be loaded. Use Refresh booking status to try again.</p>}
            {!visitsFetching && !visitsError && visits.length === 0 && <p>You have no inspection bookings yet.</p>}
            {searchParams.get("checkout") === "cancelled" && (
              <p role="status" className="rounded-xl bg-primary-50 p-4">
                Checkout was closed. Check the booking status below.
              </p>
            )}
            {searchParams.get("checkout") === "returned" && (
              <p role="status" className="rounded-xl bg-slate-100 p-4">
                You returned from Safepay. The booking status below reflects
                SELLO’s payment verification.
              </p>
            )}
            {visits.map((visit) => (
              <article
                key={visit.id}
                id={`inspection-${visit.id}`}
                className="scroll-mt-28 space-y-3 rounded-xl border bg-white p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3 className="font-semibold">
                    {visit.serviceName} · {visit.vehicle?.make}{" "}
                    {visit.vehicle?.model}
                  </h3>
                  <span
                    className={inspectionStatus(visit.status)}
                  >
                    {visit.status === "confirmed" && visit.providerDecision?.status === "pending" ? "Awaiting provider acceptance" : visitStatus[visit.status] || visit.status}
                  </span>
                </div>
                <p className="text-sm text-slate-600">
                  {inspectionTime(visit.startsAt)} PKT ·{" "}
                  {money(visit.totalPaisas)}
                </p>
                {visit.acceptedProvider && <p className="text-sm text-slate-600">
                  {[visit.acceptedProvider.name, visit.acceptedProvider.contact, visit.location].filter(Boolean).join(" · ")}
                </p>}
                {visit.status === "held" && (
                  <button
                    type="button"
                    className={button}
                    disabled={paying}
                    onClick={() =>
                      startPayment(visit.id).catch((failure) =>
                        setError(
                          failure?.data?.message || "Checkout unavailable.",
                        ),
                      )
                    }
                  >
                    Resume payment
                  </button>
                )}
                {visit.status === "held" && !visit.canCancelHold && (
                  <p>Checkout is open. You can resume payment or let this hold expire at {inspectionTime(visit.holdUntil)} PKT.</p>
                )}
                {(visit.status === "held" && visit.canCancelHold || ["confirmed", "needs_reschedule"].includes(
                  visit.status,
                )) && (
                  <button
                    type="button"
                    className={secondary + " ml-2"}
                    disabled={cancelling}
                    onClick={() => {
                      const prompt =
                        visit.status === "needs_reschedule"
                          ? "Request a refund instead of rescheduling?"
                          : "Cancel this inspection appointment?";
                      if (window.confirm(prompt))
                        cancel(visit.id)
                          .unwrap()
                          .catch((failure) =>
                            setError(
                              failure?.data?.message ||
                                "Could not cancel the booking.",
                            ),
                          );
                    }}
                  >
                    {visit.status === "needs_reschedule"
                      ? "Request refund"
                      : "Cancel appointment"}
                  </button>
                )}
                {visit.refundRequired && <p>Refund review is pending.</p>}
                {visit.status === "completed" && (
                  <DownloadInspectionReport id={visit.id} share />
                )}
                {visit.status === "needs_reschedule" && (
                  <p>
                    Payment received. The original appointment is unavailable.
                    Choose another time or request a refund.
                  </p>
                )}
                {["confirmed", "needs_reschedule"].includes(visit.status) && (
                  <RescheduleInspection visit={visit} onError={setError} />
                )}
              </article>
            ))}
          </section>
        )}
        <section aria-labelledby="inspection-information" className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-7">
          <h2 id="inspection-information" className="text-2xl font-bold">Car inspection information</h2>
          <article className="space-y-2">
            <h3 className="text-lg font-semibold">Car Inspection Services in Pakistan</h3>
            <p className="text-sm leading-6 text-slate-700">Find approved providers by city or address, then check their services and coverage.</p>
          </article>
          <article className="space-y-2">
            <h3 className="text-lg font-semibold">What Is Included in a Used Car Inspection?</h3>
            <p className="text-sm leading-6 text-slate-700">Reports summarize the vehicle’s condition and include inspection photos. Findings do not guarantee future reliability.</p>
          </article>
          <article className="space-y-2">
            <h3 className="text-lg font-semibold">Doorstep Car Inspection vs Workshop Inspection</h3>
            <p className="text-sm leading-6 text-slate-700">Workshop inspections use the provider’s listed address. Home visits depend on provider availability and service area.</p>
          </article>
          <article className="space-y-2">
            <h3 className="text-lg font-semibold">How to Book a Car Inspection Online in Pakistan</h3>
            <p className="text-sm leading-6 text-slate-700">Choose a provider, service, vehicle, time and location, then review the total. Paid bookings confirm after Safepay verification. SELLO Okara office inspections are free.</p>
          </article>
          <p className="border-t pt-4 text-sm leading-6 text-slate-600">SELLO reports vehicle condition; they are not government verification, ownership, transfer, fitness or emissions records.</p>
        </section>
      </div>
    </main>
  );
};

export default InspectionMarketplace;
