import { useEffect, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import SearchableSelect from "../components/common/SearchableSelect";
import { useCarCategories } from "../hooks/useCarCategories";
import { api } from "../redux/services/api";
import { buildCarUrl } from "../utils/urlBuilders";
import { compareSearch, parseCompareSlots, setCompareSelection, useCompareSelection } from "../utils/compareSelection";

const missing = "Not Available";
const number = new Intl.NumberFormat("en-PK");
const date = new Intl.DateTimeFormat("en-PK", { dateStyle: "medium", timeZone: "Asia/Karachi" });
const getName = (car) => [car.make, car.model, car.year].filter(Boolean).join(" ");
const getPrice = (car) => typeof car.price === "number" ? `PKR ${number.format(car.price)}` : missing;
const emptySearch = { make: "", model: "", year: "", city: "" };

function categoryOptions(categories) {
  return [...new Set(categories.map(({ name }) => String(name || "").trim()).filter(Boolean))]
    .map((value) => ({ value, label: value }));
}

const comparisonSections = [
  ["Overview", [
    ["Listed price", "price", (value) => `PKR ${number.format(value)}`],
    ["Model year", "year"], ["Mileage", "mileage", (value) => `${number.format(value)} km`],
    ["Condition", "condition"], ["Brand", "make"], ["Model", "model"], ["Variant", "variant"],
  ]],
  ["Specifications", [
    ["Engine capacity", "engineCapacity", (value) => `${number.format(value)} cc`],
    ["Fuel type", "fuelType"], ["Transmission", "transmission"], ["Body type", "bodyType"],
    ["Regional specification", "regionalSpec"],
    ["Battery range", "batteryRange", (value) => `${number.format(value)} km`],
    ["Motor power", "motorPower", (value) => `${number.format(value)} W`],
  ]],
  ["Listing details", [
    ["City", "city"], ["Listed on", "createdAt", (value) => date.format(new Date(value))],
    ["Listing status", "status"],
  ]],
];

function hasValue(value) {
  return value != null && (typeof value !== "string" || !/^(?:n\/a|not available)?$/i.test(value.trim()));
}

function ComparisonResults({ cars }) {
  const [differencesOnly, setDifferencesOnly] = useState(false);
  const sections = comparisonSections.map(([title, fields]) => ({
    title,
    rows: fields.flatMap(([label, key, format = String]) => {
      const values = cars.map((car) => hasValue(car[key]) ? format(car[key]) : null);
      if (values.every((value) => value === null)) return [];
      const differs = new Set(values.map((value) => value?.trim().toLowerCase())).size > 1;
      return differencesOnly && !differs ? [] : [{ label, key, values }];
    }),
  })).filter(({ rows }) => rows.length);

  return (
    <section aria-labelledby="compare-results" className="min-w-0 space-y-4 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="compare-results" className="text-2xl font-bold tracking-tight">Comparison results</h2>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-gray-200 bg-white px-3 py-2 text-sm font-semibold">
          <input type="checkbox" checked={differencesOnly} onChange={(event) => setDifferencesOnly(event.target.checked)} className="size-4 accent-amber-500" />
          Show differences only
        </label>
      </div>
      <div className={`grid min-w-0 gap-2 sm:gap-4 ${cars.length === 2 ? "grid-cols-2" : "grid-cols-3"}`}>
        {cars.map((car) => (
          <article key={car._id} className="flex min-w-0 flex-col rounded-xl border border-gray-200 bg-white p-2 sm:p-3">
            <ListingImage car={car} className="aspect-video w-full sm:max-h-52" />
            <div className="flex flex-1 flex-col items-start px-1 pt-2 text-left sm:px-1.5 sm:pt-3">
              <h3 className="w-full break-words text-sm font-bold leading-tight sm:text-lg">{getName(car)}</h3>
              {hasValue(car.variant) && <p className="mt-1 w-full break-words text-xs text-gray-600 sm:text-sm">{car.variant}</p>}
              <p className="mb-2 mt-1 break-words text-sm font-bold tabular-nums sm:text-lg">{getPrice(car)}</p>
              <Link to={buildCarUrl(car)} className="mt-auto inline-flex rounded-md border border-gray-300 px-2 py-1.5 text-xs font-semibold hover:border-primary-500 hover:bg-amber-50 sm:px-3 sm:text-sm">
                View Listing<span className="sr-only"> for {getName(car)}</span>
              </Link>
            </div>
          </article>
        ))}
      </div>
      {sections.length === 0 && <p role="status" className="rounded-lg border border-gray-200 bg-white p-3 text-sm text-gray-600">These listings have the same values for all comparable fields.</p>}
      <div role="region" aria-label="Vehicle comparison table" tabIndex={0} className="max-w-full overflow-x-auto rounded-2xl border border-gray-200 bg-white shadow-sm [contain:paint]">
        <table className="w-full table-fixed border-separate border-spacing-0 text-left text-sm" style={{ minWidth: `${6 + cars.length * 11}rem` }}>
          <colgroup>
            <col className="w-24 sm:w-36" />
            {cars.map((car) => <col key={car._id} />)}
          </colgroup>
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 z-10 border-b border-r border-gray-200 bg-gray-50 p-3">Details</th>
              {cars.map((car) => (
                <th scope="col" key={car._id} className="break-words border-b border-gray-200 bg-gray-50 p-3 text-left font-semibold">
                  {getName(car)}
                </th>
              ))}
            </tr>
          </thead>
          {sections.map(({ title, rows }) => (
            <tbody key={title}>
              <tr className="bg-amber-50">
                <th scope="rowgroup" className="sticky left-0 z-10 bg-amber-50 px-3 py-2 text-xs font-bold text-gray-900 sm:text-sm">{title}</th>
                <td colSpan={cars.length} aria-hidden="true" />
              </tr>
              {rows.map(({ label, key, values }) => (
                <tr key={key} className="odd:bg-gray-50/70">
                  <th scope="row" className="sticky left-0 z-10 border-b border-r border-gray-200 bg-gray-50 px-3 py-2.5 text-xs font-semibold sm:text-sm">{label}</th>
                  {values.map((value, index) => (
                    <td key={cars[index]._id} className={`break-words border-b border-gray-200 px-3 py-2.5 tabular-nums ${value === null ? "text-gray-500" : "font-medium text-gray-900"}`}>{value ?? missing}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </section>
  );
}

function ListingImage({ car, className }) {
  return car.images?.[0] ? (
    <img className={`${className} rounded-lg bg-gray-100 object-cover`} src={car.images[0]} alt={getName(car)} loading="lazy" />
  ) : (
    <div className={`${className} grid place-items-center rounded-lg bg-gray-100 text-center text-xs text-gray-600`}>{missing}</div>
  );
}

function ListingSummary({ car }) {
  return (
    <>
      <ListingImage car={car} className="h-16 w-24 shrink-0" />
      <span className="min-w-0">
        <span className="block font-semibold text-gray-950">{getName(car)}</span>
        <span className="block text-sm text-gray-600">{[car.variant, car.city].filter(hasValue).join(" · ")}</span>
        <span className="block font-semibold text-gray-950">{getPrice(car)}</span>
      </span>
    </>
  );
}

function VehiclePicker({ slot, ids, onSelect, onClose }) {
  const dialog = useRef(null);
  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal();
  }, []);
  const [search, setSearch] = useState(emptySearch);
  const { makes, years, cities, getModelsByMake, carCategoriesQuery, isLoading: categoriesLoading } = useCarCategories();
  const makeCategories = Array.isArray(carCategoriesQuery.data) ? carCategoriesQuery.data : [];
  const models = makeCategories
    .filter((category) => category.subType === "make" && category.isActive && category.name?.toLowerCase() === search.make.toLowerCase())
    .flatMap((category) => getModelsByMake[category._id] || []);
  const searchFields = [
    ["make", "Make", makes],
    ["model", "Model", models],
    ["year", "Year", years.filter(({ name }) => /^\d{4}$/.test(name))],
    ["city", "City", cities],
  ];
  const matches = api.useGetComparisonListingsQuery(search);

  return (
    <dialog ref={dialog} id="compare-picker" aria-labelledby="compare-picker-title" onClose={onClose} className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-2xl bg-white p-4 text-gray-950 shadow-xl backdrop:bg-gray-950/50 sm:p-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 id="compare-picker-title" className="text-lg font-bold">Choose vehicle {slot + 1}</h2>
        <button type="button" aria-label="Close vehicle picker" className="rounded-full p-2 hover:bg-gray-100" onClick={() => dialog.current.close()}><X size={20} /></button>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-4">
        {searchFields.map(([key, label, categories]) => (
          <SearchableSelect
            key={key}
            className="min-w-0"
            label={label}
            value={search[key]}
            options={categoryOptions(categories)}
            placeholder={key === "model" && !search.make ? "Select make first" : `Select ${label.toLowerCase()}`}
            disabled={key === "model" && !search.make}
            isLoading={categoriesLoading}
            onChange={(value) => setSearch((previous) => key === "make"
              ? { ...previous, make: value, model: "" }
              : { ...previous, [key]: value })}
          />
        ))}
      </div>
      {matches.isFetching ? (
        <p role="status" className="mt-3 text-sm text-gray-600">Searching listings…</p>
      ) : matches.isError ? (
        <p role="alert" className="mt-3 text-sm">Could not load listings. <button type="button" className="underline" onClick={matches.refetch}>Try again</button></p>
      ) : (
        <ul aria-label="Listing suggestions" className="mt-3 max-h-80 divide-y overflow-y-auto rounded-lg border border-gray-200">
          {!matches.currentData?.listings.length && <li className="p-3 text-sm text-gray-600">No active listings match your search.</li>}
          {matches.currentData?.listings.map((car) => (
            <li key={car._id}>
              <button type="button" disabled={ids.includes(car._id)} onClick={() => onSelect(car._id)} className="flex w-full items-center gap-3 p-3 text-left hover:bg-gray-50 disabled:bg-amber-50">
                <ListingSummary car={car} />
                <span className="ml-auto text-sm font-semibold">{ids.includes(car._id) ? "Selected" : "Select"}</span>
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
  const source = params.has("ids") ? parseCompareSlots(params.get("ids")) : savedIds;
  const slots = Array.from({ length: 3 }, (_, index) => source[index] || "");
  const ids = slots.filter(Boolean);
  const idsKey = ids.join(",");
  const [picker, setPicker] = useState(null);
  const [comparedKey, setComparedKey] = useState(null);
  const selected = api.useGetComparisonListingsQuery({ ids: idsKey, summary: "1" }, {
    skip: !idsKey,
    refetchOnMountOrArgChange: true,
  });
  const showResults = !!idsKey && comparedKey === idsKey;
  const comparison = api.useGetComparisonListingsQuery({ ids: idsKey }, {
    skip: !showResults,
    refetchOnMountOrArgChange: true,
  });
  const previews = selected.currentData?.listings || [];
  const cars = comparison.currentData?.listings || [];
  const unavailable = comparison.currentData?.unavailableIds ?? selected.currentData?.unavailableIds ?? [];
  const resultsReady = showResults && !comparison.isFetching && !comparison.isError && cars.length >= 2;
  const availableCount = previews.filter((listing) => !unavailable.includes(listing._id)).length;

  function updateSelection(next) {
    setCompareSelection(next.filter(Boolean));
    setParams(compareSearch(next), { replace: true });
    setComparedKey(null);
    setPicker(null);
  }

  function updateSlot(index, id) {
    updateSelection(slots.map((value, slot) => slot === index ? id : value));
  }

  return (
    <div className="min-h-screen bg-gray-50 px-4 py-10 text-gray-950 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-7">
        <header>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Compare Car Listings</h1>
          <p className="mt-2 max-w-2xl text-gray-600">Compare prices, mileage, and specifications side by side for two or three active Sello listings.</p>
        </header>

        <section aria-labelledby="compare-selection" className="w-full space-y-4 rounded-2xl border border-gray-200 bg-white p-3 shadow-sm sm:p-5">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="compare-selection" className="text-lg font-semibold">Select vehicles</h2>
            <p aria-live="polite" className="shrink-0 text-xs tabular-nums text-gray-600 sm:text-sm">{ids.length} of 3 selected</p>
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
                      aria-label={car ? `Replace vehicle ${index + 1}, ${getName(car)}` : `${id ? "Replace" : "Select"} vehicle ${index + 1}`}
                      className={`flex h-full min-h-28 w-full min-w-0 flex-col items-center gap-2 rounded-xl border p-2 text-center hover:border-primary-500 hover:bg-amber-50/50 sm:min-h-36 sm:p-3 ${car && !isUnavailable ? "justify-start border-gray-200" : "justify-center border-dashed border-gray-300 bg-gray-50"}`}
                      onClick={() => setPicker(index)}
                    >
                      {car && !isUnavailable ? (
                        <>
                          <ListingImage car={car} className="aspect-video w-full sm:max-h-36" />
                          <span className="block w-full space-y-1 text-left">
                            <span className="block break-words text-xs font-semibold leading-tight sm:text-sm">{getName(car)}</span>
                            <span className="block text-[11px] font-bold tabular-nums text-gray-700 sm:text-sm">{getPrice(car)}</span>
                          </span>
                        </>
                      ) : (
                        <>
                          <Plus size={20} aria-hidden="true" className="text-gray-600" />
                          <span className="text-xs font-semibold sm:text-sm">Vehicle {index + 1}</span>
                          <span className="text-[11px] text-gray-600 sm:text-xs">{isUnavailable ? "Unavailable. Replace" : id ? "Checking listing…" : "Select vehicle"}</span>
                        </>
                      )}
                    </button>
                    {id && (
                      <button type="button" className="absolute right-1.5 top-1.5 rounded-full border border-gray-200 bg-white p-1 text-gray-700 shadow-sm hover:bg-gray-100" aria-label={`Remove vehicle ${index + 1}`} onClick={() => updateSlot(index, "")}><X size={15} /></button>
                    )}
                </li>
              );
            })}
          </ul>
          {picker !== null && (
            <VehiclePicker key={picker} slot={picker} ids={ids} onSelect={(id) => updateSlot(picker, id)} onClose={() => setPicker(null)} />
          )}
          {selected.isError && <p role="alert">Could not check the selected listings. <button type="button" className="underline" onClick={selected.refetch}>Try again</button></p>}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-3">
            {availableCount < 2 && <p className="text-sm text-gray-600">Select at least two available vehicles to compare.</p>}
            <div className="ml-auto flex items-center gap-2 sm:gap-3">
              {ids.length > 0 && <button type="button" className="rounded-lg border border-gray-300 px-3 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50" onClick={() => updateSelection([])}>Clear selection</button>}
              <button
                type="button"
                disabled={availableCount < 2 || selected.isFetching || comparison.isFetching}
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
          {showResults && comparison.isFetching && <p role="status">Checking the latest listing details…</p>}
          {showResults && comparison.isError && <p role="alert">Could not load comparison results. <button type="button" className="underline" onClick={comparison.refetch}>Try again</button></p>}

        </section>

        {resultsReady && <ComparisonResults key={idsKey} cars={cars} />}
      </div>
    </div>
  );
}
