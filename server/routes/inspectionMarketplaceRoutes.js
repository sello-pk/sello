import Notification from "../models/notificationModel.js";
import { providerDetailsView } from "../services/businessMembershipRules.js";
import { needsSecondPerson, sameAccount, SECOND_PERSON_MESSAGE, stillHandlesMoney, waitsForSecondRefundPerson } from "../services/staffControls.js";
import { closeCase, openCase } from "../services/customerCases.js";
import { requirePaymentsEnabled } from "../services/featuredPaymentSettings.js";
import { applyDealerInspectionBackfill, INSPECTION_BACKFILL_CONFIRMATION, INSPECTION_BACKFILL_BATCH_SIZE } from "../services/dealerInspectionBackfill.js";
import { notifyManualPayment, readManualPayment, receiptUpload, saveManualPayment } from "../services/paymentMethods.js";
import express from "express";
import { createHash, randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";
import { inspectionPdf } from "../services/inspectionPdf.js";
import mongoose from "mongoose";
import multer from "multer";
import { auth, authorize } from "../middlewares/authMiddleware.js";
import { hasAnyPermission, hasPermission, userHasPermission } from "../middlewares/permissionMiddleware.js";
import { createAuditLog } from "../utils/helpers.js";
import User from "../models/userModel.js";
import { BusinessMembership } from "../models/businessMembershipModel.js";
import Car from "../models/carModel.js";
import PaymentOrder from "../models/paymentOrderModel.js";
import { Wallet } from "../models/paymentModel.js";
import { AuctionCar, WalletTransaction } from "../models/auctionModel.js";
import { InspectionProvider, InspectionReportPhoto, MarketplaceInspectionBooking as Booking } from "../models/inspectionMarketplaceModel.js";
import { getInspectionReportPhotoType, reportPhotos, reportSignature, sharedReportView } from "../services/inspectionReportPhoto.js";
import { hasInspectionCapacity, inspectionWindow, listInspectionSlots } from "../services/inspectionAvailability.js";
import Settings from "../models/settingsModel.js";
import { inspectionCommission, inspectionPrice, inspectionServiceRule, inspectionSettingsKey, inspectionVehicleTypes,
  loadInspectionSettings, parseInspectionSettings } from "../services/inspectionSettings.js";
import { createSafepayCheckout, getSafepayConfig } from "../services/safepayCheckout.js";
import { notifyInspection } from "../services/inspectionNotifications.js";
import { fetchOrderTracker, safepayAdjustmentStates } from "../services/featuredSafepayStatus.js";
import { reconcileInspectionRefund, requestInspectionRefund } from "../services/inspectionPayment.js";
import { eligibleInspectionOwnerIds, isEligibleInspectionProvider as isEligible } from "../services/inspectionProviderEligibility.js";
import { creditInspectionWallet } from "../services/inspectionWallet.js";
import { getBusinessFeatureEligibility, loadDealerFeatureEligibility } from "../services/dealerFeatureEligibility.js";
import { ensureDealerInspectionProvider, eligibleDealerInspectionGaps, inspectionSetupComplete } from "../services/dealerInspectionProvisioning.js";
import { inspectionFormValues, inspectionReference, readInspectionForm } from "../../client/src/utils/inspectionForm.js";
import { hasActiveBusinessMembership, isFreeTerm } from "../services/businessMembershipRules.js";
import { publicRecordFilter } from "../services/publicRecordVisibility.js";

const router = express.Router();
const admin = [auth, authorize("admin"), hasPermission("managePlatformSettings")];
// Finance staff handle refunds and payouts without gaining provider setup rights.
const adminFinance = [auth, authorize("admin"), hasAnyPermission("managePlatformSettings", "managePayments")];
// Paying out money is a finance right. Changing settings is not enough.
const adminPayout = [auth, authorize("admin"), hasPermission("managePayments")];
const objectId = mongoose.isObjectIdOrHexString;
const fulfillmentProviderFilter = async (user) => {
  if (user.role === "admin") {
    if (!await userHasPermission(user, "managePlatformSettings")) fail(403, "Your staff role does not include SELLO inspections.");
    return { kind: "okara_office" };
  }
  const garage = await BusinessMembership.findOne({ owner: user._id, kind: "garage" }).lean();
  if (garage && !getBusinessFeatureEligibility(user, garage).inspections) fail(403, "An active garage membership and approved business verification are required.");
  return { owner: user._id, ...(user.role === "dealer" && !garage && !(await loadDealerFeatureEligibility(user)).inspections
    ? { kind: { $ne: "dealer" } } : {}) };
};
const send = (res, data, status = 200) => res.status(status).json({ success: true, data });
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const handle = (callback) => (req, res, next) => {
  res.set("Cache-Control", "no-store");
  Promise.resolve(callback(req, res)).catch((error) => {
    const status = error.status || (error.name === "ValidationError" ? 400 : error.name === "VersionError" || error.code === 11000 ? 409 : 0);
    if (error.code === 11000) return res.status(409).json({ success: false, message: "This transaction reference is already recorded." });
    if (status) return res.status(status).json({ success: false, message: error.message });
    next(error);
  });
};
const activeBookings = (provider, now) => ({
  provider,
  $or: [{ status: { $in: ["confirmed", "in_progress", "completed"] } }, { status: "held", holdUntil: { $gt: now } }],
});
const publicOption = (provider, service, mode, settings, now) => {
  try {
    const price = inspectionPrice(provider, service, settings, now);
    return [{ mode, totalPaisas: price.totalPaisas,
      ...(price.offerName && { offerName: price.offerName, listPaisas: price.listPaisas }) }];
  } catch { return []; }
};
const publicService = (provider, service, settings, now = new Date()) => ({
  id: service.id, name: service.name, description: service.description, durationMinutes: service.durationMinutes,
  options: service.modes.filter((mode) => mode !== "mobile" || (
    provider.mobileRadiusKm && Number.isFinite(provider.latitude) && Number.isFinite(provider.longitude)
  )).flatMap((mode) => publicOption(provider, service, mode, settings, now)),
});
const requestedCategories = (provider) => provider.vehicleCategories?.length ? [...provider.vehicleCategories] : ["Car"];
/** What customers can book: asked for by the provider, allowed on SELLO, and allowed by Admin for this provider. */
const providerVehicleCategories = (provider, settings) =>
  requestedCategories(provider).filter((name) => settings.vehicleCategories.includes(name) && (!Array.isArray(provider.approvedCategories) || provider.approvedCategories.includes(name)));
// End a booking, free its slot and, when it was paid, let the customer choose what happens next.
const cancelBooking = async (record, { by, reason }, session) => {
  const paid = record.status !== "held" && record.totalPaisas > 0 && Boolean(record.order);
  await InspectionProvider.updateOne({ _id: record.provider }, { $inc: { scheduleVersion: 1, __v: 1 } }, { session });
  record.cancellation = { at: new Date(), by, reason, refundRequired: paid };
  record.status = "cancelled";
  record.rescheduleProposal = undefined;
  await record.save({ session });
  return paid;
};
/** The inspection keeps one usage number: working hours for farm vehicles, kilometres for the others. Kilometres of a farm advert are never used as hours. */
const inspectionUsage = (car) => car.vehicleType === "Farm" ? car.hoursUsed ?? undefined : car.mileage;
const nextStep = (paid) => paid ? "Open My Inspections to choose a full refund or a new booking." : "You can book another provider from My Inspections.";
const distance = (lat, lng, provider, precise = false) => {
  if (![lat, lng, provider.latitude, provider.longitude].every(Number.isFinite)) return null;
  const radians = (value) => value * Math.PI / 180;
  const a = Math.sin(radians(provider.latitude - lat) / 2) ** 2 +
    Math.cos(radians(lat)) * Math.cos(radians(provider.latitude)) * Math.sin(radians(provider.longitude - lng) / 2) ** 2;
  const km = 6371 * 2 * Math.asin(Math.sqrt(Math.min(a, 1)));
  return precise ? km : Math.round(km * 10) / 10;
};
const customerBooking = (booking) => ({
  id: booking.id, provider: booking.provider, service: booking.service, serviceName: booking.serviceName, vehicle: booking.vehicle,
  mode: booking.mode, startsAt: booking.startsAt, endsAt: booking.endsAt, holdUntil: booking.holdUntil, cancellationHours: booking.cancellationHours,
  totalPaisas: booking.totalPaisas, order: booking.order?._id ?? booking.order,
  paymentStatus: booking.populated("order") ? booking.order?.status : undefined,
  paymentMethod: booking.populated("order") ? booking.order?.manualPayment?.method : undefined,
  paymentNote: booking.populated("order") && booking.order?.status === "rejected" ? booking.order.manualPayment?.reason : undefined,
  canCancelHold: booking.status === "held" && booking.order?.status === "draft" && !booking.order.checkoutClaimedAt,
  location: booking.mode === "mobile" ? booking.visitAddress : booking.providerAddress,
  providerDecision: booking.providerDecision,
  rescheduleProposal: booking.rescheduleProposal,
  refundRequired: booking.cancellation?.refundRequired || false,
  cancellation: booking.status === "cancelled" && booking.cancellation?.at ? {
    by: booking.cancellation.by, reason: booking.cancellation.reason, choice: booking.cancellation.choice,
    replacement: booking.cancellation.replacement,
  } : undefined,
  refundStatus: booking.populated("order") ? (booking.order?.status === "refunded" ? "completed" : booking.order?.inspectionRefund?.status) : undefined,
  replaces: booking.replaces,
  complaints: (booking.complaints || []).map(({ message, at, response, resolvedAt }) => ({ message, at, response, resolvedAt })),
  status: booking.status === "held" && booking.holdUntil <= new Date() ? "expired" : booking.status,
});

router.get("/inspection-marketplace/providers", handle(async (req, res) => {
  const now = new Date();
  const settings = await loadInspectionSettings();
  const city = typeof req.query.city === "string" ? req.query.city.trim().slice(0, 100) : "";
  const location = typeof req.query.location === "string" ? req.query.location.trim().slice(0, 100) : "";
  const locationMatch = location ? new RegExp(location.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") : null;
  const lat = Number(req.query.latitude);
  const lng = Number(req.query.longitude);
  const [dealerIds, garageIds] = await Promise.all([
    eligibleInspectionOwnerIds(now, "dealer"), eligibleInspectionOwnerIds(now, "garage"),
  ]);
  const active = await User.find({ ...publicRecordFilter(["name", "email"]),
    _id: { $in: [...dealerIds, ...garageIds] }, status: "active" }).distinct("_id");
  const activeOwners = new Set(active.map(String));
  const providers = await InspectionProvider.find({
    ...publicRecordFilter(["name", "address"]), isActive: { $ne: false },
    status: "approved", "services.active": true,
    $or: [{ kind: "okara_office" },
      { kind: "dealer", owner: { $in: dealerIds.filter((id) => activeOwners.has(String(id))) } },
      { kind: "garage", owner: { $in: garageIds.filter((id) => activeOwners.has(String(id))) } }],
    ...(city ? { city } : {}),
    ...(locationMatch ? { $and: [...publicRecordFilter().$and, { $or: [{ city: locationMatch }, { address: locationMatch }] }] } : {}),
  }).collation({ locale: "en", strength: 2 }).sort("name").limit(100);
  const owners = providers.flatMap((provider) => provider.owner ? [provider.owner] : []);
  const [accounts, profiles] = await Promise.all([
    User.find({ _id: { $in: owners }, status: "active" }).select("sellerRating reviewCount").lean(),
    BusinessMembership.find({ owner: { $in: owners }, verification: "approved", membership: "enabled",
      startsAt: { $lte: now }, expiresAt: { $gt: now } }).select("owner providerType profile qualificationsVerified").lean(),
  ]);
  const accountById = new Map(accounts.map((account) => [String(account._id), account]));
  const profileByOwner = new Map(profiles.map((profile) => [String(profile.owner), profile]));
  const results = await Promise.all(providers.filter(inspectionSetupComplete).map(async (provider) => {
    const account = accountById.get(String(provider.owner));
    const profile = profileByOwner.get(String(provider.owner));
    const rows = await Booking.find({ ...activeBookings(provider._id, now), occupiedUntil: { $gt: now } })
      .select("startsAt occupiedUntil").lean();
    return {
      id: provider.id, name: provider.name, kind: provider.kind, city: provider.city, address: provider.address,
      distanceKm: distance(lat, lng, provider),
      latitude: provider.latitude, longitude: provider.longitude,
      mobileRadiusKm: provider.mobileRadiusKm, cancellationHours: provider.cancellationHours,
      verifiedBusiness: Boolean(profile),
      professional: profile?.providerType === "professional",
      vehicleCategories: providerVehicleCategories(provider, settings),
      ...(profile && providerDetailsView(profile)),
      sellerRating: account?.reviewCount > 0 ? account.sellerRating : undefined,
      sellerReviewCount: account?.reviewCount || 0,
      services: provider.services.filter((service) => service.active && publicService(provider, service, settings, now).options.length > 0).map((service) => ({
        ...publicService(provider, service, settings, now), nextAppointment: listInspectionSlots(provider, service, rows, now, 1)[0] || null,
      })),
    };
  }));
  send(res, results.filter(provider => provider.services.length > 0 && provider.vehicleCategories.length > 0)
    .sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity)));
}));

