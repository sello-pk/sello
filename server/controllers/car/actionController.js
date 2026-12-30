import { readCommercialFields } from "../../../client/src/utils/commercialFields.js";
import { describeFee, feeForAccount, recordMarketplaceFee, reverseMarketplaceFee } from "../../services/saleFees.js";
import { runInTransaction } from "../../services/auctionHolds.js";
import Car from "../../models/carModel.js";
import User from "../../models/userModel.js";
import { uploadListingImagesToCloudinary } from "../../utils/cloudinary.js";
import { cleanCityName } from "../../utils/helpers.js";
import Logger, { createAuditLog } from "../../utils/logger.js";
import mongoose from "mongoose";
import { 
  validateRequiredFields, 
  getRequiredFields, 
  getOptionalFields 
} from "../../utils/vehicleFieldConfig.js";
import {
  LISTING_MAX_IMAGES,
  LISTING_MAX_TOTAL_BYTES,
  MSG_IMAGE_REQUIRED,
  MSG_IMAGE_TOO_MANY,
  MSG_IMAGE_TOTAL_EXCEEDED,
} from "../../constants/listingUpload.js";
import { findOpenAuctionLots } from "../../services/dealerDashboardSummary.js";
import { userHasPermission } from "../../middlewares/permissionMiddleware.js";
import { onListingSeoChange } from "../../utils/listingSeoNotify.js";
import { saveSandboxListingImages } from "../../services/featuredSandboxImages.js";

/**
 * Upload listing images with size check + bounded Cloudinary concurrency
 * (15 parallel uploads cause 502 / timeout — see uploadListingImagesToCloudinary).
 */
async function uploadCarImages(files) {
  if (!files || files.length === 0) return [];
  const totalBytes = files.reduce((sum, f) => sum + (f.buffer?.length || 0), 0);
  if (totalBytes > LISTING_MAX_TOTAL_BYTES) {
    const err = new Error(MSG_IMAGE_TOTAL_EXCEEDED);
    err.statusCode = 400;
    throw err;
  }
  if (process.env.SELLO_FEATURED_SANDBOX === "true") return saveSandboxListingImages(files);
  try {
    return await uploadListingImagesToCloudinary(files, {
      folder: "sello_cars",
    });
  } catch (err) {
    const code = err?.http_code ?? err?.error?.http_code;
    const friendly =
      code === 502 || code === 503
        ? "Image service was busy. Please try again with fewer photos or wait a moment."
        : err?.name === "TimeoutError" || code === 499
          ? "Image upload timed out. Try uploading fewer images at once or smaller files."
          : err?.message || "Image upload failed.";
    const wrapped = new Error(friendly);
    wrapped.statusCode = 503; // retryable / service busy
    wrapped.cause = err;
    Logger.error("Cloudinary listing upload failed", err);
    throw wrapped;
  }
}

/** The owner, or an admin whose role allows this action. */
const mayManageCar = async (car, user, ...permissions) => {
  if (String(car.postedBy) === String(user._id)) return true;
  if (user.role !== "admin") return false;
  for (const permission of permissions) if (await userHasPermission(user, permission)) return true;
  return false;
};

const normalizeString = (str) => {
  if (!str || typeof str !== "string") return str;
  return str.trim().split(" ").map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(" ");
};

/** A make or model as it was chosen, for example "JE 70D". Only a name typed completely in small letters gets capitals. */
const keepSpelling = (value) => {
  if (!value || typeof value !== "string") return value;
  const text = value.replace(/\s+/g, " ").trim();
  return text === text.toLowerCase() ? normalizeString(text) : text;
};
const sameText = (a, b) => String(a ?? "").replace(/\s+/g, " ").trim().toLowerCase() === String(b ?? "").replace(/\s+/g, " ").trim().toLowerCase();

/**
 * The title after an edit. A title that SELLO wrote is written again when a detail in it changes.
 * A title with its own wording stays, unless the make, model or year changes and it would describe another vehicle.
 */
