import React from "react";
import { Link } from "react-router-dom";
import { useGetCitySummaryQuery } from "../../redux/services/api";
import { cityGuides } from "../../utils/listingsSeo";

const money = (value) => `PKR ${Number(value).toLocaleString("en-US")}`;
const TYPE_WORDS = { Car: ["car", "cars"], Bike: ["bike", "bikes"], "E-bike": ["e-bike", "e-bikes"], Van: ["van", "vans"], Truck: ["truck", "trucks"], Bus: ["bus", "buses"], Farm: ["farm vehicle", "farm vehicles"] };
const list = (parts) => parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0];
const card = "rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-8";
const link = "font-semibold text-primary-600 underline underline-offset-2 hover:text-primary-500";

/** What SELLO really has in this city today, one useful fact about the city, and the cities next to it. */
const CityLandingContent = ({ citySlug }) => {
  const guide = cityGuides[citySlug];
  const { data } = useGetCitySummaryQuery(guide.name, { refetchOnMountOrArgChange: true });
  const priced = (data?.models || []).filter((row) => row.from);
  return (
    <section className="mx-auto max-w-5xl space-y-6 px-4 py-10 text-gray-700 sm:px-6 lg:px-8" aria-label={`About vehicles in ${guide.name}`}>
      {data && <div className={card}>
        <h2 className="mb-3 text-2xl font-bold text-gray-900">Vehicles for sale in {guide.name} today</h2>
        {data.total > 0
          ? <p>SELLO has {data.total} {data.total === 1 ? "vehicle" : "vehicles"} for sale in {guide.name}: {list(data.types.map(({ name, count }) => `${count} ${(TYPE_WORDS[name] || [name, name])[count === 1 ? 0 : 1]}`))}.
            {data.makes.length > 1 && ` Most of the cars are from ${list(data.makes.slice(0, 3).map(({ name }) => name))}.`}</p>
          : <p>SELLO has no vehicle for sale in {guide.name} at the moment. {guide.nearby.length ? "Look in the nearby cities below." : <Link className={link} to="/listings">See all vehicles in Pakistan.</Link>}</p>}
        {priced.length > 0 && <>
          <table className="mt-5 w-full text-left text-sm sm:text-base">
            <caption className="mb-2 text-left font-semibold text-gray-900">Asking prices on SELLO now</caption>
            <thead><tr className="border-b border-gray-200 text-gray-900"><th scope="col" className="py-2 pr-3">Car</th><th scope="col" className="py-2 pr-3">Listed</th><th scope="col" className="py-2">Price</th></tr></thead>
            <tbody>{priced.map((row) => <tr key={row.name} className="border-b border-gray-100 last:border-0">
              <td className="py-2.5 pr-3 font-medium text-gray-900">{row.name}</td><td className="py-2.5 pr-3">{row.count}</td>
              <td className="py-2.5">{row.from === row.to ? money(row.from) : `${money(row.from)} to ${money(row.to)}`}</td></tr>)}</tbody>
          </table>
          <p className="mt-3 text-sm text-gray-600">These are the prices sellers ask, not a valuation. They change when listings change.</p>
        </>}
      </div>}
      <div className={card}>
        <h2 className="mb-3 text-2xl font-bold text-gray-900">Buying in {guide.name}</h2>
        <p>{guide.about}</p>
        <p className="mt-3">Before you pay, check the registration record. <Link className={link} to={`/vehicle-verification/${guide.verify}`}>See how to check a vehicle registered in {guide.province}</Link>.</p>
        {guide.nearby.length > 0 && <p className="mt-3">Nearby cities: {guide.nearby.map((slug, index) => <React.Fragment key={slug}>{index > 0 && ", "}<Link className={link} to={`/used-cars/${slug}`}>{cityGuides[slug].name}</Link></React.Fragment>)}.</p>}
      </div>
    </section>
  );
};

export default CityLandingContent;
