import Valuation from "../models/valuationModel.js";
import Logger from "../utils/logger.js";
import { calculateEstimation } from "../utils/valuationHelper.js";
import { VALUATION_CATEGORIES, estimateVehicle, readVehicle } from "../utils/vehicleValuation.js";
import { escapeRegex, listPage } from "../utils/helpers.js";

const parseMileageInput = (input) => {
  if (typeof input === "number" && Number.isFinite(input)) return input;
  if (typeof input !== "string") return NaN;

  const normalized = input.replace(/,/g, "").trim();
  const numbers = normalized.match(/\d+/g)?.map(Number) || [];
  if (numbers.length === 0) return NaN;

  // Handles formats like "10,000 - 20,000", "150,000+", "< 5,000", "120000"
  if (normalized.includes("-") && numbers.length >= 2) {
    return Math.round((numbers[0] + numbers[1]) / 2);
  }

  return numbers[0];
};

const normalizeConditionForStorage = (conditionInput) => {
  if (!conditionInput) return undefined;
  if (typeof conditionInput === "object" && !Array.isArray(conditionInput)) {
    return conditionInput;
  }
  if (typeof conditionInput === "string") {
    const c = conditionInput.trim().toLowerCase();
    if (!c) return undefined;
    return {
      engine: c,
      body: c,
      interior: c,
      tire: c,
      suspension: c,
    };
  }
  return undefined;
};

/**
 * Create a new valuation
 */
export const createValuation = async (req, res) => {
  try {
    // Cars keep the original calculation below. Every other category has its own questions and rules.
    if (req.body?.category && req.body.category !== "Car") {
      const { usage, condition, ...vehicle } = await readVehicle(req.body);
      const estimation = await estimateVehicle({ ...vehicle, usage, condition });
      if (estimation.insufficient) return res.json({ success: true, data: estimation });
      const record = await Valuation.create({ userId: req.user?._id, estimation,
        vehicleData: { ...vehicle, mileage: usage ?? undefined, overallCondition: condition, usageUnit: VALUATION_CATEGORIES[vehicle.category].unit } });
      return res.status(201).json({ success: true, data: record });
    }
    const vehicleData = { ...req.body, category: "Car" };

    // Validate required fields
    const requiredFields = [
      "make",
      "model",
      "year",
      "mileage",
      "engineType",
      "transmission",
    ];
    const missingFields = requiredFields.filter((field) => !vehicleData[field]);

    if (missingFields.length > 0) {
      return res.status(400).json({
        success: false,
        message: `Missing required fields: ${missingFields.join(", ")}`,
        error: "Validation error",
      });
    }

    // Validate data types
    const year = parseInt(vehicleData.year);
    const mileage = parseMileageInput(vehicleData.mileage);

    if (isNaN(year) || year < 1990 || year > new Date().getFullYear() + 1) {
      return res.status(400).json({
        success: false,
        message: "Invalid year. Must be between 1990 and current year.",
        error: "Validation error",
      });
    }

    if (isNaN(mileage) || mileage < 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid mileage. Must be a positive number.",
        error: "Validation error",
      });
    }

    // Log for debugging
    Logger.info("Creating valuation for:", {
      make: vehicleData.make,
      model: vehicleData.model,
      year,
    });

    const normalizedVehicleData = {
      ...vehicleData,
      year,
      mileage,
      condition: normalizeConditionForStorage(vehicleData.condition),
    };

    const estimationInput = {
      ...normalizedVehicleData,
      condition: vehicleData.condition,
    };
    const estimation = await calculateEstimation(estimationInput);

    const valuation = new Valuation({
      userId: req.user?._id, // Optional user ID
      vehicleData: normalizedVehicleData,
      estimation,
    });

    await valuation.save();

    res.status(201).json({
      success: true,
      data: valuation,
    });
  } catch (error) {
    if (error.statusCode === 400) return res.status(400).json({ success: false, message: error.message });
    Logger.error("createValuation Error:", error);
    res.status(500).json({
      success: false,
      message: "Internal server error during valuation",
      error: error.message,
    });
  }
};

/**
 * Get valuation history for current user
 */
export const getUserValuationHistory = async (req, res) => {
  try {
    const valuations = await Valuation.find({ userId: req.user._id }).sort({
      createdAt: -1,
    });

    res.status(200).json({
      success: true,
      count: valuations.length,
      data: valuations,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Error fetching history",
    });
  }
};

/**
 * Admin: Get all valuations
 */
export const getAllValuationsAdmin = async (req, res) => {
  try {
    const { page, limit, skip } = listPage(req.query);
    const filter = {};
    const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 80) : "";
    if (search) filter.$or = ["make", "model"].map((key) => ({ [`vehicleData.${key}`]: { $regex: escapeRegex(search), $options: "i" } }));
    if (req.query.category === "Car") filter["vehicleData.category"] = { $in: [null, "Car"] };
    else if (Object.hasOwn(VALUATION_CATEGORIES, req.query.category)) filter["vehicleData.category"] = req.query.category;
    const [valuations, total] = await Promise.all([
      Valuation.find(filter).populate("userId", "name email").sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      Valuation.countDocuments(filter),
    ]);
    res.json({ success: true, data: { valuations, total, pages: Math.max(1, Math.ceil(total / limit)) } });
  } catch (error) {
    Logger.error("getAllValuationsAdmin Error:", error);
    res.status(500).json({ success: false, message: "Could not load the estimates" });
  }
};

