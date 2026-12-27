import mongoose from "mongoose";
import { InspectionReportPhoto, MarketplaceInspectionBooking as Booking } from "../models/inspectionMarketplaceModel.js";
import { getIdentityImageType } from "./profileVerificationRules.js";

const pngCrcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) {
    value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  }
  return value;
});

export const getInspectionReportPhotoType = (bytes) => {
  const type = getIdentityImageType(bytes);
  if (type !== "image/png") return type;

  let hasImageData = false;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(offset);
    const end = offset + 8 + length;
    if (end + 4 > bytes.length) return null;
    let crc = 0xffffffff;
    for (let index = offset + 4; index < end; index++) {
      crc = (crc >>> 8) ^ pngCrcTable[(crc ^ bytes[index]) & 0xff];
    }
    if ((~crc >>> 0) !== bytes.readUInt32BE(end)) return null;
    const chunk = bytes.toString("ascii", offset + 4, offset + 8);
    if (chunk === "IDAT" && length) hasImageData = true;
    if (chunk === "IEND") return hasImageData && length === 0 && end + 4 === bytes.length ? type : null;
    offset = end + 4;
  }
  return null;
};

export const reportPhotos = async (booking) => (await InspectionReportPhoto.find({ booking: booking._id, _id: { $in: booking.report.photos || [] } })
  .select("contentType +bytes")).map((photo) => ({ contentType: photo.contentType, base64: photo.bytes.toString("base64") }));

/** The drawn signature of a finished report. Reports made before signatures have none. */
export const reportSignature = async (booking) => {
  const row = booking.report?.signature && await InspectionReportPhoto.findOne({ booking: booking._id, _id: booking.report.signature }).select("contentType +bytes");
  return row ? { contentType: row.contentType, base64: row.bytes.toString("base64") } : undefined;
};

/** A completed report as another person may see it: findings and checks, never the customer's details. */
export const sharedReportView = async (bookingId, { identifiers = false, photos = false } = {}) => {
  const booking = await Booking.findOne({ _id: bookingId, status: "completed", "report.completedAt": { $exists: true } })
    .select("source vehicle report customer contact visitAddress directCustomer").populate("customer", "name email phone").lean();
  if (!booking) return null;
  const privateValues = [booking.customer?.name, booking.customer?.email, booking.customer?.phone,
    booking.contact?.name, booking.contact?.phone, booking.visitAddress, booking.directCustomer?.name, booking.directCustomer?.phone, booking.directCustomer?.email].filter((value) => typeof value === "string" && value.length >= 2);
  const scrub = (value) => {
    let text = typeof value === "string" ? value : "";
    for (const value of privateValues) text = text.replace(new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), "[private]");
    return text.replace(/https?:\/\/\S+|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b\d{5}-\d{7}-\d\b|\+?\d[\d ()-]{9,}\d/gi, "[private]");
  };
  const vehicle = Object.fromEntries(["category", "make", "model", "variant", "year", "mileage"].map((key) =>
    [key, typeof booking.vehicle?.[key] === "string" ? scrub(booking.vehicle[key]) : booking.vehicle?.[key]]));
  if (identifiers) {
    vehicle.registration = scrub(booking.vehicle?.registration);
    vehicle.vin = scrub(booking.vehicle?.vin);
  }
  const fields = ["providerName", "inspector", "mechanical", "body", "tyres", "electrical", "interior", "remarks", "overall"];
  const report = booking.report;
  const modern = report.version === 2 ? {
    version: 2, inspectionDate: report.inspectionDate, registrationCity: report.registrationCity, overallCondition: report.overallCondition, papers: report.papers,
    conditions: report.conditions?.map(({ part, condition, note }) => ({ part, condition, note: scrub(note) })), panels: report.panels?.map(({ panel, state }) => ({ panel, state })),
    accident: report.accident, findings: report.findings && Object.fromEntries(["engine", "body", "suspension", "electrical"].map((key) => [key, scrub(report.findings[key])])),
    signature: await reportSignature(booking),
    // The garage is a public business, so its own name, address and logo stay on the report. Its phone does not.
    provider: { name: report.provider?.name, address: report.provider?.address, city: report.provider?.city, logo: report.provider?.logo },
  } : {};
  return { ...modern, id: booking._id, source: booking.source || "booking", vehicle, completedAt: booking.report.completedAt,
    documentation: booking.report.documentation, ratings: booking.report.ratings,
    checklist: booking.report.checklist?.map(({ item, result }) => ({ item, result })), photos: photos ? await reportPhotos(booking) : [],
    ...Object.fromEntries(fields.map((key) => [key, scrub(booking.report[key])])) };
};

/** A completed inspection that this person ordered. Nobody can attach another person's report. */
export const attachableReport = async (id, user) => typeof id === "string" && mongoose.isValidObjectId(id)
  ? Booking.findOne({ _id: id, customer: user._id, status: "completed", "report.completedAt": { $exists: true } }).select("vehicle").lean() : null;

/** The report's own listing, or the same make, model and year. */
export const sameVehicle = (booking, car) => {
  const same = (key) => String(booking.vehicle?.[key] ?? "").trim().toLowerCase() === String(car[key] ?? "").trim().toLowerCase();
  return Boolean(car._id && booking.vehicle?.listing && String(booking.vehicle.listing) === String(car._id)) || ["make", "model", "year"].every(same);
};
