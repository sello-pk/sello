import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import bcrypt from "bcrypt";
import dotenv from "dotenv";
import User from "../models/userModel.js";
import Category from "../models/categoryModel.js";
import VehicleType from "../models/vehicleTypeModel.js";
import CategoryField from "../models/categoryFieldModel.js";
import Car from "../models/carModel.js";
import { BusinessMembership, BusinessMembershipPlan } from "../models/businessMembershipModel.js";
import { InspectionProvider, MarketplaceInspectionBooking } from "../models/inspectionMarketplaceModel.js";
import { Auction, AuctionCar, Bid, TokenPayment } from "../models/auctionModel.js";
import { Wallet } from "../models/paymentModel.js";
import Settings from "../models/settingsModel.js";
import { normalizePakistanPhone } from "../../client/src/utils/pakistanPhone.js";

export const source = "sello_seed_local_v1";
export const marker = { _localSeedSource: source };
export const seedId = (key) => new mongoose.Types.ObjectId(createHash("sha256").update(`${source}:${key}`).digest("hex").slice(0, 24));
export function validateLocalSeedUri(uri, environment) {
  if (environment === "production" || process.env.NODE_ENV === "production") throw new Error("Local seed refuses NODE_ENV=production.");
  let parsed;
  try { parsed = new URL(uri); } catch { throw new Error("Local seed requires an explicit local MongoDB URI."); }
  if (parsed.protocol !== "mongodb:" || !["127.0.0.1", "localhost"].includes(parsed.hostname) ||
      !["/sello_test", "/sello_dev"].includes(parsed.pathname) || parsed.hash) {
    throw new Error("Local seed permits only localhost/127.0.0.1 and database sello_test or sello_dev.");
  }
  return parsed.pathname.slice(1);
}
const models = [User, Category, VehicleType, CategoryField, Car, BusinessMembership, BusinessMembershipPlan,
  InspectionProvider, MarketplaceInspectionBooking, Auction, AuctionCar, Bid, TokenPayment, Wallet, Settings];