const titleAfterEdit = (car, next) => {
  const saved = String(car.title || "").trim();
  const written = [car, { ...(car.toObject?.() ?? car), condition: "" }].some((row) => sameText(saved, generateCarTitle(row)));
  if (!saved || written) {
    const changed = ["make", "model", "year", "condition", "city"].some((key) => keepSpelling(String(car[key] ?? "")) !== keepSpelling(String(next[key] ?? "")));
    return !saved || changed ? generateCarTitle(next) : saved;
  }
  if (["make", "model", "year"].some((key) => !sameText(car[key], next[key]))) return generateCarTitle(next);
  return car.city && !sameText(car.city, next.city) ? saved.replace(new RegExp(`(?<![\\p{L}\\p{N}])${car.city.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "giu"), () => next.city) : saved;
};

/**
 * Auto-generate listing title from vehicle fields.
 * Format: "Make Model Year for Sale" (PakWheels style)
 */
const generateCarTitle = (data) => {
  const make = keepSpelling(data.make) || "";
  const model = keepSpelling(data.model) || "";
  const year = data.year || "";
  const variant = normalizeString(data.variant);
  const condition = normalizeString(data.condition);
  const city = normalizeString(data.city);
  const parts = [make, model, year];
  if (condition) parts.push(condition);
  parts.push("for sale");
  if (city) parts.push("in", city);
  return parts.join(" ");
};

const parseNumericField = (value) => {
  if (value === null || value === undefined || value === "") return undefined;
  if (typeof value === "number" && Number.isFinite(value)) return value;

  const normalized = String(value).replace(/,/g, "").trim();
  // Parse only positive numeric tokens. Hyphen in ranges like 1500-1999 is a separator, not a negative sign.
  const matches = normalized.match(/\d+(\.\d+)?/g);
  if (!matches || matches.length === 0) return undefined;

  const numbers = matches.map(Number).filter((n) => Number.isFinite(n));
  if (numbers.length === 0) return undefined;
  if (numbers.length >= 2 && normalized.includes("-")) {
    // For ranges, use midpoint (e.g., 1500-1999 => 1750)
    return Math.round((numbers[0] + numbers[1]) / 2);
  }
  return numbers[0];
};

/** Multer / multipart can surface duplicate fields as arrays — use last value. */
const firstMultipartScalar = (v) => {
  if (v === undefined || v === null) return v;
  if (Array.isArray(v)) return v.length ? v[v.length - 1] : "";
  return v;
};

/** Strip spaces/dashes so client can send "0300-1234567" and schema still validates. */
const normalizeListingPhone = (v) => {
  const s = firstMultipartScalar(v);
  if (s === undefined || s === null) return s;
  return String(s).replace(/[\s-]/g, "").trim();
};

/** The map point a seller chose, or undefined. A vehicle without one shows its city name and no map. */
const parseGeoLocation = (rawGeoLocation) => {
  if (!rawGeoLocation) return undefined;

  let parsed = rawGeoLocation;
  if (typeof rawGeoLocation === "string") {
    try {
      parsed = JSON.parse(rawGeoLocation);
    } catch {
      const parts = rawGeoLocation
        .split(",")
        .map((part) => Number(part.trim()))
        .filter((num) => Number.isFinite(num));
      parsed = parts.length === 2 ? parts : null;
    }
  }

  let coordinates = null;
  if (Array.isArray(parsed) && parsed.length === 2) {
    coordinates = parsed.map(Number);
  } else if (
    parsed &&
    typeof parsed === "object" &&
    Array.isArray(parsed.coordinates) &&
    parsed.coordinates.length === 2
  ) {
    coordinates = parsed.coordinates.map(Number);
  }

  if (!coordinates || coordinates.some((num) => !Number.isFinite(num))) {
    return undefined;
  }

  const [lng, lat] = coordinates;
  if (lng === 0 && lat === 0) return undefined;
  if (lng < -180 || lng > 180 || lat < -90 || lat > 90) {
    return undefined;
  }

  return { type: "Point", coordinates: [lng, lat] };
};

/**
 * Filter data based on vehicle type configuration to only keep relevant fields.
 */
const scrubVehicleData = (vehicleType, data) => {
  const vn = vehicleType || "Car";
  const required = getRequiredFields(vn);
  const optional = getOptionalFields(vn);
  const allowed = new Set([
    ...required, 
    ...optional, 
    "title",
    "vehicleType",
    "vehicleTypeCategory",
    "images",
    "geoLocation",
  ]);
  // Owner, approval, sale, view count and featured fields are set by the server only.
  const serverOnly = ["postedBy", "status", "listingType", "isApproved", "approvedBy", "isSold", "saleInProgress", "soldAt", "soldDate", "autoDeleteDate",
    "expiryDate", "actualSalePrice", "views", "featured", "paidFeatured", "featuredUntil", "rejectionReason", "deletedAt", "deletedBy"];
  for (const field of serverOnly) allowed.delete(field);

  const scrubbed = {};
  Object.keys(data).forEach((key) => {
    if (allowed.has(key)) {
      scrubbed[key] = data[key];
    }
  });

  // Working hours, payload, seats and the other details of this vehicle type, checked and in the right unit.
  const extra = readCommercialFields(vn, data);
  if (extra.problem) throw Object.assign(new Error(extra.problem), { statusCode: 400 });
  Object.assign(scrubbed, extra.values);

  // Ensure mandatory schema internal fields are maintained
  scrubbed.vehicleType = vn;
  
  return scrubbed;
};

export const createCar = async (req, res) => {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Unauthorized" });
    const requestStartedAt = Date.now();

    if (req.body.contactNumber !== undefined) {
      req.body.contactNumber = firstMultipartScalar(req.body.contactNumber);
    }
    if (req.body.whatsappNumber !== undefined) {
      req.body.whatsappNumber = firstMultipartScalar(req.body.whatsappNumber);
    }
    if (req.body.contactNumber != null && req.body.contactNumber !== "") {
      const n = normalizeListingPhone(req.body.contactNumber);
      if (n) req.body.contactNumber = n;
    }
    if (req.body.whatsappNumber != null && req.body.whatsappNumber !== "") {
      req.body.whatsappNumber = normalizeListingPhone(req.body.whatsappNumber) || "";
    }

    const validation = validateRequiredFields(req.body.vehicleType || "Car", req.body);
    if (!validation.isValid) {
      return res.status(400).json({ success: false, message: `Missing: ${validation.missing.join(", ")}` });
    }

    const extra = readCommercialFields(req.body.vehicleType || "Car", req.body);
    if (extra.problem) return res.status(400).json({ success: false, message: extra.problem });

    if (!req.files?.length) return res.status(400).json({ success: false, message: MSG_IMAGE_REQUIRED });
    const images = await uploadCarImages(req.files);

    const normalizedHorsepower = parseNumericField(req.body.horsepower);
    const normalizedGeoLocation = parseGeoLocation(req.body.geoLocation);

    const carData = {
      ...req.body,
      title: generateCarTitle(req.body),
      make: keepSpelling(req.body.make),
      model: keepSpelling(req.body.model),
      horsepower: normalizedHorsepower ?? 0,
      images,
      postedBy: req.user._id,
      isApproved: true,
      status: "active"
    };
    if (normalizedGeoLocation) carData.geoLocation = normalizedGeoLocation;
    else delete carData.geoLocation;
    if (req.body.engineCapacity !== undefined && req.body.engineCapacity !== "") {
      const normalizedEngineCapacity = parseNumericField(req.body.engineCapacity);
      if (normalizedEngineCapacity !== undefined) carData.engineCapacity = normalizedEngineCapacity;
    }
    if (req.body.regionalSpec !== undefined && req.body.regionalSpec !== "") carData.regionalSpec = req.body.regionalSpec;

    // Apply scrubbing based on vehicle type
    const scrubbedData = scrubVehicleData(req.body.vehicleType || "Car", carData);

    // Idempotency guard: prevent accidental duplicate posts caused by retries/double-clicks.
    const duplicateWindowMinutes = Math.max(
      1,
      parseInt(process.env.CREATE_CAR_DEDUP_WINDOW_MINUTES, 10) || 15,
    );
    const since = new Date(Date.now() - duplicateWindowMinutes * 60 * 1000);
    const recentDuplicate = await Car.findOne({
      postedBy: req.user._id,
      title: carData.title,
      make: carData.make,
      model: carData.model,
      year: Number(carData.year),
      price: Number(carData.price),
      createdAt: { $gte: since },
      status: { $ne: "deleted" },
    })
      .sort({ createdAt: -1 })
      .lean();
    if (recentDuplicate) {
      Logger.warn("Create car deduplicated recent request", {
        userId: req.user._id,
        carId: recentDuplicate._id,
        windowMinutes: duplicateWindowMinutes,
      });
      return res.status(200).json({
        success: true,
        data: recentDuplicate,
        deduplicated: true,
        message: "Your listing was already created recently.",
      });
    }

    const car = await Car.create({
      ...scrubbedData, postedBy: req.user._id, isApproved: true, status: "active", featured: false,
    });
    await User.findByIdAndUpdate(req.user._id, { $push: { carsPosted: car._id } });

    onListingSeoChange(car);

    Logger.info("Create car completed", {
      userId: req.user._id,
      carId: car._id,
      imageCount: images.length,
      durationMs: Date.now() - requestStartedAt,
    });

    return res.status(201).json({ success: true, data: car });
  } catch (error) {
    Logger.error("Create Car Error", error);
    const status =
      typeof error.statusCode === "number" &&
      error.statusCode >= 400 &&
      error.statusCode < 600
        ? error.statusCode
        : 500;
    return res.status(status).json({ success: false, message: error.message });
  }
};

export const editCar = async (req, res) => {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Unauthorized" });

    const { id } = req.params;
    const car = await Car.findById(id);
    if (!car) return res.status(404).json({ success: false, message: "Not found" });

    if (!(await mayManageCar(car, req.user, "editListings"))) {
      return res.status(403).json({ success: false, message: "Not authorized" });
    }
    if (car.status === "deleted") {
      return res.status(400).json({ success: false, message: "This listing was deleted." });
    }
    if ((await findOpenAuctionLots([car._id])).length) {
      return res.status(409).json({ success: false, message: "This vehicle is in an auction or its sale is in progress. Change it from the auction submission, or contact SELLO." });
    }

    if (req.body.contactNumber !== undefined) {
      req.body.contactNumber = firstMultipartScalar(req.body.contactNumber);
    }
    if (req.body.whatsappNumber !== undefined) {
      req.body.whatsappNumber = firstMultipartScalar(req.body.whatsappNumber);
    }
    if (req.body.contactNumber != null && req.body.contactNumber !== "") {
      const n = normalizeListingPhone(req.body.contactNumber);
      if (n) req.body.contactNumber = n;
    }
    if (req.body.whatsappNumber != null && req.body.whatsappNumber !== "") {
      req.body.whatsappNumber = normalizeListingPhone(req.body.whatsappNumber) || "";
    }

    const validation = validateRequiredFields(req.body.vehicleType || car.vehicleType || "Car", req.body);
    if (!validation.isValid) {
      return res.status(400).json({ success: false, message: `Missing: ${validation.missing.join(", ")}` });
    }

    const extra = readCommercialFields(req.body.vehicleType || car.vehicleType || "Car", req.body);
    if (extra.problem) return res.status(400).json({ success: false, message: extra.problem });

    let existingImages = [];
    if (req.body.existingImages) {
      existingImages = Array.isArray(req.body.existingImages) ? req.body.existingImages : [req.body.existingImages];
    } else if (req.body["existingImages[]"]) {
      const raw = req.body["existingImages[]"];
      existingImages = Array.isArray(raw) ? raw : [raw];
    }
    existingImages = existingImages.filter((url) => url && typeof url === "string" && url.trim());

    // Saved and new photos together. An older listing that already has more photos can still be edited, only not given extra ones.
    if (existingImages.length + (req.files?.length || 0) > LISTING_MAX_IMAGES && req.files?.length) {
      return res.status(400).json({ success: false, message: MSG_IMAGE_TOO_MANY });
    }
    if (!existingImages.length && !req.files?.length) return res.status(400).json({ success: false, message: MSG_IMAGE_REQUIRED });

    let newImageUrls = [];
    if (req.files && req.files.length > 0) {
      newImageUrls = await uploadCarImages(req.files);
    }
    const newImagesFirst = req.body.newImagesFirst === "true";
    const images = newImagesFirst ? [...newImageUrls, ...existingImages] : [...existingImages, ...newImageUrls];

    const normalizedHorsepower = parseNumericField(req.body.horsepower);
    const normalizedGeoLocation = parseGeoLocation(req.body.geoLocation);

    const yearNum = req.body.year !== undefined && req.body.year !== "" ? parseInt(req.body.year, 10) : car.year;
    const priceNum = req.body.price !== undefined && req.body.price !== "" ? parseFloat(req.body.price) : car.price;
    const mileageNum = req.body.mileage !== undefined && req.body.mileage !== "" ? parseNumericField(req.body.mileage) : car.mileage;

    const updateData = {
      ...req.body,
      title: titleAfterEdit(car, { make: req.body.make || car.make, model: req.body.model || car.model, year: Number.isFinite(yearNum) ? yearNum : car.year,
        condition: req.body.condition || car.condition, city: cleanCityName(req.body.city) || car.city }),
      make: keepSpelling(req.body.make),
      model: keepSpelling(req.body.model),
      year: Number.isFinite(yearNum) ? yearNum : car.year,
      price: Number.isFinite(priceNum) ? priceNum : car.price,
      mileage: Number.isFinite(mileageNum) ? mileageNum : car.mileage,
      horsepower: normalizedHorsepower !== undefined ? normalizedHorsepower : (car.horsepower ?? 0),
      ...(normalizedGeoLocation && { geoLocation: normalizedGeoLocation }),
      images,
    };
    if (!normalizedGeoLocation) delete updateData.geoLocation; // keep the saved map point
    if (req.body.engineCapacity !== undefined && req.body.engineCapacity !== "") {
      const normalizedEngineCapacity = parseNumericField(req.body.engineCapacity);
      updateData.engineCapacity = normalizedEngineCapacity !== undefined ? normalizedEngineCapacity : car.engineCapacity;
    } else if (req.body.engineCapacity === "") {
      updateData.engineCapacity = undefined;
    }
    if (req.body.regionalSpec !== undefined) updateData.regionalSpec = req.body.regionalSpec || null;
    delete updateData.postedBy;
    delete updateData._id;
    delete updateData.__v;

    // Apply scrubbing based on vehicle type
    const finalUpdateData = scrubVehicleData(
      req.body.vehicleType || car.vehicleType || "Car", 
      updateData
    );

    // Never drop contact fields: scrub uses a whitelist; multipart quirks must not omit phones.
    if (Object.prototype.hasOwnProperty.call(req.body, "contactNumber")) {
      const normalizedContact = normalizeListingPhone(req.body.contactNumber);
      if (normalizedContact) finalUpdateData.contactNumber = normalizedContact;
    }
    if (Object.prototype.hasOwnProperty.call(req.body, "whatsappNumber")) {
      const w = normalizeListingPhone(req.body.whatsappNumber);
      finalUpdateData.whatsappNumber = w === undefined || w === null ? "" : w;
    }

    const updated = await Car.findByIdAndUpdate(id, finalUpdateData, { new: true, runValidators: true });
    onListingSeoChange(updated);
    if (String(car.postedBy) !== String(req.user._id)) {
      const changed = Object.keys(finalUpdateData).filter((key) => JSON.stringify(car[key] ?? null) !== JSON.stringify(updated[key] ?? null));
      await createAuditLog(req.user, "listing_edited", { listing: car.id, title: updated.title, changed, ...(car.price !== updated.price && { previousPrice: car.price, price: updated.price }) }, car.postedBy, req);
    }
    return res.status(200).json({ success: true, data: updated });
  } catch (error) {
    Logger.error("Edit Car Error", error);
    const status =
      typeof error.statusCode === "number" &&
      error.statusCode >= 400 &&
      error.statusCode < 600
        ? error.statusCode
        : 500;
    return res.status(status).json({ success: false, message: error.message });
  }
};

const SOLD_AUTO_DELETE_DAYS =
  parseInt(process.env.SOLD_LISTING_AUTO_DELETE_DAYS, 10) || 30;

/**
 * PUT /cars/:carId/sold
 * Body: { isSold: boolean, actualSalePrice?: number }
 * Marks listing as sold (or back to available if isSold is false).
 */
export const markCarAsSold = async (req, res) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const { carId } = req.params;
    const car = await Car.findById(carId);
    if (!car) {
      return res.status(404).json({ success: false, message: "Car not found" });
    }

    if (!(await mayManageCar(car, req.user, "editListings"))) {
      return res.status(403).json({ success: false, message: "Not authorized" });
    }

    if (car.status === "deleted") {
      return res.status(400).json({ success: false, message: "This listing was deleted." });
    }

    const { isSold, actualSalePrice } = req.body;
    const markSold = isSold === true || isSold === "true";
    if (markSold && (await findOpenAuctionLots([car._id])).length) {
      return res.status(409).json({ success: false, message: "This vehicle is in an auction or its sale is in progress, so it cannot be marked as sold here." });
    }

    // A seller fee exists only after an Admin turns one on. The seller must see it and agree before the sale is recorded.
    const newSale = markSold && !car.isSold && req.user.role !== "admin";
    const feeRule = newSale ? await feeForAccount(await User.findById(car.postedBy).select("role status dealerInfo").lean(), "marketplace") : null;
    if (feeRule && req.body.acceptSaleFee !== describeFee(feeRule)) {
      return res.status(409).json({ success: false, code: "SALE_FEE", saleFee: describeFee(feeRule),
        message: `SELLO charges a fee of ${describeFee(feeRule)} for a completed sale. Mark this vehicle as sold and accept the fee?` });
    }

    if (markSold) {
      const now = new Date();
      car.isSold = true;
      car.soldAt = now;
      car.soldDate = now;
      car.status = "sold";
      car.autoDeleteDate = new Date(
        now.getTime() + SOLD_AUTO_DELETE_DAYS * 24 * 60 * 60 * 1000,
      );
      car.isAutoDeleted = false;
      if (actualSalePrice !== undefined && actualSalePrice !== null && actualSalePrice !== "") {
        const n = Number(actualSalePrice);
        if (Number.isFinite(n) && n >= 0) car.actualSalePrice = n;
      }
    } else {
      car.isSold = false;
      car.soldAt = null;
      car.soldDate = null;
      car.autoDeleteDate = null;
      car.status = "active";
      // Optional: clear actualSalePrice when marking available again
      if (req.body.clearActualSalePrice === true) {
        car.actualSalePrice = null;
      }
    }

    // Older listings can miss fields that are required today. Only the changed fields are checked.
    if (feeRule) {
      await runInTransaction(async (session) => {
        await car.save({ session, validateModifiedOnly: true });
        await recordMarketplaceFee({ car, saleAmount: car.actualSalePrice, rule: feeRule }, session);
      });
    } else await car.save({ validateModifiedOnly: true });
    if (!markSold) await reverseMarketplaceFee(car._id, req.user._id);
    onListingSeoChange(car, { removed: markSold });
    return res.status(200).json({ success: true, data: car });
  } catch (error) {
    Logger.error("Mark Car As Sold Error", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * POST /cars/:carId/relist
 * Puts a sold (or expired) listing back as active.
 */
export const relistCar = async (req, res) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const { carId } = req.params;
    const car = await Car.findById(carId);
    if (!car) {
      return res.status(404).json({ success: false, message: "Car not found" });
    }

    if (!(await mayManageCar(car, req.user, "editListings"))) {
      return res.status(403).json({ success: false, message: "Not authorized" });
    }

    if (car.status === "deleted" || car.isAutoDeleted) {
      return res.status(400).json({
        success: false,
        message: "Cannot relist a deleted listing",
      });
    }
    if ((await findOpenAuctionLots([car._id])).length) {
      return res.status(409).json({ success: false, message: "This vehicle is in an auction or its sale is in progress, so it cannot be offered again." });
    }

    car.isSold = false;
    car.soldAt = null;
    car.soldDate = null;
    car.autoDeleteDate = null;
    car.status = "active";
    car.actualSalePrice = null;
    // Refresh expiry if your app sets expiryDate on activate — optional extension
    // car.expiryDate = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);

    await car.save({ validateModifiedOnly: true });
    await reverseMarketplaceFee(car._id, req.user._id);
    onListingSeoChange(car);
    return res.status(200).json({ success: true, data: car });
  } catch (error) {
    Logger.error("Relist Car Error", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteCar = async (req, res) => {
  try {
    const { id } = req.params;
    const car = await Car.findById(id);
    if (!car) return res.status(404).json({ success: false, message: "Not found" });

    if (!(await mayManageCar(car, req.user, "deleteListings", "editListings"))) {
      return res.status(403).json({ success: false, message: "Not authorized" });
    }

    if ((await findOpenAuctionLots([car._id])).length) {
      return res.status(409).json({ success: false, message: "This vehicle is in an auction, so it cannot be deleted. Contact SELLO to withdraw it first." });
    }

    // The record stays for Admin, together with its chats, payments and auction history.
    if (car.status !== "deleted") {
      await Car.updateOne({ _id: car._id }, { $set: { status: "deleted", deletedAt: new Date(), deletedBy: req.user._id } });
      car.status = "deleted";
    }
    onListingSeoChange(car, { removed: true });
    return res.status(200).json({ success: true, message: "Deleted" });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Server error" });
  }
};
