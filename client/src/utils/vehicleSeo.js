/**
 * What a vehicle page says about itself: title, description, structured data and the plain HTML for the first answer.
 * The website, the build and the server all read this file, so one vehicle always has the same words everywhere.
 */
import { commercialFacts, usageLabel } from "./commercialFields.js";
import { SOCIAL_SAME_AS } from "../config/socialLinks.js";
import { brandName, buildCarUrl, buildListingsSearchUrl } from "./urlBuilders.js";

const SITE = "https://sello.pk";
const text = (value) => { const clean = String(value ?? "").replace(/\s+/g, " ").trim(); return /^(n\/a|null|undefined)$/i.test(clean) ? "" : clean; };
const money = (value) => Number(value) > 0 ? `PKR ${Number(value).toLocaleString("en-US")}` : "";
const number = (value) => { const found = String(value ?? "").replace(/,/g, "").match(/\d+(\.\d+)?/); return found && Number(found[0]) > 0 ? Number(found[0]) : undefined; };
const absolute = (url) => !url || typeof url !== "string" ? "" : /^https?:\/\//i.test(url) ? url : url.startsWith("//") ? `https:${url}` : `${SITE}${url.startsWith("/") ? "" : "/"}${url}`;
const isSold = (car) => Boolean(car.isSold || car.status === "sold");
const electricBike = (car) => car.vehicleType === "E-bike";

/** The number of the advert. It keeps two adverts for the same kind of vehicle apart. */
export const vehicleNumber = (car) => String(car?._id || "").slice(-6).toUpperCase();

/** "Used Honda Civic 2016 for sale in Okara", or "Used Honda Civic 2016, sold in Okara". */
export const vehicleHeading = (car) => {
  const name = [car.condition, car.make, car.model, car.year].map(text).filter(Boolean).join(" ") || "Vehicle";
  const city = text(car.city);
  return isSold(car) ? `${name}, sold${city ? ` in ${city}` : ""}` : `${name} for sale${city ? ` in ${city}` : ""}`;
};
export const vehicleImages = (car) => (Array.isArray(car.images) ? car.images : []).map(absolute).filter(Boolean);
export const vehicleImageAlt = (car, index = 0) => `${vehicleHeading(car)}, photo ${index + 1}`;

/** Only what the seller really saved. An empty field is left out, never guessed. */
export const vehicleFacts = (car) => {
  const twoWheels = ["Bike", "E-bike"].includes(car.vehicleType), engine = number(car.engineCapacity);
  return [
    ["Price", money(car.price)], ["Make", text(car.make)], ["Model", text(car.model)], ["Variant", text(car.variant)], ["Year", text(car.year)],
    ["Condition", text(car.condition)], ["Vehicle type", text(car.vehicleType)], ["City", text(car.city)],
    ...(car.vehicleType === "Farm" && Number(car.hoursUsed) >= 0 && car.hoursUsed != null ? [] : [["Mileage", usageLabel(car)]]),
    ["Fuel", electricBike(car) ? "" : text(car.fuelType)], ["Transmission", twoWheels ? "" : text(car.transmission)],
    ["Engine", engine && !electricBike(car) ? `${engine.toLocaleString("en-US")} cc` : ""], ["Body type", twoWheels ? "" : text(car.bodyType)],
    ["Battery range", electricBike(car) && number(car.batteryRange) ? `${number(car.batteryRange)} km` : ""],
    ["Motor power", electricBike(car) && number(car.motorPower) ? `${number(car.motorPower)} W` : ""],
    ["Exterior colour", text(car.colorExterior)], ["Interior colour", twoWheels ? "" : text(car.colorInterior)],
    ...commercialFacts(car).map(({ label, value }) => [label, value]),
  ].filter(([, value]) => value);
};

export const vehicleSeo = (car) => {
  const heading = vehicleHeading(car), price = money(car.price), sold = isSold(car);
  const start = `${heading}.${price ? ` ${sold ? "Listed at" : "Price"} ${price}.` : ""}`;
  const end = `${sold ? "See similar vehicles" : "See photos and contact the seller"} on Sello.pk. Ad ${vehicleNumber(car)}.`;
  // The important details first. The last ones are left out when the text gets too long for Google.
  const details = [usageLabel(car), ...vehicleFacts(car).filter(([label]) => ["Engine", "Transmission", "Fuel", "Battery range", "Motor power", "Exterior colour", "Variant"].includes(label)).map(([, value]) => value)].filter(Boolean);
  const write = (list) => [start, list.length ? `${list.join(", ")}.` : "", end].filter(Boolean).join(" ");
  while (details.length && write(details).length > 158) details.pop();
  const name = [car.make, car.model, car.year].map(text).filter(Boolean).join(" ").toLowerCase(), city = text(car.city).toLowerCase();
  return {
    title: `${heading}${price ? `, ${price}` : ""} | Sello`,
    description: write(details),
    keywords: [`${name} for sale`, `used ${name}`, city && `${name} ${city}`].filter(Boolean).join(", "),
    image: vehicleImages(car)[0] || "",
    canonical: `${SITE}${buildCarUrl(car)}`,
  };
};

