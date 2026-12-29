import React from "react";
import { Link } from "react-router-dom";

/** Common searches as real links, then every vehicle category. */
const TYPES = [
  ["Automatic Cars", "/search-results?transmission=Automatic"], ["SUVs", "/search-results?bodyType=SUV"], ["Electric Cars", "/search-results?fuelType=Electric"],
  ["New Arrivals", "/search-results?condition=new"], ["Petrol", "/search-results?fuelType=Petrol"], ["Diesel", "/search-results?fuelType=Diesel"],
  ["Bikes", "/listings/bikes"], ["E-Bikes", "/listings/e-bikes"], ["Vans", "/listings/vans"], ["Trucks", "/listings/trucks"], ["Buses", "/listings/buses"], ["Farm", "/listings/farm"],
];

const NeedInspiration = () => (
  <div className=" max-w-8xl mx-auto px-3 sm:px-4 md:px-6 lg:px-8 py-12">
    <h2 className="md:text-4xl text-2xl font-medium">Or Browse By Types</h2>
    <div className="mt-4 flex gap-4 flex-wrap">
      {TYPES.map(([name, to]) => (
        <Link key={name} to={to} className="md:text-base text-[#0B0C1E] hover:bg-primary-500 hover:text-white ease-out transition-all text-lg bg-white px-5 py-2 rounded-lg shadow-md hover:shadow-lg">
          {name}
        </Link>
      ))}
    </div>
  </div>
);

export default NeedInspiration;