router.get("/inspection-marketplace/providers/:id/slots", handle(async (req, res) => {
  const { id } = req.params;
  if (!objectId(id) || !objectId(req.query.service)) fail(400, "Choose a provider and service.");
  const now = new Date();
  const provider = await InspectionProvider.findOne({ ...publicRecordFilter(["name", "address"]),
    _id: id, status: "approved", isActive: { $ne: false } });
  const service = provider?.services.id(req.query.service);
  const realOwner = provider?.kind === "okara_office" || (provider?.owner && await User.exists({
    ...publicRecordFilter(["name", "email"]), _id: provider.owner, status: "active",
  }));
  if (!service?.active || !realOwner || !inspectionSetupComplete(provider) || !publicService(provider, service, await loadInspectionSettings(), now).options.length ||
      !await isEligible(provider, now)) fail(404, "Inspection service unavailable.");
  const rows = await Booking.find({ ...activeBookings(provider._id, now), occupiedUntil: { $gt: now } })
    .select("startsAt occupiedUntil").lean();
  send(res, listInspectionSlots(provider, service, rows, now));
}));

/** Every completed report this person ordered, newest first, with the auctions it is attached to. */
router.get("/inspection-marketplace/my-reports", auth, handle(async (req, res) => {
  const rows = await Booking.find({ customer: req.user._id, status: "completed", "report.completedAt": { $exists: true } })
    .select("vehicle report.completedAt report.providerName").sort({ "report.completedAt": -1 }).limit(500).lean();
  const lots = await AuctionCar.find({ inspectionBooking: { $in: rows.map((row) => row._id) } }).select("inspectionBooking status").lean();
  send(res, rows.map((row) => ({ id: row._id, vehicle: row.vehicle, completedAt: row.report.completedAt, providerName: row.report.providerName,
    auctions: lots.filter((lot) => String(lot.inspectionBooking) === String(row._id)).map((lot) => ({ id: lot._id, status: lot.status })) })));
}));

router.post("/inspection-marketplace/bookings", auth, handle(async (req, res) => {
  const { providerId, serviceId, mode, start, listingId, savedBookingId, auctionCarId, vehicle, visitAddress, visitCoordinates, contact, notes, replacesBookingId, expectedTotalPaisas } = req.body ?? {};
  const key = req.get("Idempotency-Key");
  if (![providerId, serviceId].every(objectId) || !["onsite", "mobile"].includes(mode) ||
      typeof start !== "string" || !key || key.length > 128 ||
      (replacesBookingId && !objectId(replacesBookingId))) fail(400, "Invalid booking details.");
  const startsAt = new Date(start);
  if (!Number.isFinite(+startsAt)) fail(400, "Invalid appointment date.");
  const trim = (value, max) => typeof value === "string" ? value.trim().slice(0, max) : "";
  const address = trim(visitAddress, 250);
  if (mode === "mobile" && (!address || !Number.isFinite(visitCoordinates?.latitude) ||
      !Number.isFinite(visitCoordinates?.longitude) || Math.abs(visitCoordinates.latitude) > 90 ||
      Math.abs(visitCoordinates.longitude) > 180)) fail(400, "Enter the inspection address and pin the visit location.");
  let details;
  if (listingId) {
    if (!objectId(listingId)) fail(400, "Invalid vehicle listing.");
    const car = await Car.findOne({ _id: listingId, postedBy: req.user._id, status: { $ne: "deleted" } })
      .select("make model variant year mileage hoursUsed vehicleType").lean();
    if (!car) fail(404, "Your vehicle listing was not found.");
    details = { category: car.vehicleType || "Car", listing: car._id, make: car.make, model: car.model, variant: car.variant, year: car.year, mileage: inspectionUsage(car),
      registration: trim(vehicle?.registration, 40) };
  } else if (auctionCarId) {
    if (!objectId(auctionCarId)) fail(400, "Invalid auction vehicle.");
    const lot = await AuctionCar.findOne({ _id: auctionCarId, status: { $in: ["approved", "live"] } }).select("car").populate("car", "make model variant year mileage hoursUsed vehicleType").lean();
    if (!lot?.car) fail(404, "This auction vehicle can no longer be inspected.");
    const { make, model, variant, year, vehicleType } = lot.car, mileage = inspectionUsage(lot.car);
    details = { category: vehicleType || "Car", auctionCar: lot._id, make, model, variant, year, mileage, registration: trim(vehicle?.registration, 40) };
  } else if (savedBookingId) {
    if (!objectId(savedBookingId)) fail(400, "Choose a valid saved vehicle.");
    const saved = await Booking.findOne({ _id: savedBookingId, customer: req.user._id }).select("vehicle").lean();
    if (!saved?.vehicle?.make || !saved.vehicle.model || !saved.vehicle.year) fail(404, "Saved vehicle unavailable.");
    const { make, model, variant, year, mileage, registration, vin } = saved.vehicle;
    details = { category: saved.vehicle.category || "Car", make, model, variant, year, mileage, registration: trim(vehicle?.registration, 40) || registration, vin };
  } else {
    const numberField = (value) => typeof value === "number" || (typeof value === "string" && /^\d+$/.test(value.trim()))
      ? Number(value) : NaN;
    details = { category: trim(vehicle?.category, 20) || "Car", make: trim(vehicle?.make, 80), model: trim(vehicle?.model, 80), variant: trim(vehicle?.variant, 100), year: numberField(vehicle?.year),
      registration: trim(vehicle?.registration, 40), vin: trim(vehicle?.vin, 40),
      mileage: vehicle?.mileage == null || vehicle.mileage === "" ? undefined : numberField(vehicle.mileage) };
  }
  if (!details.make || !details.model || !Number.isInteger(details.year) || details.year < 1900 ||
      details.year > new Date().getFullYear() + 1 || (details.mileage != null &&
        (!Number.isSafeInteger(details.mileage) || details.mileage < 0 || details.mileage > 9_999_999))) {
    fail(400, "Enter a vehicle make, model, valid model year and mileage between 0 and 9,999,999 km if provided.");
  }
  await Promise.all([Booking.init(), PaymentOrder.init()]);
  const lookup = { customer: req.user._id, idempotencyKey: key };
  const booking = await mongoose.connection.transaction(async (session) => {
    const existing = await Booking.findOne(lookup).session(session);
    if (existing) {
      if (!existing.provider.equals(providerId) || !existing.service.equals(serviceId) ||
          +existing.startsAt !== +startsAt || existing.mode !== mode) fail(409, "This booking key has already been used.");
      return existing;
    }
    const now = new Date();
    if (startsAt <= now || +startsAt - +now > 14 * 86400000) fail(400, "Choose a future appointment within 14 days.");
    const provider = await InspectionProvider.findOneAndUpdate({ _id: providerId, status: "approved" }, {
      $inc: { scheduleVersion: 1, __v: 1 },
    }, { session, new: true });
    const service = provider?.services.id(serviceId);
    if (!service?.active || !service.modes.includes(mode) || !await isEligible(provider, now, session)) {
      fail(409, "This inspection service is unavailable.");
    }
    const settings = await loadInspectionSettings(session);
    if (!providerVehicleCategories(provider, settings).includes(details.category)) fail(409, "This provider does not inspect that vehicle category.");
    const replaced = replacesBookingId && await Booking.findOne({ _id: replacesBookingId, customer: req.user._id, status: "cancelled" }).session(session);
    if (replacesBookingId && !replaced) fail(404, "The cancelled booking was not found.");
    if (mode === "mobile") {
      const km = distance(visitCoordinates.latitude, visitCoordinates.longitude, provider, true);
      if (km == null || !provider.mobileRadiusKm || km > provider.mobileRadiusKm) {
        fail(409, "This visit location is outside the provider’s service area.");
      }
    }
    const window = inspectionWindow(provider, service, startsAt);
    if (!window) fail(409, "That appointment falls outside the provider’s schedule.");
    const rows = await Booking.find({
      ...activeBookings(provider._id, now), startsAt: { $lt: window.occupiedUntil }, occupiedUntil: { $gt: startsAt },
    }).session(session).lean();
    if (!hasInspectionCapacity(rows, startsAt, window.occupiedUntil, provider.capacity)) fail(409, "That appointment is full.");
    const price = inspectionPrice(provider, service, settings, now);
    if (expectedTotalPaisas != null && expectedTotalPaisas !== price.totalPaisas) {
      fail(409, "The price has changed. Review the new total before booking.");
    }
    const record = new Booking({ ...lookup, ...window, ...price, provider: provider._id, service: service._id,
      serviceName: service.name, startsAt, mode, vehicle: details, visitAddress: mode === "mobile" ? address : undefined,
      visitCoordinates: mode === "mobile" ? { latitude: visitCoordinates.latitude, longitude: visitCoordinates.longitude } : undefined,
      providerAddress: [provider.address, provider.city].filter(Boolean).join(", "),
      contact: { name: trim(contact?.name, 120), phone: trim(contact?.phone, 40) }, notes: trim(notes, 500),
      providerDecision: provider.kind === "okara_office" ? undefined : { status: "pending" },
      checklist: inspectionServiceRule(service, settings)?.checklist, replaces: replaced?._id,
      cancellationHours: provider.cancellationHours, status: price.totalPaisas ? "held" : "confirmed",
      holdUntil: price.totalPaisas ? new Date(Math.min(+startsAt, +now + provider.holdMinutes * 60000)) : undefined,
    });
    if (price.totalPaisas) {
      const [order] = await PaymentOrder.create([{
        buyer: req.user._id, type: "inspection_booking", target: record._id, product: service._id,
        amountPaisas: price.totalPaisas, idempotencyKey: `inspection:${record.id}`, productSnapshot: { serviceName: service.name },
      }], { session });
      record.order = order._id;
    }
    await record.save({ session });
    if (replaced) {
      replaced.set("cancellation.replacement", record._id);
      await replaced.save({ session });
    }
    if (record.status === "confirmed") await notifyInspection(record, "Inspection booked", "Your free inspection is booked.", session,
      { provider: "You have a new inspection booking. Open it to accept or decline.", admin: "A free inspection was booked." });
    return record;
  });
  send(res, customerBooking(booking), 201);
}));

router.get("/inspection-marketplace/my-bookings", auth, handle(async (req, res) => {
  const records = await Booking.find({ customer: req.user._id }).sort({ startsAt: -1 }).limit(100)
    .populate("order", "status inspectionRefund.status manualPayment.method manualPayment.reason +checkoutClaimedAt");
  const { noShowMinutes } = await loadInspectionSettings();
  const accepted = records.filter((row) => row.providerDecision?.status === "accepted" && row.status !== "cancelled");
  const providers = await InspectionProvider.find({ _id: { $in: accepted.map((row) => row.provider) } }).select("owner name").lean();
  const profiles = await BusinessMembership.find({ owner: { $in: providers.map((row) => row.owner).filter(Boolean) } }).select("owner profile.contact").lean();
  const contactByOwner = new Map(profiles.map((row) => [String(row.owner), row.profile?.contact]));
  const providerById = new Map(providers.map((row) => [String(row._id), row]));
  send(res, records.map((row) => {
    const provider = row.status !== "cancelled" && row.providerDecision?.status === "accepted" && providerById.get(String(row.provider));
    return { ...customerBooking(row), missedFrom: missedFrom(row, noShowMinutes), acceptedProvider: provider ? { name: provider.name, contact: contactByOwner.get(String(provider.owner)) } : undefined };
  }));
}));

router.patch("/inspection-marketplace/bookings/:id/cancel", auth, handle(async (req, res) => {
  if (!objectId(req.params.id)) fail(400, "Invalid booking.");
  const booking = await mongoose.connection.transaction(async (session) => {
    const record = await Booking.findOne({ _id: req.params.id, customer: req.user._id }).session(session);
    if (!record) fail(404, "Booking not found.");
    if (record.status === "cancelled") return record;
    const needsReplacement = record.status === "needs_reschedule";
    if (!["held", "confirmed", "needs_reschedule"].includes(record.status) ||
        (record.status === "confirmed" && +record.startsAt - Date.now() < record.cancellationHours * 3600000)) {
      fail(409, "This appointment is outside the cancellation window.");
    }
    if (record.order && record.status === "held") {
      const result = await PaymentOrder.updateOne({ _id: record.order, status: "draft", checkoutClaimedAt: { $exists: false } },
        { $set: { status: "cancelled" } }, { session });
      if (!result.modifiedCount) fail(409, "This payment is already in progress. Check its status before cancelling.");
    }
    if (needsReplacement && !await PaymentOrder.exists({
      _id: record.order, type: "inspection_booking", target: record._id, buyer: record.customer,
      status: "paid", "fulfillment.status": "needs_review",
    }).session(session)) fail(409, "Payment requires review before a refund can be requested.");
    const paid = await cancelBooking(record, { by: "customer" }, session);
    await notifyInspection(record, "Inspection cancelled", `Your inspection appointment was cancelled. ${nextStep(paid)}`, session,
      { provider: "The customer cancelled this inspection appointment." });
    return record;
  });
  send(res, customerBooking(booking));
}));

