import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import SearchableSelect from "../components/common/SearchableSelect";
import { useCarCategories } from "../hooks/useCarCategories";
import { api } from "../redux/services/api";
import { buildCarUrl } from "../utils/urlBuilders";
import { compareGuide } from "../utils/corePageSeo";
import { compareSearch, parseCompareIds, setCompareSelection, useCompareSelection } from "../utils/compareSelection";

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

const comparisonRows = [
  ["Brand", "make"], ["Model", "model"], ["Model year", "year"], ["Variant", "variant"],
  ["Listed price", "price", (value) => `PKR ${number.format(value)}`],
  ["Condition", "condition"], ["Mileage", "mileage", (value) => `${number.format(value)} km`],
  ["Location", "city"], ["Engine capacity", "engineCapacity", (value) => `${number.format(value)} cc`],
  ["Fuel type", "fuelType"], ["Transmission", "transmission"], ["Body type", "bodyType"],
  ["Regional specification", "regionalSpec"],
  ["Battery range", "batteryRange", (value) => `${number.format(value)} km`],
  ["Motor power", "motorPower", (value) => `${number.format(value)} W`],
  ["Listed on", "createdAt", (value) => date.format(new Date(value))], ["Listing status", "status"],
];

function hasValue(value) {
  return value != null && (typeof value !== "string" || !/^(?:n\/a|not available)?$/i.test(value.trim()));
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

export default function CarCompare() {
  const [params, setParams] = useSearchParams();
  const savedIds = useCompareSelection();
  const ids = params.has("ids") ? parseCompareIds(params.get("ids")) : savedIds;
  const showResults = params.get("show") === "1" && ids.length >= 2;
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
  const matches = api.useGetComparisonListingsQuery(search, { skip: ids.length === 3 });
  const selected = api.useGetComparisonListingsQuery({ ids: ids.join(",") }, {
    skip: !ids.length,
    refetchOnMountOrArgChange: true,
  });
  const cars = selected.currentData?.listings || [];
  const unavailable = selected.currentData?.unavailableIds || [];
  const resultsReady = showResults && !selected.isFetching && !selected.isError && cars.length >= 2;

  function updateSelection(next) {
    setCompareSelection(next);
    setParams(compareSearch(next), { replace: true });
  }

  return (
    <div className="min-h-screen bg-gray-50 px-4 py-10 text-gray-950 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-7">
        <header>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Compare Car Listings</h1>
          <p className="mt-2 max-w-2xl text-gray-600">Compare prices, mileage, and specifications side by side for two or three active Sello listings.</p>
        </header>

        <section aria-labelledby="compare-selection" className="space-y-5 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-6">
          <h2 id="compare-selection" className="text-xl font-semibold">Selected vehicles ({ids.length}/3)</h2>
          {!ids.length && <p className="text-gray-600">Start by searching for a vehicle below. You can also add vehicles while browsing <Link className="underline" to="/listings">listings</Link>.</p>}
          {!!ids.length && (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {ids.map((id) => {
                const car = cars.find((listing) => listing._id === id);
                return (
                  <li key={id} className="flex flex-col justify-between gap-3 rounded-xl border border-gray-200 p-3">
                    <div className="flex items-center gap-3">
                      {car ? <ListingSummary car={car} /> : (
                        <span role="status">{unavailable.includes(id) ? "This listing is no longer available. Remove it to choose another vehicle." : selected.isError ? "Listing could not be checked." : "Checking listing…"}</span>
                      )}
                    </div>
                    <button type="button" className="self-start text-sm font-semibold underline" aria-label={car ? `Remove ${getName(car)}` : "Remove listing"} onClick={() => updateSelection(ids.filter((entry) => entry !== id))}>Remove</button>
                  </li>
                );
              })}
            </ul>
          )}
          {ids.length < 3 && (
            <fieldset>
              <legend className="font-semibold">Find a vehicle</legend>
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
                <ul aria-label="Matching listings" className="mt-3 max-h-80 divide-y overflow-y-auto rounded-lg border border-gray-200">
                  {!matches.currentData?.listings.length && <li className="p-3 text-sm text-gray-600">No active listings match your search.</li>}
                  {matches.currentData?.listings.map((car) => (
                    <li key={car._id}>
                      <button type="button" disabled={ids.includes(car._id)} onClick={() => updateSelection([...ids, car._id])} className="flex w-full items-center gap-3 p-3 text-left hover:bg-gray-50 disabled:bg-amber-50">
                        <ListingSummary car={car} />
                        <span className="ml-auto text-sm font-semibold">{ids.includes(car._id) ? "Selected" : "Add"}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </fieldset>
          )}
          {selected.isError && <p role="alert">Could not check the selected listings. <button type="button" className="underline" onClick={selected.refetch}>Try again</button></p>}
          <button type="button" disabled={cars.length < 2 || selected.isFetching || selected.isError} className="rounded-lg bg-primary-500 px-6 py-3 font-bold text-gray-950 hover:bg-primary-600 disabled:opacity-50" onClick={() => {
            selected.refetch();
            setParams(compareSearch(ids, true));
          }}>Compare</button>
          {showResults && selected.isFetching && <p role="status">Checking the latest listing details…</p>}
        </section>

        {resultsReady && (
          <section aria-labelledby="compare-results" className="min-w-0 space-y-3 overflow-hidden">
            <h2 id="compare-results" className="text-2xl font-bold">Comparison results</h2>
            <div role="region" aria-label="Vehicle comparison table" tabIndex={0} className="max-w-full overflow-x-auto rounded-2xl border border-gray-200 bg-white shadow-sm [contain:paint]">
              <table className="w-full border-separate border-spacing-0 text-left text-sm">
                <thead>
                  <tr>
                    <th scope="col" className="sticky left-0 z-10 min-w-24 border-b border-r bg-gray-100 p-3 align-bottom sm:min-w-40">Vehicle</th>
                    {cars.map((car) => (
                      <th scope="col" key={car._id} className="min-w-44 border-b p-3 align-top sm:min-w-52">
                        <ListingImage car={car} className="aspect-video w-full" />
                        <span className="mt-2 block">{getName(car)}</span>
                        <span className="block">{getPrice(car)}</span>
                        <Link to={buildCarUrl(car)} className="mt-2 inline-block underline underline-offset-2">View Listing<span className="sr-only"> for {getName(car)}</span></Link>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {comparisonRows.filter(([, key]) => cars.some((car) => hasValue(car[key]))).map(([label, key, format]) => (
                    <tr key={key} className="even:bg-gray-50">
                      <th scope="row" className="sticky left-0 z-10 border-b border-r bg-gray-100 p-3 font-semibold">{label}</th>
                      {cars.map((car) => (
                        <td key={car._id} className="border-b p-3">{hasValue(car[key]) ? format ? format(car[key]) : car[key] : missing}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
        <section className="space-y-2 rounded-2xl border border-gray-200 bg-white p-4 sm:p-6">
          <h2 className="text-xl font-semibold">{compareGuide.title}</h2>
          <p className="max-w-3xl text-gray-600">{compareGuide.description}</p>
        </section>
      </div>
    </div>
  );
}
