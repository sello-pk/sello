import { priceWithPromotion } from "../services/promotions.js";
import { requirePaymentsEnabled } from "../services/featuredPaymentSettings.js";
import express from "express";
import rateLimit from "express-rate-limit";
import mongoose from "mongoose";
import Car from "../models/carModel.js";
import FeaturedPackage from "../models/featuredPackageModel.js";
import PaymentOrder from "../models/paymentOrderModel.js";
import Settings from "../models/settingsModel.js";
import { auth, authorize } from "../middlewares/authMiddleware.js";
import { hasAnyPermission } from "../middlewares/permissionMiddleware.js";
import { createAuditLog } from "../utils/helpers.js";
import { firstConfirmation } from "../services/staffControls.js";
import { createSafepayCheckout, getSafepayConfig } from "../services/safepayCheckout.js";
import { fulfillFeaturedOrder, hasPaidFeatured, recordFeaturedAdjustment } from "../services/featuredPlacement.js";
import { featuredPaymentSettingsKey, featuredSafepayAvailable, manualFeaturedMethods, readFeaturedPaymentSettings } from "../services/featuredPaymentSettings.js";
import { getPaymentMethods, notifyManualPayment, readManualPayment, receiptUpload, saveManualPayment } from "../services/paymentMethods.js";
import { fulfillBusinessMembership } from "../services/businessMembership.js";
import { fulfillInspectionOrder, rejectInspectionPayment } from "../services/inspectionPayment.js";
import { fetchOrderTracker, reconcilePendingFeaturedCheckout, safepayAdjustmentStates } from "../services/featuredSafepayStatus.js";

const router = express.Router();
const managePackages = hasAnyPermission("managePayments", "managePlatformSettings");
const orderLimiter = rateLimit({ windowMs: 60_000, limit: 30 });
const managePayments = hasAnyPermission("managePayments");
const packageFields = ["name", "pricePaisas", "discountPaisas", "durationDays", "placements", "benefits", "active"];

const handler = (callback) => async (req, res, next) => {
  try {
    await callback(req, res);
  } catch (error) {
    if (error instanceof mongoose.Error.ValidationError) {
      return res.status(400).json({ success: false, message: error.message });
    }
    if (error instanceof mongoose.Error.VersionError) {
      return res.status(409).json({ success: false, message: "Package changed. Reload and try again." });
    }
    next(error);
  }
};

const fail = (res, status, message) => res.status(status).json({ success: false, message });

router.get("/featured/packages", handler(async (req, res) => {
  const [data, methods] = await Promise.all([
    FeaturedPackage.find({ active: true }).sort({ durationDays: 1 }).lean(),
    getPaymentMethods({ featured: true }),
  ]);
  res.json({ success: true, data, paymentMethods: methods });
}));

// The same four methods for every paid service. Signed-in customers only, because it carries SELLO's account numbers.
router.get("/payment-methods", auth, handler(async (_req, res) => {
  res.set("Cache-Control", "no-store").json({ success: true, data: await getPaymentMethods() });
}));

router.get("/billing/admin/featured-payment-methods", auth, authorize("admin"), managePayments, handler(async (req, res) => {
  res.json({ success: true, data: await readFeaturedPaymentSettings() });
}));

router.put("/billing/admin/featured-payment-methods", auth, authorize("admin"), managePayments, handler(async (req, res) => {
  const value = { safepay: req.body?.safepay === true };
  for (const method of manualFeaturedMethods) {
    const input = req.body?.[method];
    const instructions = typeof input?.instructions === "string" ? input.instructions.trim() : "";
    const enabled = input?.enabled === true;
    if (instructions.length > 500 || (enabled && !instructions)) {
      return fail(res, 400, "Enabled manual methods need payment instructions (up to 500 characters).");
    }
    value[method] = { enabled, instructions };
  }
  await Settings.findOneAndUpdate({ key: featuredPaymentSettingsKey }, {
    $set: { value, type: "object", category: "payment", updatedBy: req.user._id },
  }, { upsert: true, runValidators: true });
  await createAuditLog(req.user, "settings_changed", { operation: "featured_payment_methods_updated" }, null, req);
  res.json({ success: true, data: value });
}));

router.get("/billing/admin/featured-packages", auth, authorize("admin"), managePackages, handler(async (req, res) => {
  const data = await FeaturedPackage.find().sort({ createdAt: -1 }).lean();
  res.json({ success: true, data });
}));