// When the customer may report that the provider did not deliver.
const missedFrom = (booking, noShowMinutes) => booking.status === "confirmed" ? new Date(+booking.startsAt + noShowMinutes * 60000)
  : booking.status === "in_progress" ? new Date(+booking.endsAt + 86400000) : undefined;
router.patch("/inspection-marketplace/bookings/:id/not-delivered", auth, handle(async (req, res) => {
  if (!objectId(req.params.id)) fail(400, "Invalid booking.");
  const { noShowMinutes } = await loadInspectionSettings();
  const booking = await mongoose.connection.transaction(async (session) => {
    const record = await Booking.findOne({ _id: req.params.id, customer: req.user._id }).session(session);
    if (!record) fail(404, "Booking not found.");
    if (record.status === "cancelled") return record;
    const from = missedFrom(record, noShowMinutes);
    if (!from || from > new Date()) fail(409, "You can report this after the appointment time has passed.");
    const paid = await cancelBooking(record, { by: "no_show", reason: "The customer reported that the inspection was not delivered." }, session);
    await notifyInspection(record, "Inspection not delivered", `We are sorry this inspection was not delivered. ${nextStep(paid)}`, session,
      { provider: "The customer reported that this inspection was not delivered. The booking was cancelled." });
    return record;
  });
  send(res, customerBooking(booking));
}));

// Both choices return the full payment. A new booking is always paid separately.
router.post("/inspection-marketplace/bookings/:id/resolution", auth, handle(async (req, res) => {
  const choice = req.body?.choice;
  if (!objectId(req.params.id) || !["refund", "rebook"].includes(choice)) fail(400, "Choose a full refund or a new booking.");
  const booking = await Booking.findOneAndUpdate({ _id: req.params.id, customer: req.user._id, status: "cancelled" },
    { $set: { "cancellation.choice": choice, "cancellation.chosenAt": new Date() } }, { new: true });
  if (!booking) fail(409, "This booking is not cancelled.");
  let refund;
  if (booking.cancellation.refundRequired) {
    const order = await PaymentOrder.findById(booking.order).select("inspectionRefund.status manualPayment.method");
    const manual = order?.manualPayment?.method;
    refund = order?.inspectionRefund?.status;
    if (!refund) {
      // If Safepay cannot answer now, the background job retries and Admin can see it.
      refund = await requestInspectionRefund(booking._id, req.user._id).catch(() => "queued");
      await notifyInspection(booking, "Full refund requested", refund === "pending"
        ? "Your full refund was sent to Safepay. Your bank decides how long it takes to arrive." : "We received your refund request and SELLO is processing it.", null,
        { provider: "The customer is receiving a full refund for this cancelled booking.", admin: `Full refund ${refund === "pending" ? "requested from Safepay" : manual ? "needed: send the money back and record the transfer" : "needs attention: Safepay did not confirm the request"}.` });
    }
  }
  send(res, { choice, refund });
}));

router.post("/inspection-marketplace/bookings/:id/complaint", auth, handle(async (req, res) => {
  const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
  if (!objectId(req.params.id) || !message || message.length > 1000) fail(400, "Describe the problem in up to 1000 characters.");
  const booking = await Booking.findOneAndUpdate({
    _id: req.params.id, customer: req.user._id, status: { $nin: ["held", "expired"] },
    complaints: { $not: { $elemMatch: { resolvedAt: { $exists: false } } } }, "complaints.4": { $exists: false },
  }, { $push: { complaints: { message, at: new Date() } } }, { new: true });
  if (!booking) fail(409, "This booking already has an open complaint, or cannot receive one.");
  await openCase({ user: req.user._id, kind: "inspection", record: booking._id, subject: "Vehicle inspection complaint", description: message });
  await notifyInspection(booking, "Inspection complaint received", "SELLO received your complaint and will review it.", null,
    { provider: "A customer sent SELLO a complaint about this inspection.", admin: "A customer complaint needs review." });
  send(res, customerBooking(booking), 201);
}));

// Move a confirmed booking to a free slot. Used by the customer and by Admin.
const moveBooking = async (record, startsAt, session) => {
  const now = new Date();
  const provider = await InspectionProvider.findOneAndUpdate({ _id: record.provider, status: "approved" }, {
    $inc: { scheduleVersion: 1, __v: 1 },
  }, { new: true, session });
  const service = provider?.services.id(record.service);
  if (!service?.active || !service.modes.includes(record.mode) || !await isEligible(provider, now, session)) fail(409, "This service is unavailable.");
  const window = inspectionWindow(provider, service, startsAt);
  if (!window) fail(409, "Choose an available appointment.");
  const rows = await Booking.find({ ...activeBookings(provider._id, now), _id: { $ne: record._id },
    startsAt: { $lt: window.occupiedUntil }, occupiedUntil: { $gt: startsAt },
  }).session(session).lean();
  if (!hasInspectionCapacity(rows, startsAt, window.occupiedUntil, provider.capacity)) fail(409, "That appointment is full.");
  if (record.status === "needs_reschedule") {
    const updated = await PaymentOrder.updateOne({ _id: record.order, status: "paid", "fulfillment.status": "needs_review" },
      { $set: { fulfillment: { status: "active", activatedAt: now } } }, { session });
    if (!updated.modifiedCount) fail(409, "Payment requires review before rescheduling.");
  }
  record.set({ ...window, startsAt, status: "confirmed" });
  record.rescheduleProposal = undefined;
  await record.save({ session });
};

router.patch("/inspection-marketplace/bookings/:id/reschedule", auth, handle(async (req, res) => {
  const startsAt = new Date(req.body?.start);
  if (!objectId(req.params.id) || typeof req.body?.start !== "string" || !Number.isFinite(+startsAt)) fail(400, "Choose a valid appointment.");
  const booking = await mongoose.connection.transaction(async (session) => {
    const now = new Date();
    if (startsAt <= now || +startsAt - +now > 14 * 86400000) fail(400, "Choose a future appointment within 14 days.");
    const record = await Booking.findOne({ _id: req.params.id, customer: req.user._id }).session(session);
    if (!record) fail(404, "Booking not found.");
    const providerProposed = +record.rescheduleProposal?.startsAt === +startsAt;
    if (!["confirmed", "needs_reschedule"].includes(record.status) ||
        (record.status === "confirmed" && !providerProposed && +record.startsAt - +now < record.cancellationHours * 3600000)) fail(409, "The booking is outside the rescheduling window.");
    await moveBooking(record, startsAt, session);
    await notifyInspection(record, "Inspection rescheduled", "A new appointment was confirmed.", session);
    return record;
  });
  send(res, customerBooking(booking));
}));

router.post("/inspection-marketplace/bookings/:id/checkout", auth, requirePaymentsEnabled, handle(async (req, res) => {
  if (!objectId(req.params.id)) fail(400, "Invalid booking.");
  const config = getSafepayConfig();
  if (!config?.webhookSecret) fail(503, "Card payment is not open yet. No money was taken. Choose another payment method.");
  const booking = await Booking.findOne({
    _id: req.params.id, customer: req.user._id, status: "held", holdUntil: { $gt: new Date() },
  });
  if (!booking) fail(409, "No active payment hold. Choose another appointment.");
  const provider = await InspectionProvider.findById(booking.provider);
  if (!provider || provider.status !== "approved" || !await isEligible(provider, new Date())) {
    fail(409, "The inspection provider is no longer available. Choose another provider.");
  }
  const match = { _id: booking.order, buyer: req.user._id, type: "inspection_booking" };
  const order = await PaymentOrder.findOne(match).select("+safepayTracker");
  if (!order || !["draft", "awaiting_payment"].includes(order.status)) fail(409, "This order is no longer payable.");
  const checkout = createSafepayCheckout(config);
  let tracker = order.safepayTracker;
  if (!tracker) {
    const now = new Date();
    const result = await PaymentOrder.updateOne({
      ...match, status: "draft",
      $or: [{ checkoutClaimedAt: { $exists: false } }, { checkoutClaimedAt: { $lt: new Date(+now - 60000) } }],
    }, { $set: { checkoutClaimedAt: now } });
    if (!result.modifiedCount) fail(409, "Checkout is being prepared. Try again shortly.");
    const claim = { ...match, status: "draft", checkoutClaimedAt: now };
    try {
      tracker = await checkout.createTracker(order);
    } catch {
      await PaymentOrder.updateOne(claim, { $unset: { checkoutClaimedAt: 1 } });
      fail(502, "Safepay could not prepare checkout.");
    }
    const saved = await PaymentOrder.updateOne(claim, {
      $set: { safepayTracker: tracker, safepayEnvironment: config.environment, status: "awaiting_payment" },
      $unset: { checkoutClaimedAt: 1 },
    });
    if (!saved.modifiedCount) fail(409, "Checkout changed. Reload your booking.");
  } else if (order.safepayEnvironment !== config.environment) {
    fail(409, "This order belongs to another payment environment.");
  }
  let url;
  try { url = await checkout.getHostedUrl(order, tracker, "/car-inspection"); }
  catch { fail(502, "Safepay checkout is unavailable."); }
  send(res, { url });
}));

// JazzCash, Easypaisa or bank transfer. The time stays reserved until an Admin has checked the money.
router.post("/inspection-marketplace/bookings/:id/receipt", auth, receiptUpload, handle(async (req, res) => {
  if (!objectId(req.params.id)) fail(400, "Invalid booking.");
  const held = await Booking.findOne({ _id: req.params.id, customer: req.user._id, status: "held", holdUntil: { $gt: new Date() } });
  if (!held) fail(409, "No active payment hold. Choose another appointment.");
  const match = { _id: held.order, buyer: req.user._id, type: "inspection_booking" };
  if (await PaymentOrder.exists({ ...match, status: "manual_review" })) return send(res, { status: "manual_review" });
  const provider = await InspectionProvider.findById(held.provider);
  if (!provider || provider.status !== "approved" || !await isEligible(provider, new Date())) {
    fail(409, "The inspection provider is no longer available. Choose another provider.");
  }
  const payment = await readManualPayment(req);
  await PaymentOrder.init();
  const order = await mongoose.connection.transaction(async (session) => {
    const saved = await saveManualPayment(match, payment, { session });
    const kept = await Booking.updateOne({ _id: held._id, status: "held", holdUntil: { $gt: new Date() } }, { $set: { holdUntil: held.startsAt } }, { session });
    if (!kept.modifiedCount) fail(409, "The payment time ran out. Choose a time again.");
    return saved;
  });
  await notifyManualPayment(order, "submitted");
  send(res, { status: "manual_review" }, 201);
}));

router.get("/inspection-marketplace/provider/wallet", auth, handle(async (req, res) => {
  const user = req.user._id;
  const providers = await InspectionProvider.find({ owner: user }).distinct("_id");
  const [wallet, pending, transactions] = await Promise.all([
    Wallet.findOne({ user }).select("inspectionBalancePaisas").lean(),
    Booking.aggregate([
      { $match: { provider: { $in: providers }, status: { $in: ["confirmed", "in_progress"] }, providerPayablePaisas: { $gt: 0 } } },
      { $lookup: { from: PaymentOrder.collection.name, localField: "order", foreignField: "_id", as: "payment" } },
      { $match: { payment: { $elemMatch: { type: "inspection_booking", status: "paid", "fulfillment.status": "active", "adjustment.state": { $exists: false } } } } },
      { $group: { _id: null, amount: { $sum: "$providerPayablePaisas" } } },
    ]),
    WalletTransaction.find({ user, type: { $in: ["inspection_credit", "inspection_reversal", "inspection_withdrawal"] } })
      .sort("-createdAt").limit(100).lean(),
  ]);
  send(res, { availablePaisas: Math.max(0, wallet?.inspectionBalancePaisas || 0), pendingPaisas: pending[0]?.amount || 0, transactions });
}));

