/**
 * The extra listing details of each vehicle type, in one list. The server checks them and the browser shows them, so both read this file.
 * Every field is optional. A missing value is never replaced by a guess, and mileage is never read as working hours.
 */
export const COMMERCIAL_FIELDS = {
  hoursUsed: { label: "Hours used", types: ["Farm"], kind: "number", whole: true, min: 0, max: 200000, unit: "hours", example: "For example, 2500" },
  equipmentType: { label: "Equipment type", types: ["Farm"], kind: "choice", options: ["Tractor", "Harvester", "Thresher", "Plough or cultivator", "Sprayer", "Trolley", "Other"] },
  implements: { label: "Implements included", types: ["Farm"], kind: "text", max: 300, example: "For example, rotavator and trolley" },
  equipmentCapacity: { label: "Equipment capacity", types: ["Farm"], kind: "text", max: 100, example: "For example, 85 HP or 5 tons" },
  payloadTons: { label: "Payload", types: ["Truck"], kind: "number", min: 0.1, max: 200, unit: "tons", example: "For example, 7.5" },
  seatingCapacity: { label: "Seating capacity", types: ["Car", "Bus", "Van"], kind: "number", whole: true, min: 1, max: 100, unit: "seats", example: "For example, 5" },
  permitAvailable: { label: "Route permit available", types: ["Bus"], kind: "choice", options: ["Yes", "No"] },
  routePermitDetails: { label: "Route and permit details", types: ["Bus"], kind: "text", max: 200, example: "For example, Lahore to Okara, valid until June 2027" },
  cargoCapacityKg: { label: "Cargo capacity", types: ["Van"], kind: "number", whole: true, min: 1, max: 20000, unit: "kg", example: "For example, 800" },
};
export const COMMERCIAL_FIELD_NAMES = Object.keys(COMMERCIAL_FIELDS);
export const commercialFieldsFor = (vehicleType) => COMMERCIAL_FIELD_NAMES.filter((name) => COMMERCIAL_FIELDS[name].types.includes(vehicleType));
/** Lists of body types exist for these. Cars keep the body type they had. */
export const BODY_TYPE_VEHICLES = ["Truck", "Bus", "Van"];

const empty = (value) => value === undefined || value === null || String(value).trim() === "";

/**
 * Reads the fields that belong to this vehicle type. An empty value clears the saved one. A field that was not sent stays as it is.
 * Returns { values } or { problem } with a message for the customer.
 */
export const readCommercialFields = (vehicleType, body = {}) => {
  const values = {};
  for (const name of commercialFieldsFor(vehicleType)) {
    if (!Object.hasOwn(body, name)) continue;
    const field = COMMERCIAL_FIELDS[name], raw = Array.isArray(body[name]) ? body[name][0] : body[name];
    if (empty(raw)) { values[name] = null; continue; }
    if (field.kind === "number") {
      const number = Number(raw);
      if (!Number.isFinite(number) || (field.whole && !Number.isInteger(number)) || number < field.min || number > field.max) {
        return { problem: `${field.label} must be a ${field.whole ? "whole " : ""}number from ${field.min} to ${field.max.toLocaleString("en-US")} ${field.unit}.` };
      }
      values[name] = number;
    } else {
      const text = String(raw).trim();
      if (field.kind === "choice" && !field.options.includes(text)) return { problem: `Choose a listed value for ${field.label}.` };
      if (field.max && text.length > field.max) return { problem: `${field.label} can have up to ${field.max} characters.` };
      values[name] = text;
    }
  }
  return { values };
};

export const showCommercialValue = (name, value) => {
  const { kind, unit } = COMMERCIAL_FIELDS[name];
  return kind === "number" ? `${Number(value).toLocaleString("en-US")} ${Number(value) === 1 ? unit.replace(/s$/, "") : unit}` : String(value);
};

/** Only what the seller really saved, for this vehicle type: [{ name, label, value }]. */
export const commercialFacts = (vehicle) => commercialFieldsFor(vehicle?.vehicleType || "Car")
  .filter((name) => !empty(vehicle?.[name]))
  .map((name) => ({ name, label: COMMERCIAL_FIELDS[name].label, value: showCommercialValue(name, vehicle[name]) }));

/**
 * One short text for cards. Farm vehicles show their saved working hours. An old farm advert that only has kilometres still shows those kilometres,
 * with the unit km. Nothing saved gives an empty text, never "0 km".
 */
export const usageLabel = (vehicle) => {
  if (vehicle?.vehicleType === "Farm") {
    if (!empty(vehicle.hoursUsed)) return showCommercialValue("hoursUsed", vehicle.hoursUsed);
    return Number(vehicle.mileage) > 0 ? `${Number(vehicle.mileage).toLocaleString("en-US")} km` : "";
  }
  // The database fills in 0 when no mileage was entered. Only a new vehicle really has 0 km.
  if (empty(vehicle?.mileage) || (Number(vehicle.mileage) === 0 && vehicle.condition !== "New")) return "";
  return Number.isNaN(Number(vehicle.mileage)) ? String(vehicle.mileage) : `${Number(vehicle.mileage).toLocaleString("en-US")} km`;
};
/** For "low to high" sorting: hours for farm vehicles, kilometres for the others. A farm advert without hours comes last. */
export const usageNumber = (vehicle) => vehicle?.vehicleType === "Farm" ? (empty(vehicle.hoursUsed) ? Infinity : Number(vehicle.hoursUsed)) : Number(vehicle?.mileage) || 0;

/** The filters of each field in a search address: a range for numbers, one value for a choice. Free text is found by the search box. */
export const commercialFilterKeys = Object.entries(COMMERCIAL_FIELDS).flatMap(([name, { kind }]) => kind === "number" ? [`${name}Min`, `${name}Max`] : kind === "choice" ? [name] : []);
/** The same rules for the search page and for saved searches. */
export const commercialFilter = (query = {}) => {
  const filter = {};
  for (const [name, { kind, options }] of Object.entries(COMMERCIAL_FIELDS)) {
    if (kind === "choice") {
      const chosen = [].concat(query[name] ?? []).filter((value) => options.includes(value));
      if (chosen.length) filter[name] = { $in: chosen };
    } else if (kind === "number") {
      const [min, max] = [query[`${name}Min`], query[`${name}Max`]].map((value) => empty(value) ? NaN : Number(value));
      if (Number.isFinite(min) || Number.isFinite(max)) filter[name] = { $type: "number", ...(Number.isFinite(min) && { $gte: min }), ...(Number.isFinite(max) && { $lte: max }) };
    }
  }
  return filter;
};
/** Empty values for a new form, and the saved values of a listing for an edit form. */
export const commercialFormValues = (vehicle = {}) => Object.fromEntries(COMMERCIAL_FIELD_NAMES.map((name) => [name, empty(vehicle[name]) ? "" : String(vehicle[name])]));
/** The filters that belong to this vehicle type and have a value. */
export const activeCommercialFilters = (vehicleType, values = {}) => Object.fromEntries(commercialFieldsFor(vehicleType)
  .flatMap((name) => COMMERCIAL_FIELDS[name].kind === "number" ? [`${name}Min`, `${name}Max`] : [name]).filter((key) => commercialFilterKeys.includes(key) && !empty(values[key])).map((key) => [key, values[key]]));
export const compareUsage = (a, b) => { const [x, y] = [usageNumber(a), usageNumber(b)]; return x === y ? 0 : x < y ? -1 : 1; };