const savePackage = handler(async (req, res) => {
  const { id } = req.params;
  if (id && !mongoose.isObjectIdOrHexString(id)) return fail(res, 400, "Invalid package ID");
  const pkg = id ? await FeaturedPackage.findById(id) : new FeaturedPackage();
  if (!pkg) return fail(res, 404, "Package not found");

  const changes = {};
  for (const field of packageFields) {
    if (Object.hasOwn(req.body ?? {}, field)) changes[field] = req.body[field];
  }

  const before = id ? pkg.toObject() : null;
  pkg.set(changes);
  await pkg.save();
  await createAuditLog(req.user, "settings_changed", {
    operation: id ? "featured_package_updated" : "featured_package_created",
    packageId: pkg.id,
    before,
    after: pkg.toObject(),
  }, null, req);
  res.status(id ? 200 : 201).json({ success: true, data: pkg });
});

router.post("/billing/admin/featured-packages", auth, authorize("admin"), managePackages, savePackage);
router.patch("/billing/admin/featured-packages/:id", auth, authorize("admin"), managePackages, savePackage);

router.post("/featured/orders", auth, orderLimiter, handler(async (req, res) => {
  const { carId, packageId } = req.body ?? {};
  const key = req.get("Idempotency-Key")?.trim();
  if (!key || key.length > 128) return fail(res, 400, "A valid Idempotency-Key is required");
  if (![carId, packageId].every((id) => mongoose.isObjectIdOrHexString(id))) {
    return fail(res, 400, "Valid car and package IDs are required");
  }

  const lookup = { buyer: req.user._id, idempotencyKey: key };
  const replay = (order) => {
    if (!order.target.equals(carId) || !order.product.equals(packageId)) {
      return fail(res, 409, "Idempotency key already used for a different order");
    }
    return res.json({ success: true, data: order });
  };
  const existing = await PaymentOrder.findOne(lookup);
  if (existing) return replay(existing);
  const pending = await PaymentOrder.findOne({
    target: carId, buyer: req.user._id, type: "featured_listing", status: { $in: ["awaiting_payment", "manual_review"] },
  }).select("+safepayTracker");
  if (pending) {
    const current = await reconcilePendingFeaturedCheckout(pending);
    if (!["expired", "cancelled"].includes(current.status)) {
      return replay(await PaymentOrder.findById(current._id));
    }
  }

  const [car, pkg] = await Promise.all([
    Car.findOne({ _id: carId, postedBy: req.user._id, status: "active", isSold: { $ne: true }, saleInProgress: { $ne: true }, isApproved: { $ne: false } })
      .select("featured status isSold isApproved paidFeatured.expiresAt"),
    FeaturedPackage.findOne({ _id: packageId, active: true }),
  ]);
  if (!car) return fail(res, 404, "Eligible listing not found");
  if (car.featured || hasPaidFeatured(car)) return fail(res, 409, "Listing is already featured");
  if (!pkg) return fail(res, 404, "Active package not found");

  let price;
  try { price = await priceWithPromotion({ code: req.body?.promoCode, user: req.user, product: "featured", amountPaisas: pkg.pricePaisas - pkg.discountPaisas }); }
  catch (error) { if (!error.status) throw error; return fail(res, error.status, error.message); }
  await PaymentOrder.init();
  try {
    const order = await PaymentOrder.create({
      ...lookup,
      type: "featured_listing",
      target: carId,
      product: packageId,
      ...price,
      productSnapshot: {
        name: pkg.name,
        pricePaisas: pkg.pricePaisas,
        discountPaisas: pkg.discountPaisas,
        durationDays: pkg.durationDays,
        placements: pkg.placements,
        benefits: pkg.benefits,
      },
    });
    return res.status(201).json({ success: true, data: order });
  } catch (error) {
    if (error.code !== 11000) throw error;
    const order = await PaymentOrder.findOne(lookup);
    if (!order) throw error;
    return replay(order);
  }
}));

router.get("/featured/orders/:id", auth, orderLimiter, handler(async (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) return fail(res, 400, "Invalid order ID");
  const order = await PaymentOrder.findOne({
    _id: req.params.id, buyer: req.user._id, type: "featured_listing",
  }).select("+safepayTracker");
  if (!order) return fail(res, 404, "Order not found");
  const current = await reconcilePendingFeaturedCheckout(order);
  res.set("Cache-Control", "no-store");
  return res.json({ success: true, data: {
    id: current.id, status: current.status, target: current.target,
    amountPaisas: current.amountPaisas, currency: current.currency,
    payment: { verifiedAt: current.payment?.verifiedAt, lastFailureAt: current.payment?.lastFailureAt },
    manualPayment: { reason: current.manualPayment?.reason },
    fulfillment: current.fulfillment,
  } });
}));

