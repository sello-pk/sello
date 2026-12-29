import { COMMERCIAL_FIELDS, showCommercialValue } from "../utils/commercialFields";
import { useEffect, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import SearchableSelect from "../components/common/SearchableSelect";
import GuideCards from "../components/common/GuideCards";
import CompareCarsSidebySide from "../assets/images/CompareCarsSidebySide.webp";
import compareHero from "../assets/images/SELLOCarCompareHeroBanner.webp";
import CompareUsedCarPricesinPakistan from "../assets/images/CompareUsedCarPricesinPakistan.webp";
import CompareCarMileageandSpecifications from "../assets/images/CompareCarMileageandSpecifications.webp";
import FindtheRightUsedCaronSELLO from "../assets/images/FindtheRightUsedCaronSELLO.webp";
import PageHero from "../components/common/PageHero";
import { useCarCategories } from "../hooks/useCarCategories";
import { api } from "../redux/services/api";
import { buildCarUrl } from "../utils/urlBuilders";
import {
  carCompareHeading,
  carCompareIntroduction,
  carCompareTopics,
} from "../utils/carCompareContent";
import {
  compareSearch,
  parseCompareSlots,
  setCompareSelection,
  useCompareSelection,
} from "../utils/compareSelection";

const missing = "Not Available";
const number = new Intl.NumberFormat("en-PK");
const date = new Intl.DateTimeFormat("en-PK", {
  dateStyle: "medium",
  timeZone: "Asia/Karachi",
});
const getName = (car) =>
  [car.make, car.model, car.year].filter(Boolean).join(" ");
const getPrice = (car) =>
  typeof car.price === "number" ? `PKR ${number.format(car.price)}` : missing;
const emptySearch = { make: "", model: "", year: "", city: "" };
const guideImages = [
  CompareCarsSidebySide,
  CompareUsedCarPricesinPakistan,
  CompareCarMileageandSpecifications,
  FindtheRightUsedCaronSELLO,
];
const compareGuides = carCompareTopics.map((topic, index) => ({
  ...topic,
  id: index + 1,
  image: guideImages[index],
  author: "SELLO Editorial Team",
  date: "December 2026",
  readTime: "1 min read",
  category: "Car Compare",
}));

function categoryOptions(categories) {
  return [
    ...new Set(
      categories.map(({ name }) => String(name || "").trim()).filter(Boolean),
    ),
  ].map((value) => ({ value, label: value }));
}

const comparisonSections = [
  [
    "Overview",
    [
      ["Listed price", "price", (value) => `PKR ${number.format(value)}`],
      ["Model year", "year"],
      ["Mileage", "mileage", (value) => `${number.format(value)} km`],
      ["Condition", "condition"],
      ["Brand", "make"],
      ["Model", "model"],
      ["Variant", "variant"],
    ],
  ],
  [
    "Specifications",
    [
      [
        "Engine capacity",
        "engineCapacity",
        (value) => `${number.format(value)} cc`,
      ],
      ["Fuel type", "fuelType"],
      ["Transmission", "transmission"],
      ["Body type", "bodyType"],
      ["Regional specification", "regionalSpec"],
      [
        "Battery range",
        "batteryRange",
        (value) => `${number.format(value)} km`,
      ],
      ["Motor power", "motorPower", (value) => `${number.format(value)} W`],
    ],
  ],
  ["Vehicle details", Object.entries(COMMERCIAL_FIELDS).map(([name, { label }]) => [label, name, (value) => showCommercialValue(name, value)])],
  [
    "Listing details",
    [
      ["City", "city"],
      ["Listed on", "createdAt", (value) => date.format(new Date(value))],
      ["Listing status", "status"],
    ],
  ],
];

function hasValue(value) {
  return (
    value != null &&
    (typeof value !== "string" ||
      !/^(?:n\/a|not available)?$/i.test(value.trim()))
  );
}

function ComparisonResults({ cars: listings }) {
  // A farm vehicle shows its hours. Kilometres appear only when an older advert really has them.
  const cars = listings.map((car) => !(car.mileage > 0) && (car.vehicleType === "Farm" || car.condition !== "New") ? { ...car, mileage: null } : car);
  const [differencesOnly, setDifferencesOnly] = useState(false);
  const sections = comparisonSections
    .map(([title, fields]) => ({
      title,
      rows: fields.flatMap(([label, key, format = String]) => {
        const values = cars.map((car) =>
          hasValue(car[key]) ? format(car[key]) : null,
        );
        if (values.every((value) => value === null)) return [];
        const differs =
          new Set(values.map((value) => value?.trim().toLowerCase())).size > 1;
        return differencesOnly && !differs ? [] : [{ label, key, values }];
      }),
    }))
    .filter(({ rows }) => rows.length);

  return (
    <section
      aria-labelledby="compare-results"
      className="min-w-0 space-y-4 overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="compare-results" className="text-2xl font-bold tracking-tight">
          Comparison results
        </h2>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-gray-200 bg-white px-3 py-2 text-sm font-semibold">
          <input
            type="checkbox"
            checked={differencesOnly}
            onChange={(event) => setDifferencesOnly(event.target.checked)}
            className="size-4 accent-primary-500"
          />
          Show differences only
        </label>
      </div>
      <div
        className={`grid min-w-0 gap-2 sm:gap-4 ${cars.length === 2 ? "grid-cols-2" : "grid-cols-3"}`}
      >
        {cars.map((car) => (
          <article
            key={car._id}
            className="flex min-w-0 flex-col rounded-xl border border-gray-200 bg-white p-2 sm:p-3"
          >
            <ListingImage
              car={car}
              className="aspect-video w-full sm:max-h-52"
            />
            <div className="flex flex-1 flex-col items-start px-1 pt-2 text-left sm:px-1.5 sm:pt-3">
              <h3 className="w-full break-words text-sm font-bold leading-tight sm:text-lg">
                {getName(car)}
              </h3>
              {hasValue(car.variant) && (
                <p className="mt-1 w-full break-words text-xs text-gray-600 sm:text-sm">
                  {car.variant}
                </p>
              )}
              <p className="mb-2 mt-1 break-words text-sm font-bold tabular-nums sm:text-lg">
                {getPrice(car)}
              </p>
              <Link
                to={buildCarUrl(car)}
                className="mt-auto inline-flex rounded-md border border-gray-300 px-2 py-1.5 text-xs font-semibold hover:border-primary-500 hover:bg-amber-50 sm:px-3 sm:text-sm"
              >
                View Listing<span className="sr-only"> for {getName(car)}</span>
              </Link>
            </div>
          </article>
        ))}
      </div>
      {sections.length === 0 && (
        <p
          role="status"
          className="rounded-lg border border-gray-200 bg-white p-3 text-sm text-gray-600"
        >
          These listings have the same values for all comparable fields.
        </p>
      )}
      <p
        id="compare-table-hint"
        className={`text-xs text-slate-600 ${cars.length === 2 ? "min-[370px]:hidden" : "min-[530px]:hidden"}`}
      >
        Swipe across the table to see more.
      </p>
      <div
        role="region"
        aria-label="Vehicle comparison table"
        aria-describedby="compare-table-hint"
        tabIndex={0}
        className="max-w-full overflow-x-auto overscroll-x-contain rounded-2xl border border-slate-200 bg-white shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 [contain:paint]"
      >
        <table
          className={`w-full table-fixed border-separate border-spacing-0 text-left text-xs sm:text-sm ${cars.length === 2 ? "min-w-[21rem]" : "min-w-[31rem]"}`}
        >
          <colgroup>
            <col className="w-20 sm:w-36 lg:w-44" />
            {cars.map((car) => (
              <col key={car._id} />
            ))}
          </colgroup>
          <thead className="bg-[#050B20] text-white">
            <tr>
              <th
                scope="col"
                className="sticky left-0 z-10 border-r border-white/15 bg-[#050B20] px-2 py-3 sm:px-4 sm:py-4"
              >
                Details
              </th>
              {cars.map((car) => (
                <th
                  scope="col"
                  key={car._id}
                  className="break-words px-2 py-3 text-left font-semibold sm:px-4 sm:py-4"
                >
                  {getName(car)}
                </th>
              ))}
            </tr>
          </thead>
          {sections.map(({ title, rows }) => (
            <tbody key={title}>
              <tr className="bg-[#050B20]/10 text-[#050B20]">
                <th
                  scope="rowgroup"
                  className="sticky left-0 z-10 break-words bg-[#e6e7e9] px-2 py-2.5 font-bold sm:px-4"
                >
                  {title}
                </th>
                <td colSpan={cars.length} aria-hidden="true" />
              </tr>
              {rows.map(({ label, key, values }) => {
                const highlight = ["price", "mileage", "hoursUsed"].includes(key);
                return (
                  <tr
                    key={key}
                    className={highlight ? "bg-primary-50" : "odd:bg-slate-50"}
                  >
                    <th
                      scope="row"
                      className={`sticky left-0 z-10 break-words border-b border-r border-slate-200 px-2 py-2.5 font-semibold text-[#050B20] sm:px-4 ${highlight ? "bg-primary-50" : "bg-slate-50"}`}
                    >
                      {label}
                    </th>
                    {values.map((value, index) => (
                      <td
                        key={cars[index]._id}
                        className={`break-words border-b border-slate-200 px-2 py-2.5 tabular-nums sm:px-4 ${value === null ? "text-slate-500" : highlight ? "font-bold text-[#050B20]" : "text-slate-800"}`}
                      >
                        {value ?? missing}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          ))}
          <tfoot className="bg-[#050B20] text-white">
            <tr>
              <th
                scope="row"
                className="sticky left-0 z-10 border-r border-white/15 bg-[#050B20] px-2 py-3 sm:px-4"
              >
                Listings
              </th>
              {cars.map((car) => (
                <td key={car._id} className="px-2 py-3 sm:px-4">
                  <Link
                    to={buildCarUrl(car)}
                    className="inline-flex min-h-9 items-center rounded-md border border-white/25 px-2 py-1.5 font-semibold hover:border-primary-500 hover:text-primary-300 sm:px-3"
                  >
                    View listing
                    <span className="sr-only"> for {getName(car)}</span>
                  </Link>
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}

function ListingImage({ car, className }) {
  return car.images?.[0] ? (
    <img
      className={`${className} rounded-lg bg-gray-100 object-cover`}
      src={car.images[0]}
      alt={getName(car)}
      loading="lazy"
    />
  ) : (
    <div
      className={`${className} grid place-items-center rounded-lg bg-gray-100 text-center text-xs text-gray-600`}
    >
      {missing}
    </div>
  );
}

function ListingSummary({ car }) {
  const details = [car.variant, car.city].filter(hasValue).join(" · ");
  return (
    <span className="block min-w-0 space-y-1 break-words text-left text-xs sm:text-sm">
      <span className="block font-semibold text-gray-950">{getName(car)}</span>
      {details && <span className="block text-gray-600">{details}</span>}
      <span className="block font-semibold tabular-nums text-gray-950">
        {getPrice(car)}
      </span>
    </span>
  );
}

function VehiclePicker({ slot, ids, startType, onSelect, onClose }) {
  const dialog = useRef(null);
  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal();
  }, []);
  const [vehicleType, setVehicleType] = useState(startType);
  const [search, setSearch] = useState(emptySearch);
  const {
    makes,
    years,
    cities,
    getModelsByMake,
    isLoading: categoriesLoading,
  } = useCarCategories(vehicleType);
  const selectedMake = makes.find(({ name }) => name.trim() === search.make);
  const models = getModelsByMake[selectedMake?._id] || [];
  const searchFields = [
    ["make", "Make", makes],
    ["model", "Model", models],
    ["year", "Year", years.filter(({ name }) => /^\d{4}$/.test(name))],
    ["city", "City", cities],
  ];
  const matches = api.useGetComparisonListingsQuery({ ...search, vehicleType });

  return (
    <dialog
      ref={dialog}
      id="compare-picker"
      aria-labelledby="compare-picker-title"
      onClose={onClose}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-2xl bg-white p-4 text-gray-950 shadow-xl backdrop:bg-gray-950/50 sm:p-6"
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 id="compare-picker-title" className="text-lg font-bold">
          Choose vehicle {slot + 1}
        </h2>
        <button
          type="button"
          aria-label="Close vehicle picker"
          className="rounded-full p-2 hover:bg-gray-100"
          onClick={() => dialog.current.close()}
        >
          <X size={20} />
        </button>
      </div>
      <label className="block text-sm font-semibold">Vehicle type
        <select value={vehicleType} onChange={(event) => { setVehicleType(event.target.value); setSearch(emptySearch); }} className="mt-1 block min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-base">
          {["Car", "Bus", "Truck", "Van", "Bike", "E-bike", "Farm"].map((type) => <option key={type}>{type}</option>)}</select></label>
      <div className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-4">
        {searchFields.map(([key, label, categories]) => (
          <SearchableSelect
            key={key}
            className="min-w-0"
            label={label}
            value={search[key]}
            options={categoryOptions(categories)}
            placeholder={
              key === "model" && !search.make
                ? "Select make first"
                : `Select ${label.toLowerCase()}`
            }
            disabled={key === "model" && !search.make}
            isLoading={categoriesLoading}
            onChange={(value) =>
              setSearch((previous) =>
                key === "make"
                  ? { ...previous, make: value, model: "" }
                  : { ...previous, [key]: value },
              )
            }
          />
        ))}
      </div>
      {matches.isFetching ? (
        <p role="status" className="mt-3 text-sm text-gray-600">
          Searching listings…
        </p>
      ) : matches.isError ? (
        <p role="alert" className="mt-3 text-sm">
          Could not load listings.{" "}
          <button type="button" className="underline" onClick={matches.refetch}>
            Try again
          </button>
        </p>
      ) : (
        <ul
          aria-label="Listing suggestions"
          className="mt-3 max-h-80 divide-y overflow-y-auto rounded-lg border border-gray-200"
        >
          {!matches.currentData?.listings.length && (
            <li className="p-3 text-sm text-gray-600">
              No active listings match your search.
            </li>
          )}
          {matches.currentData?.listings.map((car) => (
            <li key={car._id}>
              <button
                type="button"
                disabled={ids.includes(car._id)}
                onClick={() => onSelect(car._id)}
                className="flex w-full items-center gap-3 p-3 text-left hover:bg-gray-50 disabled:bg-amber-50"
              >
                <ListingImage
                  car={car}
                  className="h-12 w-16 shrink-0 sm:h-16 sm:w-24"
                />
                <ListingSummary car={car} />
                <span className="ml-auto text-sm font-semibold">
                  {ids.includes(car._id) ? "Selected" : "Select"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </dialog>
  );
}

export default function CarCompare() {
  const [params, setParams] = useSearchParams();
  const savedIds = useCompareSelection();
  const source = params.has("ids")
    ? parseCompareSlots(params.get("ids"))
    : savedIds;
  const slots = Array.from({ length: 3 }, (_, index) => source[index] || "");
  const ids = slots.filter(Boolean);
  const idsKey = ids.join(",");
  const [picker, setPicker] = useState(null);
  const [comparedKey, setComparedKey] = useState(null);
  const selected = api.useGetComparisonListingsQuery(
    { ids: idsKey, summary: "1" },
    {
      skip: !idsKey,
      refetchOnMountOrArgChange: true,
    },
  );
  const showResults = !!idsKey && comparedKey === idsKey;
  const comparison = api.useGetComparisonListingsQuery(
    { ids: idsKey },
    {
      skip: !showResults,
      refetchOnMountOrArgChange: true,
    },
  );
  const previews = selected.currentData?.listings || [];
  const cars = comparison.currentData?.listings || [];
  const unavailable =
    comparison.currentData?.unavailableIds ??
    selected.currentData?.unavailableIds ??
    [];
  const resultsReady =
    showResults &&
    !comparison.isFetching &&
    !comparison.isError &&
    cars.length >= 2;
  const availableCount = previews.filter(
    (listing) => !unavailable.includes(listing._id),
  ).length;

  function updateSelection(next) {
    setCompareSelection(next.filter(Boolean));
    setParams(compareSearch(next), { replace: true });
    setComparedKey(null);
    setPicker(null);
  }

  function updateSlot(index, id) {
    updateSelection(slots.map((value, slot) => (slot === index ? id : value)));
  }

  return (
    <div className="min-h-screen bg-gray-50 text-gray-950">
      <PageHero
        backgroundImage={compareHero}
        title={carCompareHeading}
        description={carCompareIntroduction}
        primaryAction={{ label: "Compare vehicles", href: "#compare-selection" }}
        secondaryAction={{ label: "Browse listings", to: "/listings" }}
        trustItems={[
          { label: "Compare specifications" },
          { label: "Review prices and mileage" },
          { label: "Choose side by side" },
        ]}
      />
      <div className="mx-auto max-w-6xl space-y-7 px-4 py-8 sm:px-8">
        <section
          aria-labelledby="compare-selection"
          className="w-full space-y-4 rounded-2xl border border-gray-200 bg-white p-3 shadow-sm sm:p-5"
        >
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="compare-selection" className="text-lg font-semibold">
              Select vehicles
            </h2>
            <p
              aria-live="polite"
              className="shrink-0 text-xs tabular-nums text-gray-600 sm:text-sm"
            >
              {ids.length} of 3 selected
            </p>
          </div>
          <ul className="grid grid-cols-3 gap-2 sm:gap-4">
            {slots.map((id, index) => {
              const car = previews.find((listing) => listing._id === id);
              const isUnavailable = unavailable.includes(id);
              return (
                <li key={index} className="relative flex min-w-0 flex-col">
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    aria-label={
                      car
                        ? `Replace vehicle ${index + 1}, ${getName(car)}`
                        : `${id ? "Replace" : "Select"} vehicle ${index + 1}`
                    }
                    className={`flex h-full min-h-28 w-full min-w-0 flex-col items-center gap-2 rounded-xl border p-2 text-center hover:border-primary-500 hover:bg-amber-50/50 sm:min-h-36 sm:p-3 ${car && !isUnavailable ? "justify-start border-gray-200" : "justify-center border-dashed border-gray-300 bg-gray-50"}`}
                    onClick={() => setPicker(index)}
                  >
                    {car && !isUnavailable ? (
                      <span className="block w-full pr-5">
                        <ListingSummary car={car} />
                      </span>
                    ) : (
                      <>
                        <Plus
                          size={20}
                          aria-hidden="true"
                          className="text-gray-600"
                        />
                        <span className="text-xs font-semibold sm:text-sm">
                          Vehicle {index + 1}
                        </span>
                        <span className="text-[11px] text-gray-600 sm:text-xs">
                          {isUnavailable
                            ? "Unavailable. Replace"
                            : id
                              ? "Checking listing…"
                              : "Select vehicle"}
                        </span>
                      </>
                    )}
                  </button>
                  {id && (
                    <button
                      type="button"
                      className="absolute right-1.5 top-1.5 rounded-full border border-gray-200 bg-white p-1 text-gray-700 shadow-sm hover:bg-gray-100"
                      aria-label={`Remove vehicle ${index + 1}`}
                      onClick={() => updateSlot(index, "")}
                    >
                      <X size={15} />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {picker !== null && (
            <VehiclePicker
          startType={previews[0]?.vehicleType || "Car"}
              key={picker}
              slot={picker}
              ids={ids}
              onSelect={(id) => updateSlot(picker, id)}
              onClose={() => setPicker(null)}
            />
          )}
          {selected.isError && (
            <p role="alert">
              Could not check the selected listings.{" "}
              <button
                type="button"
                className="underline"
                onClick={selected.refetch}
              >
                Try again
              </button>
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-3">
            {availableCount < 2 && (
              <p className="text-sm text-gray-600">
                Select at least two available vehicles to compare.
              </p>
            )}
            <div className="ml-auto flex items-center gap-2 sm:gap-3">
              {ids.length > 0 && (
                <button
                  type="button"
                  className="rounded-lg border border-gray-300 px-3 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                  onClick={() => updateSelection([])}
                >
                  Clear selection
                </button>
              )}
              <button
                type="button"
                disabled={
                  availableCount < 2 ||
                  selected.isFetching ||
                  comparison.isFetching
                }
                className="rounded-lg bg-primary-500 px-4 py-2.5 text-sm font-bold text-gray-950 hover:bg-primary-600 disabled:opacity-50 sm:px-5"
                onClick={() => {
                  setPicker(null);
                  if (showResults) comparison.refetch();
                  else setComparedKey(idsKey);
                }}
              >
                Compare Cars
              </button>
            </div>
          </div>
          {showResults && comparison.isFetching && (
            <p role="status">Checking the latest listing details…</p>
          )}
          {showResults && comparison.isError && (
            <p role="alert">
              Could not load comparison results.{" "}
              <button
                type="button"
                className="underline"
                onClick={comparison.refetch}
              >
                Try again
              </button>
            </p>
          )}
        </section>

        {resultsReady && <ComparisonResults key={idsKey} cars={cars} />}
        <section aria-labelledby="compare-guides">
          <h2 id="compare-guides" className="mb-5 text-2xl font-bold">
            Car comparison guides
          </h2>
          <GuideCards posts={compareGuides} checklistFirst />
        </section>
      </div>
    </div>
  );
}
