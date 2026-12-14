// Audit-only API host. No production startup jobs, external messages or payment calls.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { resolve, join } from "node:path";
import mongoose from "mongoose";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";

const root = resolve(process.env.SELLO_SCOPE_ROOT || "");
assert.ok(["D:/sello-coding-room/sello", "C:/Users/Lenovo/.codex/worktrees/scope-main/sello"]
  .some((allowed) => resolve(allowed).toLowerCase() === root.toLowerCase()), "Unexpected audit checkout");
const prefix = process.env.SELLO_SCOPE_PREFIX;
assert.match(prefix || "", /^sello_scope_[a-f0-9]{12}$/);
const uri = "mongodb://127.0.0.1:27151/sello_test?directConnection=true&replicaSet=partner-qa";
Object.assign(process.env, {
  NODE_ENV: "development", SELLO_FEATURED_SANDBOX: "true", MONGO_URI: uri,
  SELLO_TEST_URI: uri, ENABLE_EMAIL_NOTIFICATIONS: "false", DEBUG_AUTH: "false",
  AUCTION_ACCESS_ENFORCEMENT: "off", AUCTION_PAID_MEMBERSHIP_REQUIRED: "false",
  INSPECTION_BUSINESS_MEMBERSHIP_REQUIRED: "false", SAFEPAY_SANDBOX_ENABLED: "false",
  SAFEPAY_LIVE_ENABLED: "false", CLIENT_URL: "http://127.0.0.1:5199",
});
assert.ok(process.env.JWT_SECRET && process.env.SELLO_SCOPE_PASSWORD);
const client = new mongoose.mongo.MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
await client.connect();
assert.equal(client.db().databaseName, "sello_test");
const hello = await client.db().command({ hello: 1 });
assert.equal(hello.setName, "partner-qa");
assert.equal(hello.isWritablePrimary, true);
mongoose.connection.setClient(client);
const load = (path) => import(pathToFileURL(join(root, "server", path)).href);
const { app } = await load("app.js");
const { initializeSocket } = await load("socket/socketServer.js");
const { default: User } = await load("models/userModel.js");
const { default: Car } = await load("models/carModel.js");
const { Auction, AuctionCar, TokenPayment } = await load("models/auctionModel.js");
const { Wallet } = await load("models/paymentModel.js");
const { BusinessMembership } = await load("models/businessMembershipModel.js");
const { InspectionProvider, MarketplaceInspectionBooking } = await load("models/inspectionMarketplaceModel.js");
const tracked = new Set();
for (const model of Object.values(mongoose.models)) {
  const collection = model.collection;
  if (tracked.has(collection.name)) continue;
  tracked.add(collection.name);
  for (const method of ["insertOne", "insertMany"]) {
    const original = collection[method].bind(collection);
    collection[method] = (input, ...args) => original(method === "insertMany"
      ? input.map((row) => ({ ...row, _scopeAuditPrefix: prefix }))
      : { ...input, _scopeAuditPrefix: prefix }, ...args);
  }
  for (const method of ["updateOne", "updateMany", "findOneAndUpdate"]) {
    const original = collection[method].bind(collection);
    collection[method] = (filter, update, options, ...args) => original(filter,
      options?.upsert && !Array.isArray(update)
        ? { ...update, $setOnInsert: { ...update.$setOnInsert, _scopeAuditPrefix: prefix } } : update,
      options, ...args);
  }
}
const server = app.listen(0, "127.0.0.1");
await new Promise((done) => server.once("listening", done));
const io = initializeSocket(server);
const origin = `http://127.0.0.1:${server.address().port}`;
const token = (user) => jwt.sign({ id: String(user._id), type: "access" }, process.env.JWT_SECRET, { expiresIn: "2h" });
async function seed() {
  const password = await bcrypt.hash(process.env.SELLO_SCOPE_PASSWORD, 12);
  const users = {};
  for (const [name, role] of Object.entries({ admin: "admin", automatic: "dealer", legacy: "dealer", ineligible: "dealer", customer: "individual", stale: "dealer" })) {
    users[name] = await User.create({
      name: `${prefix} ${name}`.slice(0, 50), email: `${prefix}-${name}@example.test`, password,
      role, status: "active", isEmailVerified: true, phone: "+923001112223",
      dealerInfo: { verified: name !== "ineligible" },
      ...(name === "legacy" && { auctionCapabilities: { auctionBidder: { status: "approved" } },
        subscription: { plan: "dealer", isActive: true, endDate: new Date(Date.now() + 7 * 86400000) } }),
      ...(name === "stale" && { subscription: { plan: "dealer", isActive: true, endDate: new Date(Date.now() + 7 * 86400000) } }),
    });
  }
  await BusinessMembership.create({ owner: users.automatic.id, name: `${prefix} automatic`, kind: "dealer",
    verification: "approved", membership: "enabled", startsAt: new Date(Date.now() - 86400000), expiresAt: new Date(Date.now() + 7 * 86400000) });
  await BusinessMembership.create({ owner: users.stale.id, name: `${prefix} suspended`, kind: "dealer",
    verification: "approved", membership: "suspended", startsAt: new Date(Date.now() - 86400000), expiresAt: new Date(Date.now() + 7 * 86400000) });
  for (const name of ["automatic", "legacy", "ineligible", "customer"]) {
    await Wallet.create({ user: users[name].id, balance: 2_000_000, totalDeposited: 2_000_000 });
    await TokenPayment.create({ user: users[name].id, amount: 2_000_000, paymentMethod: "bank_transfer",
      transactionId: `${prefix}-${name}`, status: "verified", verifiedBy: users.admin.id,
      verifiedAt: new Date(), walletCreditedAt: new Date() });
  }
  // Raw old-shaped listing: omit newly optional membership/inspection fields entirely.
  const carId = new mongoose.Types.ObjectId();
  await Car.collection.insertOne({ _id: carId, postedBy: users.legacy._id,
    title: `${prefix} Toyota Corolla 2020`, description: "Audit-owned older listing. No production data.",
    make: "Toyota", model: "Corolla", year: 2020, condition: "Used", price: 3_500_000,
    mileage: 50000, vehicleType: "Car", bodyType: "Sedan", transmission: "Automatic", fuelType: "Petrol",
    city: "Okara", country: "Pakistan", contactNumber: "+923001112223", images: ["/favicon.png"],
    isApproved: true, isSold: false, status: "active", listingType: "normal", features: [],
    geoLocation: { type: "Point", coordinates: [73.45, 30.81] },
    createdAt: new Date(), updatedAt: new Date() });
  const auction = await Auction.create({ title: `${prefix} live auction`, createdBy: users.admin.id,
    status: "live", startTime: new Date(Date.now() - 3600000), endTime: new Date(Date.now() + 86400000), totalCars: 8 });
  const lots = {};
  for (const variant of ["main", "feature"]) {
    lots[variant] = {};
    for (const name of ["automatic", "legacy", "ineligible", "customer"]) {
      const car = await Car.create({ postedBy: users.legacy.id, title: `${prefix} ${variant} ${name} auction`,
        make: "Toyota", model: "Corolla", year: 2020, condition: "Used", price: 3_500_000,
        city: "Okara", contactNumber: "+923001112223", isApproved: true, status: "active",
        vehicleType: "Car", images: ["/favicon.png"], listingType: "auction",
        geoLocation: { type: "Point", coordinates: [73.45, 30.81] } });
      const lot = await AuctionCar.create({ auction: auction.id, car: car.id, submittedBy: users.legacy.id,
        startingBid: 100_000, currentBid: 100_000, bidIncrement: 50_000, status: "live" });
      lots[variant][name] = lot.id;
    }
  }
  const legacyProvider = await InspectionProvider.create({ owner: users.legacy.id, kind: "dealer", status: "approved",
    name: `${prefix} legacy inspection`, city: "Okara", address: "Audit fixture, Okara",
    services: [{ name: "Older service", pricePaisas: 100_000, durationMinutes: 30, modes: ["onsite"], active: true }] });
  const staleProvider = await InspectionProvider.create({ owner: users.stale.id, kind: "dealer", status: "approved",
    name: `${prefix} stale inspection`, city: "Okara", address: "Audit fixture, Okara",
    services: [{ name: "Older service", pricePaisas: 100_000, durationMinutes: 30, modes: ["onsite"], active: true }] });
  const bookingId = new mongoose.Types.ObjectId();
  await MarketplaceInspectionBooking.collection.insertOne({ _id: bookingId, provider: legacyProvider._id,
    customer: users.customer._id, service: legacyProvider.services[0]._id, serviceName: "Older service", mode: "onsite",
    status: "completed", idempotencyKey: `${prefix}-old-inspection`, vehicle: { make: "Toyota", model: "Corolla", year: 2020 },
    startsAt: new Date(), endsAt: new Date(), occupiedUntil: new Date(),
    report: { inspector: "Audit inspector", mechanical: "Checked", body: "Checked", tyres: "Checked", electrical: "Checked",
      interior: "Checked", remarks: "Older record", overall: "Satisfactory", completedAt: new Date(),
      documentation: { biometricVerification: true, smartCardAvailable: true, tokenTaxPaid: true } } });
  return { users: Object.fromEntries(Object.entries(users).map(([name, user]) => [name, { id: user.id, email: user.email, role: user.role }])),
    carId: String(carId), auctionId: auction.id, lots, bookingId: String(bookingId), legacyProviderId: legacyProvider.id, staleProviderId: staleProvider.id, staleServiceId: staleProvider.services[0].id };
}
process.on("message", async ({ id, operation, args }) => {
  try {
    let value;
    if (operation === "seed") value = await seed();
    else if (operation === "request") {
      const user = args.user && await User.findOne({ _id: args.user, _scopeAuditPrefix: prefix });
      assert.ok(!args.user || user, "Audit requests may authenticate only the run's fixtures");
      const response = await fetch(origin + "/api" + args.path, { method: args.method || "GET",
        headers: { ...(user && { Authorization: `Bearer ${token(user)}` }), ...(args.body && { "Content-Type": "application/json" }) },
        body: args.body && JSON.stringify(args.body) });
      value = { status: response.status, body: await response.json() };
    } else if (operation === "stop") {
      await new Promise((done) => io.close(done));
      server.closeAllConnections();
      if (args?.cleanup) {
        assert.equal(client.db().databaseName, "sello_test");
        let deleted = 0;
        for (const name of await client.db().listCollections({}, { nameOnly: true }).toArray()) {
          deleted += (await client.db().collection(name.name).deleteMany({ _scopeAuditPrefix: prefix })).deletedCount;
        }
        value = { deleted, database: "sello_test", prefixOnly: true };
      }
      await mongoose.disconnect();
      process.send({ id, value }, () => process.exit(0));
      return;
    } else throw Error("Unknown audit operation");
    process.send({ id, value });
  } catch (error) { process.send({ id, error: `${error.name}: ${error.message}` }); }
});
process.send({ ready: true, origin });