router.post("/inspection-marketplace/provider/withdrawals", auth, handle(async (req, res) => {
  const user = req.user._id;
  const amount = req.body?.amountPaisas;
  const destination = typeof req.body?.destination === "string" ? req.body.destination.trim() : "";
  const key = req.get("Idempotency-Key");
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > 100000000 || !destination || destination.length > 120 || !key || key.length > 128) {
    fail(400, "Enter a withdrawal amount and payout destination.");
  }
  await WalletTransaction.init();
  const transaction = await mongoose.connection.transaction(async (session) => {
    const match = { user, type: "inspection_withdrawal", "inspectionPayout.key": key };
    const existing = await WalletTransaction.findOne(match).select("+inspectionPayout.destination").session(session);
    if (existing) {
      if (Math.round(-existing.amount * 100) !== amount || existing.inspectionPayout.destination !== destination) {
        fail(409, "This withdrawal key has already been used with different details.");
      }
      return existing;
    }
    const wallet = await Wallet.findOneAndUpdate({ user, inspectionBalancePaisas: { $gte: amount }, isActive: true }, {
      $inc: { inspectionBalancePaisas: -amount },
      $set: { lastTransactionAt: new Date() },
    }, { new: true, session });
    if (!wallet) fail(409, "Insufficient available inspection earnings.");
    const [record] = await WalletTransaction.create([{
      user, type: "inspection_withdrawal", amount: -amount / 100, balance: wallet.inspectionBalancePaisas / 100,
      status: "pending", description: "Inspection earnings withdrawal",
      inspectionPayout: { key, state: "requested", destination },
    }], { session });
    return record;
  });
  send(res, transaction, 201);
}));

router.get("/admin/inspection-marketplace/withdrawals", ...adminFinance, handle(async (req, res) => {
  const state = req.query.state || "pending";
  const page = Math.max(1, Math.min(10000, parseInt(req.query.page, 10) || 1));
  if (!["all", "pending", "paid", "rejected"].includes(state)) fail(400, "Choose a valid withdrawal status.");
  const filter = { type: "inspection_withdrawal" };
  if (state !== "all") filter["inspectionPayout.state"] = state === "pending" ? { $in: ["requested", "approved"] } : state;
  const [rows, total] = await Promise.all([
    WalletTransaction.find(filter).select("+inspectionPayout.destination").populate("user", "name email")
      .sort({ createdAt: -1, _id: -1 }).skip((page - 1) * 25).limit(25).lean(),
    WalletTransaction.countDocuments(filter),
  ]);
  send(res, { rows, total, page });
}));

router.patch("/admin/inspection-marketplace/withdrawals/:id", ...adminPayout, handle(async (req, res) => {
  const { action } = req.body ?? {};
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
  const reference = typeof req.body?.reference === "string" ? req.body.reference.trim() : "";
  if (!objectId(req.params.id) || !["approved", "rejected", "paid"].includes(action) ||
      (action === "paid" && (!reference || reference.length > 120)) ||
      (action === "rejected" && (!reason || reason.length > 500))) fail(400, "Enter a valid payout decision and supporting details.");
  await WalletTransaction.init();
  let before;
  const result = await mongoose.connection.transaction(async (session) => {
    const row = await WalletTransaction.findOne({ _id: req.params.id, type: "inspection_withdrawal" }).session(session);
    if (!row) fail(404, "Withdrawal unavailable.");
    if (sameAccount(req.user, row.user)) fail(403, "This is your own account. Another staff member must do this.");
    if (action === "paid" && sameAccount(req.user, row.inspectionPayout?.reviewedBy) && await needsSecondPerson(-row.amount)) fail(403, "You approved this withdrawal, so another staff member must mark it as paid.");
    if (action === "paid" && await needsSecondPerson(-row.amount) && !await stillHandlesMoney(row.inspectionPayout?.reviewedBy)) fail(409, "The person who approved this withdrawal can no longer handle payments. Reject it, so the provider can ask again.");
    before = { status: row.status, state: row.inspectionPayout?.state, reference: row.inspectionPayout?.reference ?? null };
    const payout = row.inspectionPayout;
    if (payout.state === action && (action !== "paid" || payout.reference === reference)) return row;
    if (action === "paid" ? payout.state !== "approved" :
        payout.state !== "requested" && !(action === "rejected" && payout.state === "approved")) {
      fail(409, "This withdrawal cannot transition to that state.");
    }
    const now = new Date();
    const wallet = await Wallet.findOneAndUpdate({
      user: row.user,
      ...(action !== "rejected" ? { isActive: true, inspectionBalancePaisas: { $gte: 0 } } : {}),
    }, {
      $set: { lastTransactionAt: now },
      ...(action === "rejected" ? { $inc: { inspectionBalancePaisas: Math.round(-row.amount * 100) } } : {}),
    }, { new: true, session });
    if (!wallet) fail(409, "The provider wallet requires review before payout.");
    payout.state = action;
    if (action === "paid") {
      payout.reference = reference;
      payout.paidAt = now;
      payout.paidBy = req.user._id;
      row.status = "completed";
    } else {
      payout.reviewedAt = now;
      payout.reviewedBy = req.user._id;
      if (action === "rejected") {
        payout.reason = reason;
        row.status = "failed";
      }
    }
    await row.save({ session });
    return row;
  });
  await createAuditLog(req.user, "settings_changed", { operation: "inspection_withdrawal_reviewed", withdrawalId: result.id, before,
    after: { status: result.status, state: result.inspectionPayout.state, reference: result.inspectionPayout.reference ?? null } }, null, req);
  send(res, result);
}));

/* -------------------------- DEALER DIRECT INSPECTIONS --------------------------
 * A vehicle brought straight to the garage. It uses the same form, report, photos and sharing as a SELLO booking,
 * but it has no SELLO customer, price, commission or appointment, and it always says "Dealer Direct". */
/** A free membership counts only when Admin gave it to this account by hand. The bulk dealer migration does not count. */
const grantedByAdmin = (business) => Boolean(business.complimentaryGrant?.grantedBy && isFreeTerm(business) &&
  (!business.migratedAt || +new Date(business.complimentaryGrant.grantedAt) !== +new Date(business.migratedAt)));
/** Who may start an inspection without a booking. Prices, hours and bookings are not needed for it. */
const directAccess = async (user) => {
  if (user.role === "admin") return await userHasPermission(user, "managePlatformSettings") ? { office: true } : { reason: "Your staff role does not include inspections." };
  if (!["dealer", "individual"].includes(user.role)) return { reason: "Only a dealer or garage account can do this." };
  const business = await BusinessMembership.findOne({ owner: user._id }).lean();
  if (!business || business.verification !== "approved") return { reason: "SELLO must approve your business documents first." };
  if (!hasActiveBusinessMembership(business)) return { reason: "This needs an active Business Membership, or free access from SELLO." };
  if ((business.noExpiry || isFreeTerm(business)) && !grantedByAdmin(business)) return { reason: "This needs a paid Business Membership, or free access from SELLO. Contact SELLO to ask for it." };
  if (!getBusinessFeatureEligibility(user, business).inspections) return { reason: "Inspections are switched off for your account." };
  const paused = await InspectionProvider.exists({ owner: user._id, kind: business.kind === "garage" ? "garage" : "dealer", status: { $in: ["suspended", "revoked"] } });
  return paused ? { reason: "SELLO has paused your inspections." } : { business };
};
/** The profile that a new inspection belongs to. It is made on first use and stays closed for bookings until prices and hours are set. */
const directProvider = async (user, office) => {
  if (!office) return ensureDealerInspectionProvider(user);
  const found = await InspectionProvider.find({ kind: "okara_office", status: { $nin: ["suspended", "revoked"] } }).sort({ createdAt: 1, _id: 1 }).lean();
  if (found.length) return found.find((row) => row.status === "approved") || found[0];
  return InspectionProvider.findOneAndUpdate({ _id: createHash("sha256").update("sello.office.inspection").digest("hex").slice(0, 24) },
    { $setOnInsert: { kind: "okara_office", name: "SELLO", city: "", address: "", status: "pending", setupComplete: false, hours: [], services: [] } }, { upsert: true, new: true, runValidators: false });
};
/** The inspections without a booking that this person may change. */
const directScope = async (user, office) => ({ source: "direct", provider: { $in: await InspectionProvider.find(office ? { kind: "okara_office" } : { owner: user._id }).distinct("_id") } });
router.get("/inspection-marketplace/direct/access", auth, handle(async (req, res) => {
  const { reason, business } = await directAccess(req.user);
  send(res, { allowed: !reason, reason: reason || null, categories: inspectionVehicleTypes,
    me: { name: business?.name || req.user.dealerInfo?.businessName || req.user.name || "", phone: business?.profile?.contact || req.user.dealerInfo?.businessPhone || req.user.phone || "", email: req.user.email || "" } });
}));

const directDetails = (body = {}) => {
  const trim = (value, max) => typeof value === "string" ? value.trim().slice(0, max) : "";
  const number = (value) => value === "" || value == null ? undefined : /^\d+$/.test(String(value).trim()) ? Number(value) : NaN;
  const customer = { name: trim(body.customer?.name, 80), phone: trim(body.customer?.phone, 20), email: trim(body.customer?.email, 120).toLowerCase() };
  const vehicle = { category: trim(body.vehicle?.category, 20) || "Car", ...Object.fromEntries([["make", 80], ["model", 80], ["variant", 100], ["registration", 40], ["vin", 40]].map(([key, max]) => [key, trim(body.vehicle?.[key], max)])),
    year: number(body.vehicle?.year), mileage: number(body.vehicle?.mileage) };
  if (customer.name.length < 2) fail(400, "Write the name of the customer or vehicle owner.");
  if (customer.phone.replace(/\D/g, "").length < 7) fail(400, "Write the contact number of the customer or vehicle owner.");
  if (customer.email && !/^\S+@\S+\.\S+$/.test(customer.email)) fail(400, "Check the email address, or leave it empty.");
  if (!inspectionVehicleTypes.includes(vehicle.category)) fail(400, "Choose a vehicle type.");
  if (!vehicle.make || !vehicle.model || !Number.isInteger(vehicle.year) || vehicle.year < 1900 || vehicle.year > new Date().getFullYear() + 1) fail(400, "Write the make, model and year of the vehicle.");
  if (vehicle.mileage != null && (!Number.isSafeInteger(vehicle.mileage) || vehicle.mileage > 9_999_999)) fail(400, `${vehicle.category === "Farm" ? "Working hours" : "Mileage"} must be a number up to 9,999,999.`);
  return { customer, vehicle };
};
router.post("/inspection-marketplace/direct", auth, handle(async (req, res) => {
  const { reason, office } = await directAccess(req.user);
  if (reason) fail(403, reason);
  const key = req.get("Idempotency-Key");
  if (!key || key.length > 100) fail(400, "Reload the page and try again.");
  const { customer, vehicle } = directDetails(req.body);
  const provider = await directProvider(req.user, office);
  if (!provider) fail(403, "Inspections are switched off for your account.");
  const now = new Date();
  const lookup = { provider: provider._id, source: "direct", idempotencyKey: `direct:${provider._id}:${key}` };
  const existing = await Booking.findOne(lookup);
  if (existing) return send(res, { id: existing.id });
  const row = await Booking.create({ ...lookup, directCustomer: customer, vehicle, mode: "onsite", serviceName: "Dealer Direct inspection", providerAddress: provider.address,
    startsAt: now, endsAt: now, occupiedUntil: now, status: "in_progress" });
  send(res, { id: row.id }, 201);
}));
router.put("/inspection-marketplace/direct/:id", auth, handle(async (req, res) => {
  if (!objectId(req.params.id)) fail(400, "Invalid inspection.");
  const { reason, office } = await directAccess(req.user);
  if (reason) fail(403, reason);
  const { customer, vehicle } = directDetails(req.body);
  const row = await Booking.findOneAndUpdate({ _id: req.params.id, ...await directScope(req.user, office), status: "in_progress" }, { $set: { directCustomer: customer, vehicle } });
  if (!row) fail(409, "This inspection is finished, so its details cannot be changed.");
  send(res, { id: row.id });
}));
router.delete("/inspection-marketplace/direct/:id", auth, handle(async (req, res) => {
  if (!objectId(req.params.id)) fail(400, "Invalid inspection.");
  const office = req.user.role === "admin" && await userHasPermission(req.user, "managePlatformSettings");
  // An unfinished direct inspection is cancelled, never erased. A finished report always stays.
  const row = await Booking.findOneAndUpdate({ _id: req.params.id, ...await directScope(req.user, office), status: "in_progress" },
    { $set: { status: "cancelled", cancellation: { at: new Date(), by: "provider", reason: "Stopped by the dealer", refundRequired: false } } });
  if (!row) fail(409, "Only an unfinished inspection can be stopped.");
  send(res, { status: "cancelled" });
}));

router.get("/inspection-marketplace/provider/bookings", auth, handle(async (req, res) => {
  const providers = await InspectionProvider.find(await fulfillmentProviderFilter(req.user)).distinct("_id");
  // Two separate lists, so many inspections without a booking never push a customer's booking out of view.
  const latest = (source) => Booking.find({ provider: { $in: providers }, source, status: { $nin: ["held", "needs_reschedule"] } })
    .populate("customer", "name email").populate("provider", "reportTemplate").sort({ startsAt: -1 }).limit(100).lean();
  const bookings = (await Promise.all([latest({ $ne: "direct" }), latest("direct")])).flat();
  send(res, bookings.map((booking) => {
    if (!["pending", "rejected"].includes(booking.providerDecision?.status)) return booking;
    const { listing, make, model, year } = booking.vehicle || {};
    return { ...booking, customer: undefined, contact: undefined, visitAddress: undefined, visitCoordinates: undefined, notes: undefined,
      vehicle: { listing, make, model, year } };
  }));
}));