const FUELS = [["hybrid", "Hybrid"], ["electric", "Electric"], ["diesel", "Diesel"], ["petrol", "Gasoline"], ["gasoline", "Gasoline"]];
/** Structured data of the listing. It says only what the visitor can also see on the page. */
export const vehicleGraph = (car) => {
  const { canonical: url, description } = vehicleSeo(car), name = text(car.title) || vehicleHeading(car), images = vehicleImages(car);
  const twoWheels = /e-?bike|bike|scooter|motorcycle/i.test(car.vehicleType || ""), engine = number(car.engineCapacity), km = car.vehicleType === "Farm" ? undefined : number(car.mileage);
  const fuel = text(car.fuelType), gear = text(car.transmission), dealer = ["dealer", "dealership"].includes(String(car.postedBy?.role || car.ownerType || "").toLowerCase());
  const seller = text(car.postedBy?.name);
  return { "@context": "https://schema.org", "@graph": [
    { "@type": "WebSite", "@id": `${SITE}/#website`, url: SITE, name: "Sello.pk",
      publisher: { "@type": "AutomotiveBusiness", "@id": `${SITE}/#organization`, name: "Sello.pk", url: SITE, logo: `${SITE}/logo.png`, sameAs: SOCIAL_SAME_AS } },
    { "@type": "BreadcrumbList", "@id": `${url}#breadcrumb`, itemListElement: [["Home", SITE], ["Cars", `${SITE}/listings`], ...(text(car.make) ? [[brandName(car.make), `${SITE}${buildListingsSearchUrl({ make: car.make })}`]] : []), [name, url]].map(([label, item], index) => ({ "@type": "ListItem", position: index + 1, name: label, item })) },
    { "@type": "WebPage", "@id": `${url}#webpage`, url, name, description, isPartOf: { "@id": `${SITE}/#website` }, breadcrumb: { "@id": `${url}#breadcrumb` }, inLanguage: "en-PK",
      ...(images[0] && { primaryImageOfPage: { "@type": "ImageObject", url: images[0], caption: vehicleImageAlt(car) } }) },
    { "@type": twoWheels ? "Motorcycle" : "Car", "@id": `${url}#car`, name, url, description, sku: String(car._id),
      image: images.length ? images : undefined, brand: text(car.make) ? { "@type": "Brand", name: text(car.make) } : undefined, model: text(car.model) || undefined,
      vehicleModelDate: car.year ? String(car.year) : undefined, vehicleConfiguration: text(car.variant) || undefined, color: text(car.colorExterior) || undefined,
      vehicleEngine: engine && !electricBike(car) ? { "@type": "EngineSpecification", engineDisplacement: { "@type": "QuantitativeValue", value: engine, unitCode: "CMQ" } } : undefined,
      fuelType: FUELS.find(([word]) => fuel.toLowerCase().includes(word))?.[1] || fuel || undefined,
      vehicleTransmission: twoWheels ? undefined : /auto/i.test(gear) ? "Automatic" : /manual/i.test(gear) ? "Manual" : gear || undefined,
      mileageFromOdometer: km ? { "@type": "QuantitativeValue", value: Math.round(km), unitCode: "KMT" } : undefined,
      itemCondition: `https://schema.org/${/^new$/i.test(car.condition || "") ? "New" : "Used"}Condition`,
      offers: Number(car.price) > 0 ? { "@type": "Offer", price: String(car.price), priceCurrency: "PKR", url,
        availability: `https://schema.org/${isSold(car) ? "SoldOut" : car.saleInProgress ? "Reserved" : car.status === "expired" ? "OutOfStock" : "InStock"}`,
        ...(car.expiryDate && { priceValidUntil: new Date(car.expiryDate).toISOString().slice(0, 10) }),
        ...(text(car.city) && { areaServed: { "@type": "AdministrativeArea", name: text(car.city) } }),
        ...(seller && { seller: { "@type": dealer ? "AutoDealer" : "Person", name: seller } }) } : undefined },
  ] };
};

const escape = (value) => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** The page as plain HTML, for a vehicle that has no prepared file yet. The app takes its place as soon as it has loaded. */
export const vehicleArticle = (car) => {
  const images = vehicleImages(car).slice(0, 4), title = text(car.title), about = String(car.description || "").trim();
  return `<main class="mx-auto max-w-5xl px-4 py-6"><nav class="text-sm text-gray-600"><a href="/">Home</a> / <a href="/listings">Cars</a>${text(car.make) ? ` / <a href="${escape(buildListingsSearchUrl({ make: car.make }))}">${escape(brandName(car.make))}</a>` : ""}${text(car.city) ? ` / <a href="${escape(buildListingsSearchUrl({ city: car.city }))}">${escape(text(car.city))}</a>` : ""}</nav>
<article><h1 class="mt-3 text-2xl font-bold text-gray-900">${escape(vehicleHeading(car))}</h1>${title ? `<p class="mt-1 text-gray-700" dir="auto">${escape(title)}</p>` : ""}
<div class="mt-4 grid gap-3 sm:grid-cols-2">${images.map((url, index) => `<img src="${escape(url)}" alt="${escape(vehicleImageAlt(car, index))}" width="800" height="600" class="w-full rounded-lg object-cover"${index ? ' loading="lazy"' : ""}>`).join("")}</div>
<h2 class="mt-6 text-xl font-bold text-gray-900">Details</h2><ul class="mt-2 grid gap-1 sm:grid-cols-2">${vehicleFacts(car).map(([label, value]) => `<li>${escape(label)}: <strong>${escape(value)}</strong></li>`).join("")}</ul>
${about ? `<h2 class="mt-6 text-xl font-bold text-gray-900">Description</h2><p class="mt-2 whitespace-pre-line" dir="auto">${escape(about)}</p>` : ""}
<p class="mt-4 text-sm text-gray-600">Ad ${vehicleNumber(car)}</p></article></main>`;
};