router.post("/featured/orders/:id/receipt", auth, orderLimiter, receiptUpload, handler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isObjectIdOrHexString(id)) return fail(res, 400, "Invalid order ID");
  const lookup = { _id: id, buyer: req.user._id, type: "featured_listing" };
  const order = await PaymentOrder.findOne(lookup);
  if (!order) return fail(res, 404, "Order not found");
  if (order.status === "manual_review") return res.json({ success: true, data: { status: order.status } });
  if (order.status !== "draft") return fail(res, 409, "This order already has a payment attempt.");
  const car = await Car.findOne({ _id: order.target, postedBy: order.buyer, status: "active", isSold: { $ne: true }, saleInProgress: { $ne: true }, isApproved: { $ne: false } });
  if (!car || car.featured || hasPaidFeatured(car)) return fail(res, 409, "Listing is no longer eligible.");
  if (!await FeaturedPackage.exists({ _id: order.product, active: true })) return fail(res, 409, "This package is no longer active.");
  try {
    const saved = await saveManualPayment(lookup, await readManualPayment(req), { reserve: true });
    await notifyManualPayment(saved, "submitted");
  } catch (error) {
    if (!error.status) throw error;
    return fail(res, error.status, error.message);
  }
  res.status(201).json({ success: true, data: { status: "manual_review" } });
}));

// Receipts from every paid service, in one list. An authorised Admin checks the money before anything is activated.
router.get("/billing/admin/manual-payments", auth, authorize("admin"), managePayments, handler(async (req, res) => {
  const status = ["manual_review", "paid", "rejected", "refunded"].includes(req.query.status) ? req.query.status : null;
  const query = { "manualPayment.method": { $exists: true }, ...(status && { status }) };
  const page = Math.max(1, Math.min(10000, parseInt(req.query.page, 10) || 1));
  const [orders, total] = await Promise.all([
    PaymentOrder.find(query).sort({ "manualPayment.submittedAt": -1 }).skip((page - 1) * 25).limit(25)
      .select("type status amountPaisas productSnapshot.name productSnapshot.serviceName manualPayment.method manualPayment.reference manualPayment.submittedAt manualPayment.received manualPayment.reviewedAt manualPayment.reviewedBy manualPayment.reason fulfillment.status target buyer createdAt")
      .populate("buyer", "name email").populate("manualPayment.reviewedBy", "name").lean(),
    PaymentOrder.countDocuments(query),
  ]);
  res.set("Cache-Control", "no-store").json({ success: true, data: { orders, total, page } });
}));

router.get("/billing/admin/featured-orders", auth, authorize("admin"), managePayments, handler(async (req, res) => {
  const query = { type: "featured_listing" };
  const { status, orderId } = req.query;
  if (status) query.status = status;
  if (orderId) {
    if (!mongoose.isObjectIdOrHexString(orderId)) return fail(res, 400, "Invalid order ID");
    query._id = orderId;
  }
  const page = Math.max(1, Math.min(10000, parseInt(req.query.page, 10) || 1));
  const [orders, total] = await Promise.all([
    PaymentOrder.find(query).sort({ createdAt: -1 }).skip((page - 1) * 25).limit(25)
      .select("+safepayTracker +payment.eventId")
      .populate("buyer", "name email").populate("target", "title make model year").lean(),
    PaymentOrder.countDocuments(query),
  ]);
  res.set("Cache-Control", "no-store");
  res.json({ success: true, data: { orders, total, page } });
}));