router.patch("/inspection-marketplace/provider/bookings/:id/decision", auth, handle(async (req, res) => {
  const { action } = req.body ?? {};
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
  if (!objectId(req.params.id) || !["accepted", "rejected"].includes(action) ||
    (action === "rejected" && (!reason || reason.length > 500))) fail(400, "Choose a decision and enter a reason when rejecting.");
  await mongoose.connection.transaction(async (session) => {
    const booking = await Booking.findOne({ _id: req.params.id, status: "confirmed", "providerDecision.status": "pending" }).session(session);
    if (!booking) fail(409, "This booking is no longer awaiting acceptance.");
    const provider = await InspectionProvider.findOneAndUpdate({ _id: booking.provider, owner: req.user._id }, {
      $inc: { scheduleVersion: 1, __v: 1 },
    }, { session, new: true });
    if (!provider) fail(404, "Booking not available to this provider.");
    if ((action === "accepted" && provider.status !== "approved") ||
        ((provider.kind === "dealer" || action === "accepted") && !await isEligible(provider, new Date(), session))) {
      fail(409, "This provider is no longer eligible to accept bookings.");
    }
    booking.providerDecision = { status: action, reason, at: new Date() };
    const paid = action === "rejected" ? await cancelBooking(booking, { by: "provider", reason }, session) : (await booking.save({ session }), false);
    await notifyInspection(booking, action === "accepted" ? "Inspection accepted" : "Inspection declined",
      action === "accepted" ? "Your provider accepted the appointment." : `Your provider declined the appointment. ${nextStep(paid)}`, session,
      { provider: action === "accepted" ? "You accepted this inspection booking." : "You declined this inspection booking." });
  });
  send(res, { status: action });
}));

router.patch("/inspection-marketplace/provider/bookings/:id/cancel", auth, handle(async (req, res) => {
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
  if (!objectId(req.params.id) || !reason || reason.length > 500) fail(400, "Enter a reason for cancelling.");
  // Ownership alone is enough here: a lapsed membership must not trap a customer.
  const scope = req.user.role === "admin" ? await fulfillmentProviderFilter(req.user) : { owner: req.user._id };
  const providers = await InspectionProvider.find(scope).distinct("_id");
  await mongoose.connection.transaction(async (session) => {
    const booking = await Booking.findOne({ _id: req.params.id, provider: { $in: providers }, status: { $in: ["confirmed", "in_progress"] }, source: { $ne: "direct" } }).session(session);
    if (!booking) fail(409, "This booking can no longer be cancelled.");
    const paid = await cancelBooking(booking, { by: "provider", reason }, session);
    await notifyInspection(booking, "Inspection cancelled by provider", `Your provider cancelled the appointment. ${nextStep(paid)}`, session,
      { provider: "You cancelled this inspection booking.", admin: `The provider cancelled a confirmed booking. Reason: ${reason}` });
  });
  await auditAdminInspection(req, "inspection_office_cancelled", null, { status: "cancelled" });
  send(res, { status: "cancelled" });
}));

router.patch("/inspection-marketplace/provider/bookings/:id/progress", auth, handle(async (req, res) => {
  const status = req.body?.status;
  if (!objectId(req.params.id) || status !== "in_progress") fail(400, "Invalid inspection status.");
  const providers = await InspectionProvider.find(await fulfillmentProviderFilter(req.user)).distinct("_id");
  const booking = await Booking.findOneAndUpdate({
    _id: req.params.id, provider: { $in: providers },
    status: "confirmed", "providerDecision.status": { $nin: ["pending", "rejected"] },
  }, { $set: { status } });
  if (!booking) fail(409, "The booking is unavailable or has changed.");
  const before = bookingAuditState(booking);
  booking.status = status;
  await auditAdminInspection(req, "inspection_started", before, bookingAuditState(booking));
  send(res, booking);
}));

router.patch("/inspection-marketplace/provider/bookings/:id/propose-reschedule", auth, handle(async (req, res) => {
  const start = new Date(req.body?.start);
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
  const now = new Date();
  if (!objectId(req.params.id) || typeof req.body?.start !== "string" || !Number.isFinite(+start) ||
      start <= now || +start - +now > 14 * 86400000 || !reason || reason.length > 500) {
    fail(400, "Choose a future appointment within 14 days and enter a reason.");
  }
  let before;
  const updated = await mongoose.connection.transaction(async (session) => {
    const providers = await InspectionProvider.find(await fulfillmentProviderFilter(req.user)).session(session);
    const booking = await Booking.findOne({ _id: req.params.id, provider: { $in: providers.map((row) => row._id) },
      status: "confirmed", "providerDecision.status": "accepted" }).session(session);
    if (!booking) fail(404, "Accepted booking not available to this provider.");
    const provider = providers.find((row) => row._id.equals(booking.provider));
    const service = provider.services.id(booking.service);
    const window = service?.active && inspectionWindow(provider, service, start);
    if (!window || !await isEligible(provider, now, session)) fail(409, "Choose an appointment within your availability.");
    const rows = await Booking.find({ ...activeBookings(provider._id, now), _id: { $ne: booking._id },
      startsAt: { $lt: window.occupiedUntil }, occupiedUntil: { $gt: start } }).session(session).lean();
    if (!hasInspectionCapacity(rows, start, window.occupiedUntil, provider.capacity)) fail(409, "That appointment is full.");
    before = bookingAuditState(booking);
    booking.rescheduleProposal = { startsAt: start, requestedAt: now, reason };
    await booking.save({ session });
    await notifyInspection(booking, "Inspection reschedule proposed", "Review the proposed new appointment in My Inspections.", session);
    return booking;
  });
  await auditAdminInspection(req, "inspection_reschedule_proposed", before, bookingAuditState(updated));
  send(res, { startsAt: start });
}));

const bookingAuditState = (booking) => booking ? {
  status: booking.status, providerDecision: booking.providerDecision?.status ?? null,
  completedAt: booking.report?.completedAt ?? null,
  draftFields: Object.keys(booking.reportDraft || {}).sort(),
  rescheduleStartsAt: booking.rescheduleProposal?.startsAt ?? null,
} : null;
const auditAdminInspection = async (req, operation, before, after) => {
  if (req.user.role === "admin") await createAuditLog(req.user, "settings_changed", {
    operation, bookingId: req.params.id, before, after,
  }, null, req);
};

const reportTextFields = ["inspector", "mechanical", "body", "tyres", "electrical", "interior", "remarks", "overall"];
const documentationFields = ["biometricVerification", "smartCardAvailable", "tokenTaxPaid"];
const ratedSections = ["mechanical", "body", "tyres", "electrical", "interior"];
const reportRatings = ["good", "fair", "poor"];
const reportDraftScope = async (req) => {
  if (!objectId(req.params.id)) fail(400, "Invalid booking.");
  const providers = await InspectionProvider.find(await fulfillmentProviderFilter(req.user)).distinct("_id");
  return { _id: req.params.id, provider: { $in: providers }, status: "in_progress" };
};
router.get("/inspection-marketplace/provider/bookings/:id/report-draft", auth, handle(async (req, res) => {
  const record = await Booking.findOne(await reportDraftScope(req)).select("+reportDraft").lean();
  if (!record) fail(404, "Inspection draft unavailable.");
  const draft = record.reportDraft || {};
  const photos = await draftPhotos(record._id);
  send(res, { ...(draft.version === 2 ? { ...inspectionFormValues(draft), checklist: draft.checklist } : draft), photos: photos.map(photoView) });
}));
/** Photos are kept with the unfinished inspection as soon as they are chosen, so nothing is lost before it is finished. */
const MAX_REPORT_PHOTOS = 5;
const draftPhotos = (booking) => InspectionReportPhoto.find({ booking }).select("contentType +bytes").sort({ createdAt: 1, _id: 1 }).limit(MAX_REPORT_PHOTOS);
const photoView = (photo) => ({ id: photo._id, contentType: photo.contentType, base64: photo.bytes.toString("base64") });
const readPhotos = (files) => (files || []).map((file) => {
  const contentType = getInspectionReportPhotoType(file.buffer);
  if (!contentType || file.mimetype !== contentType) fail(400, "Upload valid JPG or PNG inspection photos.");
  return { contentType, bytes: file.buffer };
});
const checklistAnswers = ["ok", "attention", "not_checked"];
/** The provider's own extra checks, in the order that was saved with the booking. */
const readChecklist = (items = [], answers = []) => (items || []).slice(0, 60).map((_item, index) => checklistAnswers.includes(answers?.[index]) ? answers[index] : "");
router.put("/inspection-marketplace/provider/bookings/:id/report-draft", auth, handle(async (req, res) => {
  if (req.body?.version === 2) {
    const scope = await reportDraftScope(req);
    const current = await Booking.findOne(scope).select("vehicle.category checklist").lean();
    if (!current) fail(404, "Inspection draft unavailable.");
    const { report: draft } = readInspectionForm(req.body, { category: current.vehicle?.category });
    draft.checklist = readChecklist(current.checklist, req.body.checklist);
    const saved = await Booking.findOneAndUpdate(scope, { $set: { reportDraft: draft } }).select("+reportDraft");
    if (!saved) fail(409, "This inspection has already changed.");
    await auditAdminInspection(req, "inspection_report_draft_saved", bookingAuditState(saved), { ...bookingAuditState(saved), draftFields: Object.keys(draft).sort() });
    return send(res, { ...inspectionFormValues(draft), checklist: draft.checklist });
  }
  const draft = {};
  for (const field of reportTextFields) {
    if (typeof req.body?.[field] === "string") draft[field] = req.body[field].slice(0, field === "inspector" ? 120 : 2000);
  }
  for (const field of documentationFields) {
    if (["yes", "no"].includes(req.body?.[field])) draft[field] = req.body[field];
  }
  for (const field of ratedSections) {
    if (reportRatings.includes(req.body?.[`${field}Rating`])) draft[`${field}Rating`] = req.body[`${field}Rating`];
  }
  if (Array.isArray(req.body?.checklist)) {
    draft.checklist = req.body.checklist.slice(0, 60).map((value) => ["ok", "attention", "not_checked"].includes(value) ? value : "");
  }
  const record = await Booking.findOneAndUpdate(await reportDraftScope(req), { $set: { reportDraft: draft } }).select("+reportDraft");
  if (!record) fail(404, "Inspection draft unavailable.");
  await auditAdminInspection(req, "inspection_report_draft_saved", bookingAuditState(record),
    { ...bookingAuditState(record), draftFields: Object.keys(draft).sort() });
  send(res, draft);
}));

// One text field with the form and its signature, and up to five photos.
const uploadPhotos = multer({ limits: { fileSize: 2 * 1024 * 1024, files: MAX_REPORT_PHOTOS, fields: 1, fieldSize: 256 * 1024 } }).array("photos", MAX_REPORT_PHOTOS);
const receivePhotos = (req, res, next) => uploadPhotos(req, res, (error) => error
  ? res.status(400).json({ success: false, message: "Upload up to five JPG or PNG photos, each up to 2 MB." })
  : next());