/**
 * Get single valuation
 */
export const getValuationById = async (req, res) => {
  try {
    const valuation = await Valuation.findById(req.params.id).select("-userId"); // public result: never says who asked

    if (!valuation) {
      return res
        .status(404)
        .json({ success: false, message: "Valuation not found" });
    }

    res.status(200).json({
      success: true,
      data: valuation,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Fetch error",
    });
  }
};

/**
 * Delete valuation
 */
export const deleteValuation = async (req, res) => {
  try {
    const valuation = await Valuation.findByIdAndDelete(req.params.id);
    if (!valuation)
      return res.status(404).json({ success: false, message: "Not found" });

    res.status(200).json({
      success: true,
      message: "Valuation deleted",
    });
  } catch (error) {
    res.status(500).json({ success: false, message: "Delete error" });
  }
};

/**
 * Calculate maintenance cost
 */
export const calculateMaintenanceCost = async (req, res) => {
  try {
    const { make, year, mileage } = req.body;

    // Base maintenance costs for Pakistani market (PKR)
    const baseCosts = {
      toyota: { base: 80000, ageMultiplier: 5000, mileageMultiplier: 0.1 },
      honda: { base: 90000, ageMultiplier: 5500, mileageMultiplier: 0.12 },
      suzuki: { base: 65000, ageMultiplier: 4000, mileageMultiplier: 0.08 },
      kia: { base: 95000, ageMultiplier: 6000, mileageMultiplier: 0.15 },
      mg: { base: 100000, ageMultiplier: 6500, mileageMultiplier: 0.18 },
    };

    const carData = baseCosts[make.toLowerCase()] || baseCosts.toyota;
    const currentYear = new Date().getFullYear();
    const age = currentYear - year;
    
    const yearly = Math.round(
      carData.base + 
      (age * carData.ageMultiplier) + 
      (mileage * carData.mileageMultiplier)
    );

    const breakdown = {
      yearly,
      oilChange: 8000 * 4,
      brakes: 25000 + (age * 2000),
      tires: 40000 + (age * 3000),
      parts: age * 3000,
      misc: Math.round(yearly * 0.15),
    };

    res.status(200).json({
      success: true,
      data: breakdown,
    });
  } catch (error) {
    Logger.error("calculateMaintenanceCost Error:", error);
    res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

/**
 * Calculate fuel cost
 */
export const calculateFuelCost = async (req, res) => {
  try {
    const [monthlyKms, mileage, fuelPrice] = ["monthlyKms", "mileage", "fuelPrice"].map((key) => Number(req.body?.[key]));
    if (!(monthlyKms > 0 && mileage > 0 && fuelPrice > 0)) return res.status(400).json({ success: false, message: "Enter the monthly distance, the mileage and the fuel price." });

    const monthlyFuelLiters = monthlyKms / mileage;
    const monthlyCost = Math.round(monthlyFuelLiters * fuelPrice);
    const yearlyCost = monthlyCost * 12;
    
    const cngSavings = Math.round(monthlyCost * 0.4);

    res.status(200).json({
      success: true,
      data: {
        monthlyCost,
        yearlyCost,
        monthlyFuelLiters: Math.round(monthlyFuelLiters),
        cngSavings,
      },
    });
  } catch (error) {
    Logger.error("calculateFuelCost Error:", error);
    res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

/**
 * Calculate resale value
 */
export const calculateResaleValue = async (req, res) => {
  try {
    const currentValue = Number(req.body?.currentValue), years = Number(req.body?.years), make = String(req.body?.make || "");
    // The answer has one row for each year, so the number of years must have a limit.
    if (!(currentValue > 0) || !Number.isInteger(years) || years < 1 || years > 30) return res.status(400).json({ success: false, message: "Enter the value of the car and 1 to 30 years." });

    // Brand-specific depreciation rates for Pakistani market
    const depreciationRates = {
      toyota: 0.10,      // 10% per year
      honda: 0.11,       // 11% per year
      suzuki: 0.12,      // 12% per year
      kia: 0.14,        // 14% per year
      mg: 0.15,          // 15% per year
      default: 0.12,     // 12% default
    };

    const depRate = depreciationRates[make.toLowerCase()] || depreciationRates.default;
    
    const yearData = Array.from({ length: years + 1 }, (_, i) => ({
      year: i,
      value: Math.round(currentValue * Math.pow(1 - depRate, i)),
      depreciation: i === 0 ? 0 : Math.round((1 - Math.pow(1 - depRate, i)) * 100),
    }));

    const finalValue = yearData[years].value;
    const totalLoss = currentValue - finalValue;

    res.status(200).json({
      success: true,
      data: {
        currentValue,
        years,
        finalValue,
        totalLoss,
        depreciationRate: depRate * 100,
        yearData,
      },
    });
  } catch (error) {
    Logger.error("calculateResaleValue Error:", error);
    res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

/**
 * Calculate ownership cost
 */
export const calculateOwnershipCost = async (req, res) => {
  try {
    const { make, model, year, currentValue } = req.body;

    // Pakistani market average costs
    const costs = {
      insurance: 40000,
      registration: 8000,
      maintenance: 80000,
      fuel: 180000,
    };

    // Adjust based on car value for insurance
    if (currentValue > 2000000) {
      costs.insurance = 60000;
    } else if (currentValue > 5000000) {
      costs.insurance = 80000;
    }

    const totalYearly = Object.values(costs).reduce((sum, cost) => sum + cost, 0);

    res.status(200).json({
      success: true,
      data: {
        costs,
        totalYearly,
        breakdown: [
          { category: 'Insurance', cost: costs.insurance, percentage: (costs.insurance / totalYearly * 100).toFixed(1) },
          { category: 'Registration', cost: costs.registration, percentage: (costs.registration / totalYearly * 100).toFixed(1) },
          { category: 'Maintenance', cost: costs.maintenance, percentage: (costs.maintenance / totalYearly * 100).toFixed(1) },
          { category: 'Fuel', cost: costs.fuel, percentage: (costs.fuel / totalYearly * 100).toFixed(1) },
        ],
      },
    });
  } catch (error) {
    Logger.error("calculateOwnershipCost Error:", error);
    res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

// Get price trends for a specific make/model/year
export const getPriceTrends = async (req, res) => {
  try {
    const { make, model, year } = req.query;
    
    if (!make || !model || !year) {
      return res.status(400).json({
        success: false,
        message: "Make, model, and year are required",
      });
    }
    // Cars are asked without a category, as before.
    const category = typeof req.query.category === "string" && Object.hasOwn(VALUATION_CATEGORIES, req.query.category) ? req.query.category : "Car";
    const word = category === "Car" ? (value) => new RegExp(value, "i") : (value) => new RegExp(`^${escapeRegex(String(value))}$`, "i");

    // Query valuations for this make/model/year (±2 years range)
    const yearNum = parseInt(year);

    const query = {
      "vehicleData.make": { $regex: word(make) },
      "vehicleData.model": { $regex: word(model) },
      "vehicleData.year": { $gte: yearNum - 2, $lte: yearNum + 2 },
      "vehicleData.category": category === "Car" ? { $in: [null, "Car"] } : category,
      status: "active",
    };

    const valuations = await Valuation.find(query)
      .sort({ createdAt: 1 })
      .limit(20)
      .lean();

    if (valuations.length < 3) {
      return res.status(200).json({
        success: false,
        message: "Not enough data for this car",
        data: null,
      });
    }

    // Calculate trend from actual valuation data
    const prices = valuations.map(v => v.estimation?.averagePrice || ((v.estimation?.minPrice + v.estimation?.maxPrice) / 2) || 0).filter(p => p > 0);
    const months = valuations.map(v => v.createdAt.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }));
    
    if (prices.length < 3) {
      return res.status(200).json({
        success: false,
        message: "Not enough price data",
        data: null,
      });
    }

    const startPrice = prices[0];
    const currentPrice = prices[prices.length - 1];
    const change = ((currentPrice - startPrice) / startPrice) * 100;
    const isPositive = change >= 0;

    // Generate 6 data points for the chart
    const chartData = [];
    const chartMonths = [];
    const step = Math.floor(prices.length / 6);
    
    for (let i = 0; i < 6; i++) {
      const idx = Math.min(i * step, prices.length - 1);
      chartData.push(Math.round(prices[idx]));
      chartMonths.push(months[idx]);
    }

    const trendData = {
      make,
      model,
      year: yearNum,
      percentage: isPositive ? `+${change.toFixed(1)}%` : `${change.toFixed(1)}%`,
      isPositive,
      prices: chartData,
      months: chartMonths,
      currentPrice: Math.round(currentPrice),
      startPrice: Math.round(startPrice),
      dataPoints: valuations.length,
      summary: `Based on ${valuations.length} actual valuations for ${yearNum} ${make} ${model}, prices have ${isPositive ? 'increased' : 'decreased'} by ${Math.abs(change).toFixed(1)}% over the recorded period. This trend reflects real market conditions including depreciation, demand fluctuations, fuel prices, and economic factors in Pakistan.`,
    };

    return res.status(200).json({
      success: true,
      data: trendData,
    });
  } catch (error) {
    Logger.error("getPriceTrends Error:", error);
    return res.status(500).json({
      success: false,
      message: "Server error",
      error: error.message,
    });
  }
};