export async function localSeed({ uri, environment = process.env.NODE_ENV, unseed = false, freeEmail = "local-free@example.test" }) {
  const database = validateLocalSeedUri(uri, environment);
  const client = new mongoose.mongo.MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  await client.connect();
  try {
    const db = client.db();
    if (db.databaseName !== database) throw new Error("Resolved database does not match local seed guard.");
    const hello = await db.command({ hello: 1 });
    if (hello.hosts?.some((host) => !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host))) {
      throw new Error("Local seed refuses a replica set advertising non-local members.");
    }
    const session = client.startSession();
    const counts = {}, logins = [];
    const run = async () => {
      for (const key of Object.keys(counts)) delete counts[key];
      logins.length = 0;
      if (unseed) {
        for (const model of [...models].reverse()) {
          const result = await db.collection(model.collection.name).deleteMany(marker, { session });
          counts[model.collection.name] = result.deletedCount;
        }
        return;
      }
      const readme = await readFile(new URL("../docs/local-seed.md", import.meta.url), "utf8");
      const password = /Local-only password: `([^`]+)`/.exec(readme)?.[1];
      if (!password) throw new Error("Local-only password missing from seed README.");
      const hash = await bcrypt.hash(password, 12);
      const now = new Date(), day = 86400000, year = now.getUTCFullYear();
      // Deterministic IDs also make concurrent invocations unable to insert duplicates.
      const put = async (model, key, values, natural) => {
        const collection = db.collection(model.collection.name), _id = seedId(key);
        const old = await collection.findOne({ _id }, { session });
        if (old && old._localSeedSource !== source) throw new Error("Seed ID collision with an unmarked record.");
        if (old && model === User && old.email !== values.email) throw new Error("Local seed account configuration changed; unseed before changing the free email.");
        if (!old && natural) {
          const existing = await collection.findOne(natural, { session, collation: { locale: "en", strength: 2 } });
          if (existing) {
            if (model === User) throw new Error("Seed account email belongs to an unmarked record; refusing overwrite.");
            counts.reusedReferences = (counts.reusedReferences || 0) + 1;
            return existing;
          }
        }
        const doc = new model({ _id, ...values });
        await doc.validate();
        // The plain copy must keep the password, which users normally hide.
        const fixture = { ...doc.toObject({ transform: false }), ...marker, _localSeedKey: key, createdAt: now, updatedAt: now };
        const result = await collection.updateOne({ _id, ...marker }, { $setOnInsert: fixture }, { upsert: true, session });
        counts[collection.collectionName] = (counts[collection.collectionName] || 0) + result.upsertedCount;
        return old || fixture;
      };
      const accounts = {};
      const localPhone = normalizePakistanPhone("+92 300 0000000");
      // Deliberately fake, local-only contact. Never overwrite a real Admin setting.
      await put(Settings, "setting:officialContactPhone", { key: "officialContactPhone", value: "+92 300 0000000",
        type: "string", category: "general", description: "[Local] Fake contact for local UI testing only" }, { key: "officialContactPhone" });
      for (const [key, role] of Object.entries({ admin: "admin", inspector: "individual", customer: "individual", free: "dealer",
        "dealer-a": "dealer", "dealer-b": "dealer", "dealer-c": "dealer", "dealer-d": "dealer", "dealer-e": "dealer" })) {
        const email = key === "free" ? freeEmail.trim().toLowerCase() : `local-${key}@example.test`;
        const approved = ["dealer-a", "dealer-d", "dealer-e"].includes(key);
        accounts[key] = await put(User, `user:${key}`, { name: `[Local] ${key}`, email, password: hash, role,
          status: "active", isEmailVerified: true, phone: localPhone, avatar: "/favicon.png",
          dealerInfo: { businessName: `[Local] ${key} Motors`, verified: approved, businessAddress: "Local test showroom, Okara",
            businessPhone: localPhone, city: "Okara", area: "City centre", vehicleTypes: "Cars" },
          ...(key === "dealer-d" && { auctionCapabilities: { auctionBidder: { status: "approved" } } }),
        }, { email });
        logins.push({ role: key, email, password });
      }
      const admin = accounts.admin._id;
      const category = (key, name, type, subType, extra = {}) => put(Category, `category:${key}`,
        { name, slug: subType === "model" ? key.replace(/^model-/, "") : name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), type, subType, isActive: true, createdBy: admin, ...extra },
        { name, type, subType, ...(type === "car" && subType !== "year" && { vehicleType: extra.vehicleType }),
          ...(extra.parentCategory && { parentCategory: extra.parentCategory }) });
      const country = await category("pakistan", "Pakistan", "location", "country");
      for (const [province, cities] of Object.entries({ Punjab: ["Okara", "Lahore", "Rawalpindi", "Faisalabad"], Sindh: ["Karachi", "Hyderabad"],
        "Islamabad capital territory": ["Islamabad"], "Khyber pakhtunkhwa": ["Peshawar"], Balochistan: ["Quetta"] })) {
        const state = await category(province.toLowerCase().replaceAll(" ", "-"), province, "location", "state", { parentCategory: country._id });
        for (const city of cities) await category(`city-${city.toLowerCase()}`, city, "location", "city", { parentCategory: state._id });
      }
      const brands = { Toyota: ["Corolla", "Yaris", "Hilux", "Fortuner", "Prado", "Vitz", "Aqua"],
        Honda: ["Civic", "City", "BR-V", "HR-V", "Vezel"], Suzuki: ["Alto", "Cultus", "Swift", "Wagon R", "Mehran", "Bolan", "Every"],
        KIA: ["Sportage", "Picanto", "Stonic"], Hyundai: ["Tucson", "Elantra", "Sonata"], MG: ["HS", "ZS"],
        Changan: ["Alsvin", "Oshan X7"], Daihatsu: ["Mira", "Move", "Hijet"], Nissan: ["Dayz", "Sunny"] };
      for (const [make, names] of Object.entries(brands)) {
        const brand = await category(`make-${make.toLowerCase()}`, make, "car", "make", { vehicleType: "Car" });
        for (const name of names) await category(`model-${make}-${name}`.toLowerCase().replaceAll(" ", "-"), name, "car", "model", { vehicleType: "Car", parentCategory: brand._id });
      }
      for (let value = 1995; value <= year; value++) await category(`year-${value}`, String(value), "car", "year");
      for (const name of ["Car", "Bike", "Truck", "Bus", "Van", "E-bike", "Farm"]) {
        const type = await put(VehicleType, `vehicle-type:${name}`, { name, slug: name.toLowerCase(), isActive: true }, { name });
        if (name === "Car") for (const [index, field] of ["make", "model", "year", "price", "city", "mileage"].entries()) {
          await put(CategoryField, `field:${field}`, { vehicleType: type._id, name: field, label: field,
            type: ["year", "price", "mileage"].includes(field) ? "number" : "text", required: true, order: index }, { vehicleType: type._id, name: field });
        }
      }
      const plans = [];
      for (const [key, price, duration] of [["monthly", 500000, 30], ["quarterly", 1350000, 90], ["annual", 4800000, 365]]) {
        plans.push(await put(BusinessMembershipPlan, `plan:${key}`, { name: `[Local] Business ${key}`, period: key === "annual" ? "yearly" : "monthly",
          pricePaisas: price, discountPaisas: 0, durationDays: duration, graceDays: 0, active: true,
          benefits: ["Online Vehicle Auctions", "Vehicle Inspection Services"] }));
      }
      for (const key of ["dealer-a", "dealer-b", "dealer-c", "dealer-e", "inspector"]) {
        const active = ["dealer-a", "dealer-e", "inspector"].includes(key);
        await put(BusinessMembership, `membership:${key}`, { owner: accounts[key]._id, kind: key === "inspector" ? "garage" : "dealer",
          name: `[Local] ${key} business`, verification: key === "dealer-b" ? "pending" : key === "dealer-c" ? "rejected" : "approved",
          membership: key === "dealer-e" ? "suspended" : "enabled", profile: { city: "Okara", address: "Local test showroom, Okara", contact: localPhone },
          inspectionApplication: { path: "unregistered", representative: `[Local] ${key}`, submittedAt: now },
          ...(active && { startsAt: new Date(+now - day), expiresAt: new Date(+now + 30 * day), planSnapshot: { plan: plans[0]._id, name: plans[0].name, pricePaisas: plans[0].pricePaisas, durationDays: 30 } }),
          history: [{ action: key === "dealer-c" ? "verification_rejected" : "local_seed", actor: admin,
            reason: key === "dealer-c" ? "Local demo: business registration document is unreadable. Please resubmit." : "Local development fixture only", at: now }],
        });
      }
      const services = [
        ["Pre-purchase inspection", 350000, "Mechanical, body and electrical checks before purchase."],
        ["Engine diagnostic inspection", 250000, "Engine condition, leaks and diagnostic findings."],
        ["Body and paint inspection", 200000, "Panel alignment, repairs and paint condition."],
        ["Hybrid vehicle inspection", 600000, "Hybrid system, battery and general vehicle checks."],
        ["SUV inspection", 550000, "Suspension, drivetrain and chassis inspection for SUVs."],
        ["Safety inspection", 150000, "Brakes, tyres, lights and basic road safety checks."],
        ["Comprehensive inspection", 750000, "Detailed vehicle condition inspection and written report."],
      ].map(([name, pricePaisas, description], index) => ({ _id: seedId(`service:${index}`), name, pricePaisas, description,
        durationMinutes: 30, modes: ["onsite", "mobile"], active: true }));
      const schedule = { city: "Okara", address: "Local test service centre, Okara, Punjab", latitude: 30.8109, longitude: 73.4508,
        status: "approved", capacity: 10, slotMinutes: 30, bufferMinutes: 0, mobileRadiusKm: 50,
        hours: Array.from({ length: 7 }, (_, weekday) => ({ weekday, opens: 540, closes: 1020 })) };
      const office = await put(InspectionProvider, "provider:office", { ...schedule, name: "[Local] Okara office", kind: "okara_office",
        services: [{ _id: seedId("service:office"), name: "Okara office inspection", pricePaisas: 300000,
          description: "Onsite vehicle condition check at the local Okara office.", durationMinutes: 30, modes: ["onsite"], active: true }] });
      await put(InspectionProvider, "provider:dealer", { ...schedule, name: "[Local] Dealer A inspections", kind: "dealer", owner: accounts["dealer-a"]._id, services: services.slice(0, 4) });
      await put(InspectionProvider, "provider:garage", { ...schedule, name: "[Local] Inspector service centre", kind: "garage", owner: accounts.inspector._id,
        services: [...services.slice(4), { _id: seedId("service:legacy"), name: "Legacy condition check", pricePaisas: 180000, durationMinutes: 30, modes: ["onsite"], active: true }] });
      const cars = [];
      for (const [index, [make, model, vehicleYear, price, city]] of [["Toyota", "Corolla", 2020, 4200000, "Okara"], ["Honda", "Civic", 2021, 6500000, "Lahore"], ["Suzuki", "Alto", 2022, 2700000, "Karachi"], ["Kia", "Sportage", 2023, 8500000, "Islamabad"]].entries()) {
        cars.push(await put(Car, `car:${index}`, { title: `[Local] ${make} ${model} ${vehicleYear}`, postedBy: accounts["dealer-a"]._id,
          make, model, year: vehicleYear, price, city, country: "Pakistan", description: "Local development listing only. Not a real vehicle offered for sale.",
          condition: "Used", mileage: 45000 + index * 5000, vehicleType: "Car", bodyType: "Sedan", transmission: "Automatic", fuelType: "Petrol",
          contactNumber: localPhone, images: ["/favicon.png"], isApproved: true, status: "active", listingType: "normal",
          geoLocation: { type: "Point", coordinates: [73.4508, 30.8109] } }));
      }
      for (const [index, status] of ["live", "live", "completed"].entries()) {
        const auction = await put(Auction, `auction:${index}`, { title: `[Local] ${status === "live" ? "Live" : "Ended"} vehicle auction ${index + 1}`,
          createdBy: admin, status, startTime: new Date(+now - day), endTime: new Date(+now + (status === "live" ? 7 : -1) * day), totalCars: 1, totalBids: index === 0 ? 1 : 0 });
        const lot = await put(AuctionCar, `lot:${index}`, { auction: auction._id, car: cars[index]._id, submittedBy: accounts["dealer-a"]._id,
          startingBid: 1000000, currentBid: index === 0 ? 1050000 : 1000000, bidIncrement: 50000, status: status === "live" ? "live" : "unsold",
          bidCount: index === 0 ? 1 : 0, ...(index === 0 && { currentBidder: accounts["dealer-d"]._id }) });
        if (index === 0) await put(Bid, "bid:existing", { auction: auction._id, auctionCar: lot._id, bidder: accounts["dealer-d"]._id,
          bidderName: accounts["dealer-d"].name, amount: 1050000, bidType: "online", isWinning: true });
      }
      for (const key of ["dealer-a", "dealer-d"]) {
        await put(Wallet, `wallet:${key}`, { user: accounts[key]._id, balance: key === "dealer-d" ? 8950000 : 10000000, totalDeposited: 10000000,
          totalBidHeld: key === "dealer-d" ? 1050000 : 0 });
        await put(TokenPayment, `token:${key}`, { user: accounts[key]._id, amount: 10000000, paymentMethod: "bank_transfer",
          transactionId: `${source}:${key}`, status: "verified", verifiedBy: admin, verifiedAt: now, walletCreditedAt: now });
      }
      for (const [index, status] of ["confirmed", "in_progress", "completed"].entries()) {
        const startsAt = new Date(+now - (index + 1) * day);
        await put(MarketplaceInspectionBooking, `booking:${index}`, { provider: office._id, customer: accounts.customer._id, service: office.services[0]._id,
          serviceName: office.services[0].name, mode: "onsite", vehicle: { make: "Toyota", model: "Corolla", year: 2020, mileage: 52000 },
          startsAt, endsAt: new Date(+startsAt + 1800000), occupiedUntil: new Date(+startsAt + 1800000), status, totalPaisas: 0,
          providerDecision: { status: "accepted", at: startsAt }, idempotencyKey: `${source}:booking:${index}`,
          ...(status === "completed" && { report: { inspector: "[Local] Inspector", providerName: office.name, completedAt: now,
            mechanical: "Engine and transmission inspected; no visible leaks.", body: "Minor cosmetic scratches on rear bumper.",
            tyres: "Tread and tyre pressures inspected.", electrical: "Lights and electrical equipment inspected.", interior: "Seats, belts and controls inspected.",
            remarks: "Local sample report for interface testing only.", overall: "Satisfactory", documentation: { biometricVerification: true, smartCardAvailable: true, tokenTaxPaid: true } } }),
        });
      }
    };
    try { if (hello.setName) await session.withTransaction(run); else await run(); } finally { await session.endSession(); }
    return { counts, logins };
  } finally { await client.close(); }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = { ...dotenv.config({ path: fileURLToPath(new URL("../.env.local", import.meta.url)), processEnv: {}, quiet: true }).parsed, ...process.env };
  // Never fall back to the application's .env or an Atlas connection.
  localSeed({ uri: env.SELLO_TEST_URI || env.LOCAL_SEED_URI, environment: env.NODE_ENV,
    freeEmail: env.FREE_MEMBERSHIP_EMAIL || "local-free@example.test", unseed: process.argv.includes("--unseed") })
    .then((result) => console.log(JSON.stringify(result, null, 2)))
    .catch((error) => { console.error(error.name === "MongoServerSelectionError" ? "Local seed database connection failed." : "Local seed refused or failed; no unmarked record was overwritten."); process.exitCode = 1; });
}