router.post("/inspection-marketplace/provider/bookings/:id/report-photos", auth, receivePhotos, handle(async (req, res) => {
  const scope = await reportDraftScope(req), added = readPhotos(req.files);
  if (!added.length) fail(400, "Choose a photo.");
  if (!await Booking.exists(scope)) fail(404, "This inspection is unavailable or already completed.");
  await InspectionReportPhoto.init();
  await mongoose.connection.transaction(async (session) => {
    // The write on the inspection makes two uploads at the same moment wait for each other.
    if (!(await Booking.updateOne(scope, { $inc: { __v: 1 } }, { session })).matchedCount) fail(409, "This inspection has already changed.");
    if (await InspectionReportPhoto.countDocuments({ booking: req.params.id }).session(session) + added.length > MAX_REPORT_PHOTOS) fail(409, "An inspection can have up to five photos.");
    await InspectionReportPhoto.create(added.map((photo) => ({ ...photo, booking: req.params.id })), { session, ordered: true });
  });
  send(res, (await draftPhotos(req.params.id)).map(photoView), 201);
}));
router.delete("/inspection-marketplace/provider/bookings/:id/report-photos/:photo", auth, handle(async (req, res) => {
  const scope = await reportDraftScope(req);
  if (!objectId(req.params.photo) || !await Booking.exists(scope)) fail(404, "This inspection is unavailable or already completed.");
  await InspectionReportPhoto.deleteOne({ _id: req.params.photo, booking: req.params.id });
  send(res, (await draftPhotos(req.params.id)).map(photoView));
}));
router.put("/inspection-marketplace/provider/bookings/:id/report", auth, receivePhotos, handle(async (req, res) => {
  if (!objectId(req.params.id)) fail(400, "Invalid booking.");
  let input = req.body ?? {};
  if (req.is("multipart/form-data")) {
    try { input = JSON.parse(input.report); } catch { fail(400, "Invalid inspection report."); }
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) fail(400, "Invalid inspection report.");
  const photos = readPhotos(req.files);
  const report = {};
  const modern = input.version === 2;
  if (!modern) for (const field of reportTextFields) {
    const limit = field === "inspector" ? 120 : 2000;
    if (typeof input[field] !== "string" || !input[field].trim() || input[field].length > limit) fail(400, "Complete every report section.");
    report[field] = input[field].trim();
  }
  if (!modern && input.ratings != null) {
    if (ratedSections.some((field) => !reportRatings.includes(input.ratings?.[field]))) fail(400, "Rate every inspected section Good, Fair or Poor.");
    report.ratings = Object.fromEntries(ratedSections.map((field) => [field, input.ratings[field]]));
  }
  const checklistInput = Array.isArray(input.checklist) ? input.checklist : [];
  report.documentation = {};
  if (!modern) for (const field of documentationFields) {
    if (typeof input.documentation?.[field] !== "boolean") fail(400, "Complete all three documentation checks.");
    report.documentation[field] = input.documentation[field];
  }
  const candidates = await InspectionProvider.find(await fulfillmentProviderFilter(req.user)).select("name address city owner reportTemplate");
  const booking = await Booking.findOne({ _id: req.params.id, provider: { $in: candidates.map((p) => p._id) }, status: "in_progress" }).select("+reportDraft");
  if (!booking) fail(409, "This inspection is unavailable or already completed.");
  const provider = candidates.find((candidate) => candidate._id.equals(booking.provider));
  const kept = (await InspectionReportPhoto.find({ booking: booking._id }).select("_id").sort({ createdAt: 1, _id: 1 }).lean()).map((photo) => photo._id);
  if (kept.length + photos.length > MAX_REPORT_PHOTOS) fail(400, "An inspection can have up to five photos.");
  let signature = null, vehicle = null;
  if (modern) {
    const { report: form, problem } = readInspectionForm(input, { category: booking.vehicle?.category, finish: true });
    if (problem) fail(400, problem);
    const { signature: drawn, vehicle: missing, ...answers } = form;
    Object.assign(report, answers);
    const bytes = Buffer.from(drawn.slice(drawn.indexOf(",") + 1), "base64");
    if (getInspectionReportPhotoType(bytes) !== "image/png") fail(400, "Sign the report again.");
    signature = { contentType: "image/png", bytes };
    // Details that the booking did not have. What the customer wrote is never replaced.
    vehicle = Object.fromEntries(Object.entries(missing).filter(([key, value]) => value !== "" && value != null && (booking.vehicle?.[key] == null || booking.vehicle[key] === "")).map(([key, value]) => [`vehicle.${key}`, value]));
    // The three checks that older screens and shared links read. "Not Checked" stays empty there.
    for (const [old, key] of [["biometricVerification", "biometric"], ["smartCardAvailable", "smartCard"], ["tokenTaxPaid", "tokenTax"]]) if (form.papers[key] !== "not_checked") report.documentation[old] = form.papers[key] === "yes";
    const [business, owner] = provider.owner ? await Promise.all([BusinessMembership.findOne({ owner: provider.owner }).select("garageMedia.logo profile.contact").lean(), User.findById(provider.owner).select("phone avatar dealerInfo.businessPhone").lean()]) : [];
    report.provider = { name: provider.name, address: provider.address, city: provider.city, phone: business?.profile?.contact || owner?.dealerInfo?.businessPhone || owner?.phone || "",
      logo: business?.garageMedia?.logo || (/^https:/.test(owner?.avatar || "") && !/ui-avatars\.com/.test(owner.avatar) ? owner.avatar : "") };
  }
  if (provider.reportTemplate?.requirePhotos && !photos.length && !kept.length) fail(400, "This report requires at least one inspection photo.");
  if (booking.checklist?.length) {
    report.checklist = booking.checklist.map((item, index) => {
      if (!["ok", "attention", "not_checked"].includes(checklistInput[index])) fail(400, "Complete every checklist item.");
      return { item, result: checklistInput[index] };
    });
  }
  report.providerName = provider.name;
  report.template = provider.reportTemplate;
  report.completedAt = new Date();
  if (photos.length || signature) await InspectionReportPhoto.init();
  await mongoose.connection.transaction(async (session) => {
    const current = await Booking.findOne({ _id: booking._id, status: "in_progress" }).session(session);
    if (!current) fail(409, "This inspection has already changed.");
    const year = current.vehicle?.year;
    const mileage = current.vehicle?.mileage;
    if (!Number.isInteger(year) || year < 1900 || year > new Date().getFullYear() + 1) {
      fail(400, "The report requires a valid vehicle model year.");
    }
    if (mileage != null && (!Number.isSafeInteger(mileage) || mileage < 0 || mileage > 9_999_999)) {
      fail(400, "The report requires mileage between 0 and 9,999,999 km if provided.");
    }
    const stored = photos.length ? await InspectionReportPhoto.create(photos.map((photo) => ({ ...photo, booking: booking._id })), { session, ordered: true }) : [];
    // Only photos that still exist, in the order they were added.
    const present = kept.length ? await InspectionReportPhoto.find({ _id: { $in: kept } }).session(session).distinct("_id") : [];
    const all = [...kept.filter((id) => present.some((other) => other.equals(id))), ...stored.map((photo) => photo._id)];
    if (all.length) report.photos = all;
    if (signature) report.signature = (await InspectionReportPhoto.create([{ ...signature, booking: booking._id }], { session }))[0]._id;
    const credited = await creditInspectionWallet(current, req.user._id, session);
    const result = await Booking.updateOne({ _id: booking._id, status: "in_progress" }, { $set: {
      status: "completed", report, ...vehicle, ...(credited ? { walletCredit: { owner: req.user._id, creditedAt: report.completedAt } } : {}),
    }, $unset: { reportDraft: 1 } }, { session });
    if (!result.modifiedCount) fail(409, "This inspection has already changed.");
    if (booking.source !== "direct") await notifyInspection(booking, "Inspection report ready", "Download your report from My Inspections.", session);
  });
  await auditAdminInspection(req, "inspection_report_completed", bookingAuditState(booking),
    { ...bookingAuditState(booking), status: "completed", completedAt: report.completedAt, draftFields: [] });
  send(res, { id: booking.id, status: "completed" });
}));

const reportPayload = async (booking) => ({ id: booking._id, source: booking.source || "booking", vehicle: booking.vehicle, ...booking.report, photos: await reportPhotos(booking), signature: await reportSignature(booking),
  customer: booking.source === "direct" ? booking.directCustomer : { name: booking.contact?.name || booking.customer?.name, phone: booking.contact?.phone || booking.customer?.phone, email: booking.customer?.email } });
const finishedReport = async (id, scope) => {
  if (!objectId(id)) fail(400, "Invalid booking.");
  const booking = await Booking.findOne({ _id: id, status: "completed", ...scope }).select("source vehicle report contact directCustomer customer").populate("customer", "name email phone").lean();
  if (!booking?.report?.completedAt) fail(404, "Report unavailable.");
  return reportPayload(booking);
};
const sendReport = async (req, res, scope) => send(res, await finishedReport(req.params.id, scope));
router.get("/inspection-marketplace/bookings/:id/report", auth, handle(async (req, res) => {
  const providers = await InspectionProvider.find({ owner: req.user._id }).distinct("_id");
  await sendReport(req, res, { $or: [{ customer: req.user._id }, { provider: { $in: providers } }] });
}));
/** The PDF of a finished report, as a file that any browser or app can open. */
const sendPdf = async (req, res, report) => {
  const file = await inspectionPdf(report);
  res.removeHeader("Content-Security-Policy"); // It is a file, not a page. Some PDF viewers stop at page rules.
  res.set({ "Content-Type": "application/pdf", "Content-Length": file.length, "X-Robots-Tag": "noindex",
    "Content-Disposition": `${req.query.download === "1" ? "attachment" : "inline"}; filename="SELLO-inspection-${inspectionReference(report.id)}.pdf"` });
  res.end(file);
};
const pdfPurpose = { audience: "inspection-report-pdf" };
// The address works for 15 minutes and opens this one report only. The rights are checked when it is made.
router.post("/inspection-marketplace/bookings/:id/report-pdf", auth, handle(async (req, res) => {
  if (!objectId(req.params.id)) fail(400, "Invalid booking.");
  const staff = req.user.role === "admin" && await userHasPermission(req.user, "managePlatformSettings");
  const scope = staff ? {} : { $or: [{ customer: req.user._id }, { provider: { $in: await InspectionProvider.find({ owner: req.user._id }).distinct("_id") } }] };
  if (!await Booking.exists({ _id: req.params.id, status: "completed", "report.completedAt": { $exists: true }, ...scope })) fail(404, "Report unavailable.");
  const token = jwt.sign({ report: req.params.id }, process.env.JWT_SECRET, { ...pdfPurpose, expiresIn: "15m" });
  send(res, { path: `/inspection-marketplace/report-pdf/${token}` }, 201);
}));
router.get("/inspection-marketplace/report-pdf/:token", handle(async (req, res) => {
  let id;
  try { id = jwt.verify(req.params.token, process.env.JWT_SECRET, pdfPurpose).report; } catch { fail(404, "This PDF address has expired. Go back to SELLO and open the report again."); }
  await sendPdf(req, res, await finishedReport(id, {}));
}));
router.get("/admin/inspection-marketplace/bookings/:id/report", ...admin, handle((req, res) => sendReport(req, res, {})));

const shareLinkDays = 30;
const shareTokenPattern = /^[A-Za-z0-9_-]{32,64}$/;
const shareView = (token, expiresAt) => ({ token, expiresAt, path: `/inspection-report/${token}` });
/** Who may share a report: the customer who booked it, or the dealer who made a direct inspection. */
const shareScope = async (user) => ({ $or: [{ customer: user._id }, await directScope(user, user.role === "admin" && await userHasPermission(user, "managePlatformSettings"))] });
router.post("/inspection-marketplace/bookings/:id/share", auth, handle(async (req, res) => {
  if (req.body?.includeIdentifiers != null && typeof req.body.includeIdentifiers !== "boolean") fail(400, "Choose whether to share vehicle identifiers.");
  const includeIdentifiers = req.body?.includeIdentifiers === true;
  const includePhotos = req.body?.includePhotos === true;
  if (!objectId(req.params.id)) fail(400, "Invalid booking.");
  const booking = await Booking.findOne({ _id: req.params.id, ...await shareScope(req.user), status: "completed", "report.completedAt": { $exists: true } })
    .select("reportShare");
  if (!booking) fail(404, "Report unavailable.");
  const now = new Date();
  if (booking.reportShare?.token && !booking.reportShare.revokedAt && booking.reportShare.expiresAt > now &&
      booking.reportShare.includeIdentifiers === includeIdentifiers && Boolean(booking.reportShare.includePhotos) === includePhotos) {
    return send(res, shareView(booking.reportShare.token, booking.reportShare.expiresAt));
  }
  const token = randomBytes(24).toString("base64url");
  const expiresAt = new Date(+now + shareLinkDays * 86400000);
  await Booking.updateOne({ _id: booking._id }, {
    $set: { reportShare: { token, createdAt: now, expiresAt, createdBy: req.user._id, includeIdentifiers, includePhotos } },
  });
  send(res, shareView(token, expiresAt), 201);
}));
router.delete("/inspection-marketplace/bookings/:id/share", auth, handle(async (req, res) => {
  if (!objectId(req.params.id)) fail(400, "Invalid booking.");
  const booking = await Booking.findOne({ _id: req.params.id, ...await shareScope(req.user) }).select("reportShare").lean();
  if (!booking?.reportShare?.token) fail(404, "No share link is active for this report.");
  await Booking.updateOne({ _id: booking._id }, { $set: { "reportShare.revokedAt": new Date() } });
  send(res, { revoked: true });
}));
const sharedReport = async (req) => {
  const token = typeof req.params.token === "string" ? req.params.token : "";
  if (!shareTokenPattern.test(token)) fail(404, "This inspection report link is unavailable.");
  const booking = await Booking.findOne({
    "reportShare.token": token, "reportShare.revokedAt": { $exists: false },
    "reportShare.expiresAt": { $gt: new Date() }, status: "completed", "report.completedAt": { $exists: true },
  }).select("reportShare.includeIdentifiers reportShare.includePhotos").lean();
  const report = booking && await sharedReportView(booking._id, { identifiers: booking.reportShare?.includeIdentifiers, photos: booking.reportShare?.includePhotos });
  if (!report) fail(404, "This inspection report link is unavailable or has expired.");
  return report;
};
router.get("/inspection-marketplace/inspection-share/:token", handle(async (req, res) => send(res, await sharedReport(req))));
router.get("/inspection-marketplace/inspection-share/:token/pdf", handle(async (req, res) => sendPdf(req, res, await sharedReport(req))));

