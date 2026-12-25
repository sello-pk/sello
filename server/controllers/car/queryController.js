import { findOpenAuctionLots, listingState, listingStateFilters } from "../../services/dealerDashboardSummary.js";
import { publicAuctionMatch } from "../../services/publicAuctionView.js";
import { publicRecordFilter } from "../../services/publicRecordVisibility.js";
import Car from "../../models/carModel.js";
import { AuctionCar, Auction } from "../../models/auctionModel.js";
import { buildCarQuery } from "../../utils/parseArray.js";
import Logger from "../../utils/logger.js";
import mongoose from "mongoose";
import { getPriceAnalysis } from "../../utils/valuationHelper.js";
import { escapeRegex } from "../../utils/helpers.js";
import { hasPaidFeatured } from "../../services/featuredPlacement.js";

export const getAllCars = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.max(1, parseInt(req.query.limit) || 12);
    const skip = (page - 1) * limit;
    const now = new Date();

    const baseQuery = {
      $and: [
        ...publicRecordFilter().$and,
        { $or: [{ isApproved: true }, { isApproved: { $exists: false } }] },
        { status: { $nin: ["deleted", "expired"] } },
        {
          $or: [
            { status: { $ne: "sold" } },
            {
              status: "sold",
              $or: [{ autoDeleteDate: { $gt: now } }, { autoDeleteDate: { $exists: false } }],
            },
          ],
        },
      ],
    };

    if (req.query.includeSold === "true") {
      baseQuery.$and = baseQuery.$and.filter(
        (clause) => !(clause.$or && clause.$or.some((c) => c.status && c.status.$ne === "sold"))
      );
    }

    let query = { ...baseQuery };

    // Apply vehicleType filter if manually provided (though buildCarQuery also handles it, keeping for safety)
    if (req.query.vehicleType) {
      const validVehicleTypes = ["Car", "Bus", "Truck", "Van", "Bike", "E-bike", "Farm"];
      const vehicleTypes = Array.isArray(req.query.vehicleType) ? req.query.vehicleType : [req.query.vehicleType];
      const validTypes = vehicleTypes.filter((vt) => validVehicleTypes.includes(vt));
      if (validTypes.length > 0) {
        query = { ...query, vehicleType: { $in: validTypes } };
      }
    }

    try {
      const { filter: advancedFilter } = buildCarQuery(req.query);
      delete advancedFilter.featured;
      if (advancedFilter && Object.keys(advancedFilter).length > 0) {
        query = { $and: [query, advancedFilter] };
      }
    } catch (filterError) {
      Logger.warn("Error building car query filters", filterError);
    }

    const placement = req.query.featuredPlacement === "homepage"
      ? "homepage"
      : req.query.vehicleType && !req.query.search ? "category" : "search";
    const paidPlacement = {
      status: "active",
      isSold: { $ne: true },
      "paidFeatured.expiresAt": { $gt: now },
      "paidFeatured.placements": placement,
    };
    if (req.query.featured === "true") {
      query = { $and: [query, { $or: [{ featured: true }, paidPlacement] }] };
    }

    const fields = "title make model year price images city location status featured condition fuelType transmission mileage postedBy createdAt views geoLocation vehicleType features carDoors horsepower engineCapacity contactNumber whatsappNumber isSold listingType batteryRange motorPower";
    const nextPaidExpiry = await Car.findOne({ $and: [query, paidPlacement] })
      .sort({ "paidFeatured.expiresAt": 1 }).select("paidFeatured.expiresAt").lean();
    let carsDocuments;
    if (nextPaidExpiry) {
      res.locals.cacheExpiresAt = nextPaidExpiry.paidFeatured.expiresAt;
      const projection = Object.fromEntries(fields.split(" ").map((field) => [field, 1]));
      carsDocuments = await Car.aggregate([
        { $match: query },
        { $set: { featured: { $or: [
          { $eq: ["$featured", true] },
          { $and: [
            { $eq: ["$status", "active"] },
            { $ne: [{ $ifNull: ["$isSold", false] }, true] },
            { $gt: ["$paidFeatured.expiresAt", now] },
            { $in: [placement, { $ifNull: ["$paidFeatured.placements", []] }] },
          ] },
        ] } } },
        { $sort: { featured: -1, status: 1, createdAt: -1 } },
        { $skip: skip },
        { $limit: limit },
        { $project: projection },
      ]);
      await Car.populate(carsDocuments, { path: "postedBy", select: "name role sellerRating isVerified profileIdentityVerified dealerInfo.businessName dealerInfo.businessPhone dealerInfo.whatsappNumber dealerInfo.verified dealerInfo.city" });
    } else {
      carsDocuments = await Car.find(query).select(fields).skip(skip).limit(limit)
        .populate("postedBy", "name role sellerRating isVerified profileIdentityVerified dealerInfo.businessName dealerInfo.businessPhone dealerInfo.whatsappNumber dealerInfo.verified dealerInfo.city")
        .sort({ featured: -1, status: 1, createdAt: -1 }).lean();
    }

    // Enrichment: For auction-flagged items, join minimal auction data (timer/bid)
    const cars = await Promise.all(
      carsDocuments.map(async (c) => {
        if (c.listingType === "auction") {
          try {
            const ac = await AuctionCar.findOne({ ...publicRecordFilter([]), car: c._id, status: { $ne: "withdrawn" } })
              .populate({ path: "auction", select: "startTime endTime status", match: publicAuctionMatch("all") })
              .lean();
            if (ac && ac.auction) {
              return {
                ...c,
                currentBid: ac.currentBid || 0,
                startingBid: ac.startingBid || 0,
                auctionStartTime: ac.auction.startTime,
                auctionEventStatus: ac.auction.status,
                auctionEndTime: ac.auction.endTime,
                auctionStatus: ac.auction.status,
                lotStatus: ac.status
              };
            }
          } catch (err) {
            Logger.warn("Failed to enrich marketplace car with auction data", { carId: c._id });
          }
        }
        return c;
      })
    );

    const total = await Car.countDocuments(query);

    return res.status(200).json({
      success: true,
      data: { total, page, pages: Math.ceil(total / limit), cars },
    });
  } catch (error) {
    Logger.error("Get Cars Error", error);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// Start of Selection
export const getFilteredCars = async (req, res) => {
  const disallowedFilterFields = [
    "title",
    "variant",
    "colors",
    "location",
    "userLat",
    "userLng",
    "radius",
  ];

  const sanitizedQuery = { ...req.query };
  disallowedFilterFields.forEach((field) => {
    delete sanitizedQuery[field];
  });

  req.query = sanitizedQuery;
  return getAllCars(req, res);
};
// End of Selection

export const getSingleCar = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid ID" });
    }

    const car = await Car.findOne({ $and: [{ _id: id, status: { $ne: "deleted" } }, publicRecordFilter(["title"])] }).populate("postedBy", "name email role avatar dealerInfo sellerRating reviewCount isVerified profileIdentityVerified createdAt");
    if (!car) return res.status(404).json({ success: false, message: "Not found" });

    // AI Price Analysis
    let priceAnalysis = null;
    try {
      priceAnalysis = await getPriceAnalysis(car);
    } catch (paError) {
      Logger.warn("Price analysis failed for single car", { carId: car._id });
    }

    // A read must still work for legacy listings without today's required contact fields.
    // Increment only the view counter; do not revalidate or rewrite the whole listing.
    const viewed = await Car.findByIdAndUpdate(car._id, { $inc: { views: 1 } }, { new: true }).select("views");
    car.views = viewed?.views ?? car.views;

    const carData = car.toObject();
    const paidFeatured = hasPaidFeatured(carData);
    if (paidFeatured) res.locals.cacheExpiresAt = carData.paidFeatured.expiresAt;
    carData.featured = carData.featured || paidFeatured;
    delete carData.paidFeatured;

    // Enrichment: For auction-flagged items, join minimal auction data (timer/bid)
    if (carData.listingType === "auction") {
      try {
        const ac = await AuctionCar.findOne({ ...publicRecordFilter([]), car: carData._id, status: { $ne: "withdrawn" } })
          .populate({ path: "auction", select: "startTime endTime status", match: publicAuctionMatch("all") })
          .lean();
        if (ac && ac.auction) {
          carData.currentBid = ac.currentBid || 0;
          carData.startingBid = ac.startingBid || 0;
          carData.auctionEndTime = ac.auction.endTime;
          carData.auctionStartTime = ac.auction.startTime;
          carData.auctionEventStatus = ac.auction.status;
          carData.auctionStatus = ac.auction.status;
          carData.lotStatus = ac.status;
        }
      } catch (err) {
        Logger.warn("Failed to enrich marketplace detail with auction data", { carId: carData._id });
      }
    }

    return res.status(200).json({ 
      success: true, 
      data: {
        ...carData,
        priceAnalysis
      }
    });
  } catch (error) {
    Logger.error("Get Single Car Error", error);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

export const getCarCountsByMake = async (req, res) => {
  try {
    const match = {
      ...publicRecordFilter(["title"]),
      status: { $nin: ["deleted", "expired"] },
      $or: [
        { isApproved: true },
        { isApproved: { $exists: false } }
      ]
    };
    // Scope counts by vehicle type when provided (so Bike tab shows only bike listing counts)
    const validVehicleTypes = ["Car", "Bus", "Truck", "Van", "Bike", "E-bike", "Farm"];
    if (req.query.vehicleType && validVehicleTypes.includes(req.query.vehicleType)) {
      match.vehicleType = req.query.vehicleType;
    }
    const make = { $toLower: { $trim: { input: "$make" } } };
    const groupId = req.query.groupBy === "vehicleType"
      ? { make, vehicleType: "$vehicleType" }
      : make;
    const counts = await Car.aggregate([
      { $match: match },
      {
        $group: {
          _id: groupId,
          count: { $sum: 1 }
        }
      },
      { $sort: { count: -1 } }
    ]);
    return res.status(200).json({ success: true, data: counts });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

export const getModelsByMake = async (req, res) => {
  try {
    const { make } = req.params;
    if (!make) {
      return res.status(400).json({ success: false, message: "Make is required" });
    }
    
    const match = {
      ...publicRecordFilter(["title"]),
      status: { $nin: ["deleted", "expired"] },
      $or: [{ isApproved: true }, { isApproved: { $exists: false } }],
      make: { $regex: new RegExp(`^${escapeRegex(make)}$`, 'i') }
    };
    
    const models = await Car.aggregate([
      { $match: match },
      {
        $group: {
          _id: { $toLower: { $trim: { input: "$model" } } },
          count: { $sum: 1 }
        }
      },
      { $sort: { count: -1 } }
    ]);
    
    // Return just the model names
    const modelNames = models.map(m => m._id).filter(Boolean);
    
    return res.status(200).json({ 
      success: true, 
      data: modelNames,
      make: make
    });
  } catch (error) {
    Logger.error("Get Models By Make Error", error);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

export const getMyCars = async (req, res) => {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Unauthorized" });
    
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 24;
    const skip = (page - 1) * limit;

    // Search runs over every listing of this account, not only the loaded page.
    const filters = [{ postedBy: req.user._id, status: { $ne: "deleted" } }];
    const { status } = req.query;
    if (typeof status === "string" && status !== "all" && listingStateFilters[status]) filters.push(listingStateFilters[status]);
    const words = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 80).split(/\s+/).filter(Boolean) : [];
    for (const word of words) {
      const match = { $regex: escapeRegex(word), $options: "i" };
      const year = /^\d{4}$/.test(word) ? [{ year: Number(word) }] : [];
      filters.push({ $or: [{ title: match }, { make: match }, { model: match }, { variant: match }, { city: match }, ...year] });
    }
    const query = { $and: filters };
    const sort = { newest: { createdAt: -1 }, oldest: { createdAt: 1 }, price_high: { price: -1, _id: 1 }, price_low: { price: 1, _id: 1 },
      views: { views: -1, _id: 1 } }[req.query.sort] || { createdAt: -1 };

    const cars = await Car.find(query)
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .populate("postedBy", "name email role profileIdentityVerified");

    const [total, states, lots] = await Promise.all([
      Car.countDocuments(query),
      Car.find({ postedBy: req.user._id, status: { $ne: "deleted" } }).select("status isSold isApproved approvedBy rejectionReason").lean(),
      findOpenAuctionLots(cars.map(({ _id }) => _id)),
    ]);
    const lotByCar = new Map(lots.map((lot) => [String(lot.car), lot]));

    const stats = { total, active: 0, pending: 0, rejected: 0, sold: 0, expired: 0 };
    for (const car of states) stats[listingState(car)] += 1;

    return res.status(200).json({ 
      success: true, 
      data: { 
        cars: cars.map((car) => {
          const data = car.toObject();
          const paidFeatured = hasPaidFeatured(data);
          if (paidFeatured) data.featuredExpiresAt = data.paidFeatured.expiresAt;
          data.featured = data.featured || paidFeatured;
          delete data.paidFeatured;
          data.listingState = listingState(data);
          data.auctionLot = lotByCar.get(String(data._id))?.status || null;
          return data;
        }),
        total,
        page,
        pages: Math.ceil(total / limit),
        stats
      } 
    });
  } catch (error) {
    Logger.error("Get My Cars Error", error);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// Get distinct years from cars (dynamic based on available inventory)
export const getYears = async (req, res) => {
  try {
    const { make, model } = req.query;
    
    const query = {
      ...publicRecordFilter(["title"]),
      status: { $nin: ["deleted", "expired"] },
      year: { $exists: true, $ne: null }
    };
    
    if (make) {
      query.make = { $regex: new RegExp(escapeRegex(make), 'i') };
    }
    if (model) {
      query.model = { $regex: new RegExp(escapeRegex(model), 'i') };
    }

    const years = await Car.distinct('year', query);
    
    // Sort years descending (newest first)
    const sortedYears = years
      .filter(y => y && y >= 1990 && y <= new Date().getFullYear() + 1)
      .sort((a, b) => b - a);

    return res.status(200).json({
      success: true,
      data: sortedYears
    });
  } catch (error) {
    Logger.error("Get Years Error", error);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};
