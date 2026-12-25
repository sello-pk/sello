import Settings from "../models/settingsModel.js";

export const inspectionSettingsKey = "inspectionMarketplace";
// Vehicle types already used by the SELLO vehicle catalogue.
export const inspectionVehicleTypes = ["Car", "Van", "Truck", "Bus", "Bike", "E-bike", "Farm"];
const emptySettings = {
  commission: null, serviceChargePaisas: 0, noShowMinutes: 30, vehicleCategories: ["Car"], services: [], offers: [],
};
const invalid = (message) => { throw Object.assign(new Error(message), { status: 400 }); };
const maxPaisas = 100000000;
const whole = (value, min, max, message) =>
  Number.isSafeInteger(value) && value >= min && value <= max ? value : invalid(message);
const text = (value, max, message) => {
  const result = typeof value === "string" ? value.trim() : "";
  return result && result.length <= max ? result : invalid(message);
};
const rowId = (value) => typeof value === "string" && /^[\w-]{8,64}$/.test(value) ? value : invalid("Reload the page and try again.");

export const loadInspectionSettings = async (session = null) => ({
  ...emptySettings, ...(await Settings.findOne({ key: inspectionSettingsKey }).session(session).lean())?.value,
});

export const parseInspectionCommission = (input) => {
  if (input == null) return null;
  if (input.type === "percent") {
    return { type: "percent", basisPoints: whole(input.basisPoints, 0, 10000, "Enter a commission between 0% and 100%.") };
  }
  if (input.type === "fixed") {
    return { type: "fixed", amountPaisas: whole(input.amountPaisas, 0, maxPaisas, "Enter a fixed commission between PKR 0 and PKR 1,000,000.") };
  }
  return invalid("Choose a percentage or a fixed PKR commission.");
};

export const parseInspectionSettings = (input = {}) => {
  const { services, offers, vehicleCategories } = input;
  if (![services, offers, vehicleCategories].every(Array.isArray) || services.length > 50 || offers.length > 100) invalid("Enter valid inspection settings.");
  const categories = [...new Set(vehicleCategories)];
  if (!categories.length || categories.some((name) => !inspectionVehicleTypes.includes(name))) invalid("Choose at least one vehicle category.");
  const parsedServices = services.map((row) => {
    const name = text(row?.name, 100, "Enter a name for each inspection service.");
    const minPaisas = whole(row.minPaisas, 1, maxPaisas, `Enter a minimum price for ${name}.`);
    const maximum = whole(row.maxPaisas, minPaisas, maxPaisas, `The maximum price for ${name} must be at least the minimum price.`);
    if (!Array.isArray(row.checklist) || row.checklist.length > 60) invalid(`Enter up to 60 checklist items for ${name}.`);
    const checklist = [...new Set(row.checklist.map((item) => text(item, 120, "Checklist items must be 1 to 120 characters.")))];
    return { id: rowId(row.id), name, minPaisas, maxPaisas: maximum, checklist, active: row.active !== false };
  });
  if (new Set(parsedServices.map((row) => row.id)).size !== parsedServices.length) invalid("Reload the page and try again.");
  const parsedOffers = offers.map((row) => {
    const name = text(row?.name, 80, "Enter a name for each offer.");
    if (!["percent", "fixed", "special", "free"].includes(row.type)) invalid(`Choose the offer type for ${name}.`);
    const value = row.type === "free" ? 0 : whole(row.value, 1, row.type === "percent" ? 9999 : maxPaisas,
      `Enter a valid value for ${name}. Use the Free type for a free inspection.`);
    const startsAt = new Date(row.startsAt);
    const endsAt = new Date(row.endsAt);
    if (!Number.isFinite(+startsAt) || !Number.isFinite(+endsAt) || endsAt <= startsAt) invalid(`Enter valid start and end dates for ${name}.`);
    if (row.provider && !/^[a-f\d]{24}$/i.test(row.provider)) invalid(`Choose a valid provider for ${name}.`);
    return { id: rowId(row.id), name, type: row.type, value, startsAt, endsAt, provider: row.provider || null, active: row.active !== false };
  });
  return {
    commission: parseInspectionCommission(input.commission),
    serviceChargePaisas: whole(input.serviceChargePaisas, 0, maxPaisas, "Enter a service charge between PKR 0 and PKR 1,000,000."),
    noShowMinutes: whole(input.noShowMinutes, 0, 1440, "Enter a no-show waiting time between 0 and 1440 minutes."),
    vehicleCategories: categories, services: parsedServices, offers: parsedOffers,
  };
};

// A provider's own rate wins. Otherwise the Admin default applies. Older records
// have no mode, so a rate that was entered for them counts as their own rate.
export const inspectionCommission = (provider, settings) => {
  const mode = provider.commissionMode || (provider.commissionFixedPaisas != null ? "fixed" : provider.commissionBasisPoints > 0 ? "percent" : "default");
  if (mode === "fixed") return { type: "fixed", amountPaisas: provider.commissionFixedPaisas ?? 0, source: "provider" };
  if (mode === "percent") return { type: "percent", basisPoints: provider.commissionBasisPoints ?? 0, source: "provider" };
  return { ...(settings.commission || { type: "percent", basisPoints: 0 }), source: "default" };
};

const offerPrice = (price, offer) => {
  if (offer.type === "free") return 0;
  if (offer.type === "percent") return Math.max(1, price - Math.round(price * offer.value / 10000));
  return offer.type === "fixed" ? Math.max(1, price - offer.value) : offer.value;
};

/** The single place that decides an inspection price. Customers see totalPaisas only. */
export const inspectionPrice = (provider, service, settings = emptySettings, now = new Date()) => {
  const listPaisas = service.pricePaisas;
  if (!Number.isSafeInteger(listPaisas) || listPaisas < 1) {
    throw Object.assign(new Error("Set a price for this inspection service first."), { status: 409 });
  }
  const best = settings.offers
    .filter((offer) => offer.active && new Date(offer.startsAt) <= now && new Date(offer.endsAt) > now &&
      (!offer.provider || String(offer.provider) === String(provider._id)))
    .map((offer) => ({ offer, price: offerPrice(listPaisas, offer) }))
    .filter(({ price }) => price < listPaisas)
    .sort((a, b) => a.price - b.price)[0];
  const price = best?.price ?? listPaisas;
  const serviceChargePaisas = price ? settings.serviceChargePaisas : 0;
  const taxPaisas = Math.round(price * (provider.taxBasisPoints || 0) / 10000);
  const commission = inspectionCommission(provider, settings);
  const requested = commission.type === "fixed" ? commission.amountPaisas : Math.round(price * commission.basisPoints / 10000);
  // The SELLO office has no partner to pay, so SELLO keeps the whole price.
  const available = price - taxPaisas;
  const commissionPaisas = provider.kind === "okara_office" ? available : Math.min(price ? requested : 0, available);
  return {
    totalPaisas: price + serviceChargePaisas, listPaisas: listPaisas + settings.serviceChargePaisas, offerName: best?.offer.name,
    pricePaisas: price, serviceChargePaisas, commissionPaisas, taxPaisas, providerPayablePaisas: available - commissionPaisas,
    commissionRate: commission,
  };
};

export const inspectionServiceRule = (service, settings) => settings.services.find((rule) => rule.id === service.category);