router.get("/admin/inspection-marketplace/owners", ...admin, handle(async (req, res) => {
  const kind = req.query.kind === "garage" ? "garage" : "dealer";
  const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
  const pattern = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  const selected = objectId(req.query.selected) ? req.query.selected : null;
  const filter = { status: "active", ...(kind === "dealer" ? { role: "dealer" } : { role: { $in: ["dealer", "individual"] } }),
    ...(q ? { $or: [{ name: pattern }, { email: pattern }, { "dealerInfo.businessName": pattern }] } : selected ? { _id: selected } : {}) };
  send(res, await User.find(filter).select("name email dealerInfo.businessName").sort("name _id").limit(25).lean());
}));

router.get("/admin/inspection-marketplace/provider-gaps", ...admin, handle(async (req, res) => {
  if (req.query.after && !objectId(req.query.after)) fail(400, "Invalid report cursor.");
  const owners = typeof req.query.owners === "string" ? req.query.owners.split(",") : undefined;
  if (owners && (owners.length > 100 || owners.some(id => !objectId(id)))) fail(400, "Choose valid dealer accounts.");
  const report = await eligibleDealerInspectionGaps({ after: req.query.after, owners, kind: req.query.kind === "garage" ? "garage" : "dealer", limit: INSPECTION_BACKFILL_BATCH_SIZE });
  send(res, { ...report, missingCount: report.missing.length, backfillAllowed: true,
    batchSize: INSPECTION_BACKFILL_BATCH_SIZE, confirmationRequired: INSPECTION_BACKFILL_CONFIRMATION });
}));

router.post("/admin/inspection-marketplace/provider-backfill", ...admin, handle(async (req, res) => {
  const { owners, confirmation } = req.body ?? {};
  if (confirmation !== INSPECTION_BACKFILL_CONFIRMATION) fail(400, "Review the dry-run IDs and explicitly confirm profile creation.");
  if (!Array.isArray(owners) || !owners.length || owners.length > INSPECTION_BACKFILL_BATCH_SIZE || owners.some(id => !objectId(id))) {
    fail(400, `Choose up to ${INSPECTION_BACKFILL_BATCH_SIZE} dealer IDs from the dry-run report.`);
  }
  send(res, await applyDealerInspectionBackfill(owners, req.user));
}));

router.get("/admin/inspection-marketplace", ...adminFinance, handle(async (req, res) => {
  const { provider, status, complaint } = req.query;
  const page = Math.max(1, Math.min(10000, parseInt(req.query.page, 10) || 1));
  const limit = [10, 25, 50].includes(Number(req.query.limit)) ? Number(req.query.limit) : 25;
  const query = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
  if ((provider && !objectId(provider)) ||
    (status && !Booking.schema.path("status").enumValues.includes(status))) fail(400, "Choose a valid provider and booking status.");
  const openComplaint = { complaints: { $elemMatch: { resolvedAt: { $exists: false } } } };
  const source = ["booking", "direct"].includes(req.query.source) ? req.query.source : "";
  const filter = { ...(source && { source: source === "direct" ? "direct" : { $ne: "direct" } }), ...(provider && { provider }), ...(status && { status }), ...(complaint === "open" && openComplaint) };
  if (query) {
    const literal = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = { $regex: literal, $options: "i" };
    const customers = await User.find({ $or: [{ name: match }, { email: match }] }).distinct("_id");
    filter.$or = ["contact.name", "contact.phone", "vehicle.make", "vehicle.model", "vehicle.registration", "serviceName", "directCustomer.name", "directCustomer.phone"]
      .map((field) => ({ [field]: match }));
    filter.$or.push({ customer: { $in: customers } });
    const reference = query.replace(/^SI-/i, "");
    if (objectId(reference)) filter.$or.push({ _id: reference });
  }
  const count = (test) => ({ $sum: { $cond: [test, 1, 0] } });
  const [providers, bookings, totalBookings, openComplaints, performance] = await Promise.all([
    InspectionProvider.find().sort("name"),
    Booking.find(filter).sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit).limit(limit)
      .populate("customer", "name email")
      .populate("order", "status payment.verifiedAt manualPayment.method manualPayment.reference adjustment.state inspectionRefund.status inspectionRefund.manualReference inspectionRefund.manualReviewedAt"),
    Booking.countDocuments(filter),
    Booking.countDocuments(openComplaint),
    Booking.aggregate([
      { $match: { status: { $nin: ["held", "expired"] }, source: { $ne: "direct" } } },
      { $group: { _id: "$provider", bookings: { $sum: 1 },
        completed: count({ $eq: ["$status", "completed"] }),
        declined: count({ $eq: ["$providerDecision.status", "rejected"] }),
        cancelled: count({ $and: [{ $eq: ["$cancellation.by", "provider"] }, { $ne: ["$providerDecision.status", "rejected"] }] }),
        missed: count({ $eq: ["$cancellation.by", "no_show"] }),
        complaints: { $sum: { $size: { $ifNull: ["$complaints", []] } } },
      } },
    ]),
  ]);
  send(res, { providers, bookings, totalBookings, openComplaints, performance });
}));

router.get("/admin/inspection-marketplace/settings", ...admin, handle(async (_req, res) => {
  send(res, { ...await loadInspectionSettings(), vehicleTypes: inspectionVehicleTypes });
}));

router.put("/admin/inspection-marketplace/settings", ...admin, handle(async (req, res) => {
  const value = parseInspectionSettings(req.body);
  const before = await loadInspectionSettings();
  await Settings.findOneAndUpdate({ key: inspectionSettingsKey }, {
    $set: { value, type: "object", category: "payment", description: "Inspection marketplace pricing and rules", updatedBy: req.user._id },
  }, { upsert: true, runValidators: true });
  await createAuditLog(req.user, "settings_changed", { operation: "inspection_settings_changed", before, after: value }, null, req);
  send(res, { ...value, vehicleTypes: inspectionVehicleTypes });
}));

router.patch("/admin/inspection-marketplace/bookings/:id", ...admin, handle(async (req, res) => {
  const { action } = req.body ?? {};
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
  const startsAt = new Date(req.body?.start);
  if (!objectId(req.params.id) || !["cancel", "reschedule", "resolve_complaint"].includes(action) || !reason ||
      reason.length > (action === "resolve_complaint" ? 1000 : 500)) fail(400, "Choose an action and enter a reason.");
  if (action === "reschedule" && (typeof req.body.start !== "string" || !(startsAt > new Date()) || +startsAt - Date.now() > 14 * 86400000)) {
    fail(400, "Choose a future appointment within 14 days.");
  }
  let before;
  const booking = await mongoose.connection.transaction(async (session) => {
    const record = await Booking.findById(req.params.id).session(session);
    if (!record) fail(404, "Booking not found.");
    before = { status: record.status, startsAt: record.startsAt };
    if (action === "resolve_complaint") {
      const open = record.complaints.find((row) => !row.resolvedAt);
      if (!open) fail(409, "This booking has no open complaint.");
      open.set({ response: reason, resolvedAt: new Date(), resolvedBy: req.user._id });
      await record.save({ session });
      await notifyInspection(record, "Inspection complaint answered", `SELLO answered your complaint: ${reason}`, session,
        { provider: "SELLO resolved a customer complaint about this inspection." });
    } else if (action === "cancel") {
      if (!["confirmed", "in_progress", "needs_reschedule"].includes(record.status)) fail(409, "Only an active booking can be cancelled.");
      const paid = await cancelBooking(record, { by: "admin", reason }, session);
      await notifyInspection(record, "Inspection cancelled by SELLO", `SELLO cancelled your appointment. Reason: ${reason} ${nextStep(paid)}`, session,
        { provider: `SELLO cancelled this inspection booking. Reason: ${reason}` });
    } else {
      if (!["confirmed", "needs_reschedule"].includes(record.status)) fail(409, "Only a confirmed booking can be moved.");
      await moveBooking(record, startsAt, session);
      await notifyInspection(record, "Inspection rescheduled", "SELLO moved your appointment. Open My Inspections to see the new time.", session,
        { provider: "SELLO moved this inspection appointment. Open the booking to see the new time." });
    }
    return record;
  });
  if (action === "resolve_complaint") await closeCase({ kind: "inspection", record: booking._id, by: req.user._id, note: reason });
  await createAuditLog(req.user, "settings_changed", { operation: `inspection_booking_${action}`, bookingId: booking.id, reason,
    before, after: { status: booking.status, startsAt: booking.startsAt } }, null, req);
  send(res, { id: booking.id, status: booking.status });
}));

router.post("/admin/inspection-marketplace/bookings/:id/refund-status", ...adminFinance, handle(async (req, res) => {
  if (!objectId(req.params.id)) fail(400, "Invalid booking.");
  const booking = await Booking.findById(req.params.id);
  if (!booking?.order) fail(404, "Inspection payment not found.");
  const order = await PaymentOrder.findOne({ _id: booking.order, target: booking._id, type: "inspection_booking" })
    .select("+safepayTracker");
  if (!order) fail(404, "Inspection payment not found.");
  if (order.status === "refunded") return send(res, { status: order.status });
  if (!["paid", "disputed"].includes(order.status)) fail(409, "This payment cannot be reconciled.");
  const tracker = await fetchOrderTracker(order).catch(() => fail(502, "Safepay status is currently unavailable."));
  const state = safepayAdjustmentStates[tracker?.state];
  if (!state) fail(409, "Safepay has not reported a refund or dispute.");
  if (order.adjustment?.state !== state) {
    await reconcileInspectionRefund(order._id, state, tracker.token);
    await createAuditLog(req.user, "settings_changed", { operation: "inspection_payment_reconciled", bookingId: booking.id, state }, null, req);
  }
  send(res, { status: (await PaymentOrder.findById(order._id).select("status")).status });
}));

router.post("/admin/inspection-marketplace/bookings/:id/refund", ...adminPayout, handle(async (req, res) => {
  if (!objectId(req.params.id)) fail(400, "Invalid booking.");
  if (await Booking.exists({ _id: req.params.id, customer: req.user._id })) fail(403, "This is your own account. Another staff member must do this.");
  // A confirmation is only recorded for a refund that can still be asked for.
  const refundable = await Booking.exists({ _id: req.params.id, status: "cancelled", "cancellation.refundRequired": true });
  const order = refundable && await PaymentOrder.findOne({ target: req.params.id, type: "inspection_booking", status: "paid",
    "inspectionRefund.requestedAt": { $exists: false }, "adjustment.state": { $exists: false } }).select("amountPaisas").lean();
  if (order && await waitsForSecondRefundPerson(PaymentOrder, order, req.user, order.amountPaisas / 100)) {
    await createAuditLog(req.user, "financial_access", { operation: "inspection_refund_first_confirmation", bookingId: req.params.id, amountPaisas: order.amountPaisas }, null, req);
    return send(res, { status: "waiting", message: SECOND_PERSON_MESSAGE }, 202);
  }
  await requestInspectionRefund(req.params.id, req.user._id);
  send(res, { status: "pending" }, 202);
}));

router.put("/admin/inspection-marketplace/bookings/:id/manual-refund", ...adminPayout, handle(async (req, res) => {
  const { action } = req.body ?? {};
  const reference = typeof req.body?.reference === "string" ? req.body.reference.trim() : "";
  if (!objectId(req.params.id) || !["record", "verify"].includes(action) ||
      (action === "record" && (!reference || reference.length > 120))) fail(400, "Enter a valid refund action and transfer reference.");
  if (action === "verify") {
    const waiting = await PaymentOrder.findOne({ target: req.params.id, type: "inspection_booking", status: "paid", "inspectionRefund.status": "needs_review", "inspectionRefund.manualReference": { $type: "string" } }).select("inspectionRefund").lean();
    if (waiting && !await stillHandlesMoney(waiting.inspectionRefund.requestedBy)) {
      await PaymentOrder.updateOne({ _id: waiting._id, "inspectionRefund.requestedBy": waiting.inspectionRefund.requestedBy }, { $set: { "inspectionRefund.requestedBy": req.user._id } });
      fail(409, "The person who recorded this refund can no longer handle payments. Your confirmation is saved now, so another staff member must verify it.");
    }
  }
  let before, after;
  try {
    await mongoose.connection.transaction(async (session) => {
      const booking = await Booking.findOne({ _id: req.params.id, status: "cancelled", "cancellation.refundRequired": true }).session(session);
      if (!booking?.order) fail(409, "This booking is not awaiting a refund.");
      if (sameAccount(req.user, booking.customer)) fail(403, "This is your own account. Another staff member must do this.");
      const order = await PaymentOrder.findOne({ _id: booking.order, target: booking._id, type: "inspection_booking", status: "paid" }).session(session);
      if (!order || order.adjustment?.state) fail(409, "An eligible, unadjusted payment is required.");
      const refundState = () => ({ refundRequired: Boolean(booking.cancellation?.refundRequired), fulfillment: order.fulfillment?.status ?? null,
        status: order.inspectionRefund?.status ?? null, reference: order.inspectionRefund?.manualReference ?? null });
      before = refundState();
      const existing = order.inspectionRefund;
      if (action === "record") {
        if (existing?.requestedAt) fail(409, "An existing refund request must be reconciled first.");
        order.inspectionRefund = {
          manualReference: reference, requestedAt: new Date(), requestedBy: req.user._id,
          amountPaisas: order.amountPaisas, status: "needs_review",
        };
      } else {
        if (!existing?.manualReference || existing.status !== "needs_review") fail(409, "There is no manual refund awaiting review.");
        if (existing.requestedBy?.equals(req.user._id)) fail(403, "A different Admin must verify the external transfer.");
        order.set({ "inspectionRefund.manualReviewedAt": new Date(), "inspectionRefund.manualReviewedBy": req.user._id,
          "inspectionRefund.status": "completed" });
        order.set("fulfillment.status", "revoked");
        booking.set("cancellation.refundRequired", false);
        await booking.save({ session });
        await notifyInspection(booking, "Inspection refund reviewed", "SELLO verified the external refund transfer.", session);
      }
      await order.save({ session });
      after = refundState();
    });
  } catch (error) {
    if (error.code === 11000) fail(409, "That external transfer reference is already recorded.");
    throw error;
  }
  await createAuditLog(req.user, "settings_changed", { operation: "inspection_manual_refund", bookingId: req.params.id, action, before, after }, null, req);
  send(res, { status: action === "record" ? "needs_review" : "completed" });
}));

