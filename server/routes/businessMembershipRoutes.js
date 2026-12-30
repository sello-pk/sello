import { priceWithPromotion } from "../services/promotions.js";
import { requirePaymentsEnabled, platformPaymentsEnabled } from "../services/featuredPaymentSettings.js";
import { notifyBusinessEvent } from "../services/businessMembershipEvents.js";
import { notifyManualPayment, readManualPayment, receiptUpload, saveManualPayment } from "../services/paymentMethods.js";
import express from "express";
import mongoose from "mongoose";
import rateLimit from "express-rate-limit";
import multer from "multer";
import { auth, authorize } from "../middlewares/authMiddleware.js";
import { hasPermission, hasAnyPermission, userHasPermission } from "../middlewares/permissionMiddleware.js";
import { BUSINESS_MEMBERSHIP_ADMIN_PERMISSIONS, businessMembershipActionCapability } from "../config/businessMembershipAdminAccess.js";
import { createAuditLog } from "../utils/helpers.js";
import { SECOND_PERSON_MESSAGE, waitsForSecondRefundPerson } from "../services/staffControls.js";
import User from "../models/userModel.js";
import PaymentOrder from "../models/paymentOrderModel.js";
import Settings from "../models/settingsModel.js";
import { BusinessCustomer, BusinessMembership, BusinessMembershipPlan as Plan, BusinessDocumentRenewal } from "../models/businessMembershipModel.js";
import { daysUntil } from "../services/businessMembershipNotifications.js";
import { businessVerificationTransitions, canReceiveComplimentaryMembership, canRenewMembership, freeMembershipEnd,
  hasActiveBusinessMembership, hasCurrentTerm, isFreeTerm, providerDetailsView } from "../services/businessMembershipRules.js";
import { fulfillBusinessMembership, pendingBusinessFulfillment, revokeRefundedBusinessMembership } from "../services/businessMembership.js";
import { getBusinessFeatureEligibility, getDealerFeatureEligibility, loadDealerFeatureEligibility } from "../services/dealerFeatureEligibility.js";
import { createSafepayCheckout, getSafepayConfig } from "../services/safepayCheckout.js";
import { fetchOrderTracker, safepayAdjustmentStates } from "../services/featuredSafepayStatus.js";
import { hostedMembershipCheckout } from "../services/membershipCheckout.js";
import { reconcileBusinessPayment, reconcileAwaitingBusinessPayments } from "../services/businessPaymentReconciliation.js";
import { calculateResaleValue } from "../controllers/valuationController.js";
import Car from "../models/carModel.js";
import { uploadCloudinary } from "../utils/cloudinary.js";
import { getIdentityImageType } from "../services/profileVerificationRules.js";
import { InspectionProvider } from "../models/inspectionMarketplaceModel.js";
import { getDealerOnboarding } from "../services/dealerOnboarding.js";
import { ensureDealerInspectionProvider } from "../services/dealerInspectionProvisioning.js";
import { getDealerDashboardSummary, getListingsExport } from "../services/dealerDashboardSummary.js";
import { getDealerMigrationList, isDealerMigrationUnlocked, runDealerMigration } from "../services/dealerMembershipMigration.js";
import { addPlanMemberCounts } from "../services/businessMembershipPlanSummary.js";

const router = express.Router();
const adminRead = [auth, authorize("admin"), hasPermission(BUSINESS_MEMBERSHIP_ADMIN_PERMISSIONS.read)];
const adminList = [auth, authorize("admin"), hasAnyPermission(
  BUSINESS_MEMBERSHIP_ADMIN_PERMISSIONS.read,
  BUSINESS_MEMBERSHIP_ADMIN_PERMISSIONS.managePayments,
)];
const adminDecision = [auth, authorize("admin"), hasPermission(BUSINESS_MEMBERSHIP_ADMIN_PERMISSIONS.decide)];
const adminPayments = [auth, authorize("admin"), hasPermission(BUSINESS_MEMBERSHIP_ADMIN_PERMISSIONS.managePayments)];
const adminCombinedDecision = [auth, authorize("admin"), hasAnyPermission(
  BUSINESS_MEMBERSHIP_ADMIN_PERMISSIONS.decide,
  BUSINESS_MEMBERSHIP_ADMIN_PERMISSIONS.managePayments,
)];
const limiter = rateLimit({ windowMs: 60000, limit: 20 });
const receiptLimit = rateLimit({ windowMs: 60000, limit: 20, keyGenerator: (req) => String(req.user._id) });
const garageUploadLimit = rateLimit({ windowMs: 60000, limit: 4 });
const inspectionEvidenceLimit = rateLimit({ windowMs: 60000, limit: 4, keyGenerator: (req) => String(req.user._id) });
const garageUpload = multer({ limits: { files: 6, fields: 0, fileSize: 2 * 1024 * 1024 } })
  .fields([{ name: "logo", maxCount: 1 }, { name: "photos", maxCount: 5 }]);
