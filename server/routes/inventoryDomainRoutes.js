import express from "express";
import {
  createCar, deleteCar, editCar, getAllCars, getFilteredCars, getMyCars, getSingleCar, markCarAsSold, relistCar, getCarCountsByMake, getCitySummary, getVehiclePages
} from "../controllers/carController.js";
import {
  getModelsByMake, getYears, getCarContact
} from "../controllers/car/queryController.js";
import {
  createValuation, getUserValuationHistory, getAllValuationsAdmin, getValuationById, deleteValuation, calculateResaleValue, getPriceTrends
} from "../controllers/valuationController.js";
import {
  getVehicleTypes, getFieldsForType
} from "../controllers/categoryController.js";
import {
    getSimilarListings, trackRecentlyViewed, getRecentlyViewed, getRecommendedListings
} from '../controllers/recommendationsController.js';
import { upload } from "../middlewares/multer.js";
import { auth, authorize, optionalAuth } from "../middlewares/authMiddleware.js";
import { hasAnyPermission } from "../middlewares/permissionMiddleware.js";
import { paidToolLimiter } from "../middlewares/securityMiddleware.js";
import { validateObjectId } from "../middlewares/validationMiddleware.js";
import rateLimit from "express-rate-limit";
import { cache, cacheKeys, refreshListingCache } from "../middlewares/cacheMiddleware.js";
import { getComparisonListings } from "../controllers/car/compareController.js";

const router = express.Router();

// Abuse control for the seller-contact reveal endpoint: curbs bulk enumeration
// while leaving genuine buyers unaffected.
const contactLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 40, standardHeaders: true, legacyHeaders: false });


/* ---------------------------------- CARS ---------------------------------- */
// Public
router.get("/cars", cache(300, cacheKeys.carListings), getAllCars);
router.get("/cars/filter", cache(300, cacheKeys.carListings), getFilteredCars);
router.get("/cars/compare", getComparisonListings);
router.get("/cars/stats/city", cache(300, (req) => `cache:cars:stats:city:${String(req.query?.city || "").trim().toLowerCase().slice(0, 60)}`), getCitySummary);
router.get("/cars/stats/counts-by-make", cache(1800, (req) => `cache:cars:stats:counts-by-make:${req.query?.vehicleType || "all"}${req.query?.groupBy === "vehicleType" ? ":by-type" : ""}`), getCarCountsByMake);
router.get("/cars/pages", cache(60, (req) => `cache:cars:pages:${Number.parseInt(req.query?.page, 10) || 1}:${Number.parseInt(req.query?.limit, 10) || 100}`), getVehiclePages);
router.get("/cars/:id/contact", validateObjectId('id'), contactLimiter, getCarContact);
router.get("/cars/:id", validateObjectId('id'), cache(600, cacheKeys.car), getSingleCar);

// Actions
router.post("/cars", auth, upload.array("images", 15), refreshListingCache, createCar);
router.put("/cars/:id", auth, validateObjectId('id'), upload.array("images", 15), refreshListingCache, editCar);
router.put("/cars/:carId/sold", auth, validateObjectId('carId'), refreshListingCache, markCarAsSold);
router.post("/cars/:carId/relist", auth, validateObjectId('carId'), refreshListingCache, relistCar);
router.delete("/cars/:id", auth, validateObjectId('id'), refreshListingCache, deleteCar);

router.get("/cars/my/listings", auth, getMyCars);

/* ------------------------------- VALUATIONS ------------------------------- */
router.post("/valuations", optionalAuth, paidToolLimiter, createValuation);
router.get("/valuations/my-history", auth, getUserValuationHistory);
router.get("/valuations/:id", validateObjectId('id'), getValuationById);
// Admin
router.get(
  "/valuations/admin/all",
  auth,
  authorize("admin"),
  hasAnyPermission("viewAnalytics", "viewListings", "viewFinancialReports"),
  getAllValuationsAdmin,
);
router.delete(
  "/valuations/admin/:id",
  auth,
  authorize("admin"),
  hasAnyPermission("manageUsers", "editReports", "deleteReports"),
  validateObjectId('id'),
  deleteValuation,
);

/* --------------------------- VEHICLE ATTRIBUTES --------------------------- */
router.get("/vehicle-attributes/types", getVehicleTypes);
router.get("/vehicle-attributes/types/:id/fields", getFieldsForType);
router.get("/vehicle-attributes/makes/:make/models", getModelsByMake);
router.get("/vehicle-attributes/years", cache(600, (req) => `cache:years:${req.query?.make || 'all'}:${req.query?.model || 'all'}`), getYears);

/* ---------------------------- RECOMMENDATIONS ----------------------------- */
router.get("/recommendations/similar/:carId", getSimilarListings);
router.post("/recommendations/viewed/:carId", auth, trackRecentlyViewed);
router.get("/recommendations/viewed", auth, getRecentlyViewed);
router.get("/recommendations/recommended", auth, getRecommendedListings);

/* --------------------------- WEB TOOLS --------------------------- */
router.post("/tools/resale", paidToolLimiter, calculateResaleValue);
router.get("/tools/trends", getPriceTrends);

export default router;
