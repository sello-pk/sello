import { publicRecordFilter } from "../../services/publicRecordVisibility.js";
import Car from "../../models/carModel.js";
import { escapeRegex } from "../../utils/helpers.js";

const summaryFields = "make model year variant price city vehicleType";
const comparisonFields = `${summaryFields} images condition mileage fuelType engineCapacity transmission bodyType regionalSpec batteryRange motorPower hoursUsed equipmentType implements equipmentCapacity payloadTons seatingCapacity permitAvailable routePermitDetails cargoCapacityKg status createdAt`;

const vehicleTypes = Car.schema.path("vehicleType").enumValues;
const publicActiveListings = (now, vehicleType) => ({
  vehicleType,
  status: "active",
  isSold: { $ne: true },
  saleInProgress: { $ne: true },
  isAutoDeleted: { $ne: true },
  $and: [publicRecordFilter(["title"]),
    { $or: [{ isApproved: true }, { isApproved: { $exists: false } }] },
    { $or: [{ expiryDate: null }, { expiryDate: { $gt: now } }] },
  ],
});

export const getComparisonListings = async (req, res, next) => {
  const { ids, q = "", year = "" } = req.query;
  const filter = publicActiveListings(new Date(), vehicleTypes.includes(req.query.vehicleType) ? req.query.vehicleType : "Car");
  res.set("Cache-Control", "no-store");

  try {
    if (ids !== undefined) {
      const selected = typeof ids === "string" && ids.toLowerCase().split(",");
      if (!selected || selected.length > 3 || new Set(selected).size !== selected.length ||
          selected.some((id) => !/^[a-f0-9]{24}$/.test(id))) {
        return res.status(400).json({ message: "Select up to three unique listing IDs." });
      }

      delete filter.vehicleType; // Any vehicle type can be opened by its ID.
      const summaryOnly = req.query.summary === "1";
      const query = Car.find({ ...filter, _id: { $in: selected } })
        .select(summaryOnly ? summaryFields : comparisonFields);
      if (!summaryOnly) query.slice("images", 1);
      const listings = await query.lean();
      const byId = new Map(listings.map((listing) => [String(listing._id), listing]));
      return res.json({
        listings: selected.flatMap((id) => byId.has(id) ? [byId.get(id)] : []),
        unavailableIds: selected.filter((id) => !byId.has(id)),
      });
    }

    if (typeof q !== "string" || q.length > 80) {
      return res.status(400).json({ message: "Enter a search of up to 80 characters." });
    }

    for (const field of ["make", "model", "city"]) {
      const value = req.query[field] ?? "";
      if (typeof value !== "string" || value.length > 80) {
        return res.status(400).json({ message: `Enter a ${field} of up to 80 characters.` });
      }
      if (value.trim()) filter[field] = new RegExp(escapeRegex(value.trim()), "i");
    }
    if (year !== "") {
      if (typeof year !== "string" || !/^\d{4}$/.test(year)) {
        return res.status(400).json({ message: "Enter a four-digit year." });
      }
      filter.year = Number(year);
    }

    for (const term of q.trim().split(/\s+/).filter(Boolean)) {
      const match = new RegExp(escapeRegex(term), "i");
      const fields = ["make", "model", "variant", "title", "city"].map((field) => ({ [field]: match }));
      if (/^\d{4}$/.test(term)) fields.push({ year: Number(term) });
      filter.$and.push({ $or: fields });
    }
    const listings = await Car.find(filter).select(`${summaryFields} images`).slice("images", 1)
      .sort({ createdAt: -1, _id: -1 }).limit(12).lean();
    return res.json({ listings });
  } catch (error) {
    return next(error);
  }
};