router.post("/admin/inspection-marketplace/bookings/:id/settlement", ...adminPayout, handle(async (req, res) => {
  const reference = typeof req.body?.reference === "string" ? req.body.reference.trim() : "";
  if (!objectId(req.params.id) || !reference || reference.length > 120) fail(400, "Enter a valid payout reference.");
  let booking, before, changed;
  try {
    booking = await mongoose.connection.transaction(async (session) => {
      changed = false;
      const record = await Booking.findById(req.params.id).session(session);
      if (!record) fail(404, "Booking not found.");
      if (await InspectionProvider.exists({ _id: record.provider, owner: req.user._id })) fail(403, "This is your own account. Another staff member must do this.");
      if (record.settlement?.reference === reference) return record;
      if (record.settlement?.reference) fail(409, "A payout has already been recorded.");
      if (record.walletCredit?.creditedAt) fail(409, "These earnings are handled through the provider wallet.");
      if (record.status !== "completed" || !(record.providerPayablePaisas > 0) || record.cancellation?.refundRequired) {
        fail(409, "This inspection is not eligible for settlement.");
      }
      const order = await PaymentOrder.findOne({
        _id: record.order, target: record._id, buyer: record.customer, type: "inspection_booking",
        status: "paid", "fulfillment.status": "active",
      }).session(session);
      if (!order || order.adjustment?.state) fail(409, "The payment requires review before settlement.");
      before = { settlement: Object.fromEntries(["reference", "amountPaisas", "recordedAt", "recordedBy"].map(key => [key, record.settlement?.[key] ?? null])) };
      record.settlement = { reference, amountPaisas: record.providerPayablePaisas, recordedAt: new Date(), recordedBy: req.user._id };
      await record.save({ session });
      changed = true;
      return record;
    });
  } catch (error) {
    if (error.code === 11000) fail(409, "That payout reference is already recorded.");
    throw error;
  }
  if (changed) await createAuditLog(req.user, "settings_changed", { operation: "inspection_settlement_recorded", bookingId: booking.id,
    before, after: { settlement: Object.fromEntries(["reference", "amountPaisas", "recordedAt", "recordedBy"].map(key => [key, booking.settlement[key]])) } }, null, req);
  send(res, booking.settlement);
}));

const saveInspectionProvider = (selfService = false) => handle(async (req, res) => {
  const fields = ["kind", "owner", "name", "city", "address", "latitude", "longitude", "mobileRadiusKm", "status", "statusReason", "capacity", "slotMinutes",
    "bufferMinutes", "holdMinutes", "cancellationHours", "commissionMode", "commissionBasisPoints", "commissionFixedPaisas", "taxBasisPoints",
    "vehicleCategories", "hours", "blockedDates", "services", "reportTemplate"];
  const adminFields = ["kind", "owner", "status", "statusReason", "commissionMode", "commissionBasisPoints", "commissionFixedPaisas", "taxBasisPoints"];
  const input = Object.fromEntries(fields.filter((field) => Object.hasOwn(req.body ?? {}, field) &&
    (!selfService || !adminFields.includes(field))).map((field) => [field, req.body[field]]));
  const id = req.body?.id;
  if (id && !objectId(id)) fail(400, "Invalid provider.");
  let provider;
  if (selfService) {
    const business = await BusinessMembership.findOne({ owner: req.user._id }).lean();
    const eligibility = business?.kind === "garage" ? getBusinessFeatureEligibility(req.user, business) : await loadDealerFeatureEligibility(req.user);
    if (!eligibility.inspections) fail(403, "Inspection access requires active membership and approved business verification.");
    const scope = { owner: req.user._id, kind: business?.kind === "garage" ? "garage" : "dealer" };
    provider = id ? await InspectionProvider.findOne({ ...scope, _id: id }) : await ensureDealerInspectionProvider(req.user);
    if (["suspended", "revoked"].includes(provider?.status)) fail(403, "Admin has restricted this inspection provider.");
    input.status = "approved";
  } else {
    provider = id ? await InspectionProvider.findById(id) : input.kind === "dealer" && objectId(input.owner)
      ? await ensureDealerInspectionProvider(input.owner) : new InspectionProvider();
    if (!provider && !id) provider = new InspectionProvider();
  }
  if (!provider) fail(404, "Provider not found.");
  const before = provider.isNew ? null : Object.fromEntries(fields.map(field => [field, provider.toObject()[field] ?? null]));
  if (id && ["kind", "owner"].some((field) => Object.hasOwn(input, field) && String(input[field]) !== String(provider[field] ?? ""))) {
    fail(400, "Provider ownership and business type cannot change.");
  }
  if (["suspended", "revoked"].includes(input.status) &&
      (typeof input.statusReason !== "string" || !input.statusReason.trim())) {
    fail(400, "Enter a reason when suspending or revoking a provider.");
  }
  if (Object.hasOwn(input, "reportTemplate")) {
    const { instructions, requirePhotos } = input.reportTemplate ?? {};
    if (typeof instructions !== "string" || instructions.length > 1500 || typeof requirePhotos !== "boolean") {
      fail(400, "Enter report template instructions and specify whether photos are required.");
    }
    input.reportTemplate = { instructions, requirePhotos };
  }
  // Categories the provider already offered stay allowed. A new one waits for Admin, who allows each category for each provider.
  const offered = provider.isNew ? [] : requestedCategories(provider);
  provider.set(input);
  if (selfService) {
    if (!Array.isArray(provider.approvedCategories)) provider.approvedCategories = offered;
  } else if (Array.isArray(provider.approvedCategories)) {
    // A category that Admin adds in this form is allowed. One that the provider asked for still needs its own decision.
    provider.approvedCategories = [...new Set([...provider.approvedCategories, ...requestedCategories(provider).filter((name) => !offered.includes(name))])];
  }
  await provider.validate();
  const settings = await loadInspectionSettings();
  if (provider.vehicleCategories?.some((name) => !settings.vehicleCategories.includes(name))) {
    // Admin may have removed a category since this provider was last saved.
    provider.vehicleCategories = provider.vehicleCategories.filter((name) => settings.vehicleCategories.includes(name));
  }
  if (provider.vehicleCategories && !provider.vehicleCategories.length) fail(400, "Choose at least one vehicle category.");
  if (provider.commissionMode === "fixed" && provider.commissionFixedPaisas == null) fail(400, "Enter the fixed commission for this provider.");
  if (provider.kind !== "okara_office" && !provider.owner) fail(400, "Select a business account.");
  if (provider.status === "approved" && !await isEligible(provider, new Date())) fail(400, "The business must be verified and actively subscribed.");
  if (provider.status === "approved" && provider.kind !== "okara_office" &&
      !provider.services.some((service) => service.active)) fail(400, "Add at least one inspection that customers can book.");
  if (provider.services.some((service) => service.active && service.modes.includes("mobile")) &&
      (!provider.mobileRadiusKm || !Number.isFinite(provider.latitude) || !Number.isFinite(provider.longitude))) {
    fail(400, "For home visits, place your business on the map and enter how far you travel. Or untick \"We go to the customer\".");
  }
  if (!provider.hours.length || new Set(provider.hours.map((row) => row.weekday)).size !== provider.hours.length ||
      provider.hours.some((row) => row.closes <= row.opens) ||
      provider.blockedDates.some((date) => !/^\d{4}-\d{2}-\d{2}$/.test(date))) fail(400, "Enter valid working hours and blocked dates.");
  for (const service of provider.services) {
    if (!service.modes.length || new Set(service.modes).size !== service.modes.length) fail(400, "Select valid service locations.");
    if (!service.active) continue;
    if (!(service.pricePaisas > 0)) fail(400, `Enter a price for ${service.name}.`);
    const rules = settings.services.filter((rule) => rule.active);
    if (rules.length) {
      const rule = rules.find((row) => row.id === service.category);
      if (!rule) fail(400, `Choose a service category for ${service.name}.`);
      if (selfService && (service.pricePaisas < rule.minPaisas || service.pricePaisas > rule.maxPaisas)) {
        fail(400, `${service.name} must cost between PKR ${rule.minPaisas / 100} and PKR ${rule.maxPaisas / 100}.`);
      }
    }
  }
  const created = provider.isNew;
  provider.setupComplete = inspectionSetupComplete({ ...provider.toObject(), setupComplete: undefined });
  if (provider.status === "approved" && !provider.setupComplete) fail(400, "Complete the provider address, working hours and at least one bookable service.");
  const waiting = requestedCategories(provider).filter((name) => !provider.approvedCategories?.includes(name));
  const newRequest = selfService && waiting.some((name) => !offered.includes(name));
  await provider.save();
  if (newRequest) await Notification.create({ targetRole: "admin", title: "Vehicle category to approve", message: `${provider.name} asks to inspect: ${waiting.join(", ")}.`,
    actionUrl: "/admin/inspection-marketplace", actionText: "Inspection providers", metadata: { businessOwner: String(provider.owner) } });
  await createAuditLog(req.user, "settings_changed", { operation: "inspection_provider_saved", providerId: provider.id,
    status: provider.status, reason: provider.statusReason, before,
    after: Object.fromEntries(fields.map(field => [field, provider.toObject()[field] ?? null])) }, null, req);
  send(res, provider, created ? 201 : 200);
});

// Admin allows or stops one or more vehicle categories for one provider. Bookings that already exist stay as they are.
router.patch("/admin/inspection-marketplace/providers/:id/categories", ...admin, handle(async (req, res) => {
  const { approved } = req.body ?? {};
  if (!objectId(req.params.id) || !Array.isArray(approved) || approved.some((name) => !inspectionVehicleTypes.includes(name))) fail(400, "Choose valid vehicle categories.");
  const provider = await InspectionProvider.findById(req.params.id);
  if (!provider) fail(404, "Provider not found.");
  if (sameAccount(req.user, provider.owner)) fail(403, "This is your own account. Another staff member must do this.");
  const before = Array.isArray(provider.approvedCategories) ? [...provider.approvedCategories] : null;
  provider.approvedCategories = [...new Set(approved)];
  await provider.save();
  await createAuditLog(req.user, "settings_changed", { operation: "inspection_provider_categories_changed", providerId: provider.id, before, after: provider.approvedCategories }, provider.owner, req);
  if (provider.owner) await Notification.create({ recipient: provider.owner, title: "Vehicle categories updated", message: approved.length ? `SELLO allows you to inspect: ${provider.approvedCategories.join(", ")}.` : "SELLO has stopped your vehicle categories for now. Contact SELLO support.",
    actionUrl: `/${provider.kind === "garage" ? "garage" : "dealer"}/dashboard?tab=inspections`, actionText: "Inspection setup" });
  send(res, provider);
}));

router.get("/inspection-marketplace/provider/settings", auth, authorize("dealer", "individual"), handle(async (req, res) => {
  const business = await BusinessMembership.findOne({ owner: req.user._id }).lean();
  const eligibility = business?.kind === "garage" ? getBusinessFeatureEligibility(req.user, business) : await loadDealerFeatureEligibility(req.user);
  if (!eligibility.inspections) fail(403, "Inspection access requires active membership and approved business verification.");
  const provider = await ensureDealerInspectionProvider(req.user);
  const settings = await loadInspectionSettings();
  send(res, { provider, rules: { vehicleCategories: settings.vehicleCategories, services: settings.services.filter((rule) => rule.active),
    serviceChargePaisas: settings.serviceChargePaisas, commission: inspectionCommission(provider || {}, settings) } });
}));
router.put("/inspection-marketplace/provider/settings", auth, authorize("dealer", "individual"), saveInspectionProvider(true));
router.post("/admin/inspection-marketplace/providers", ...admin, saveInspectionProvider());

export default router;