const inspectionEvidenceUpload = multer({
  limits: { files: 3, fields: 8, fileSize: 6 * 1024 * 1024, fieldSize: 1024 },
}).fields([{ name: "proof", maxCount: 1 }, { name: "video", maxCount: 1 }, { name: "support", maxCount: 1 }]);
const documentUpload = multer({ limits: { files: 1, fields: 3, fileSize: 6 * 1024 * 1024, fieldSize: 1024 } }).single("document");
const idValid = mongoose.isObjectIdOrHexString;
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const send = (res, data, status = 200) => res.status(status).json({ success: true, data });
const handle = (callback) => (req, res, next) => {
  res.set("Cache-Control", "no-store");
  Promise.resolve(callback(req, res)).catch((error) => {
    const status = error.status || (error.name === "ValidationError" ? 400 :
      error.code === 11000 || error.name === "VersionError" ? 409 : 0);
    if (status) return res.status(status).json({ success: false, message: status === 409 && !error.status ? "Record changed. Reload and try again." : error.message });
    next(error);
  });
};
const paymentQuery = { type: "business_membership" };
const auditFields = (record, fields) => record ? Object.fromEntries(fields.map(field => [field, record[field] ?? null])) : null;
const planAudit = record => auditFields(record, ["name", "period", "pricePaisas", "discountPaisas", "durationDays", "graceDays", "benefits", "active", "archivedAt"]);
const membershipAudit = record => auditFields(record, ["verification", "membership", "requiresActivationApproval", "startsAt", "expiresAt", "noExpiry", "graceUntil", "disabledTools"]);
const checkoutSetting = "businessMembershipSafepayEnabled";
const checkoutEnabled = async () => (await Settings.findOne({ key: checkoutSetting }).lean())?.value !== false;
// SELLO sells one membership plan. The newest active plan is the one on offer.
const offeredPlan = () => Plan.findOne({ active: true, archivedAt: { $exists: false } }).sort("-updatedAt -_id");
const PROFILE_NUMBERS = { yearsExperience: [70, "Years of experience"], inspectionStaff: [200, "Number of inspection staff"], inspectionBays: [200, "Number of bays"] };
const PROFILE_LISTS = { qualifications: "qualifications", inspectionEquipment: "inspection equipment" };
/** Details of an inspection business. A field that was not sent keeps its saved value, so an older page can never erase it. */
const readProviderDetails = (body = {}, saved = {}) => {
  const details = {};
  for (const [key, [max, label]] of Object.entries(PROFILE_NUMBERS)) {
    if (!Object.hasOwn(body, key)) { details[key] = saved[key]; continue; }
    const raw = body[key], value = raw === "" || raw == null ? undefined : Number(raw);
    if (value !== undefined && (!Number.isInteger(value) || value < 0 || value > max)) fail(400, `${label} must be a whole number from 0 to ${max}.`);
    details[key] = value;
  }
  for (const [key, label] of Object.entries(PROFILE_LISTS)) {
    if (!Object.hasOwn(body, key)) { details[key] = saved[key]; continue; }
    const rows = Array.isArray(body[key]) ? body[key] : null;
    if (!rows || rows.length > 20 || rows.some((row) => typeof row !== "string" || row.length > 200)) fail(400, `Enter up to 20 lines of ${label}, each up to 200 characters.`);
    details[key] = rows.map((row) => row.trim()).filter(Boolean);
  }
  return details;
};
/** An optional last day, saved as the start of that day in Pakistan. */
const readExpiry = (value) => {
  if (value === undefined || value === null || value === "") return undefined;
  const date = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00+05:00`) : new Date(NaN);
  if (!Number.isFinite(+date) || date.getFullYear() < 2000 || date.getFullYear() > 2100) fail(400, "Enter a valid expiry date.");
  return date;
};
const withExpiry = (rows = [], kind, expiresOn) => [...rows.filter((row) => row.kind !== kind), ...(expiresOn ? [{ kind, expiresOn }] : [])];
const readDocument = (kind, file) => {
  const bytes = file?.buffer;
  const contentType = !bytes ? null : kind === "video"
    ? (bytes.subarray(4, 8).toString() === "ftyp" && file.mimetype === "video/mp4" ? "video/mp4" : null)
    : bytes.subarray(0, 5).toString() === "%PDF-" ? "application/pdf" : getIdentityImageType(bytes);
  if (!contentType) fail(400, "Use PDF, PNG, or JPG for documents and MP4 for the video.");
  return { kind, contentType, bytes };
};
const memberView = (record) => ({
  id: record.id, name: record.name, kind: record.kind, verification: record.verification,
  membership: record.membership, startsAt: record.startsAt, expiresAt: record.expiresAt,
  requiresActivationApproval: record.requiresActivationApproval,
  graceUntil: record.graceUntil, planSnapshot: record.planSnapshot, badge: hasActiveBusinessMembership(record),
  complimentaryUntil: record.complimentaryGrant?.expiresAt,
  noExpiry: Boolean(record.noExpiry), free: hasCurrentTerm(record) && isFreeTerm(record), migratedAt: record.migratedAt,
  canRenew: canRenewMembership(record), auctionPartner: Boolean(record.auctionPartner?.approved),
  disabledTools: record.disabledTools || [],
  verificationReason: record.history?.findLast(({ action }) => action === `verification_${record.verification}`)?.reason,
  providerType: record.providerType,
  profile: record.profile, qualificationsVerified: Boolean(record.qualificationsVerified?.at), garageMedia: record.kind === "garage" ? record.garageMedia : undefined,
  inspectionApplication: record.inspectionApplication?.submittedAt ? {
    path: record.inspectionApplication.path,
    representative: record.inspectionApplication.representative,
    submittedAt: record.inspectionApplication.submittedAt,
    requestedDocuments: record.inspectionApplication.requestedDocuments,
    documentKinds: record.inspectionApplication.documentKinds,
    documents: (record.inspectionApplication.documentKinds || []).map((kind) => ({ kind, expiresOn: record.inspectionApplication.expiry?.find((row) => row.kind === kind)?.expiresOn })),
  } : undefined,
});
const requireActive = async (owner, tool) => {
  const business = await BusinessMembership.findOne({ owner });
  if (!hasActiveBusinessMembership(business)) fail(403, "An active, approved Business Membership is required.");
  if (business.disabledTools.includes(tool)) fail(403, "This membership tool has been disabled by an Admin.");
  return business;
};
const activeOnly = handle(async (req, res) => {
  await requireActive(req.user._id, "resale");
  const { currentValue, years, make } = req.body ?? {};
  if (!Number.isSafeInteger(currentValue) || currentValue < 1 || !Number.isInteger(years) || years < 1 || years > 30 ||
      typeof make !== "string" || !make.trim() || make.length > 80) fail(400, "Enter a valid resale estimate request.");
  return calculateResaleValue(req, res);
});
router.post("/business-membership/tools/resale", auth, limiter, activeOnly);

router.get("/business-membership/tools/overview", auth, handle(async (req, res) => {
  const business = await requireActive(req.user._id, "overview");
  const [inventory, customers] = await Promise.all([
    Car.aggregate([{ $match: { postedBy: req.user._id, status: { $ne: "deleted" } } },
      { $group: { _id: "$status", listings: { $sum: 1 }, views: { $sum: "$views" } } }]),
    business.disabledTools.includes("customers") ? null : BusinessCustomer.countDocuments({ business: business._id }),
  ]);
  send(res, { inventory, customers });
}));

router.get("/business-membership/tools/pricing", auth, handle(async (req, res) => {
  await requireActive(req.user._id, "pricing");
  const inventory = await Car.find({ postedBy: req.user._id, status: { $ne: "deleted" } })
    .select("make model year condition price city status views").sort({ updatedAt: -1, _id: -1 }).limit(101).lean();
  if (!req.query.listing) return send(res, { inventory: inventory.slice(0, 100), limited: inventory.length > 100 });
  if (!idValid(req.query.listing)) fail(400, "Choose a valid listing.");
  const listing = inventory.slice(0, 100).find((vehicle) => String(vehicle._id) === req.query.listing);
  if (!listing) fail(404, "Inventory listing unavailable.");
  const [market] = await Car.aggregate([
    { $match: { make: listing.make, model: listing.model, year: listing.year, condition: listing.condition,
      postedBy: { $ne: req.user._id }, status: "active", listingType: { $in: ["normal", null] },
      isApproved: { $in: [true, null] }, isAutoDeleted: { $ne: true }, price: { $gt: 0 },
      $or: [{ expiryDate: null }, { expiryDate: { $gt: new Date() } }] } },
    { $group: { _id: null, count: { $sum: 1 }, minimum: { $min: "$price" }, maximum: { $max: "$price" }, average: { $avg: "$price" } } },
    { $project: { _id: 0 } },
  ]).option({ maxTimeMS: 5000 });
  send(res, { listing, market: market || null });
}));

router.get("/business-membership/tools/customers", auth, handle(async (req, res) => {
  const business = await requireActive(req.user._id, "customers");
  send(res, await BusinessCustomer.find({ business: business._id }).sort("-updatedAt").limit(100));
}));

router.post("/business-membership/tools/customers", auth, limiter, handle(async (req, res) => {
  const business = await requireActive(req.user._id, "customers");
  const { id, name, contact = "", vehicle = "", note = "" } = req.body ?? {};
  if ((id && !idValid(id)) || typeof name !== "string" || !name.trim() || name.length > 120 ||
      [contact, vehicle, note].some((v) => typeof v !== "string") || contact.length > 120 || vehicle.length > 150 || note.length > 1000) fail(400, "Enter valid customer details.");
  const record = id ? await BusinessCustomer.findOne({ _id: id, business: business._id }) : new BusinessCustomer({ business: business._id });
  if (!record) fail(404, "Customer unavailable.");
  record.set({ name, contact, vehicle });
  if (note.trim()) record.notes.push({ text: note.trim(), at: new Date() });
  await record.save();
  send(res, record, id ? 200 : 201);
}));

router.get("/business-membership/plans", handle(async (_req, res) => {
  const plan = await offeredPlan().lean();
  send(res, plan ? [plan] : []);
}));

router.get("/business-membership/me", auth, handle(async (req, res) => {
  let record = await BusinessMembership.findOne({ owner: req.user._id });
  if (record) {
    const pendingIds = await PaymentOrder.find({ ...paymentQuery, target: record._id, buyer: req.user._id, status: "awaiting_payment" }).select("_id").lean();
    await reconcileAwaitingBusinessPayments(new Date(), pendingIds.map(order => order._id));
    record = await BusinessMembership.findById(record._id);
  }
  const orders = record ? await PaymentOrder.find({ ...paymentQuery, target: record._id, buyer: req.user._id })
    .select("status amountPaisas currency product productSnapshot payment.verifiedAt fulfillment membershipRefund.status manualPayment.method manualPayment.reference manualPayment.reason createdAt")
    .sort({ createdAt: -1 }).limit(30).lean() : [];
  const eligibility = record?.kind === "garage" ? getBusinessFeatureEligibility(req.user, record)
    : req.user.role === "dealer" ? await loadDealerFeatureEligibility(req.user) : undefined;
  if (eligibility?.inspections) await ensureDealerInspectionProvider(req.user);
  const provider = eligibility ? await InspectionProvider.findOne({ owner: req.user._id, kind: record?.kind === "garage" ? "garage" : "dealer" })
    .select("setupComplete services hours status").lean() : null;
  send(res, { business: record ? memberView(record) : null, orders, checkoutEnabled: await checkoutEnabled(), checkoutAvailable: Boolean(getSafepayConfig()?.webhookSecret) && await platformPaymentsEnabled(), eligibility,
    onboarding: req.user.role === "dealer" ? getDealerOnboarding({ business: record, orders, eligibility, provider }) : undefined });
}));

router.get("/business-membership/dashboard", auth, handle(async (req, res) => {
  send(res, await getDealerDashboardSummary(req.user));
}));

router.get("/business-membership/dashboard/listings", auth, handle(async (req, res) => {
  send(res, await getListingsExport(req.user._id));
}));

router.get("/businesses/:id", handle(async (req, res) => {
  if (!idValid(req.params.id)) fail(400, "Invalid business.");
  const business = await BusinessMembership.findById(req.params.id);
  if (!hasActiveBusinessMembership(business)) fail(404, "Business profile unavailable.");
  const owner = await User.findOne({ _id: business.owner, status: "active" }).select("avatar dealerInfo").lean();
  if (!owner) fail(404, "Business profile unavailable.");
  const info = owner.dealerInfo;
  send(res, {
    name: business.name, kind: business.kind, badge: true, avatar: business.garageMedia?.logo || owner.avatar,
    description: business.profile?.description || info?.description, city: business.profile?.city || info?.city,
    address: business.profile?.address || info?.address, contact: business.profile?.contact,
    photos: business.kind === "garage" ? business.garageMedia?.photos || [] : info?.showroomImages || [],
    services: business.profile?.services?.length ? business.profile.services : info?.services || [],
    ...providerDetailsView(business),
  });
}));

router.get("/business-membership/public-badge/:owner", handle(async (req, res) => {
  if (!idValid(req.params.owner)) fail(400, "Invalid seller.");
  const record = await BusinessMembership.findOne({ owner: req.params.owner });
  const active = hasActiveBusinessMembership(record) && await User.exists({ _id: req.params.owner, status: "active" });
  send(res, active ? { id: record.id, expiresAt: record.expiresAt } : null);
}));

router.patch("/business-membership/profile", auth, handle(async (req, res) => {
  const record = await BusinessMembership.findOne({ owner: req.user._id });
  if (!record) fail(404, "Business unavailable.");
  const profile = {};
  for (const [field, length] of Object.entries({ description: 1500, city: 100, address: 250, contact: 40 })) {
    const value = req.body?.[field];
    if (typeof value !== "string" || value.length > length) fail(400, "Enter valid business profile details.");
    profile[field] = value.trim();
  }
  const services = req.body?.services;
  if (!Array.isArray(services) || services.length > 20 || services.some((value) => typeof value !== "string" || value.length > 100)) {
    fail(400, "Enter up to 20 services.");
  }
  const saved = record.toObject().profile || {}, details = readProviderDetails(req.body, saved);
  // A changed list has not been checked, so the mark of SELLO is removed.
  if (JSON.stringify(details.qualifications || []) !== JSON.stringify(saved.qualifications || [])) record.qualificationsVerified = undefined;
  record.profile = { ...profile, ...details, services: services.map((value) => value.trim()).filter(Boolean) };
  await record.save();
  send(res, memberView(record));
}));

router.put("/business-membership/garage-media", auth, garageUploadLimit, (req, res, next) => {
  garageUpload(req, res, (error) => {
    if (error instanceof multer.MulterError) return res.status(400).json({ message: "Upload up to five photos and one logo, each under 2 MB." });
    next(error);
  });
}, handle(async (req, res) => {
  const garage = await BusinessMembership.findOne({ owner: req.user._id, kind: "garage" });
  if (!hasActiveBusinessMembership(garage)) fail(403, "An active Garage Membership is required.");
  const [logo] = req.files?.logo || [];
  const photos = req.files?.photos || [];
  const images = logo ? [logo, ...photos] : photos;
  if (!images.length || images.some((file) => !getIdentityImageType(file.buffer))) fail(400, "Choose valid JPEG or PNG images.");
  const urls = await Promise.all(images.map((file) => uploadCloudinary(file.buffer, {
    folder: "garage-profiles", quality: 80, removeExif: true,
  })));
  if (urls.some((url) => !url)) fail(502, "Image storage could not complete the upload.");
  if (logo) garage.set("garageMedia.logo", urls[0]);
  if (photos.length) garage.set("garageMedia.photos", logo ? urls.slice(1) : urls);
  await garage.save();
  send(res, memberView(garage));
}));

router.post("/business-membership/application", auth, limiter, handle(async (req, res) => {
  const { kind, name, providerType } = req.body ?? {};
  if (!["dealer", "garage"].includes(kind) || typeof name !== "string" || !name.trim() || name.length > 120) fail(400, "Enter a business name and type.");
  if ((kind === "dealer" && req.user.role !== "dealer") ||
      (kind === "garage" && !["dealer", "individual"].includes(req.user.role))) fail(403, "This account cannot apply for that business type.");
  await BusinessMembership.init();
  // New paid applications can fulfill after business verification. Preserve
  // explicit holds on existing records; resubmission must not clear an Admin hold.
  const record = await BusinessMembership.findOneAndUpdate({ owner: req.user._id }, {
    $setOnInsert: { owner: req.user._id, kind, name, ...(kind === "garage" && providerType === "professional" && { providerType }),
      history: [{ action: "application", actor: req.user._id, at: new Date() }] },
  }, { upsert: true, new: true, runValidators: true });
  if (record.kind !== kind) fail(409, "This account already has a different business type.");
  if (record.verification === "pending") await notifyBusinessEvent(record, "application", { admin: true, key: String(record._id) });
  send(res, memberView(record));
}));

router.put("/business-membership/inspection-evidence", auth, inspectionEvidenceLimit, (req, res, next) => {
  inspectionEvidenceUpload(req, res, (error) => {
    if (error) return res.status(400).json({ success: false, message: "Upload at most three files, each up to 6 MB." });
    next();
  });
}, handle(async (req, res) => {
  const { path, representative, city, address, contact } = req.body;
  const fields = [[representative, 120], [city, 100], [address, 250], [contact, 40]];
  if (!["secp", "fbr", "unregistered"].includes(path) ||
      fields.some(([value, max]) => typeof value !== "string" || !value.trim() || value.trim().length > max)) {
    fail(400, "Fill in the verification path, representative, city, address, and contact.");
  }
  if (!req.files?.proof?.length || (path === "unregistered" && (!req.files?.video?.length || !req.files?.support?.length))) {
    fail(400, "Attach your registration proof. An unregistered business needs an identity document, a business video and a legal document.");
  }
  const evidence = Object.entries(req.files).map(([kind, [file]]) => readDocument(kind, file));
  const expiry = evidence.flatMap(({ kind }) => { const expiresOn = readExpiry(req.body[`${kind}ExpiresOn`]); return expiresOn ? [{ kind, expiresOn }] : []; });
  if (evidence.reduce((sum, item) => sum + item.bytes.length, 0) > 10 * 1024 * 1024) fail(400, "Limit total evidence to 10 MB.");
  const business = await BusinessMembership.findOne({ owner: req.user._id });
  if (!business || !["pending", "rejected"].includes(business.verification)) fail(409, "An open business application is required.");
  business.set({
    verification: "pending",
    "inspectionApplication.path": path,
    "inspectionApplication.representative": representative.trim(),
    "inspectionApplication.submittedAt": new Date(),
    "inspectionApplication.requestedDocuments": undefined,
    "inspectionApplication.documentKinds": evidence.map(({ kind }) => kind),
    "inspectionApplication.evidence": evidence,
    "inspectionApplication.expiry": expiry,
    "profile.city": city.trim(), "profile.address": address.trim(), "profile.contact": contact.trim(),
  });
  business.history.push({ action: "inspection_evidence_submitted", actor: req.user._id, at: new Date() });
  await business.save();
  await notifyBusinessEvent(business, "inspection_evidence_submitted", { admin: true });
  send(res, memberView(business));
}));

/** Every opening of a private business document by staff is written to the Activity Log before the file is sent. */
const logDocumentView = (req, business, kind, renewal) => createAuditLog(req.user, "private_document_viewed", {
  operation: "business_document_viewed", business: business.id, businessName: business.name, document: kind, ...(renewal && { renewal }),
}, business.owner, req);

// An approved business sends a new copy of one document. Its approval, membership and bookings do not change.
router.post("/business-membership/documents", auth, receiptLimit, (req, res, next) => {
  documentUpload(req, res, (error) => error ? res.status(400).json({ success: false, message: "Upload one file, up to 6 MB." }) : next());
}, handle(async (req, res) => {
  const { kind } = req.body ?? {};
  if (!["proof", "video", "support"].includes(kind)) fail(400, "Choose which document this is.");
  const document = readDocument(kind, req.file), expiresOn = readExpiry(req.body.expiresOn);
  if (expiresOn && daysUntil(expiresOn) < 0) fail(400, "This document has already expired. Upload a valid one.");
  const business = await BusinessMembership.findOne({ owner: req.user._id });
  if (business?.verification !== "approved") fail(409, "Renewed documents are for approved businesses. Use the verification form above.");
  await BusinessDocumentRenewal.init();
  try { await BusinessDocumentRenewal.create({ business: business._id, owner: req.user._id, ...document, expiresOn }); }
  catch (error) { if (error.code === 11000) fail(409, "SELLO is already checking a new copy of this document."); throw error; }
  await notifyBusinessEvent(business, "document_renewal_submitted", { admin: true, key: `${kind}:${Date.now()}` });
  send(res, { status: "pending" }, 201);
}));
router.get("/business-membership/documents", auth, handle(async (req, res) => {
  send(res, await BusinessDocumentRenewal.find({ owner: req.user._id }).select("kind expiresOn status reason createdAt reviewedAt").sort("-createdAt").limit(20).lean());
}));

router.get("/admin/business-membership/documents/expiring", ...adminRead, handle(async (req, res) => {
  const now = new Date(), limit = new Date(+now + 31 * 86400000);
  const [rows, renewals] = await Promise.all([
    BusinessMembership.find({ verification: "approved", "inspectionApplication.expiry": { $elemMatch: { expiresOn: { $type: "date", $lte: limit } } } })
      .select("name kind owner inspectionApplication.expiry").limit(500).lean(),
    BusinessDocumentRenewal.find({ status: "pending" }).select("business kind expiresOn createdAt").populate("business", "name kind owner").sort("createdAt").limit(200).lean(),
  ]);
  send(res, { renewals, expiring: rows.flatMap((row) => row.inspectionApplication.expiry.filter(({ expiresOn }) => expiresOn && expiresOn <= limit)
    .map(({ kind, expiresOn }) => ({ id: row._id, name: row.name, owner: row.owner, kind, expiresOn, days: daysUntil(expiresOn, now) }))).sort((a, b) => a.days - b.days) });
}));
router.patch("/admin/business-membership/:id/documents/:kind", ...adminDecision, handle(async (req, res) => {
  const { id, kind } = req.params, expiresOn = readExpiry(req.body?.expiresOn);
  const business = idValid(id) && await BusinessMembership.findById(id);
  if (!business?.inspectionApplication?.documentKinds?.includes(kind)) fail(404, "This business has no such document.");
  const before = business.inspectionApplication.expiry?.find((row) => row.kind === kind)?.expiresOn ?? null;
  business.set("inspectionApplication.expiry", withExpiry(business.toObject().inspectionApplication.expiry, kind, expiresOn));
  await business.save();
  await createAuditLog(req.user, "settings_changed", { operation: "business_document_expiry_changed", business: business.id, document: kind, before, after: expiresOn ?? null }, business.owner, req);
  send(res, memberView(business));
}));
router.patch("/admin/business-membership/:id/qualifications", ...adminDecision, handle(async (req, res) => {
  const business = idValid(req.params.id) && await BusinessMembership.findById(req.params.id);
  if (!business) fail(404, "Business unavailable.");
  if (typeof req.body?.verified !== "boolean") fail(400, "Choose whether the qualifications were checked.");
  if (req.body.verified && !business.profile?.qualifications?.length) fail(409, "This business has not stated any qualifications.");
  if (String(business.owner) === String(req.user._id)) fail(403, "This is your own account. Another staff member must do this.");
  business.qualificationsVerified = req.body.verified ? { at: new Date(), by: req.user._id } : undefined;
  await business.save();
  await createAuditLog(req.user, "settings_changed", { operation: req.body.verified ? "business_qualifications_verified" : "business_qualifications_unverified", business: business.id, qualifications: business.profile?.qualifications }, business.owner, req);
  send(res, memberView(business));
}));
const findRenewal = async (id, fields = "") => (idValid(id) && await BusinessDocumentRenewal.findById(id).select(fields)) || fail(404, "Document unavailable.");
router.get("/admin/business-membership/:id/documents", ...adminRead, handle(async (req, res) => {
  if (!idValid(req.params.id)) fail(404, "Business unavailable.");
  send(res, await BusinessDocumentRenewal.find({ business: req.params.id }).select("kind expiresOn status reason createdAt reviewedAt reviewedBy").populate("reviewedBy", "name").sort("-createdAt").limit(30).lean());
}));
router.get("/admin/business-membership/document-renewals/:id/file", ...adminRead, handle(async (req, res) => {
  const renewal = await findRenewal(req.params.id, "+bytes"), business = await BusinessMembership.findById(renewal.business);
  if (!renewal.bytes || !business) fail(404, "Document unavailable.");
  await logDocumentView(req, business, renewal.kind, renewal.id);
  res.set("X-Content-Type-Options", "nosniff").type(renewal.contentType).send(renewal.bytes);
}));
router.patch("/admin/business-membership/document-renewals/:id", ...adminDecision, handle(async (req, res) => {
  const { action } = req.body ?? {}, reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
  if (!["approved", "rejected"].includes(action) || reason.length > 500 || (action === "rejected" && !reason)) fail(400, "Choose a decision and give a reason when you reject.");
  const { owner, kind } = await findRenewal(req.params.id);
  if (String(owner) === String(req.user._id)) fail(403, "This is your own account. Another staff member must do this.");
  const business = await mongoose.connection.transaction(async (session) => {
    const renewal = await BusinessDocumentRenewal.findOne({ _id: req.params.id, status: "pending" }).select("+bytes").session(session);
    if (!renewal) fail(409, "This document was already checked.");
    const record = await BusinessMembership.findById(renewal.business).select("+inspectionApplication.evidence").session(session);
    if (!record) fail(404, "Business unavailable.");
    if (action === "approved") {
      const application = record.toObject().inspectionApplication || {}, old = application.evidence?.find((row) => row.kind === renewal.kind);
      if (old) renewal.replaced = { contentType: old.contentType, bytes: old.bytes, expiresOn: application.expiry?.find((row) => row.kind === renewal.kind)?.expiresOn };
      record.set({
        "inspectionApplication.evidence": [...(application.evidence || []).filter((row) => row.kind !== renewal.kind), { kind: renewal.kind, contentType: renewal.contentType, bytes: renewal.bytes }],
        "inspectionApplication.documentKinds": [...new Set([...(application.documentKinds || []), renewal.kind])],
        "inspectionApplication.expiry": withExpiry(application.expiry, renewal.kind, renewal.expiresOn),
      });
      record.history.push({ action: "document_renewed", actor: req.user._id, reason: renewal.kind, at: new Date() });
      await record.save({ session });
      renewal.bytes = undefined; // The approved copy now lives with the business.
    }
    renewal.set({ status: action, reason, reviewedAt: new Date(), reviewedBy: req.user._id });
    await renewal.save({ session });
    return record;
  });
  await createAuditLog(req.user, "settings_changed", { operation: `business_document_renewal_${action}`, business: business.id, document: kind, reason }, business.owner, req);
  await notifyBusinessEvent(business, `document_renewal_${action}`, { reason, key: req.params.id });
  send(res, { status: action });
}));

router.get("/admin/business-membership/:id/inspection-evidence/:kind", ...adminRead, handle(async (req, res) => {
  if (!idValid(req.params.id)) fail(404, "Evidence unavailable.");
  const business = await BusinessMembership.findById(req.params.id).select("+inspectionApplication.evidence");
  const file = business?.inspectionApplication?.evidence?.find(({ kind }) => kind === req.params.kind);
  if (!file) fail(404, "Evidence unavailable.");
  await logDocumentView(req, business, file.kind);
  res.set("X-Content-Type-Options", "nosniff").type(file.contentType).send(file.bytes);
}));

router.post("/admin/business-membership/:id/request-inspection-evidence", ...adminDecision, handle(async (req, res) => {
  const reason = req.body?.reason?.trim?.();
  if (!idValid(req.params.id) || !reason || reason.length > 500) fail(400, "Describe the evidence needed.");
  const business = await BusinessMembership.findOne({ _id: req.params.id, verification: "pending", "inspectionApplication.submittedAt": { $exists: true } });
  if (!business) fail(409, "Only an inspection application awaiting approval can be returned for documents.");
  const before = { requestedDocuments: business.inspectionApplication?.requestedDocuments ?? null };
  business.set("inspectionApplication.requestedDocuments", reason);
  business.history.push({ action: "inspection_evidence_requested", actor: req.user._id, reason, at: new Date() });
  await business.save();
  await notifyBusinessEvent(business, "inspection_evidence_requested", { reason });
  await createAuditLog(req.user, "settings_changed", { operation: "inspection_evidence_requested", business: business.id, reason, before, after: { requestedDocuments: reason } }, null, req);
  send(res, memberView(business));
}));

router.post("/business-membership/orders/:id/refresh", auth, limiter, handle(async (req, res) => {
  if (!idValid(req.params.id)) fail(404, "Payment order unavailable.");
  const order = await PaymentOrder.findOne({ ...paymentQuery, _id: req.params.id, buyer: req.user._id }).select("+safepayTracker");
  if (!order) fail(404, "Payment order unavailable.");
  let current;
  try { current = await reconcileBusinessPayment(order); }
  catch { fail(502, "Could not verify payment status. If you already paid, do not pay again; retry this status check."); }
  send(res, { id: current.id, status: current.status });
}));

// The order is prepared in the same way for card payment and for a receipt. The server decides the price.
async function prepareMembershipOrder(req) {
  const { planId, orderId } = req.body ?? {};
  const key = req.get("Idempotency-Key");
  if (!idValid(planId) || (orderId != null && !idValid(orderId)) || !key || key.length > 128) {
    fail(400, "Choose a plan and supply a valid checkout reference.");
  }
  const business = await BusinessMembership.findOne({ owner: req.user._id, membership: "enabled" });
  if (!business || ["rejected", "revoked", "suspended"].includes(business.verification)) fail(409, "Your business is not eligible to purchase a membership.");
  // Documents first, money second: a business Admin may still reject is never charged.
  // A payment already sent to Safepay is still settled by the refresh and retry jobs.
  if (!orderId && business.verification !== "approved") {
    fail(409, "Your business documents must be approved before payment. If you already paid, use Check payment status.");
  }
  if (business.noExpiry) fail(409, "Your membership has no expiry date. No payment is needed.");
  if (!canRenewMembership(business)) fail(409, "Your membership is active. You can renew it in the final 7 days.");
  await PaymentOrder.init();
  const match = { ...paymentQuery, buyer: req.user._id, target: business._id };
  const lookup = { ...match, idempotencyKey: key };
  let order = await PaymentOrder.findOne(orderId ? { ...match, _id: orderId } : lookup).select("+safepayTracker");
  if (orderId) {
    if (order?.status === "awaiting_payment") order = await reconcileBusinessPayment(order);
    if (order?.status === "paid") fail(409, "Payment already received. Refresh your membership status; do not pay again.");
    if (!order || !["draft", "awaiting_payment"].includes(order.status)) fail(409, "This order can no longer be paid. Refresh your membership.");
  } else if (!order) {
    order = await PaymentOrder.findOne({ ...match, checkoutReserved: true }).select("+safepayTracker");
    if (order?.status === "awaiting_payment") order = await reconcileBusinessPayment(order);
    if (order && ["expired", "cancelled"].includes(order.status)) order = null;
  }
  if (!order) {
    if (!await checkoutEnabled()) fail(409, "New membership checkout is paused.");
    const plan = await offeredPlan();
    if (!plan?._id.equals(planId)) fail(404, "This membership plan is unavailable.");
    const price = await priceWithPromotion({ code: req.body?.promoCode, user: req.user, product: "membership", amountPaisas: plan.pricePaisas - plan.discountPaisas });
    order = await PaymentOrder.create({
      ...lookup, checkoutReserved: true, product: plan._id, ...price,
      productSnapshot: { name: plan.name, planId: plan._id, period: plan.period, durationDays: plan.durationDays,
        graceDays: plan.graceDays, pricePaisas: plan.pricePaisas, discountPaisas: plan.discountPaisas, benefits: plan.benefits },
    });
  }
  if (order.status === "paid") fail(409, "Payment already received. Refresh your membership status; do not pay again.");
  if (order.status === "manual_review") fail(409, "SELLO is checking your receipt. Do not pay again.");
  if (!order.product.equals(planId)) fail(409, "A different membership order is already pending.");
  if (!["draft", "awaiting_payment"].includes(order.status)) fail(409, "This order can no longer be paid.");
  if (order.status === "draft" && !await Plan.exists({ _id: planId, active: true, archivedAt: { $exists: false } })) {
    await PaymentOrder.updateOne({ _id: order._id, status: "draft", checkoutClaimedAt: { $exists: false } },
      { $set: { status: "cancelled" }, $unset: { checkoutReserved: 1 } });
    fail(409, "This membership plan is unavailable.");
  }
  return { order, business };
}

router.post("/business-membership/checkout", auth, requirePaymentsEnabled, limiter, handle(async (req, res) => {
  const config = getSafepayConfig();
  if (!config?.webhookSecret) fail(503, "Card payment is not open yet. No money was taken. Choose another payment method.");
  const { order } = await prepareMembershipOrder(req);
  const url = await hostedMembershipCheckout(order, config, "/business-membership");
  send(res, { url, amountPaisas: order.amountPaisas });
}));

// JazzCash, Easypaisa or bank transfer. The membership starts only after an Admin has checked the money.
router.post("/business-membership/receipt", auth, receiptLimit, receiptUpload, handle(async (req, res) => {
  const payment = await readManualPayment(req);
  const { order } = await prepareMembershipOrder(req);
  const saved = await saveManualPayment({ _id: order._id, buyer: req.user._id, type: "business_membership" }, payment, { reserve: true });
  await notifyManualPayment(saved, "submitted");
  send(res, { status: saved.status, amountPaisas: saved.amountPaisas }, 201);
}));

router.get("/admin/business-membership/pending-count", ...adminRead, handle(async (_req, res) => {
  send(res, { pendingCount: await BusinessMembership.countDocuments({ verification: "pending" }) });
}));

router.get("/admin/business-membership", ...adminList, handle(async (req, res) => {
  const { kind, membership, planId } = req.query;
  const verification = req.query.verification ?? "pending";
  const filter = {};
  if (req.query.owner) {
    if (!idValid(req.query.owner)) fail(400, "Choose a valid business owner.");
    filter.owner = req.query.owner;
  }
  if (["dealer", "garage"].includes(kind)) filter.kind = kind;
  if (Object.hasOwn(businessVerificationTransitions, verification || "")) filter.verification = verification;
  if (["enabled", "suspended", "cancelled"].includes(membership)) filter.membership = membership;
  if (membership === "expired") filter.expiresAt = { $lte: new Date() };
  if (typeof req.query.search === "string" && req.query.search.trim()) {
    const match = { $regex: req.query.search.trim().slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
    const owners = await User.find({ $or: [{ name: match }, { email: match }] }).distinct("_id");
    filter.$or = [{ name: match }, { owner: { $in: owners } }];
  }
  if (idValid(planId)) filter._id = { $in: await PaymentOrder.find({ ...paymentQuery, product: planId }).distinct("target") };
  const page = Math.max(1, Math.min(10000, parseInt(req.query.page, 10) || 1));
  const [plans, records, total, pendingFulfillmentCount, pendingFulfillmentOrders, pendingCount] = await Promise.all([
    Plan.find().sort("-createdAt").lean(),
    BusinessMembership.find(filter).populate("owner", "name email role status isEmailVerified dealerInfo.verified dealerInfo.membershipEligibilityRequired auctionCapabilities.auctionBidder.status auctionCapabilities.auctionBidder.membershipRequired auctionCapabilities.auctionDealer.status auctionCapabilities.auctionDealer.membershipRequired subscription dealerFeatureBlocks")
      .sort("-updatedAt").skip((page - 1) * 25).limit(25),
    BusinessMembership.countDocuments(filter),
    PaymentOrder.countDocuments(pendingBusinessFulfillment),
    PaymentOrder.find(pendingBusinessFulfillment)
      .select("target buyer amountPaisas currency productSnapshot.name payment.verifiedAt createdAt")
      .populate("buyer", "name email").sort("createdAt _id").limit(25).lean(),
    BusinessMembership.countDocuments({ verification: "pending" }),
  ]);
  const orders = await PaymentOrder.find({ ...paymentQuery, target: { $in: records.map((record) => record._id) } })
    .select("target amountPaisas currency status productSnapshot payment.verifiedAt fulfillment membershipRefund createdAt +safepayTracker")
    .sort("-createdAt").limit(500).lean();
  const summaries = await PaymentOrder.aggregate([
    { $match: { type: "business_membership", target: { $in: records.map(record => record._id) } } },
    { $sort: { createdAt: -1, _id: -1 } },
    { $group: { _id: "$target", latest: { $first: { id: "$_id", status: "$status", amountPaisas: "$amountPaisas", currency: "$currency" } },
      states: { $addToSet: { status: "$status", fulfillment: { status: "$fulfillment.status" } } } } },
  ]);
  const planCounts = await BusinessMembership.aggregate([
    { $match: { membership: "enabled", verification: "approved", requiresActivationApproval: { $ne: true },
      startsAt: { $lte: new Date() }, expiresAt: { $gt: new Date() }, $or: [
      { "planSnapshot.planId": { $in: plans.map((plan) => plan._id) } },
      { "planSnapshot.name": { $in: plans.map((plan) => plan.name) } },
    ] } },
    { $group: { _id: { $ifNull: ["$planSnapshot.planId", "$planSnapshot.name"] }, memberCount: { $sum: 1 } } },
  ]);
  const canManagePaymentDetails = await userHasPermission(req.user, BUSINESS_MEMBERSHIP_ADMIN_PERMISSIONS.managePayments);
  const displayedPlans = addPlanMemberCounts(plans, planCounts).map((plan) => ({
    ...plan,
    ...(canManagePaymentDetails ? {} : { pricePaisas: undefined, discountPaisas: undefined }),
  }));
  const byBusiness = new Map(summaries.map(row => [String(row._id), row]));
  send(res, { plans: displayedPlans, total,
    pendingCount, pendingFulfillmentCount,
    pendingFulfillmentOrders: canManagePaymentDetails ? pendingFulfillmentOrders : [],
    checkoutEnabled: await checkoutEnabled(), checkoutAvailable: Boolean(getSafepayConfig()?.webhookSecret) && await platformPaymentsEnabled(), records: records.map((record) => ({
    ...memberView(record), owner: record.owner, history: record.history,
    membershipState: getDealerOnboarding({ business: record, orders: byBusiness.get(record.id)?.states || [] }).membership,
    latestPayment: canManagePaymentDetails
      ? byBusiness.get(record.id)?.latest
      : (byBusiness.get(record.id)?.latest ? { status: byBusiness.get(record.id).latest.status } : undefined),
    eligibility: getBusinessFeatureEligibility(record.owner, record),
    canGrantFree: canReceiveComplimentaryMembership(record.owner) && record.membership !== "suspended" &&
      !["suspended", "revoked"].includes(record.verification) && (!hasCurrentTerm(record) || isFreeTerm(record) || record.requiresActivationApproval),
    orders: canManagePaymentDetails ? orders.filter((order) => order.target.equals(record._id)) : [],
  })) });
}));

router.get("/admin/business-membership/legacy-eligibility", ...adminRead, handle(async (_req, res) => {
  const dealers = await User.find({ role: "dealer", status: "active", $or: [
    { "auctionCapabilities.auctionBidder.status": "approved" },
    { "auctionCapabilities.auctionDealer.status": "approved" },
    { "dealerInfo.verified": true },
  ] }).select("name email role status dealerInfo.verified dealerInfo.membershipEligibilityRequired auctionCapabilities.auctionBidder.status auctionCapabilities.auctionBidder.membershipRequired auctionCapabilities.auctionDealer.status auctionCapabilities.auctionDealer.membershipRequired subscription dealerFeatureBlocks").sort("_id").lean();
  const memberships = await BusinessMembership.find({ owner: { $in: dealers.map(({ _id }) => _id) } }).lean();
  const byOwner = new Map(memberships.map((membership) => [String(membership.owner), membership]));
  const rows = dealers.flatMap((dealer) => {
    const eligibility = getDealerFeatureEligibility(dealer, byOwner.get(String(dealer._id)));
    return !eligibility.automatic && Object.values(eligibility.legacy).some(Boolean)
      ? [{ id: dealer._id, name: dealer.name, email: dealer.email, eligibility }] : [];
  });
  send(res, rows);
}));

router.patch("/admin/business-membership/dealer-access/:owner", ...adminDecision, handle(async (req, res) => {
  const { feature, blocked, reason } = req.body ?? {};
  if (!idValid(req.params.owner) || !["auctions", "inspections"].includes(feature) ||
      typeof blocked !== "boolean" || typeof reason !== "string" || !reason.trim() || reason.length > 500) {
    fail(400, "Choose access and provide a reason.");
  }
  const garage = await BusinessMembership.findOne({ owner: req.params.owner, kind: "garage" }).lean();
  const dealer = await User.findOneAndUpdate({ _id: req.params.owner, ...(!garage && { role: "dealer" }) },
    { $set: { [`dealerFeatureBlocks.${feature}`]: blocked } });
  if (!dealer) fail(404, "Dealer unavailable.");
  await createAuditLog(req.user, "settings_changed", { operation: "dealer_feature_access_changed",
    dealer: dealer.id, feature, blocked, reason: reason.trim(), before: { blocked: Boolean(dealer.dealerFeatureBlocks?.[feature]) }, after: { blocked } }, null, req);
  dealer.set(`dealerFeatureBlocks.${feature}`, blocked);
  await ensureDealerInspectionProvider(dealer);
  send(res, garage ? getBusinessFeatureEligibility(dealer, garage) : await loadDealerFeatureEligibility(dealer));
}));

router.put("/admin/business-membership/payment-settings", ...adminPayments, handle(async (req, res) => {
  const { enabled } = req.body ?? {};
  if (typeof enabled !== "boolean") fail(400, "Choose whether to allow new Safepay checkouts.");
  const before = { enabled: await checkoutEnabled() };
  await Settings.findOneAndUpdate({ key: checkoutSetting }, {
    $set: { value: enabled, type: "boolean", category: "payment", updatedBy: req.user._id },
  }, { upsert: true, runValidators: true });
  await createAuditLog(req.user, "settings_changed", { operation: checkoutSetting, enabled, before, after: { enabled } }, null, req);
  send(res, { enabled });
}));

router.post("/admin/business-membership/plans", ...adminPayments, handle(async (req, res) => {
  const { id } = req.body ?? {};
  if (id && !idValid(id)) fail(400, "Invalid plan.");
  const plan = id ? await Plan.findOne({ _id: id, archivedAt: { $exists: false } }) : new Plan();
  if (!plan) fail(404, "Plan unavailable.");
  const before = plan.isNew ? null : planAudit(plan);
  const created = plan.isNew;
  for (const field of ["name", "period", "pricePaisas", "discountPaisas", "durationDays", "graceDays", "benefits", "active"]) {
    if (Object.hasOwn(req.body ?? {}, field)) plan[field] = req.body[field];
  }
  await plan.save();
  // One plan is on sale at a time. Older plans stay on record for the members and payments that used them.
  const closed = plan.active ? await Plan.find({ _id: { $ne: plan._id }, active: true }).distinct("_id") : [];
  if (closed.length) await Plan.updateMany({ _id: { $in: closed } }, { $set: { active: false }, $inc: { __v: 1 } });
  await createAuditLog(req.user, "settings_changed", { operation: "business_membership_plan_saved", plan: plan.id, closedPlans: closed.map(String), before, after: planAudit(plan) }, null, req);
  send(res, plan, created ? 201 : 200);
}));

router.delete("/admin/business-membership/plans/:id", ...adminPayments, handle(async (req, res) => {
  if (!idValid(req.params.id)) fail(400, "Invalid plan.");
  const archivedAt = new Date();
  const plan = await Plan.findOneAndUpdate({ _id: req.params.id, archivedAt: { $exists: false } }, {
    $set: { active: false, archivedAt }, $inc: { __v: 1 },
  });
  if (!plan) fail(404, "Plan unavailable.");
  await PaymentOrder.updateMany({ ...paymentQuery, product: plan._id, status: "draft", checkoutClaimedAt: { $exists: false } },
    { $set: { status: "cancelled" }, $unset: { checkoutReserved: 1 } });
  await createAuditLog(req.user, "settings_changed", { operation: "business_membership_plan_archived", plan: plan.id, before: planAudit(plan), after: { ...planAudit(plan), active: false, archivedAt } }, null, req);
  send(res, { id: plan.id });
}));

const refundOrder = async (id) => {
  if (!idValid(id)) fail(404, "Payment order unavailable.");
  const order = await PaymentOrder.findOne({ ...paymentQuery, _id: id }).select("+safepayTracker");
  if (!order) fail(404, "Payment order unavailable.");
  return order;
};
// Only a paid order that never started a membership term can be refunded here.
// An active term must be refunded in Safepay; its webhook then suspends access.
router.post("/admin/business-membership/orders/:id/refund", ...adminPayments, handle(async (req, res) => {
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
  if (!reason || reason.length > 500) fail(400, "Enter a refund reason.");
  const order = await refundOrder(req.params.id);
  if (String(order.buyer) === String(req.user._id)) fail(403, "This is your own account. Another staff member must do this.");
  if (order.status !== "paid" || order.fulfillment?.status || order.adjustment?.state) fail(409, "Only a verified payment that has not started a membership can be refunded here.");
  if (order.membershipRefund?.status === "pending") fail(409, "A refund is already in progress. Check its status.");
  // Paid by JazzCash, Easypaisa or bank: staff send the money back first and record the transfer here.
  if (order.manualPayment?.method) {
    const reference = typeof req.body?.reference === "string" ? req.body.reference.trim() : "";
    if (reference.length < 4 || reference.length > 120) fail(400, "Enter the reference of the transfer that returned the money.");
    if (await waitsForSecondRefundPerson(PaymentOrder, order, req.user, order.amountPaisas / 100)) return send(res, { status: "waiting", message: SECOND_PERSON_MESSAGE }, 202);
    await PaymentOrder.updateOne({ _id: order._id, status: "paid" }, { $set: { membershipRefund: { requestedAt: new Date(), requestedBy: req.user._id, reason, status: "pending" } } });
    await revokeRefundedBusinessMembership(order._id, "refunded", reference);
    await createAuditLog(req.user, "settings_changed", { operation: "business_membership_manual_refund_recorded", order: order.id, amountPaisas: order.amountPaisas, reason, reference }, null, req);
    return send(res, { status: "refunded" });
  }
  const config = getSafepayConfig();
  if (!order.safepayTracker || !config || config.environment !== order.safepayEnvironment) fail(409, "Refund this payment from the Safepay dashboard.");
  const tracker = await fetchOrderTracker(order).catch(() => fail(502, "Could not verify the original Safepay payment."));
  if (tracker?.state !== "TRACKER_ENDED") fail(409, "Safepay does not report an unrefunded captured payment. Check the refund status.");
  if (await waitsForSecondRefundPerson(PaymentOrder, order, req.user, order.amountPaisas / 100)) {
    await createAuditLog(req.user, "financial_access", { operation: "membership_refund_first_confirmation", order: order.id, amountPaisas: order.amountPaisas, reason }, null, req);
    return send(res, { status: "waiting", message: SECOND_PERSON_MESSAGE }, 202);
  }
  const claim = await PaymentOrder.updateOne({
    _id: order._id, status: "paid", "fulfillment.status": { $exists: false }, "adjustment.state": { $exists: false },
    "membershipRefund.status": { $in: [null, "needs_review"] },
  }, { $set: { membershipRefund: { requestedAt: new Date(), requestedBy: req.user._id, reason, status: "pending" } } });
  if (!claim.modifiedCount) fail(409, "This payment changed. Reload and try again.");
  try {
    await createSafepayCheckout(config).requestFullRefund(order);
  } catch {
    await PaymentOrder.updateOne({ _id: order._id, "membershipRefund.status": "pending" }, { $set: { "membershipRefund.status": "needs_review" } });
    fail(502, "The refund result is uncertain. Check the refund status before trying again.");
  }
  await createAuditLog(req.user, "settings_changed", { operation: "business_membership_refund_requested", order: order.id, amountPaisas: order.amountPaisas, reason }, null, req);
  send(res, { status: "pending" }, 202);
}));

router.post("/admin/business-membership/orders/:id/refund-status", ...adminPayments, handle(async (req, res) => {
  const order = await refundOrder(req.params.id);
  if (order.status === "refunded") return send(res, { status: "refunded" });
  if (!["paid", "disputed"].includes(order.status)) fail(409, "This payment cannot be refunded.");
  const tracker = await fetchOrderTracker(order).catch(() => fail(502, "Safepay status is currently unavailable."));
  const state = safepayAdjustmentStates[tracker?.state];
  if (!state) fail(409, "Safepay has not reported this refund yet. Try again later.");
  if (order.adjustment?.state !== state) {
    await revokeRefundedBusinessMembership(order._id, state, tracker.token);
    await createAuditLog(req.user, "settings_changed", { operation: "business_membership_payment_reconciled", order: order.id, state }, null, req);
  }
  send(res, { status: (await PaymentOrder.findById(order._id).select("status")).status });
}));

async function requireApprovableDocuments(record) {
  if (!businessVerificationTransitions[record.verification]?.includes("approved")) fail(409, "Invalid verification transition.");
  if (record.inspectionApplication?.requestedDocuments) fail(409, "Wait for the requested documents before approving.");
  if (record.verification === "pending" && !record.inspectionApplication?.submittedAt) {
    fail(409, `The ${record.kind} must submit business verification documents before approval.`);
  }
  if (record.kind === "dealer" && !await User.exists({ _id: record.owner, role: "dealer", status: "active" })) {
    fail(409, "An active dealer account is required before business approval.");
  }
}
async function approveDealerRegistration(owner, session) {
  const changed = await User.updateOne({ _id: owner, role: "dealer", status: "active" }, { $set: {
    "dealerInfo.verified": true, "dealerInfo.verifiedAt": new Date(), "dealerInfo.membershipEligibilityRequired": true,
  } }, { session });
  if (!changed.matchedCount) fail(409, "An active dealer account is required before business approval.");
}

// Free membership needs no plan and no payment. The id is a business record or, for an
// already approved dealer without one yet, the dealer's account.
router.post("/admin/business-membership/:id/free-membership", ...adminPayments, handle(async (req, res) => {
  const { approveDocuments = false } = req.body ?? {};
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
  if (!idValid(req.params.id) || typeof approveDocuments !== "boolean") fail(400, "Choose a business account.");
  if (!reason || reason.length > 500) fail(400, "Enter a reason for the free membership.");
  const now = new Date();
  const expiresAt = freeMembershipEnd(req.body, now);
  if (!expiresAt) fail(400, "Choose one duration: days, months, a future end date or No Expiry.");
  const decide = BUSINESS_MEMBERSHIP_ADMIN_PERMISSIONS.decide;
  if (approveDocuments && !await userHasPermission(req.user, decide)) fail(403, `Access denied. You need ${decide}.`);
  let before;
  const record = await mongoose.connection.transaction(async (session) => {
    let business = await BusinessMembership.findOne({ $or: [{ _id: req.params.id }, { owner: req.params.id }] }).session(session);
    const owner = await User.findById(business?.owner || req.params.id).select("name email role status dealerInfo").session(session);
    if (!owner || !canReceiveComplimentaryMembership(owner)) fail(409, "An active business account is required.");
    if (!business) {
      if (owner.role !== "dealer" || !owner.dealerInfo?.verified) fail(409, "This account has no approved business application.");
      business = new BusinessMembership({ owner: owner._id, kind: "dealer", name: (owner.dealerInfo.businessName || owner.name || owner.email).slice(0, 120) });
    }
    before = membershipAudit(business);
    if (business.membership === "suspended") fail(409, "This membership is suspended. Restore it before granting a free membership.");
    if (hasCurrentTerm(business, now) && !isFreeTerm(business) && !business.requiresActivationApproval) {
      fail(409, `This account has a paid membership until ${business.expiresAt.toISOString().slice(0, 10)}. It was not changed.`);
    }
    if (await PaymentOrder.exists({ ...pendingBusinessFulfillment, buyer: owner._id, target: business._id }).session(session)) {
      fail(409, approveDocuments ? "A verified payment is waiting for this account. Use Approve documents only and it will activate the paid membership."
        : "A verified payment is waiting for this account. Refund it or let it activate first.");
    }
    if (approveDocuments) {
      await requireApprovableDocuments(business);
      business.verification = "approved";
      business.history.push({ action: "verification_approved", actor: req.user._id, reason, at: now });
      if (business.kind === "dealer") await approveDealerRegistration(owner._id, session);
    } else if (business.verification !== "approved" && !(business.verification === "pending" && owner.role === "dealer" && owner.dealerInfo?.verified)) {
      fail(409, "The documents are not approved. Use Approve documents and grant free membership.");
    }
    business.set({
      membership: "enabled", startsAt: now, expiresAt, noExpiry: req.body.noExpiry === true, graceUntil: undefined, requiresActivationApproval: false,
      planSnapshot: { name: "Free membership", benefits: [] },
      complimentaryGrant: { grantedAt: now, grantedBy: req.user._id, expiresAt, reason },
    });
    business.history.push({ action: "complimentary_membership_granted", actor: req.user._id, reason, at: now });
    await business.save({ session });
    await ensureDealerInspectionProvider(business.owner, { session });
    return business;
  });
  await createAuditLog(req.user, "settings_changed", {
    operation: "complimentary_membership_granted", business: record.id, approvedDocuments: approveDocuments, reason, before, after: membershipAudit(record),
  }, null, req);
  if (approveDocuments) await notifyBusinessEvent(record, "verification_approved", { key: `free:${+now}` });
  await notifyBusinessEvent(record, "complimentary_membership_granted");
  send(res, memberView(record), 201);
}));

router.patch("/admin/business-membership/:id/auction-partner", ...adminDecision, handle(async (req, res) => {
  const { approved } = req.body ?? {};
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
  if (!idValid(req.params.id) || typeof approved !== "boolean" || !reason || reason.length > 500) fail(400, "Choose a decision and enter a reason.");
  const record = await BusinessMembership.findOne({ _id: req.params.id, kind: "garage" });
  if (!record) fail(404, "Garage or inspection provider unavailable.");
  if (approved && record.verification !== "approved") fail(409, "Approve the business documents first.");
  const before = { approved: Boolean(record.auctionPartner?.approved) };
  record.auctionPartner = { approved, decidedAt: new Date(), decidedBy: req.user._id };
  const action = approved ? "auction_partner_approved" : "auction_partner_removed";
  record.history.push({ action, actor: req.user._id, reason, at: new Date() });
  await record.save();
  await createAuditLog(req.user, "settings_changed", { operation: action, business: record.id, reason, before, after: { approved } }, null, req);
  await notifyBusinessEvent(record, action);
  send(res, memberView(record));
}));

// The list is read-only. Running it stays locked on the server until the CEO approves the list.
router.get("/admin/business-membership/dealer-migration", ...adminRead, handle(async (_req, res) => {
  send(res, { unlocked: isDealerMigrationUnlocked(), dealers: await getDealerMigrationList() });
}));

router.post("/admin/business-membership/dealer-migration", ...adminPayments, handle(async (req, res) => {
  const { owners, confirmation } = req.body ?? {};
  if (!isDealerMigrationUnlocked()) fail(423, "Dealer migration is locked until the CEO approves the list.");
  if (!Array.isArray(owners) || !owners.length || owners.length > 500 || !owners.every(idValid)) fail(400, "Select the approved dealers.");
  if (confirmation !== "CEO APPROVED") fail(400, "Type CEO APPROVED to confirm.");
  const result = await runDealerMigration([...new Set(owners.map(String))], req.user);
  await createAuditLog(req.user, "settings_changed", { operation: "dealer_membership_migration", ...result }, null, req);
  send(res, result);
}));

router.patch("/admin/business-membership/:id", ...adminCombinedDecision, handle(async (req, res) => {
  const { verification, membership, disabledTools, approveActivation, reason } = req.body ?? {};
  if (!idValid(req.params.id) || [verification, membership, disabledTools, approveActivation].filter((value) => value != null).length !== 1 ||
      typeof reason !== "string" || !reason.trim() || reason.length > 500) fail(400, "Choose one action and enter a reason.");
  const capability = businessMembershipActionCapability(req.body);
  const requiredPermission = BUSINESS_MEMBERSHIP_ADMIN_PERMISSIONS[capability];
  if (!await userHasPermission(req.user, requiredPermission)) fail(403, `Access denied. You need ${requiredPermission}.`);
  const record = await BusinessMembership.findById(req.params.id);
  if (!record) fail(404, "Business unavailable.");
  const before = membershipAudit(record);
  if (approveActivation != null) {
    if (approveActivation !== true || record.verification !== "approved" ||
        record.membership !== "enabled" || !await PaymentOrder.exists({
          ...paymentQuery, buyer: record.owner, target: record._id, status: "paid", "fulfillment.status": { $exists: false },
        })) fail(409, "Activation requires an approved dealer and a verified membership payment.");
    record.requiresActivationApproval = false;
  } else if (disabledTools != null) {
    if (!Array.isArray(disabledTools) || disabledTools.length > 4 ||
        disabledTools.some((tool) => !["overview", "resale", "pricing", "customers"].includes(tool))) {
      fail(400, "Choose valid membership tools.");
    }
    record.disabledTools = [...new Set(disabledTools)];
  } else if (verification) {
    if (verification === "approved") await requireApprovableDocuments(record);
    else if (!businessVerificationTransitions[record.verification]?.includes(verification)) fail(409, "Invalid verification transition.");
    record.verification = verification;
  } else {
    if (!["enabled", "suspended", "cancelled"].includes(membership) || record.membership === membership) fail(409, "Invalid membership transition.");
    record.membership = membership;
    if (membership === "cancelled") record.set({ noExpiry: false, startsAt: undefined, expiresAt: undefined, graceUntil: undefined, complimentaryGrant: undefined });
  }
  const action = approveActivation ? "membership_activation_approved" : disabledTools != null ? "membership_tools_changed" :
    verification ? `verification_${verification}` : `membership_${membership}`;
  record.history.push({ action, actor: req.user._id, reason: reason.trim(), at: new Date() });
  if (verification && record.kind === "dealer") {
    // One explicit Admin review owns business approval and its registration
    // projection. Payment and term fulfillment remain separate and idempotent.
    await mongoose.connection.transaction(async session => {
      const account = await User.findById(record.owner).select("dealerInfo.verified").session(session);
      before.registrationVerified = Boolean(account?.dealerInfo?.verified);
      if (verification === "approved") await approveDealerRegistration(record.owner, session);
      else if (["rejected", "suspended", "revoked"].includes(verification)) {
        await User.updateOne({ _id: record.owner }, { $set: { "dealerInfo.verified": false }, $unset: { "dealerInfo.verifiedAt": "" } }, { session });
      }
      await record.save({ session });
    });
  } else await record.save();
  await notifyBusinessEvent(record, action, { reason });
  if (record.verification === "approved" && record.membership === "enabled") {
    // A verified payment for approved documents starts the term. Without one, nothing is activated here.
    const orders = await PaymentOrder.find({ ...paymentQuery, buyer: record.owner, target: record._id, status: "paid", "fulfillment.status": { $exists: false } })
      .sort("createdAt").select("_id").lean();
    for (const order of orders) await fulfillBusinessMembership(order._id);
  }
  const updated = await BusinessMembership.findById(record._id);
  await ensureDealerInspectionProvider(updated.owner);
  await createAuditLog(req.user, "settings_changed", {
    operation: action, business: record.id, verification: updated.verification, membership: updated.membership, reason: reason.trim(), before, after: membershipAudit(updated),
  }, null, req);
  send(res, memberView(updated));
}));

export default router;
