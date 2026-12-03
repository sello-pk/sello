import express from "express";
import rateLimit from "express-rate-limit";
import mongoose from "mongoose";
import Car from "../models/carModel.js";
import FeaturedPackage from "../models/featuredPackageModel.js";
import PaymentOrder from "../models/paymentOrderModel.js";
import { auth, authorize } from "../middlewares/authMiddleware.js";
import { hasAnyPermission } from "../middlewares/permissionMiddleware.js";
import { createAuditLog } from "../utils/helpers.js";
import { createSafepayCheckout, getSafepaySandboxConfig } from "../services/safepayCheckout.js";

const router = express.Router();
const managePackages = hasAnyPermission("managePayments", "managePlatformSettings");
const orderLimiter = rateLimit({ windowMs: 60_000, limit: 30 });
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
  const data = await FeaturedPackage.find({ active: true }).sort({ durationDays: 1 }).lean();
  res.json({ success: true, data });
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

  const [car, pkg] = await Promise.all([
    Car.findOne({ _id: carId, postedBy: req.user._id, status: "active", isSold: { $ne: true } }).select("featured"),
    FeaturedPackage.findOne({ _id: packageId, active: true }),
  ]);
  if (!car) return fail(res, 404, "Eligible listing not found");
  if (car.featured) return fail(res, 409, "Listing is already featured");
  if (!pkg) return fail(res, 404, "Active package not found");

  await PaymentOrder.init();
  try {
    const order = await PaymentOrder.create({
      ...lookup,
      type: "featured_listing",
      target: carId,
      product: packageId,
      amountPaisas: pkg.pricePaisas - pkg.discountPaisas,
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

router.post("/featured/orders/:id/checkout", auth, orderLimiter, handler(async (req, res) => {
  const config = getSafepaySandboxConfig();
  if (!config) return fail(res, 503, "Safepay sandbox checkout is unavailable");
  if (!mongoose.isObjectIdOrHexString(req.params.id)) return fail(res, 400, "Invalid order ID");

  const lookup = { _id: req.params.id, buyer: req.user._id, type: "featured_listing" };
  const order = await PaymentOrder.findOne(lookup).select("+safepayTracker");
  if (!order) return fail(res, 404, "Order not found");
  if (!["draft", "awaiting_payment"].includes(order.status)) {
    return fail(res, 409, "Order is no longer payable");
  }
  const carExists = await Car.exists({
    _id: order.target, postedBy: req.user._id, status: "active",
    isSold: { $ne: true }, featured: { $ne: true },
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
    const saved = await PaymentOrder.updateOne(claimedOrder, {
      $set: { safepayTracker: tracker, status: "awaiting_payment" },
      $unset: { checkoutClaimedAt: 1 },
    });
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