router.get(["/billing/admin/featured-orders/:id/receipt", "/billing/admin/manual-payments/:id/receipt"], auth, authorize("admin"), managePayments, handler(async (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) return fail(res, 400, "Invalid order ID");
  const order = await PaymentOrder.findOne({ _id: req.params.id })
    .select("buyer manualPayment.contentType +manualPayment.receipt");
  if (!order?.manualPayment?.receipt) return fail(res, 404, "Receipt not found");
  const extension = { "image/png": "png", "application/pdf": "pdf" }[order.manualPayment.contentType] || "jpg";
  await createAuditLog(req.user, "financial_access", { operation: "payment_receipt_opened", orderId: order.id }, order.buyer, req);
  res.set({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.attachment(`payment-receipt.${extension}`).send(order.manualPayment.receipt);
}));

router.patch(["/billing/admin/featured-orders/:id/review", "/billing/admin/manual-payments/:id/review"], auth, authorize("admin"), managePayments, handler(async (req, res) => {
  const { action, reason } = req.body ?? {};
  if (!mongoose.isObjectIdOrHexString(req.params.id) || !["approve", "reject"].includes(action) ||
      typeof reason !== "string" || !reason.trim() || reason.length > 500) {
    return fail(res, 400, "A review action and reason are required.");
  }
  const lookup = { _id: req.params.id, "manualPayment.method": { $exists: true } };
  if (await PaymentOrder.exists({ ...lookup, buyer: req.user._id })) return fail(res, 403, "This is your own account. Another staff member must do this.");
  const status = action === "approve" ? "paid" : "rejected";
  const now = new Date();
  const update = { $set: {
    status, "manualPayment.reviewedAt": now, "manualPayment.reviewedBy": req.user._id,
    "manualPayment.reason": reason.trim(),
  } };
  if (action === "approve") update.$set["payment.verifiedAt"] = now;
  else update.$unset = { checkoutReserved: 1, "manualPayment.receiptHash": 1 };
  const waiting = { ...lookup, status: "manual_review" };
  if (action === "approve") {
    // Always two people, whatever the amount: one records that the money arrived, another one checks it again and approves.
    const current = await PaymentOrder.findOne(waiting).select("manualPayment.received");
    const received = current && await firstConfirmation(req.user, { firstApproval: current.manualPayment.received });
    if (current) waiting["manualPayment.received.by"] = current.manualPayment.received?.by || null;
    if (received) {
      const recorded = await PaymentOrder.findOneAndUpdate(waiting, { $set: { "manualPayment.received": { ...received, note: reason.trim() } } }, { new: true });
      if (!recorded) return fail(res, 409, "Another staff member just worked on this receipt. Refresh and look again.");
      await createAuditLog(req.user, "sensitive_action", {
        operation: "manual_payment_recorded", type: recorded.type, orderId: recorded.id, method: recorded.manualPayment.method, reason: reason.trim(),
      }, recorded.buyer, req);
      await notifyManualPayment(recorded, "recorded");
      return res.json({ success: true, data: { status: "manual_review", waitsForSecondPerson: true } });
    }
  }
  let order = await PaymentOrder.findOneAndUpdate(waiting, update, { new: true });
  if (order) {
    await createAuditLog(req.user, "sensitive_action", {
      operation: "manual_payment_reviewed", type: order.type, orderId: order.id, method: order.manualPayment.method, action, reason: reason.trim(),
      ...(action === "approve" && { recordedBy: order.manualPayment.received?.by }),
    }, order.buyer, req);
    await notifyManualPayment(order, action === "approve" ? "approved" : "rejected", reason.trim());
  } else {
    order = await PaymentOrder.findOne({ ...lookup, status });
    if (!order) return fail(res, 409, "Order is no longer awaiting that review.");
  }
  if (action === "approve") {
    await { featured_listing: fulfillFeaturedOrder, business_membership: fulfillBusinessMembership, inspection_booking: fulfillInspectionOrder }[order.type]?.(order._id);
  } else if (order.type === "inspection_booking") await rejectInspectionPayment(order._id);
  res.json({ success: true, data: { status } });
}));

router.patch("/billing/admin/featured-orders/:id/adjustment", auth, authorize("admin"), managePayments, handler(async (req, res) => {
  const { reason, reference } = req.body ?? {};
  if (!mongoose.isObjectIdOrHexString(req.params.id) || typeof reason !== "string" ||
      !reason.trim() || reason.length > 500) return fail(res, 400, "An order and review reason are required.");
  const order = await PaymentOrder.findOne({ _id: req.params.id, type: "featured_listing" }).select("+safepayTracker");
  if (!order || !["paid", "disputed"].includes(order.status)) return fail(res, 409, "Order is not eligible for reconciliation.");
  if (String(order.buyer) === String(req.user._id)) return fail(res, 403, "This is your own account. Another staff member must do this.");
  let state;
  let transactionReference;
  if (order.manualPayment?.method) {
    if (typeof reference !== "string" || !reference.trim() || reference.length > 120) {
      return fail(res, 400, "Enter the reference from the completed manual refund.");
    }
    state = "refunded";
    transactionReference = reference.trim();
  } else {
    let tracker;
    try {
      tracker = await fetchOrderTracker(order);
    } catch {
      return fail(res, 502, "Could not verify the current Safepay status.");
    }
    state = safepayAdjustmentStates[tracker?.state];
    if (!state) return fail(res, 409, "Safepay has not confirmed a refund or dispute.");
    transactionReference = tracker.token;
  }
  await recordFeaturedAdjustment(order._id, { state, reference: transactionReference, reason: reason.trim(), recordedBy: req.user._id });
  await createAuditLog(req.user, "sensitive_action", {
    operation: "featured_payment_reconciled", orderId: order.id, state, reason: reason.trim(),
  }, order.buyer, req);
  res.json({ success: true, data: { state } });
}));

router.post("/featured/orders/:id/checkout", auth, requirePaymentsEnabled, orderLimiter, handler(async (req, res) => {
  const config = getSafepayConfig();
  if (!config || !featuredSafepayAvailable(await readFeaturedPaymentSettings())) {
    return fail(res, 503, "Safepay checkout is unavailable");
  }
  if (!mongoose.isObjectIdOrHexString(req.params.id)) return fail(res, 400, "Invalid order ID");

  const lookup = { _id: req.params.id, buyer: req.user._id, type: "featured_listing" };
  const pendingOrder = await PaymentOrder.findOne(lookup).select("+safepayTracker");
  if (!pendingOrder) return fail(res, 404, "Order not found");
  const order = await reconcilePendingFeaturedCheckout(pendingOrder);
  if (order.safepayTracker && (order.safepayEnvironment || "sandbox") !== config.environment) {
    return fail(res, 409, "This checkout belongs to a different payment environment.");
  }
  if (!["draft", "awaiting_payment"].includes(order.status)) {
    return fail(res, 409, "Order is no longer payable");
  }
  if (!await FeaturedPackage.exists({ _id: order.product, active: true }) && order.status === "draft") {
    return fail(res, 409, "This package is no longer active.");
  }
  const carExists = await Car.exists({
    _id: order.target, postedBy: req.user._id, status: "active",
    isSold: { $ne: true }, saleInProgress: { $ne: true }, featured: { $ne: true }, isApproved: { $ne: false },
    $or: [
      { "paidFeatured.expiresAt": { $exists: false } },
      { "paidFeatured.expiresAt": { $lte: new Date() } },
    ],
  });
  if (!carExists) return fail(res, 409, "Listing is no longer eligible");

  const checkout = createSafepayCheckout(config);
  let tracker = order.safepayTracker;
  if (!tracker) {
    const now = new Date();
    const claim = await PaymentOrder.updateOne({
      ...lookup, status: "draft", safepayTracker: { $exists: false },
      $or: [
        { checkoutClaimedAt: { $exists: false } },
        { checkoutClaimedAt: { $lt: new Date(now.getTime() - 60_000) } },
      ],
    }, { $set: { checkoutClaimedAt: now } });
    if (!claim.modifiedCount) return fail(res, 409, "Checkout is being prepared. Retry shortly.");

    const claimedOrder = { ...lookup, checkoutClaimedAt: now };
    try {
      tracker = await checkout.createTracker(order);
    } catch {
      await PaymentOrder.updateOne(claimedOrder, { $unset: { checkoutClaimedAt: 1 } });
      return fail(res, 502, "Safepay could not prepare checkout");
    }
    let saved;
    try {
      saved = await PaymentOrder.updateOne(claimedOrder, {
        $set: { safepayTracker: tracker, safepayEnvironment: config.environment, status: "awaiting_payment", checkoutReserved: true },
        $unset: { checkoutClaimedAt: 1 },
      });
    } catch (error) {
      if (error.code !== 11000 || !error.keyPattern?.target) throw error;
      await PaymentOrder.updateOne(claimedOrder, { $unset: { checkoutClaimedAt: 1 } });
      return fail(res, 409, "This listing already has a pending payment.");
    }
    if (!saved.modifiedCount) return fail(res, 409, "Checkout is being prepared. Retry shortly.");
  }

  try {
    const url = await checkout.getHostedUrl(order, tracker);
    return res.json({ success: true, data: { url, status: "awaiting_payment" } });
  } catch {
    return fail(res, 502, "Safepay checkout is temporarily unavailable");
  }
}));

export default router;
