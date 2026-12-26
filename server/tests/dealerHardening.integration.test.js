import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";

test("guarded dealer hardening integration on local sello_test", { timeout: 600000 }, async t => {
  const uri = process.env.SELLO_TEST_URI; assert.ok(uri, "Explicit test URI required");
  const url = new URL(uri);
  assert.equal(url.protocol, "mongodb:"); assert.equal(url.hostname, "127.0.0.1"); assert.equal(url.port, "27151"); assert.equal(url.pathname, "/sello_test");
  const client = new mongoose.mongo.MongoClient(uri, { serverSelectionTimeoutMS: 5000 }); await client.connect();
  const db = client.db(); assert.equal(db.databaseName, "sello_test");
  const hello = await db.command({ hello: 1 }); assert.equal(hello.setName, "partner-qa"); assert.equal(hello.isWritablePrimary, true);
  mongoose.connection.setClient(client);
  Object.assign(process.env, { MONGO_URI: uri, NODE_ENV: "development", ENABLE_EMAIL_NOTIFICATIONS: "false", SAFEPAY_LIVE_ENABLED: "false", SAFEPAY_SANDBOX_ENABLED: "false", JWT_SECRET: randomBytes(32).toString("hex"), DEBUG_AUTH: "false" });
  delete process.env.LEGACY_DEALER_GRACE_UNTIL;
  const prefix = randomBytes(6).toString("hex"), marker = `sello_harden_${prefix}`, owned = new Map(); let seq=0, http;
  const id = () => new mongoose.Types.ObjectId(prefix+(++seq).toString(16).padStart(12,"0"));
  const insert = async (collection, value, publicShape = false) => {
    const _id = id(); if (!owned.has(collection)) owned.set(collection, []); owned.get(collection).push(_id);
    await db.collection(collection).insertOne({ ...value, _id, ...(!publicShape && { _qaRunPrefix: marker }) });
    return { ...value, _id, id: String(_id) };
  };
  t.after(async () => {
    if (http) { http.closeAllConnections(); await new Promise(resolve=>http.close(resolve)); }
    assert.equal(db.databaseName,"sello_test"); const users=owned.get("users") || [];
    for (const [collection, query] of [
      ["inspectionproviders", { owner: { $in: users } }], ["businessmemberships", { owner: { $in: users } }],
      ["auditlogs", { actor: { $in: users } }], ["bids", { bidder: { $in: users } }], ["bidauditlogs", { bidder: { $in: users } }], ["proxybids", { user: { $in: users } }],
      ["escrows", { buyer: { $in: users } }], ["wallettransactions", { user: { $in: users } }], ["wallets", { user: { $in: users } }], ["deposits", { user: { $in: users } }], ["refundrequests", { user: { $in: users } }], ["refreshtokens", { userId: { $in: users } }],
      ["salefees", { account: { $in: users } }], ["auctionfinancechanges", { by: { $in: users } }], ["auctionparticipations", { user: { $in: users } }], ["auctionpenalties", { account: { $in: users } }], ["auctionblocks", { user: { $in: users } }],
      ["auctionbuyerfees", { $or: [{ account: { $in: users } }, { "floorBuyer.phone": "+923001112299" }] }], ["bids", { placedBy: { $in: users } }], ["escrows", { "floorBuyer.phone": "+923001112299" }],
      ["auctioncars", { submittedBy: { $in: users } }], ["auctions", { createdBy: { $in: users } }], ["cars", { postedBy: { $in: users } }],
      ["notifications", { $or: [{ actionText: { $in: ["Auction Management", "Refunds"] } }, { "metadata.auctionCar": { $exists: true } }] }],
      ["notifications", { $or: [{ recipient: { $in: users } }, { "metadata.businessOwner": { $in: users.map(String) } }] }],
    ]) {
      const rows = await db.collection(collection).find(query,{projection:{_id:1}}).toArray();
      if (rows.length) await db.collection(collection).deleteMany({_id:{$in:rows.map(x=>x._id)}});
    }
    for (const [collection, ids] of [...owned].reverse()) {
      assert.ok(ids.every(value=>String(value).startsWith(prefix)));
      await db.collection(collection).deleteMany({_id:{$in:ids}});
    }
    await mongoose.disconnect();
  });
  const user = (key, role="dealer") => insert("users", { name:`Hardening ${key}`, email:`${marker}.${key}@example.test`, role, status:"active", isEmailVerified:true });
  const admin=await user("admin","admin"), dealer=await user("dealer"), other=await user("other"), customer=await user("customer","individual"), provider=await user("provider","individual"), ordinary=await user("ordinary","individual");
  const currentMember = owner => insert("businessmemberships", { owner: owner._id, kind:"dealer", name:"Eligible business", verification:"approved", membership:"enabled", startsAt:new Date(Date.now()-86400000), expiresAt:new Date(Date.now()+86400000) });
  const {app}=await import("../app.js"); http=app.listen(0,"127.0.0.1"); await once(http,"listening");
  const api=`http://127.0.0.1:${http.address().port}/api`;
  const bearer = account => jwt.sign({ id:account.id, type:"access" },process.env.JWT_SECRET);
  const request = (path, account, method="GET", body) => fetch(api+path,{method,headers:{...(account&&{Authorization:`Bearer ${bearer(account)}`}),...(body&&{"Content-Type":"application/json"}),"User-Agent":marker},body:body?JSON.stringify(body):undefined});
  const read = async (path, account) => {const response=await request(path,account);assert.equal(response.status,200);return(await response.json()).data;};
  const confirmation="CREATE_MISSING_INSPECTION_PROFILES";
  const apply = owners => request("/admin/inspection-marketplace/provider-backfill",admin,"POST",{owners,confirmation});

  await t.test("production-mode dry-run is read-only and ID-only; confirmation and bounded batches are mandatory",async()=>{
    await currentMember(dealer);
    const old=process.env.NODE_ENV; process.env.NODE_ENV="production";
    try {
      const report=await read(`/admin/inspection-marketplace/provider-gaps?owners=${dealer.id}`,admin);
      assert.equal(report.backfillAllowed,true);assert.equal(report.batchSize,20);assert.equal(report.missingCount,1);
      assert.deepEqual(report.missing,[{owner:dealer.id}]);assert.equal(await db.collection("inspectionproviders").countDocuments({owner:dealer._id}),0);
      for(const body of [{owners:[dealer.id]},{owners:[dealer.id],confirmation:false},{owners:Array(21).fill(dealer.id),confirmation}]) assert.equal((await request("/admin/inspection-marketplace/provider-backfill",admin,"POST",body)).status,400);
      assert.equal(await db.collection("inspectionproviders").countDocuments({owner:dealer._id}),0);
      for(const account of [other,customer,provider,ordinary,null]) {
        assert.equal((await request("/admin/inspection-marketplace/provider-gaps",account)).status,account?403:401);
        assert.equal((await request("/admin/inspection-marketplace/provider-backfill",account,"POST",{owners:[dealer.id],confirmation})).status,account?403:401);
      }
      const response=await apply([dealer.id]);assert.equal(response.status,200);assert.equal((await response.json()).data.created,1);
    } finally {process.env.NODE_ENV=old;}
    const row=await db.collection("inspectionproviders").findOne({owner:dealer._id});
    assert.equal(row.status,"pending");assert.equal(row.setupComplete,false);assert.equal(row.services.length,0);
    assert.equal((await read("/inspection-marketplace/providers",null)).some(x=>x.id===String(row._id)),false);
  });
  await t.test("audit fixes: auction bids, settlement, penalties, held money and wallet totals", async () => {
    const { default: User } = await import("../models/userModel.js"), engine = await import("../services/auctionEngine.js");
    const { logWalletTxn } = await import("../services/auctionHolds.js");
    const at = (minutes) => new Date(Date.now() + minutes * 60000), deps = { logWalletTxn };
    const call = async (path, account, method = "GET", body) => { const r = await request(path, account, method, body); return { status: r.status, body: await r.json() }; };
    const bidder = async (key, balance) => {
      const row = await user(key, "individual");
      await User.updateOne({ _id: row._id }, { $set: { "auctionCapabilities.auctionBidder": { status: "approved" } } });
      await insert("tokenpayments", { user: row._id, amount: 10000, paymentMethod: "jazzcash", transactionId: `${prefix}${key}`, status: "verified", walletCreditedAt: new Date() });
      await insert("wallets", { user: row._id, balance, totalBidHeld: 0, totalDeposited: balance, isActive: true });
      return row;
    };
    const wallet = (row) => db.collection("wallets").findOne({ user: row._id });
    const seller = await user("lot-seller", "individual"), one = await bidder("bid-one", 5000000), two = await bidder("bid-two", 5000000);
    const auction = (status = "live", ends = 600) => insert("auctions", { title: `Audit ${prefix}`, status, startTime: at(-600), endTime: at(ends), createdBy: admin._id, totalBids: 0, extensionCount: 0 });
    const vehicle = () => insert("cars", { postedBy: seller._id, title: "Audit car", make: "Toyota", model: "Audit", year: 2020, price: 2000000, city: "Okara", vehicleType: "Car", status: "active", isApproved: true });
    const lotIn = async (sale, extra = {}) => insert("auctioncars", { auction: sale._id, car: (await vehicle())._id, startingBid: 2000000, currentBid: 0, bidIncrement: 10000, bidCount: 0, status: "live", submittedBy: seller._id, ...extra });

    // Issue 2 and 14: starting price, own vehicle.
    const sale = await auction(), lot = await lotIn(sale), bid = (account, amount, target = lot) => call("/auctions/bid", account, "POST", { auctionCarId: String(target._id), amount });
    const low = await bid(one, 60000);
    assert.equal(low.status, 400); assert.match(low.body.message, /2,000,000/);
    await User.updateOne({ _id: seller._id }, { $set: { "auctionCapabilities.auctionBidder": { status: "approved" } } });
    assert.equal((await bid(seller, 2000000)).status, 403);
    assert.equal((await call("/auctions/proxy-bid", seller, "POST", { auctionCarId: lot.id, maxAmount: 3000000 })).status, 403);
    const first = await bid(one, 2000000); assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.deepEqual([(await wallet(one)).balance, (await wallet(one)).totalBidHeld], [3000000, 2000000]);
    const shown = await call("/payments/wallet", one);
    assert.equal(shown.body.data.wallet?.availableBalance ?? shown.body.data.availableBalance, 3000000, "Held money is not subtracted twice");
    assert.equal((await bid(two, 2010000)).status, 200);
    assert.deepEqual([(await wallet(one)).balance, (await wallet(one)).totalBidHeld], [5000000, 0], "Outbid money returns");

    // Issue 21: removing a lot returns the hold and keeps the history.
    const removed = await call(`/auctions/admin/car/${lot.id}`, admin, "DELETE");
    assert.equal(removed.status, 200, JSON.stringify(removed.body));
    assert.deepEqual([(await wallet(two)).balance, (await wallet(two)).totalBidHeld], [5000000, 0]);
    assert.equal((await db.collection("auctioncars").findOne({ _id: lot._id })).status, "withdrawn");
    assert.equal(await db.collection("bids").countDocuments({ auctionCar: lot._id }), 2);

    // Issues 1 and 15: a covered winner is settled as paid and stays paid; an unpaid winner expires without a penalty.
    const ending = await auction(), good = await lotIn(ending), unsold = await lotIn(ending, { reservePrice: 9000000 });
    assert.equal((await bid(one, 2500000, good)).status, 200); assert.equal((await bid(two, 2000000, unsold)).status, 200);
    const closed = await engine.completeAuction(ending, deps);
    assert.equal(closed.completed, true); assert.equal(closed.sold, 1);
    assert.equal((await db.collection("auctions").findOne({ _id: ending._id })).status, "completed");
    assert.equal((await db.collection("auctioncars").findOne({ _id: unsold._id })).status, "unsold");
    assert.deepEqual([(await wallet(two)).totalBidHeld, (await wallet(one)).totalBidHeld], [0, 0]);
    const escrow = await db.collection("escrows").findOne({ auctionCar: good._id });
    assert.deepEqual([escrow.status, escrow.amountDue, Boolean(escrow.paidAt)], ["in_escrow", 0, true]);
    await engine.completeAuction(ending, deps);
    assert.equal(await db.collection("escrows").countDocuments({ auctionCar: good._id }), 1, "A repeat creates nothing");
    const late = (extra) => insert("escrows", { auctionCar: good._id, buyer: one._id, seller: seller._id, amount: 900000, tokenDeduction: 100000, amountDue: 800000, paymentDeadline: at(-60), ...extra });
    const paid = await late({ status: "in_escrow", paidAt: new Date() }), covered = await late({ status: "pending", amountDue: 0 }), unpaid = await late({ status: "pending" });
    await db.collection("escrows").updateOne({ _id: escrow._id }, { $set: { paymentDeadline: at(-60) } });
    await engine.processExpiredEscrows(deps); await engine.processExpiredEscrows(deps);
    const statusOf = async (row) => (await db.collection("escrows").findOne({ _id: row._id })).status;
    assert.deepEqual([await statusOf(escrow), await statusOf(paid), await statusOf(covered), await statusOf(unpaid)], ["in_escrow", "in_escrow", "pending", "expired"]);
    assert.equal(await db.collection("wallettransactions").countDocuments({ user: one._id, type: "penalty" }), 0, "No penalty without CEO approval");

    // Escrow refund reaches the wallet once.
    const before = (await wallet(one)).balance, refund = () => call(`/auctions/admin/escrow/${escrow._id}`, admin, "PUT", { status: "refunded" });
    const refunds = await Promise.all([refund(), refund()]);
    assert.equal(refunds.filter((r) => r.status === 200).length, 1, JSON.stringify(refunds)); assert.equal((await wallet(one)).balance, before + 2500000);

    // Issue 20: five approvals at once credit once. Issue 24: a used transaction ID is refused.
    const deposit = await insert("deposits", { user: two._id, amount: 70000, method: "cash_office", transactionId: `D${prefix}`, status: "pending" }), start = (await wallet(two)).balance;
    const approvals = await Promise.all(Array.from({ length: 5 }, () => call(`/payments/admin/deposit/${deposit.id}`, admin, "PUT", { action: "approve" })));
    assert.equal(approvals.filter((r) => r.status === 200).length, 1, JSON.stringify(approvals.map((r) => [r.status, r.body.message])));
    assert.equal((await wallet(two)).balance, start + 70000);
    assert.equal((await call("/payments/deposit", one, "POST", { amount: 1000, method: "cash_office", transactionId: `D${prefix}` })).status, 400);

    // Issue 21: a floor bid, a rejected lot and a cancelled auction all return held money.
    const three = await bidder("bid-three", 5000000), four = await bidder("bid-four", 5000000);
    const money = async (row) => { const { balance, totalBidHeld } = await wallet(row); return [balance, totalBidHeld]; }, clean = await money(four);
    const open = await auction(), floor = await lotIn(open), rejected = await lotIn(open), cancelled = await lotIn(open);
    assert.equal((await bid(four, 2000000, floor)).status, 200);
    assert.equal((await call("/auctions/admin/offline-bid", admin, "POST", { auctionCarId: floor.id, amount: 2100000 })).status, 200);
    assert.deepEqual(await money(four), clean, "Floor bid");
    assert.equal((await bid(four, 2000000, rejected)).status, 200);
    assert.equal((await call(`/auctions/admin/car/${rejected.id}/reject`, admin, "PUT", { reason: "QA" })).status, 200);
    assert.deepEqual(await money(four), clean, "Rejected lot");
    assert.equal((await bid(four, 2000000, cancelled)).status, 200);
    assert.equal((await call(`/auctions/admin/${open.id}/cancel`, admin, "PUT", {})).status, 200);
    assert.deepEqual(await money(four), clean, "Cancelled auction");

    // Issue 15: one failing lot changes nothing for itself, the others are settled, and a retry finishes the auction.
    const shaky = await auction(), ok = await lotIn(shaky), broken = await lotIn(shaky);
    assert.equal((await bid(three, 2000000, ok)).status, 200); assert.equal((await bid(four, 2000000, broken)).status, 200);
    const held = await money(four), brokenBid = await db.collection("bids").findOne({ auctionCar: broken._id });
    const failing = { logWalletTxn: async (entry) => { if (String(entry.user) === String(four._id)) throw new Error("QA failure"); return logWalletTxn(entry); } };
    assert.equal((await engine.completeAuction(shaky, failing)).completed, false);
    assert.equal((await db.collection("auctions").findOne({ _id: shaky._id })).status, "live");
    assert.deepEqual([(await db.collection("auctioncars").findOne({ _id: ok._id })).status, (await db.collection("auctioncars").findOne({ _id: broken._id })).status], ["sold", "live"]);
    assert.deepEqual(await money(four), held, "Nothing half done"); assert.equal(await db.collection("escrows").countDocuments({ auctionCar: broken._id }), 0);
    assert.equal((await engine.completeAuction(shaky, deps)).completed, true);
    assert.equal((await db.collection("auctioncars").findOne({ _id: broken._id })).winner.toString(), String(brokenBid.bidder));
    assert.equal(await db.collection("escrows").countDocuments({ auctionCar: ok._id }), 1);

    // An auction ended by an Admin gives the winner 48 hours, whatever the saved setting for automatic closing is.
    const five = await bidder("bid-five", 10000), manual = await auction(), unfunded = await lotIn(manual);
    assert.equal((await bid(five, 2000000, unfunded)).status, 200);
    assert.equal((await call(`/auctions/admin/${manual.id}/end`, admin, "PUT", {})).status, 200);
    const owed = await db.collection("escrows").findOne({ auctionCar: unfunded._id });
    assert.equal(Math.round((owed.paymentDeadline - Date.now()) / 3600000), 48); assert.equal(owed.amountDue, 2000000);
    // No path uses 72 hours: a saved 72 is read as 48, and a higher value is refused.
    const { AuctionSettings } = await import("../models/auctionModel.js"), saved72 = await insert("auctionsettings", { paymentWindowHours: 72, updatedAt: new Date(Date.now() + 1000) });
    engine.invalidateAuctionSettingsCache(); assert.equal((await engine.getAuctionSettings()).paymentWindowHours, 48);
    await db.collection("auctionsettings").deleteOne({ _id: saved72._id }); engine.invalidateAuctionSettingsCache();
    assert.equal(new AuctionSettings().paymentWindowHours, 48);
    assert.equal((await call("/auctions/admin/auction-settings", admin, "PUT", { paymentWindowHours: 72 })).status, 400);

    // Issue 22: a refund takes the requested amount once, with the fee inside it.
    const base = (await wallet(four)).balance, asked = await call("/payments/refund-request", four, "POST", { amount: 100000, reason: "QA", type: "declined_car" });
    assert.equal(asked.status, 201, JSON.stringify(asked.body)); const refundId = asked.body.data._id;
    const processed = await Promise.all([1, 2, 3].map(() => call(`/payments/admin/refund/${refundId}`, admin, "PUT", { action: "process", paymentReference: "QA-1" })));
    assert.equal(processed.filter((r) => r.status === 200).length, 1); assert.equal((await wallet(four)).balance, base - 100000);
    const entries = await db.collection("wallettransactions").find({ user: four._id, reference: new mongoose.Types.ObjectId(refundId) }).toArray();
    assert.deepEqual(entries.map((entry) => [entry.amount, entry.balance]), [[-100000, base - 100000]]);

    // Issue 25: the auction edit cannot complete or restart an auction.
    const plain = await auction("scheduled");
    await call(`/auctions/admin/${plain.id}`, admin, "PUT", { status: "completed", totalSold: 99, title: "Renamed" });
    const edited = await db.collection("auctions").findOne({ _id: plain._id }); assert.equal(edited.status, "scheduled"); assert.notEqual(edited.totalSold, 99);

    // Issue 4: no account is offered until an Admin enters one. Issue 45: live bids carry no name.
    const settings = await db.collection("auctionsettings").findOne({});
    if (!settings?.paymentAccounts?.some((row) => row.enabled)) assert.deepEqual((await call("/auctions/token-payment/meta", one)).body.data.methods, []);
    assert.equal(JSON.stringify(engine.publicLiveBid({ _id: "x", amount: 1, bidder: one._id, bidderName: "Real Name" })).includes("Real Name"), false);
  });

  await t.test("auction duration, continuous bidding, results, deadlines, yard winners, notices, inspection reports and seller fees", async () => {
    const { default: User } = await import("../models/userModel.js"), engine = await import("../services/auctionEngine.js");
    const { runAuctionLifecycle } = await import("../controllers/auctionController.js"), { AuctionSettings } = await import("../models/auctionModel.js");
    const { SaleFeeSetting } = await import("../models/saleFeeModel.js");
    const { EMAIL_CONFIG } = await import("../config/index.js"), { sendInspectionEmails } = await import("../services/inspectionNotifications.js");
    const { createServer } = await import("node:net");
    const HOUR = 3600000, DAY = 24 * HOUR, at = (ms) => new Date(Date.now() + ms);
    const call = async (path, account, method = "GET", body) => { const r = await request(path, account, method, body), text = await r.text(); return { status: r.status, text, body: JSON.parse(text) }; };
    const ok = async (...args) => { const answer = await call(...args); assert.ok(answer.status < 300, `${args[0]}: ${answer.status} ${answer.text.slice(0, 300)}`); return answer.body.data; };
    const refused = async (status, pattern, ...args) => { const answer = await call(...args); assert.equal(answer.status, status, `${args[0]}: ${answer.text.slice(0, 300)}`); assert.match(answer.text, pattern); return answer; };
    const get = (name, _id) => db.collection(name).findOne({ _id: new mongoose.Types.ObjectId(String(_id)) });
    const person = async (key, role, extra = {}) => { const row = await user(key, role); await db.collection("users").updateOne({ _id: row._id }, { $set: extra }); return row; };
    const owner = await person("boss", "admin", { adminRole: "Owner" }), writer = await person("writer", "admin", { adminRole: "Content Writer", permissions: { viewBlogs: true } });
    const finance = await person("finance", "admin", { adminRole: "Finance Manager", permissions: { viewFinancialReports: true, managePayments: true, manageCommission: true } });
    const seller = await person("yard-dealer", "dealer", { dealerInfo: { verified: true, businessName: "QA Motors" }, "auctionCapabilities": { auctionDealer: { status: "approved" } } });
    await currentMember(seller);
    const bidder = async (key, balance = 10000000) => {
      const row = await person(key, "individual", { auctionCapabilities: { auctionBidder: { status: "approved" } } });
      await insert("tokenpayments", { user: row._id, amount: 10000, paymentMethod: "jazzcash", transactionId: `${prefix}${key}`, status: "verified", walletCreditedAt: new Date() });
      await insert("wallets", { user: row._id, balance, totalBidHeld: 0, totalDeposited: balance, isActive: true });
      return row;
    };
    const wallet = async (row) => { const w = await db.collection("wallets").findOne({ user: row._id }); return [w.balance, w.totalBidHeld]; };
    const car = (extra = {}) => insert("cars", { postedBy: seller._id, title: "Civic", make: "Honda", model: "Civic", year: 2021, price: 2000000, city: "Okara", vehicleType: "Car", contactNumber: "+923001112233", status: "active", isApproved: true, ...extra }, true);
    const lotIn = async (auction, extra = {}) => insert("auctioncars", { auction: new mongoose.Types.ObjectId(String(auction._id)), car: (await car())._id, startingBid: 2000000, currentBid: 0, bidIncrement: 10000, bidCount: 0, status: "live", submittedBy: seller._id, reservePrice: 2050000, ...extra }, true);
    const live = (ends = DAY, starts = -HOUR) => insert("auctions", { title: `Live ${prefix}`, status: "live", startTime: at(starts), endTime: at(ends), createdBy: owner._id, totalBids: 0, isActive: true }, true);
    const bid = (account, lot, amount) => call("/auctions/bid", account, "POST", { auctionCarId: String(lot._id), amount });
    const yard = (lot, amount, extra = {}) => call("/auctions/admin/offline-bid", owner, "POST", { auctionCarId: String(lot._id), amount, bidderName: "Yard Buyer", bidderPhone: "+92 300 1112299", ...extra });
    const pushed = [], io = { to: (room) => ({ emit: (name, body) => pushed.push([room, name, body]) }), emit: (name, body) => pushed.push(["all", name, body]) };
    const cycle = () => runAuctionLifecycle({ io });
    const notices = (lot) => db.collection("notifications").find({ "metadata.auctionCar": String(lot._id) }).toArray();
    const titles = async (lot, who) => (await notices(lot)).filter((n) => who ? String(n.recipient) === String(who._id) : n.targetRole === "admin").map((n) => n.title);
    const savedSettings = await db.collection("auctionsettings").findOne({}), savedFees = await db.collection("salefeesettings").find().toArray();
    const mails = [], smtp = createServer((socket) => {
      let data = false, text = ""; socket.write("220 local\r\n");
      socket.on("data", (chunk) => { for (const line of chunk.toString().split("\r\n")) {
        if (data) { if (line === ".") { data = false; mails.push(text); text = ""; socket.write("250 stored\r\n"); } else text += `${line}\n`; continue; }
        const word = line.slice(0, 4).toUpperCase();
        if (word === "EHLO") socket.write("250-local\r\n250 AUTH PLAIN\r\n"); else if (word === "AUTH") socket.write("235 ok\r\n");
        else if (word === "DATA") { data = true; socket.write("354 go\r\n"); } else if (word === "QUIT") socket.end("221 bye\r\n"); else if (word) { if (word === "RCPT") text += `${line}\n`; socket.write("250 ok\r\n"); }
      } }); socket.on("error", () => {});
    });
    smtp.listen(0, "127.0.0.1"); await once(smtp, "listening");
    const savedMail = { ...EMAIL_CONFIG };
    try {
      // Part 1: the Admin sets the days. The clock starts when the auction goes live, on the server.
      for (const days of [0, 1.5, 91, "x"]) await refused(400, /whole number of days/, "/auctions/admin/auction-settings", owner, "PUT", { auctionDurationDays: days });
      assert.equal((await call("/auctions/admin/auction-settings", seller, "PUT", { auctionDurationDays: 3 })).status, 403);
      for (const days of [1, 2, 8, 10, 7]) assert.equal((await ok("/auctions/admin/auction-settings", owner, "PUT", { auctionDurationDays: days })).auctionDurationDays, days);
      const planned = await ok("/auctions/admin/create", owner, "POST", { title: `Seven ${prefix}`, startTime: at(5 * DAY) });
      assert.equal(new Date(planned.endTime) - new Date(planned.startTime), 7 * DAY); assert.equal(planned.durationDays, 7);
      const short = await ok("/auctions/admin/create", owner, "POST", { title: `Two ${prefix}`, startTime: at(DAY), durationDays: 2 });
      await ok("/auctions/admin/auction-settings", owner, "PUT", { auctionDurationDays: 10 });
      assert.equal((await get("auctions", planned._id)).durationDays, 7, "A later setting never changes an existing auction");
      const waiting = await lotIn(short, { status: "approved" });
      const opened = await Promise.all([1, 2].map(() => call(`/auctions/admin/${short._id}/go-live`, owner, "PUT")));
      assert.equal(opened.filter((r) => r.status === 200).length, 1, "Only one request opens an auction");
      const running = await get("auctions", short._id);
      assert.equal(running.endTime - running.startTime, 2 * DAY); assert.ok(Math.abs(running.startTime - Date.now()) < 60000);
      assert.equal((await get("auctioncars", waiting._id)).status, "live");
      await refused(400, /only before/, `/auctions/admin/${short._id}`, owner, "PUT", { durationDays: 9 });
      await db.collection("auctions").updateOne({ _id: new mongoose.Types.ObjectId(planned._id) }, { $set: { status: "scheduled", startTime: at(-1000) } });
      await cycle(); const auto = await get("auctions", planned._id);
      assert.equal(auto.status, "live"); assert.ok(Math.abs(auto.endTime - at(7 * DAY)) < 60000, "The full seven days start at activation");
      await refused(400, /how many days|end time/, "/auctions/admin/create", owner, "POST", { title: "Bad", startTime: at(DAY), endTime: at(HOUR) });

      // Parts 1 and 3: one reminder at 48 hours and one at 24 hours, to the dealer and to Admin.
      const long = await live(47 * HOUR, -5 * DAY), reminded = await lotIn(long);
      await cycle(); await cycle();
      assert.deepEqual([await titles(reminded, seller), await titles(reminded)], [["Auction ends in less than 48 hours"], ["Auction ends in less than 48 hours"]]);
      await db.collection("auctions").updateOne({ _id: long._id }, { $set: { endTime: at(23 * HOUR) } });
      await Promise.all([cycle(), cycle()]);
      assert.equal((await titles(reminded, seller)).length, 2); assert.equal((await titles(reminded)).length, 2);
      const day = await live(20 * HOUR, -2 * HOUR), oneDay = await lotIn(day); await cycle();
      assert.deepEqual(await titles(oneDay, seller), [], "An auction shorter than a day has no 24 hour reminder");
      await db.collection("auctions").updateMany({ _id: { $in: [long._id, day._id] } }, { $set: { status: "cancelled" } });

      // Part 2: reaching the reserve never ends the auction, and the end never moves.
      const [a, b, c] = [await bidder("fast"), await bidder("slow"), await bidder("third")];
      const sale = await live(90000), lot = await lotIn(sale), end = (await get("auctions", sale._id)).endTime;
      assert.equal((await bid(a, lot, 2050000)).status, 200);
      assert.deepEqual([(await get("auctioncars", lot._id)).status, (await titles(lot, seller))], ["live", ["Reserve price reached"]]);
      await refused(400, /Minimum bid is PKR 2,060,000/, "/auctions/bid", b, "POST", { auctionCarId: lot.id, amount: 2055000 });
      assert.equal((await bid(b, lot, 2060000)).status, 200); assert.equal((await titles(lot, seller)).length, 1, "The reserve notice is sent once");
      const race = await Promise.all([a, b, c].map((who, i) => bid(who, lot, 2200000 + i)));
      const highest = await db.collection("bids").find({ auctionCar: lot._id }).sort({ amount: -1 }).toArray();
      assert.ok(race.some((r) => r.status === 200)); assert.equal(await db.collection("bids").countDocuments({ auctionCar: lot._id, isWinning: true }), 1);
      assert.equal(highest[0].isWinning, true); assert.equal((await get("auctioncars", lot._id)).currentBid, highest[0].amount);
      assert.equal(+(await get("auctions", sale._id)).endTime, +end, "A late bid does not extend the auction");
      assert.equal((await yard(lot, 2205000)).status, 400, "A yard bid follows the same increment");
      assert.equal((await yard(lot, 2300000)).status, 200);
      const publicLot = await call(`/auctions/car/${lot.id}`, null); assert.equal(publicLot.status, 200); assert.doesNotMatch(publicLot.text, /Yard Buyer|1112299/);
      assert.equal((await bid(c, lot, 2310000)).status, 200);

      // Automatic bids: the highest maximum leads for one increment more than the next one.
      await ok("/auctions/proxy-bid", a, "POST", { auctionCarId: lot.id, maxAmount: 2500000 });
      let now = await get("auctioncars", lot._id); assert.deepEqual([now.currentBid, String(now.currentBidder)], [2320000, a.id]);
      await ok("/auctions/proxy-bid", b, "POST", { auctionCarId: lot.id, maxAmount: 3000000 });
      now = await get("auctioncars", lot._id); assert.deepEqual([now.currentBid, String(now.currentBidder)], [2510000, b.id]);
      assert.deepEqual([await wallet(a), await wallet(b), await wallet(c)], [[10000000, 0], [7490000, 2510000], [10000000, 0]]);

      // The end: late bids are refused by the server clock, the highest bid wins, and a repeat changes nothing.
      await db.collection("auctions").updateOne({ _id: sale._id }, { $set: { endTime: at(-1000) } });
      await refused(400, /ended/, "/auctions/bid", c, "POST", { auctionCarId: lot.id, amount: 9000000, now: at(-DAY) });
      assert.equal((await yard(lot, 9000000)).status, 400);
      await Promise.all([cycle(), cycle()]); await cycle();
      const sold = await get("auctioncars", lot._id); assert.deepEqual([sold.status, String(sold.winner), sold.finalPrice], ["sold", b.id, 2510000]);
      assert.equal(await db.collection("escrows").countDocuments({ auctionCar: lot._id }), 1);
      assert.equal((await titles(lot, seller)).filter((title) => title === "Auction ended: winner selected").length, 1);
      assert.equal((await titles(lot)).filter((title) => title === "Auction ended: winner selected").length, 1);
      assert.equal(await db.collection("notifications").countDocuments({ recipient: b._id, title: "Auction Won!" }), 1);
      assert.ok(pushed.some(([room, name]) => room === `user:${seller.id}` && name === "new-notification") && pushed.some(([room]) => room === "admin:room"));

      // An early high bid still wins; below the reserve there is no winner and the money returns.
      const early = await live(HOUR), first = await lotIn(early), low = await lotIn(early, { reservePrice: 5000000 }), none = await lotIn(early);
      assert.equal((await bid(a, first, 2600000)).status, 200); assert.equal((await bid(c, low, 2000000)).status, 200);
      await db.collection("bids").updateOne({ auctionCar: first._id }, { $set: { createdAt: at(-9 * DAY) } });
      await db.collection("auctions").updateOne({ _id: early._id }, { $set: { endTime: at(-1) } }); await cycle();
      assert.equal(String((await get("auctioncars", first._id)).winner), a.id);
      assert.deepEqual([(await get("auctioncars", low._id)).status, await wallet(c)], ["unsold", [10000000, 0]], "All held money returns and nothing is deducted");
      assert.deepEqual([await titles(low, seller), await titles(none, seller)], [["Auction ended: reserve price not reached"], ["Auction ended without bids"]]);

      // The yard bidder wins without an account. SELLO records who it is, for Admin only.
      const floorSale = await live(HOUR), floor = await lotIn(floorSale), poor = await bidder("poor", 100), unpaidLot = await lotIn(floorSale);
      assert.equal((await yard(floor, 2100000)).status, 200); assert.equal((await bid(poor, unpaidLot, 2100000)).status, 200);
      await db.collection("auctions").updateOne({ _id: floorSale._id }, { $set: { endTime: at(-1) } }); await cycle();
      const floorLot = await get("auctioncars", floor._id), floorEscrow = await db.collection("escrows").findOne({ auctionCar: floor._id });
      assert.deepEqual([floorLot.status, floorLot.winner ?? null, floorLot.floorWinner.name, floorLot.floorWinner.phone], ["sold", null, "Yard Buyer", "+923001112299"]);
      assert.deepEqual([floorEscrow.status, floorEscrow.amountDue, Math.round((floorEscrow.paymentDeadline - Date.now()) / HOUR)], ["pending", 2100000, 48]);
      const mine = await ok("/auctions/my/submissions", seller), shownFloor = mine.find((row) => row._id === floor.id);
      assert.deepEqual([shownFloor.winner, shownFloor.reserveMet, shownFloor.payment.state, shownFloor.bidders], [{ name: "Yard Buyer", yard: true }, true, "pending", 1]);
      assert.doesNotMatch(JSON.stringify(mine), /1112299|@example\.test/);
      const results = await ok("/auctions/admin/results?limit=100", owner), result = results.find((row) => row._id === floor.id);
      assert.deepEqual([result.winner.phone, result.reservePrice, result.currentBid, result.bidCount, result.payment.amountDue, Boolean(result.auction.startTime && result.auction.endTime && result.payment.deadline)], ["+923001112299", 2050000, 2100000, 1, 2100000, true]);
      assert.equal((await call("/auctions/admin/results", writer)).status, 403);
      assert.equal((await ok(`/auctions/admin/car/${floor.id}/bids`, owner))[0].bidderPhone, "+923001112299");

      // Part 4: 48 hours, failed and expired payments, and no penalty.
      const debt = await db.collection("escrows").findOne({ auctionCar: unpaidLot._id });
      assert.equal(Math.round((debt.paymentDeadline - Date.now()) / HOUR), 48);
      const pay = () => call("/auctions/escrow/pay", poor, "POST", { escrowId: String(debt._id) }), path = (await pay()).status === 404 ? "/escrow/pay" : "/auctions/escrow/pay";
      await refused(400, /Insufficient/, path, poor, "POST", { escrowId: String(debt._id) });
      const stateOf = async (row) => (await ok("/auctions/my/submissions", seller)).find((item) => item._id === row.id).payment.state;
      assert.equal(await stateOf(unpaidLot), "failed");
      await db.collection("escrows").updateOne({ _id: debt._id }, { $set: { paymentDeadline: at(20 * HOUR) } }); await cycle(); await cycle();
      assert.equal(await db.collection("notifications").countDocuments({ recipient: poor._id, title: "Auction payment due soon" }), 1);
      await db.collection("escrows").updateOne({ _id: debt._id }, { $set: { paymentDeadline: at(-1) } });
      await refused(400, /time for this purchase has ended/, path, poor, "POST", { escrowId: String(debt._id) });
      const beforeExpiry = await wallet(poor); await Promise.all([cycle(), cycle()]);
      assert.equal(await stateOf(unpaidLot), "expired"); assert.deepEqual(await wallet(poor), beforeExpiry);
      assert.equal(await db.collection("wallettransactions").countDocuments({ user: poor._id, type: { $in: ["penalty", "platform_fee"] } }), 0);
      assert.equal(await db.collection("notifications").countDocuments({ recipient: poor._id, title: "Auction payment time ended" }), 1);
      assert.equal((await titles(unpaidLot)).filter((title) => title === "Winner did not pay in time").length, 1);

      // Part 5: the 48-hour refund target, a failed try, a retry and one single payment.
      const asked = await ok("/payments/refund-request", a, "POST", { amount: 7000000, reason: "QA", type: "withdrawal" });
      assert.equal(new Date(asked.dueAt) - new Date(asked.createdAt), 48 * HOUR); assert.equal(asked.overdue, false);
      await db.collection("refundrequests").updateOne({ _id: new mongoose.Types.ObjectId(asked._id) }, { $set: { createdAt: at(-49 * HOUR) } });
      await db.collection("wallets").updateOne({ user: a._id }, { $set: { balance: 5 } });
      await refused(400, /insufficient/i, `/payments/admin/refund/${asked._id}`, finance, "PUT", { action: "process", paymentReference: "REF-1" });
      const late = (await call("/payments/admin/refunds?status=overdue", finance)).body, failedRow = late.data.find((row) => row._id === asked._id);
      assert.deepEqual([failedRow.status, failedRow.overdue, failedRow.failedAttempts, failedRow.history.map((step) => step.status)], ["pending", true, 1, ["pending", "failed"]]); assert.ok(late.summary.overdue >= 1);
      await db.collection("wallets").updateOne({ user: a._id }, { $set: { balance: 7000000 } });
      const tries = await Promise.all([1, 2, 3].map(() => call(`/payments/admin/refund/${asked._id}`, finance, "PUT", { action: "process", paymentReference: "REF-2" })));
      assert.equal(tries.filter((r) => r.status === 200).length, 1); assert.equal((await wallet(a))[0], 0);
      assert.equal(await db.collection("wallettransactions").countDocuments({ user: a._id, type: "refund" }), 1);
      const shownRefund = (await ok("/payments/refund-requests", a))[0]; assert.equal(shownRefund.withinTarget, false); assert.equal("lastFailure" in shownRefund, false);

      // Parts 8 and 9: a report from the account, only the owner's and only for the same vehicle.
      const report = { completedAt: at(-DAY), inspector: "Inspector", providerName: "QA Garage", mechanical: "Fine. Call yard-dealer owner 0300 9998887", body: "ok", tyres: "ok", electrical: "ok", interior: "ok", remarks: "ok", overall: "Good",
        documentation: { biometricVerification: true, smartCardAvailable: false, tokenTaxPaid: true }, photos: [] };
      const booking = (customer, vehicle, extra = {}) => insert("marketplaceinspectionbookings", { customer: customer._id, provider: id(), service: id(), status: "completed", vehicle: { registration: "LEA-1234", vin: "VIN123456", ...vehicle }, report, idempotencyKey: String(seq), ...extra });
      const civic = { make: "honda", model: "Civic ", year: 2021 }, mineReport = await booking(seller, civic), foreign = await booking(a, civic), other = await booking(seller, { make: "Kia", model: "Rio", year: 2020 }), unfinished = await booking(seller, civic, { status: "confirmed" });
      const openSale = await live(DAY), listing = await car(), submit = (extra) => call("/auctions/submit-car", seller, "POST", { auctionId: openSale.id, carId: listing.id, startingBid: 2000000, reservePrice: 2100000, ...extra });
      assert.equal((await submit({})).status, 400); assert.equal((await submit({ inspectionBookingId: foreign.id })).status, 400); assert.equal((await submit({ inspectionBookingId: unfinished.id })).status, 400);
      assert.match((await submit({ inspectionBookingId: other.id })).text, /different vehicle/); assert.match((await submit({ inspectionBookingId: mineReport.id, reservePrice: "" })).text, /minimum \(reserve\) price/);
      assert.match((await submit({ inspectionBookingId: mineReport.id, reservePrice: 1000000 })).text, /cannot be lower/);
      const sent = await submit({ inspectionBookingId: mineReport.id }); assert.equal(sent.status, 201, sent.text);
      const entered = sent.body.data; assert.equal(entered.inspectionBooking, mineReport.id); assert.equal(await db.collection("cars").countDocuments({ postedBy: seller._id, _id: listing._id }), 1);
      const page = await call(`/auctions/car/${entered._id}`, null); assert.equal(page.body.data.inspectionReportType, "sello"); assert.doesNotMatch(page.text, new RegExp(`${mineReport.id}|inspectionReportPdfUrl`));
      assert.equal((await call(`/auctions/car/${entered._id}/inspection-report`, null)).status, 401);
      const viewed = await call(`/auctions/car/${entered._id}/inspection-report`, c); assert.equal(viewed.status, 200);
      assert.deepEqual([viewed.body.data.kind, viewed.body.data.report.id, viewed.body.data.report.documentation], ["sello", mineReport.id, report.documentation]); assert.doesNotMatch(viewed.text, /LEA-1234|VIN123456|9998887/);
      const history = await ok("/inspection-marketplace/my-reports", seller); assert.deepEqual(history.find((row) => row.id === mineReport.id).auctions.map((row) => row.id), [entered._id]); assert.equal(history.some((row) => row.id === foreign.id), false);
      const share = await ok(`/inspection-marketplace/bookings/${mineReport.id}/share`, seller, "POST", {}); const token = share.token;
      const link = await call(`/inspection-marketplace/inspection-share/${token}`, null); assert.equal(link.status, 200); assert.doesNotMatch(link.text, /LEA-1234|9998887/);
      assert.equal((await call(`/inspection-marketplace/bookings/${mineReport.id}/share`, a, "POST", {})).status, 404);
      await ok(`/inspection-marketplace/bookings/${mineReport.id}/share`, seller, "DELETE"); assert.equal((await call(`/inspection-marketplace/inspection-share/${token}`, null)).status, 404);

      // Part 6: nothing is charged at the start. The two account types are separate.
      const settings = await ok("/payments/admin/auction-finance", owner).then((data) => data.sellerFees);
      if (!savedFees.length) for (const type of ["normal_user", "dealer"]) assert.ok(settings[type].rules.every((rule) => !rule.enabled && !rule.model && !rule.percent && !rule.fixedPkr));
      const rule = (type, channel, body, who = owner) => call(`/payments/admin/auction-finance/seller-fees/${type}/${channel}`, who, "PUT", { reason: "QA check", ...body }), approval = { approvalReference: "QA approval 26 Dec" };
      for (const type of ["normal_user", "dealer"]) for (const channel of ["marketplace", "auction"]) assert.equal((await rule(type, channel, { enabled: false })).status, 200);
      const fees = (row) => db.collection("salefees").find({ account: row._id }).sort({ createdAt: 1 }).toArray(), sell = (row, item, extra = {}) => call(`/cars/${item.id}/sold`, row, "PUT", { isSold: true, actualSalePrice: 1999999, ...extra });
      const free = await car(); assert.equal((await sell(seller, free)).status, 200); assert.equal((await fees(seller)).length, 0, "No fee while it is off");
      assert.equal((await rule("dealer", "marketplace", { enabled: true, ...approval })).status, 400); assert.equal((await rule("dealer", "marketplace", { enabled: true, model: "percent", percent: 2 })).status, 400);
      for (const percent of [0, -1, 101, 1.234]) assert.equal((await rule("dealer", "marketplace", { enabled: true, model: "percent", percent, ...approval })).status, 400);
      assert.equal((await rule("dealer", "marketplace", { enabled: true, model: "percent", percent: 2 }, writer)).status, 403); assert.equal((await rule("dealer", "marketplace", { enabled: true, model: "percent", percent: 2, ...approval }, finance)).status, 403); assert.equal((await call("/payments/admin/auction-finance", seller)).status, 403);
      assert.equal((await rule("dealer", "marketplace", { enabled: true, model: "percent", percent: 1.5, ...approval })).status, 200);
      const private1 = await person("private-seller", "individual"), house = await car({ postedBy: private1._id }), shop = await car();
      assert.equal((await sell(private1, house)).status, 200); assert.equal((await fees(private1)).length, 0, "The dealer fee never reaches a Normal User");
      const prompt = await sell(seller, shop); assert.deepEqual([prompt.status, prompt.body.code, prompt.body.saleFee], [409, "SALE_FEE", "1.5% of the sale price"]); assert.equal((await get("cars", shop._id)).status, "active");
      const accepted = await Promise.all([1, 2].map(() => sell(seller, shop, { acceptSaleFee: "1.5% of the sale price" }))); assert.ok(accepted.some((r) => r.status === 200));
      let [charge, ...extra] = await fees(seller); assert.equal(extra.length, 0); assert.deepEqual([charge.accountType, charge.channel, charge.status, charge.amount, charge.saleAmount], ["dealer", "marketplace", "pending", 30000, 1999999]);
      const move = (fee, body, who = finance) => call(`/payments/admin/sale-fees/${fee._id}`, who, "PUT", body), walletRows = await db.collection("wallettransactions").countDocuments({ user: seller._id });
      assert.equal((await move(charge, { status: "paid", paymentReference: "X123" })).status, 400);
      assert.equal((await move(charge, { status: "payable", saleAmount: 2100000 })).body.data.amount, 31500);
      assert.equal((await move(charge, { status: "paid" })).status, 400);
      const paidTwice = await Promise.all([1, 2].map(() => move(charge, { status: "paid", paymentReference: "BANK-1" }))); assert.equal(paidTwice.filter((r) => r.status === 200).length, 1);
      assert.equal(await db.collection("wallettransactions").countDocuments({ user: seller._id }), walletRows, "The ledger never touches a wallet");

      // The Normal User fee has its own model. Putting the vehicle back on sale ends an unpaid charge.
      assert.equal((await rule("normal_user", "marketplace", { enabled: true, model: "fixed", fixedPkr: 750, ...approval })).status, 200);
      const flat = await car({ postedBy: private1._id }), feeText = (await sell(private1, flat)).body.saleFee; assert.match(feeText, /^PKR 750$/);
      assert.equal((await sell(private1, flat, { acceptSaleFee: feeText })).status, 200); assert.equal((await fees(private1))[0].amount, 750);
      assert.equal((await call(`/cars/${flat.id}/sold`, private1, "PUT", { isSold: false })).status, 200); assert.equal((await fees(private1))[0].status, "reversed");
      assert.equal((await sell(private1, flat, { acceptSaleFee: feeText })).status, 200); assert.deepEqual((await fees(private1)).map((row) => row.status), ["reversed", "pending"]);
      assert.equal((await rule("dealer", "marketplace", { enabled: false })).status, 200);
      const { sellerFees: after } = await ok("/payments/admin/auction-finance", owner); assert.deepEqual([after.normal_user.rules[0].enabled, after.normal_user.rules[0].fixedPkr, after.dealer.rules[0].enabled], [true, 750, false]);
      const own = await ok("/payments/my-fees", private1); assert.deepEqual([own.accountType, own.current, own.rows.length], ["normal_user", [{ channel: "marketplace", fee: "PKR 750" }], 2]); assert.doesNotMatch(JSON.stringify(own), /approval|QA approval/);
      assert.equal((await ok("/payments/my-fees", c)).rows.length, 0); assert.equal((await call("/payments/my-fees", null)).status, 401);
      const unapproved = await person("new-dealer", "dealer"); assert.equal((await ok("/payments/my-fees", unapproved)).accountType, "normal_user", "A dealer is a Dealer only after approval");

      // Auction sales use only the auction rule, once, and the older percentage is not taken as well.
      assert.equal((await rule("dealer", "auction", { enabled: true, model: "percent", percent: 2, ...approval })).status, 200);
      const second = await car(), body = { auctionId: openSale.id, carId: second.id, startingBid: 2000000, reservePrice: 2000000, inspectionBookingId: mineReport.id };
      assert.equal((await call("/auctions/submit-car", seller, "POST", body)).body.code, "SALE_FEE");
      const charged = (await call("/auctions/submit-car", seller, "POST", { ...body, acceptSaleFee: "2% of the sale price" })).body.data, rich = await bidder("rich");
      await db.collection("auctionsettings").updateOne({}, { $set: { sellerSuccessFeePercent: 5 } }); engine.invalidateAuctionSettingsCache();
      for (const target of [charged, entered]) assert.equal((await bid(rich, { _id: target._id }, 3000000)).status, 200);
      await db.collection("auctions").updateOne({ _id: openSale._id }, { $set: { endTime: at(-1) } }); await cycle();
      const release = async (target) => { const e = await db.collection("escrows").findOne({ auctionCar: new mongoose.Types.ObjectId(target._id) }); return Promise.all([1, 2].map(() => call(`/auctions/admin/escrow/${e._id}`, owner, "PUT", { status: "released" }))); };
      const paidOut = async () => (await db.collection("wallettransactions").find({ user: seller._id, type: "seller_payout" }).toArray()).map((row) => row.amount);
      assert.equal((await release(charged)).filter((r) => r.status === 200).length, 1); assert.deepEqual(await paidOut(), [3000000]);
      const auctionFee = (await fees(seller)).filter((row) => row.channel === "auction"); assert.deepEqual(auctionFee.map((row) => [row.amount, row.status, String(row.auctionCar)]), [[60000, "payable", charged._id]]);
      assert.equal((await release(entered)).filter((r) => r.status === 200).length, 1); assert.equal((await fees(seller)).filter((row) => row.channel === "auction").length, 1, "A seller who never saw the fee is not charged");
      assert.deepEqual(await paidOut(), [3000000, 3000000], "The old hidden percentage is never taken from a payout");
      assert.equal((await rule("dealer", "marketplace", { enabled: true, model: "fixed", fixedPkr: 999, ...approval })).status, 200);
      assert.equal((await sell(seller, second, { acceptSaleFee: "PKR 999" })).status, 200); assert.equal((await fees(seller)).filter((row) => String(row.car) === second.id).length, 1, "An auction sale is not charged again as a listing sale");
      const ledger = await ok("/payments/admin/sale-fees?accountType=dealer", finance); assert.ok(ledger.rows.every((row) => row.accountType === "dealer")); assert.ok(ledger.totals.payable.amount >= 60000);

      // Part 3: the saved notices really leave the server by email, once each, and only to the right staff.
      Object.assign(EMAIL_CONFIG, { HOST: "127.0.0.1", PORT: smtp.address().port, MAIL: "qa@example.test", PASSWORD: "qa" }); process.env.ENABLE_EMAIL_NOTIFICATIONS = "true";
      await db.collection("users").updateMany({ _id: { $in: [seller._id, owner._id, writer._id, b._id] } }, { $unset: { _qaRunPrefix: 1 } });
      await db.collection("notifications").updateMany({ "metadata.emailPending": true, "metadata.auctionCar": { $ne: lot.id }, recipient: { $ne: b._id } }, { $unset: { "metadata.emailPending": 1 } });
      await sendInspectionEmails(); await sendInspectionEmails();
      const got = (person, word) => mails.filter((mail) => mail.includes(`<${person.email}>`) && mail.replace(/=\n/g, "").includes(word)).length;
      assert.deepEqual([got(seller, "winner selected"), got(owner, "winner selected"), got(b, "Auction Won"), mails.some((mail) => mail.includes(writer.email))], [1, 1, 1, false], `${mails.length} emails`);
    } finally {
      process.env.ENABLE_EMAIL_NOTIFICATIONS = "false"; Object.assign(EMAIL_CONFIG, savedMail); smtp.close();
      await db.collection("auctionsettings").deleteMany(savedSettings ? { _id: { $ne: savedSettings._id } } : {});
      if (savedSettings) await db.collection("auctionsettings").replaceOne({ _id: savedSettings._id }, savedSettings, { upsert: true });
      await db.collection("salefeesettings").deleteMany({}); if (savedFees.length) await db.collection("salefeesettings").insertMany(savedFees);
      engine.invalidateAuctionSettingsCache();
    }
  });

  await t.test("Auction Financial Settings: Super Admin only, locked terms, deposits, penalties, buyer fee, blocks and refund deductions", async () => {
    const engine = await import("../services/auctionEngine.js"), { runAuctionLifecycle } = await import("../controllers/auctionController.js"), { default: AccountUser } = await import("../models/userModel.js");
    const HOUR = 3600000, at = (ms) => new Date(Date.now() + ms), base = "/payments/admin/auction-finance", reason = "QA test, approved by nobody";
    const call = async (path, account, method = "GET", body) => { const r = await request(path, account, method, body), text = await r.text(); return { status: r.status, text, body: JSON.parse(text) }; };
    const ok = async (...args) => { const answer = await call(...args); assert.ok(answer.status < 300, `${args[0]}: ${answer.status} ${answer.text.slice(0, 300)}`); return answer.body.data; };
    const refused = async (status, pattern, ...args) => { const answer = await call(...args); assert.equal(answer.status, status, `${args[0]}: ${answer.text.slice(0, 300)}`); assert.match(answer.text, pattern); return answer.body; };
    const all = (name, query) => db.collection(name).find(query).toArray();
    const person = async (key, role, extra = {}) => { const row = await user(key, role); await db.collection("users").updateOne({ _id: row._id }, { $set: extra }); return row; };
    const owner = await person("ceo", "admin", { adminRole: "Super Admin" });
    const staff = await Promise.all([["Admin Manager", { manageAuctions: true, viewAuctions: true }], ["Finance Manager", { managePayments: true, manageCommission: true, managePlatformSettings: true, viewFinancialReports: true }], ["Content Writer", { viewBlogs: true }]]
      .map(([adminRole, permissions], index) => person(`staff${index}`, "admin", { adminRole, permissions })));
    const [manager, finance, writer] = staff, seller = await person("money-dealer", "dealer");
    const bidder = async (key, balance = 10000000) => { const row = await person(key, "individual", { auctionCapabilities: { auctionBidder: { status: "approved" } } }); await insert("wallets", { user: row._id, balance, totalBidHeld: 0, totalDeposited: balance, isActive: true }); return row; };
    const wallet = async (row) => { const w = await db.collection("wallets").findOne({ user: row._id }); return [w.balance, w.totalBidHeld || 0, w.totalDepositHeld || 0]; };
    const saved = Object.fromEntries(await Promise.all(["auctionfinancesettings", "auctionsettings", "platformsettings", "salefeesettings"].map(async (name) => [name, await all(name, {})])));
    await db.collection("auctionfinancesettings").deleteMany({});
    const io = { to: () => ({ emit() {} }), emit() {} }, cycle = () => runAuctionLifecycle({ io });
    const save = (section, body, who = owner) => call(`${base}/${section}`, who, "PUT", { reason, ...body });
    const set = async (section, body) => { const answer = await save(section, body); assert.equal(answer.status, 200, answer.text.slice(0, 300)); return answer.body.data; };
    const open = async (lots, type = "Car") => {
      const auction = await insert("auctions", { title: `Money ${prefix}`, status: "scheduled", startTime: at(-1000), endTime: at(24 * HOUR), durationDays: 1, createdBy: owner._id, totalBids: 0, isActive: true }, true), rows = [];
      for (const extra of lots) rows.push(await insert("auctioncars", { auction: auction._id, car: (await insert("cars", { postedBy: seller._id, title: "Truck", make: "Hino", model: "300", year: 2020, price: 2000000, city: "Okara", vehicleType: type, status: "active", isApproved: true }, true))._id,
        startingBid: 1000000, currentBid: 0, bidIncrement: 10000, bidCount: 0, status: "approved", submittedBy: seller._id, ...extra }, true));
      await ok(`/auctions/admin/${auction.id}/go-live`, owner, "PUT"); return [auction, ...rows];
    };
    const bid = (who, lot, amount, acceptTerms) => call("/auctions/bid", who, "POST", { auctionCarId: lot.id, amount, acceptTerms });
    const agree = async (who, lot, amount) => { const asked = await bid(who, lot, amount); assert.deepEqual([asked.status, asked.body.code], [409, "AUCTION_TERMS"], asked.text); return bid(who, lot, amount, asked.body.terms.key); };
    const finish = async (auction) => { await db.collection("auctions").updateOne({ _id: auction._id }, { $set: { endTime: at(-1) } }); await cycle(); };
    const escrowOf = (lot) => db.collection("escrows").findOne({ auctionCar: lot._id });
    const expire = async (lot) => { await db.collection("escrows").updateOne({ auctionCar: lot._id }, { $set: { paymentDeadline: at(-1) } }); await Promise.all([cycle(), cycle(), cycle()]); await cycle(); };
    const ledger = async (row, type) => (await all("wallettransactions", { user: row._id, type })).map((entry) => entry.amount);
    try {
      // Only the Super Admin: page data, every section, seller fees, preview and penalty decisions. An old Admin without a role does not count.
      const sections = { deposit: { enabled: false }, penalty: { enabled: false }, buyerFee: { enabled: false }, deductions: { losingBidderEnabled: false, refundEnabled: false, declinedEnabled: false }, extension: { enabled: false }, wallet: { tokenDeposit: 10000, minDeposit: 1000, maxDeposit: 10000000, isWalletSystemEnabled: true }, paymentAccounts: { accounts: [] }, "seller-fees/dealer/auction": { enabled: false } };
      for (const who of [admin, manager, finance, writer, seller, ordinary, null]) {
        const status = who ? 403 : 401; assert.equal((await call(base, who)).status, status);
        for (const [section, body] of Object.entries(sections)) assert.equal((await save(section, body, who)).status, status, `${section} ${who?.email}`);
        assert.equal((await call(`${base}/preview`, who, "POST", {})).status, status); assert.equal((await call(`${base}/penalties/${owner.id}`, who, "PUT", { action: "reverse", reason })).status, status);
      }
      for (const path of ["/payments/admin/settings", "/payments/admin/sale-fees/settings"]) assert.ok((await call(path, finance)).status >= 400, "The old settings addresses are closed");
      const finances = await import("../services/auctionFinance.js"); await assert.rejects(finances.saveFinanceSection("deposit", { enabled: false, reason }, { _id: finance._id, role: "admin", adminRole: "Owner", status: "active" }), /Only the Super Admin/, "The service itself checks the database");
      for (const key of ["tokenDeposit", "paymentAccounts", "antiSnipeEnabled", "listingFee", "sellerSuccessFeePercent"]) assert.equal((await call("/auctions/admin/auction-settings", manager, "PUT", { [key]: key === "paymentAccounts" ? [] : 5 })).status, 400);
      assert.doesNotMatch((await call("/auctions/admin/auction-settings", manager)).text, /tokenDeposit|paymentAccounts|antiSnipe|Fee|ommission/);

      // Nothing is on at the start. Wrong values, missing reasons and a penalty without a deposit are refused.
      const start = await ok(base, owner);
      assert.ok(["deposit", "penalty", "buyerFee", "extension"].every((key) => !start[key].enabled) && !start.deductions.refundEnabled && !start.deductions.losingBidderEnabled); assert.equal(start.buyerFee.amountPkr, 2000); assert.equal(start.paymentHours, 48);
      const [plain, free] = await open([{}]), one = await bidder("money-one"), two = await bidder("money-two");
      const freeTerms = (await call(`/auctions/car/${free.id}`, null)).body.data.bidderTerms; assert.match(freeTerms.lines.join(" "), /No penalty is taken/); assert.equal(freeTerms.deposit, 0);
      await refused(400, /reason/, `${base}/deposit`, owner, "PUT", { enabled: true, mode: "fixed", fixedPkr: 50000 });
      for (const body of [{ enabled: true }, { enabled: true, mode: "fixed", fixedPkr: -5 }, { enabled: true, mode: "percent", percent: 101 }, { enabled: true, mode: "fixed", fixedPkr: 5, minPkr: 10, maxPkr: 5 }, { enabled: "yes", mode: "fixed", fixedPkr: 5 }]) assert.equal((await save("deposit", body)).status, 400);
      assert.match((await save("penalty", { enabled: true, mode: "full", selloSharePercent: 50 })).text, /security deposit first/); assert.equal((await save("buyerFee", { enabled: true })).status, 400);

      // Deposit 5% of the reserve, at least 50,000 and at most 200,000, trucks 300,000 (capped at 200,000). The change is recorded.
      const rule = { enabled: true, mode: "percent", percent: 5, minPkr: 50000, maxPkr: 200000, categories: [{ category: "Truck", fixedPkr: 300000 }] };
      const seen = await ok(`${base}/preview`, owner, "POST", { vehicleValue: 2000000, category: "Car", deposit: rule, penalty: { mode: "fixed", fixedPkr: 150000, selloSharePercent: 60 } });
      assert.deepEqual([seen.deposit, seen.penalty], [100000, { amount: 150000, deducted: 100000, outstanding: 50000, remaining: 0, selloShare: 60000, dealerShare: 40000 }]); assert.equal((await ok(base, owner)).deposit.enabled, false, "A preview saves nothing");
      const changed = await set("deposit", rule), entry = changed.changes[0]; assert.deepEqual([entry.section, String(entry.by._id), entry.reason, entry.before.enabled ?? false, entry.after.enabled, entry.after.percent], ["deposit", owner.id, reason, false, true, 5]); assert.ok(Date.now() - new Date(entry.at) < 60000);
      await set("penalty", { enabled: true, mode: "percent", percent: 3, percentOf: "winning_bid", refundRemaining: true, selloSharePercent: 60 }); await set("buyerFee", { enabled: true, amountPkr: 2000 });
      assert.match((await save("deposit", { ...rule, enabled: false })).text, /Turn off the unpaid winner penalty/);

      // Locked terms: the open auction keeps "no deposit", a new one gets the new rule, and a later change does not reach it.
      const [sale, car1, low] = await open([{ reservePrice: 2000000 }, { reservePrice: 500000, startingBid: 400000 }]), [, truck] = await open([{ reservePrice: 9000000 }], "Truck");
      await set("deposit", { ...rule, percent: 9, minPkr: 60000 }); await set("extension", { enabled: true, triggerSeconds: 3600, extendSeconds: 600 });
      const terms = async (lot) => (await call(`/auctions/car/${lot.id}`, null)).body.data.bidderTerms;
      assert.deepEqual([(await terms(free)).deposit, (await terms(car1)).deposit, (await terms(low)).deposit, (await terms(truck)).deposit], [0, 100000, 50000, 200000]);
      const publicCar = await call(`/auctions/car/${car1.id}`, null); assert.doesNotMatch(publicCar.text, /selloShare|financeTerms|financePolicy/); assert.match(publicCar.text, /3% of the winning bid/); assert.match(publicCar.text, /PKR 2,000/);

      // Acceptance and one deposit: no bid without the exact terms, two requests hold one deposit, a poor bidder is refused.
      assert.equal((await bid(one, car1, 2000000, "wrong")).status, 409); assert.deepEqual(await wallet(one), [10000000, 0, 0]);
      const key = (await terms(car1)).key, twice = await Promise.all([1, 2, 3].map(() => bid(one, car1, 2000000, key))); assert.equal(twice.filter((r) => r.status === 200).length, 1, twice.map((r) => r.text.slice(0, 90)).join());
      assert.deepEqual(await wallet(one), [7900000, 2000000, 100000]); assert.deepEqual(await ledger(one, "security_deposit"), [-100000]);
      const poor = await bidder("money-poor", 1000); assert.match((await bid(poor, car1, 2100000, key)).text, /security deposit of PKR 100,000/); assert.deepEqual(await wallet(poor), [1000, 0, 0]);
      assert.equal((await call("/auctions/proxy-bid", two, "POST", { auctionCarId: car1.id, maxAmount: 2500000 })).status, 409);
      await ok("/auctions/proxy-bid", two, "POST", { auctionCarId: car1.id, maxAmount: 2500000, acceptTerms: key }); assert.deepEqual(await wallet(one), [9900000, 0, 100000], "Outbid: the bid returns, the deposit stays");
      const yardAsk = await call("/auctions/admin/offline-bid", owner, "POST", { auctionCarId: low.id, amount: 600000, bidderName: "Yard", bidderPhone: "+923001112299" }); assert.equal(yardAsk.body.code, "AUCTION_TERMS");
      await ok("/auctions/admin/offline-bid", owner, "POST", { auctionCarId: low.id, amount: 600000, bidderName: "Yard", bidderPhone: "+923001112299", acceptTerms: yardAsk.body.terms.key });

      // Winner covered by the wallet: every deposit returns, the fee is charged once and never touches the seller.
      const endBefore = (await db.collection("auctions").findOne({ _id: sale._id })).endTime; await finish(sale); await engine.completeAuction(sale, { logWalletTxn: (await import("../services/auctionHolds.js")).logWalletTxn });
      assert.ok(endBefore); assert.deepEqual([(await wallet(one)), (await wallet(two))[1], (await wallet(two))[2]], [[10000000, 0, 0], 0, 0]);
      const win = await escrowOf(car1), feePath = `/escrow/${win._id}/buyer-fee`; assert.equal(win.status, "in_escrow"); assert.equal((await call(feePath, one, "POST")).status, 404, "Only the winner pays");
      const before2 = (await wallet(two))[0], paid = await Promise.all([1, 2, 3].map(() => call(feePath, two, "POST"))); assert.equal(paid.filter((r) => r.status === 200).length, 1); assert.equal((await wallet(two))[0], before2 - 2000); assert.deepEqual(await ledger(two, "buyer_fee"), [-2000]); assert.equal((await all("auctionbuyerfees", { escrow: win._id })).length, 1);
      const yardFee = (await all("auctionbuyerfees", { "floorBuyer.phone": "+923001112299" }))[0]; assert.equal(yardFee.status, "payable");
      const mark = (body, who = finance) => call(`/payments/admin/auction-money/buyer-fee/${yardFee._id}`, who, "PUT", body); assert.equal((await mark({ status: "paid" })).status, 400); assert.equal((await mark({ status: "paid", reference: "BANK-9" }, manager)).status, 403);
      assert.deepEqual((await Promise.all([1, 2].map(() => mark({ status: "paid", reference: "BANK-9" })))).map((r) => r.status).sort(), [200, 409]);

      // Paying in time: the deposit comes back first, then price and fee are taken together, once.
      const unfunded = async (lots, amount = 2000000) => { const [auction, ...rows] = await open(lots), who = await bidder(`late${seq}`, 200000); for (const row of rows) assert.equal((await agree(who, row, amount)).status, 200); await finish(auction); return [who, ...rows]; };
      const calm = await bidder("money-calm"); await insert("tokenpayments", { user: calm._id, amount: 10000, paymentMethod: "jazzcash", transactionId: `${prefix}calm`, status: "verified", walletCreditedAt: new Date() });
      const [payer, payLot] = await unfunded([{ reservePrice: 1000000 }], 1000000), debt = await escrowOf(payLot); assert.deepEqual([debt.status, debt.amountDue, await wallet(payer)], ["pending", 1000000, [110000, 0, 90000]]);
      assert.match((await call("/escrow/pay", payer, "POST", { escrowId: String(debt._id) })).text, /Insufficient/); assert.deepEqual(await wallet(payer), [110000, 0, 90000], "A failed payment changes nothing");
      await db.collection("wallets").updateOne({ user: payer._id }, { $set: { balance: 912000 } }); assert.deepEqual((await Promise.all([1, 2, 3].map(() => call("/escrow/pay", payer, "POST", { escrowId: String(debt._id) })))).filter((r) => r.status === 200).length, 1); assert.deepEqual(await wallet(payer), [0, 0, 0]);
      await ok(`/auctions/admin/escrow/${debt._id}`, owner, "PUT", { status: "refunded" }); assert.deepEqual([await wallet(payer), await ledger(payer, "buyer_fee_refund")], [[1002000, 0, 0], [2000]], "A returned sale returns the fee");

      // Not paying: 3% of 2,000,000 is 60,000 from a 180,000 deposit, the rest returns, shares 36,000 and 24,000, even with several servers at once.
      const sellerBase = (await db.collection("wallets").findOne({ user: seller._id }))?.balance || 0, [late, lateLot] = await unfunded([{ reservePrice: 2000000 }]); assert.deepEqual(await wallet(late), [20000, 0, 180000]);
      await expire(lateLot); const penalty = (await all("auctionpenalties", { account: late._id }))[0];
      assert.deepEqual([(await escrowOf(lateLot)).status, await wallet(late), penalty.deducted, penalty.outstanding, penalty.remaining, penalty.remainingReturned, penalty.selloShare, penalty.dealerShare, penalty.status], ["expired", [140000, 0, 0], 60000, 0, 120000, true, 36000, 24000, "applied"]);
      assert.deepEqual([(await wallet(seller))[0] - sellerBase, await ledger(late, "unpaid_win_penalty"), (await all("auctionpenalties", { account: late._id })).length, (await all("auctionbuyerfees", { account: late._id })).map((row) => row.status)], [24000, [-60000], 1, ["cancelled"]]);
      const told = await all("notifications", { recipient: late._id, title: "Auction payment time ended" }); assert.equal(told.length, 1); assert.match(told[0].message, /PKR 60,000/);
      const mine = await ok("/payments/my-auction-money", late), his = await ok("/payments/my-auction-money", seller); assert.deepEqual([mine.participations[0].depositStatus, mine.penalties[0].deducted, "selloShare" in mine.penalties[0], his.compensation[0].dealerShare], ["used", 60000, false, 24000]);

      // The penalty follows the accepted terms, not today's setting: full forfeiture, a kept rest, and more than the deposit.
      await set("penalty", { enabled: true, mode: "full", refundRemaining: true, selloSharePercent: 100 }); const [gone, goneLot] = await unfunded([{ reservePrice: 1000000 }], 1000000);
      await set("penalty", { enabled: true, mode: "fixed", fixedPkr: 500000, selloSharePercent: 0 }); const [short, shortLot] = await unfunded([{ reservePrice: 1000000 }], 1000000);
      await set("penalty", { enabled: true, mode: "percent", percent: 50, percentOf: "deposit", refundRemaining: false, selloSharePercent: 33.33 }); const [kept, keptLot] = await unfunded([{ reservePrice: 1000000 }], 1000000);
      await expire(goneLot); await expire(shortLot); await expire(keptLot); const of = async (who) => (await all("auctionpenalties", { account: who._id }))[0], view = (row) => [row.amount, row.deducted, row.outstanding, row.remaining, row.selloShare, row.dealerShare, row.status];
      assert.deepEqual([view(await of(gone)), await wallet(gone)], [[90000, 90000, 0, 0, 90000, 0, "applied"], [110000, 0, 0]]); assert.deepEqual([view(await of(short)), await wallet(short)], [[500000, 90000, 410000, 0, 0, 90000, "review"], [110000, 0, 0]], "Never more than the deposit");
      assert.deepEqual([view(await of(kept)), await wallet(kept)], [[45000, 45000, 0, 45000, 14999, 30001, "review"], [110000, 0, 45000]]);

      // Exceptional cases: a reason is needed, each decision works once, and a reversal undoes both shares.
      const decide = async (who, body) => call(`${base}/penalties/${(await of(who))._id}`, owner, "PUT", body); assert.equal((await decide(kept, { action: "return_rest" })).status, 400);
      assert.deepEqual((await Promise.all([1, 2].map(() => decide(kept, { action: "return_rest", reason })))).filter((r) => r.status === 200).length, 1); assert.deepEqual(await wallet(kept), [155000, 0, 0]);
      const sellerNow = (await wallet(seller))[0]; assert.equal((await Promise.all([1, 2].map(() => decide(kept, { action: "reverse", reason })))).filter((r) => r.status === 200).length, 1); assert.deepEqual([await wallet(kept), (await wallet(seller))[0]], [[200000, 0, 0], sellerNow - 30001]);
      assert.equal((await decide(short, { action: "close_outstanding", reason })).status, 200); assert.deepEqual([(await of(short)).status, (await of(short)).history.at(-1).note], ["closed", reason]);

      // Blocks: a reason is needed, bidding stops at once, and a block ends by date or by staff. Removing it needs a reason too.
      const blocks = "/payments/admin/auction-blocks"; assert.equal((await call(blocks, writer, "POST", { user: gone.id, kind: "permanent", reason })).status, 403); assert.equal((await call(blocks, manager, "POST", { user: gone.id, kind: "temporary", days: 7 })).status, 400);
      const block = await ok(blocks, manager, "POST", { user: gone.id, kind: "temporary", days: 7, reason }); await refused(409, /already blocked/, blocks, manager, "POST", { user: gone.id, kind: "permanent", reason });
      await refused(403, /cannot bid/, "/auctions/bid", gone, "POST", { auctionCarId: truck.id, amount: 1000000 }); assert.match((await ok("/payments/my-auction-money", gone)).block.message, /until/);
      assert.equal((await call(`${blocks}/${block._id}/lift`, manager, "PUT", {})).status, 400); await ok(`${blocks}/${block._id}/lift`, manager, "PUT", { reason }); assert.equal((await bid(gone, truck, 1000000)).status, 409, "Allowed again: only the terms are asked");
      await ok(blocks, manager, "POST", { user: gone.id, kind: "temporary", days: 1, reason }); await db.collection("auctionblocks").updateOne({ user: gone._id, liftedAt: null }, { $set: { until: at(-1) } }); assert.equal((await bid(gone, truck, 1000000)).status, 409);
      const watched = await ok("/payments/admin/auction-money", manager); assert.ok(watched.unpaidWinners.some((row) => String(row._id) === gone.id) && watched.penalties.length >= 4 && watched.blocks.find((row) => row._id === block._id).liftReason === reason); assert.equal((await call("/payments/admin/auction-money", writer)).status, 403);

      // Extension: a running auction kept its end; a new auction follows the rule that was on when it opened.
      const still = await open([{}]); const [quick, quickLot] = still; await set("extension", { enabled: false }); await db.collection("auctions").updateOne({ _id: quick._id }, { $set: { endTime: at(60000) } }); const near = (await db.collection("auctions").findOne({ _id: quick._id })).endTime;
      assert.equal((await agree(calm, quickLot, 1000000)).status, 200); assert.equal((await db.collection("auctions").findOne({ _id: quick._id })).endTime - near, 600000); await db.collection("auctions").updateOne({ _id: plain._id }, { $set: { endTime: at(60000) } }); const old = (await db.collection("auctions").findOne({ _id: plain._id })).endTime;
      assert.equal((await agree(calm, free, 1000000)).status, 200); assert.equal(+(await db.collection("auctions").findOne({ _id: plain._id })).endTime, +old);
      await ok(`/auctions/admin/${quick.id}/cancel`, owner, "PUT", {}); assert.equal((await wallet(calm))[2], 0, "A cancelled auction returns deposits");

      // Refund deductions: none by default. When on, the exact amount must be accepted. Losing bidders pay only what they accepted.
      const ask = (extra = {}, type = "withdrawal", who = kept) => call("/payments/refund-request", who, "POST", { amount: 10000, reason: "QA", type, ...extra }); const whole = await ask(); assert.deepEqual([whole.status, whole.body.data.platformFee, whole.body.data.netRefund], [201, 0, 10000]); const whole2 = await ask({}, "declined_car", gone); assert.equal(whole2.body.data?.platformFee, 0, whole2.text);
      await refused(400, /payment reference/, `/payments/admin/refund/${whole.body.data._id}`, finance, "PUT", { action: "process" }); await refused(400, /delay/, `/payments/admin/refund/${whole.body.data._id}`, finance, "PUT", { action: "delay" });
      await ok(`/payments/admin/refund/${whole.body.data._id}`, finance, "PUT", { action: "delay", adminNotes: "The bank is closed today." }); const shown = (await ok("/payments/refund-requests", kept))[0]; assert.deepEqual([shown.status, shown.delayNote, Boolean(shown.delayedAt)], ["pending", "The bank is closed today.", true]);
      await set("deductions", { losingBidderEnabled: true, losingBidderPkr: 700, refundEnabled: true, refundPercent: 5, declinedEnabled: false }); assert.deepEqual([(await ask({}, "withdrawal", late)).body.code, (await ask({ acceptDeduction: 1 }, "withdrawal", late)).status, (await ask({ acceptDeduction: 500 }, "withdrawal", late)).body.data.netRefund], ["REFUND_DEDUCTION", 409, 9500]);
      const [round, roundLot] = await open([{}]), x = await bidder("round-x"), y = await bidder("round-y"); for (const [who, amount] of [[x, 1000000], [y, 1100000]]) { await insert("tokenpayments", { user: who._id, amount: 10000, paymentMethod: "jazzcash", transactionId: `${prefix}${who.id}`, status: "verified", walletCreditedAt: new Date() }); assert.equal((await agree(who, roundLot, amount)).status, 200); }
      await finish(round); await cycle(); assert.deepEqual([await wallet(x), (await wallet(y))[2]], [[9999300, 0, 0], 0]); assert.deepEqual(await wallet(calm), [9000000, 1000000, 0], "Terms accepted before the change stay free of it");

      // A seller fee with a later start date is not charged yet. Account numbers are never written to the history.
      const later = await set("seller-fees/dealer/auction", { enabled: true, model: "percent", percent: 2, approvalReference: "QA approval", effectiveFrom: at(48 * HOUR) }); assert.equal(later.changes[0].section, "sellerFee.dealer.auction"); const { feeForAccount } = await import("../services/saleFees.js");
      const sellerDoc = await AccountUser.findById(seller._id); assert.equal((await feeForAccount(sellerDoc, "auction"))?.rule ?? null, null); await set("seller-fees/dealer/auction", { enabled: false });
      const secret = await set("paymentAccounts", { accounts: [{ method: "jazzcash", accountName: "QA", accountValue: "TESTVALUE9876", enabled: false }] }); assert.doesNotMatch(JSON.stringify(secret.changes), /TESTVALUE9876/); assert.match(JSON.stringify(secret.changes[0]), /…9876/);
    } finally {
      await db.collection("auctions").updateMany({ title: `Money ${prefix}` }, { $set: { status: "cancelled" } });
      for (const [name, rows] of Object.entries(saved)) { await db.collection(name).deleteMany({}); if (rows.length) await db.collection(name).insertMany(rows); }
      engine.invalidateAuctionSettingsCache();
    }
  });

  await t.test("audit fixes: accounts, staff roles, listings, notices, chat and public content", async () => {
    const bcrypt = (await import("bcrypt")).default, { default: User } = await import("../models/userModel.js");
    const hash = await bcrypt.hash("Old-pass-123", 4);
    const call = async (path, account, method = "GET", body) => { const r = await request(path, account, method, body), text = await r.text(); return { status: r.status, text, body: JSON.parse(text) }; };
    const person = async (key, role, extra = {}) => { const row = await user(key, role); await db.collection("users").updateOne({ _id: row._id }, { $set: { password: hash, ...extra } }); return row; };
    const owner = await person("owner", "admin", { adminRole: "Owner" }), manager = await person("manager", "admin", { adminRole: "Admin Manager", permissions: { manageUsers: true, inviteUsers: true } });
    const suspended = await person("suspended", "individual", { status: "suspended" }), seller = await person("seller", "individual"), buyer = await person("buyer", "individual");
    const find = (row) => db.collection("users").findOne({ _id: row._id });

    // Issue 5: staff cannot raise themselves, change the Owner or reactivate a suspended account.
    const ownerRole = await db.collection("roles").findOne({ name: "Owner" }) || await insert("roles", { name: "Owner", displayName: "Owner", accessLevel: "FULL", purpose: "Owner", permissions: {}, isActive: true });
    assert.equal((await call(`/roles/assign/${manager.id}`, manager, "PUT", { roleId: String(ownerRole._id) })).status, 403);
    assert.equal((await find(manager)).adminRole, "Admin Manager");
    assert.equal((await call(`/roles/assign/${owner.id}`, manager, "PUT", { roleId: String(ownerRole._id) })).status, 403);
    const invite = await call("/roles/invite", manager, "POST", { email: suspended.email, fullName: "S", role: "Owner" });
    assert.ok(invite.status >= 400); assert.equal((await find(suspended)).status, "suspended"); assert.notEqual((await find(suspended)).role, "admin");

    // Issue 6: a seller cannot set Admin fields.
    const car = await insert("cars", { postedBy: seller._id, title: "Rejected", make: "Toyota", model: "One", year: 2020, condition: "Used", fuelType: "Petrol", geoLocation: { type: "Point", coordinates: [73, 30] }, price: 100000, city: "Okara", vehicleType: "Car", contactNumber: "+923001112233", isApproved: false, rejectionReason: "fake", status: "active", views: 1 });
    await call(`/cars/${car.id}`, seller, "PUT", { price: 120000, isApproved: true, views: 9999, featured: true, rejectionReason: "" });
    const listing = await db.collection("cars").findOne({ _id: car._id }); assert.equal(listing.isApproved, false); assert.equal(listing.views, 1); assert.ok(!listing.featured);
    const sale = await insert("auctions", { title: "A", status: "live", startTime: new Date(0), endTime: new Date(Date.now() + 9e6), createdBy: owner._id });
    await insert("auctioncars", { auction: sale._id, car: car._id, startingBid: 100000, currentBid: 0, status: "live", submittedBy: seller._id });
    assert.ok((await call(`/cars/${car.id}`, seller, "PUT", { price: 1 })).status >= 400); assert.notEqual((await db.collection("cars").findOne({ _id: car._id })).price, 1);

    // Issue 7: no password hash or code leaves the server.
    for (const answer of [await call(`/admin/listings/${car.id}/approve`, owner, "PUT", { isApproved: true }), await call(`/admin/users/${seller.id}/verify`, owner, "PUT", {}), await call("/users/me", seller)]) {
      assert.equal(answer.status, 200, answer.text.slice(0, 300)); assert.doesNotMatch(answer.text, /\$2b\$|"password"|"otp"|phoneVerificationCode/);
    }

    // Issue 8: five wrong codes end the code. A correct code gives one reset.
    await User.updateOne({ _id: seller._id }, { $set: { otp: "123456", otpExpiry: new Date(Date.now() + 6e5), otpAttempts: 0 } });
    for (let i = 0; i < 5; i++) assert.notEqual((await call("/auth/verify-otp", null, "POST", { email: seller.email, otp: String(200000 + i) })).status, 200);
    assert.notEqual((await call("/auth/verify-otp", null, "POST", { email: seller.email, otp: "123456" })).status, 200, "The code is finished after five wrong tries");
    assert.notEqual((await call("/auth/reset-password", null, "POST", { email: seller.email, password: "New-pass-123" })).status, 200);
    await User.updateOne({ _id: buyer._id }, { $set: { otp: "654321", otpExpiry: new Date(Date.now() + 6e5), otpAttempts: 0 } });
    const verified = await call("/auth/verify-otp", null, "POST", { email: buyer.email, otp: "654321" }); assert.equal(verified.status, 200, verified.text);
    const reset = (resetToken) => call("/auth/reset-password", null, "POST", { email: buyer.email, password: "New-pass-123", resetToken });
    assert.notEqual((await reset("wrong")).status, 200); assert.equal((await reset(verified.body.data.resetToken)).status, 200); assert.notEqual((await reset(verified.body.data.resetToken)).status, 200);
    assert.equal((await call("/auth/login", null, "POST", { email: buyer.email, password: "New-pass-123" })).status, 200);

    // Issue 28: a site-wide notice is read per person.
    const notice = await insert("notifications", { title: "All", message: "m", recipient: null, isRead: false, createdAt: new Date() });
    assert.equal((await call("/notifications/read-all", seller, "PUT")).status, 200);
    const seen = async (row) => { const list = (await call("/notifications?limit=100", row)).body.data; return (list.notifications || list).find((item) => String(item._id) === notice.id)?.isRead; };
    assert.deepEqual([await seen(seller), await seen(buyer)], [true, false]);

    // Issues 26 and 27: newest messages first, no emails.
    const chat = await insert("chats", { participants: [seller._id, buyer._id], chatType: "car", car: car._id, status: "open", isActive: true, unreadCount: {} });
    const { Message } = await import("../models/chatModel.js"), ids = Array.from({ length: 205 }, () => id());
    owned.set("messages", ids);
    await db.collection(Message.collection.name).insertMany(ids.map((_id, i) => ({ _id, chat: chat._id, sender: seller._id, message: `m${i}`, messageType: "text", isDeleted: false, createdAt: new Date(1e12 + i * 1000) })));
    const messages = await call(`/car-chat/${chat.id}/messages`, buyer); assert.equal(messages.status, 200, messages.text.slice(0, 200));
    assert.equal(messages.body.data.at(-1).message, "m204"); assert.doesNotMatch(messages.text, /@example\.test/);

    // Issue 31 and 32: waiting items stay private; checking a promo code never uses it up.
    await insert("testimonials", { name: "n", text: `waiting ${prefix}`, isActive: false, createdBy: seller._id });
    assert.equal((await call("/testimonials", null)).text.includes(`waiting ${prefix}`), false);
    const promo = await insert("promotions", { title: "p", promoCode: `P${prefix}`.toUpperCase(), discountType: "percentage", discountValue: 10, usageLimit: 2, usedCount: 0, startDate: new Date(0), endDate: new Date(Date.now() + 9e6), status: "active", isActive: true, createdBy: owner._id });
    assert.equal((await call("/billing/promotions/apply", null, "POST", { promoCode: promo.promoCode, amount: 100 })).status, 401);
    for (let i = 0; i < 3; i++) await call("/billing/promotions/apply", buyer, "POST", { promoCode: promo.promoCode, amount: 100 });
    assert.equal((await db.collection("promotions").findOne({ _id: promo._id })).usedCount, 0);

    // Issue 38 and 46: articles are cleaned, ordinary text is kept.
    const { cleanBlogHtml } = await import("../controllers/contentDomainController.js"), article = await cleanBlogHtml('<h2>A &amp; B</h2><script>x()</script><img src="https://a.example/x.png" onerror="x()"><a href="javascript:x()">l</a><iframe src="https://www.youtube.com/embed/1"></iframe><iframe src="https://evil.example"></iframe>');
    assert.match(article, /<h2>/); assert.match(article, /youtube/); assert.doesNotMatch(article, /script|onerror|evil/);
    // Issue 33 and 11: page size is limited; seller reviews are readable without login.
    assert.ok(((await call("/cars?limit=1000000", null)).body.data?.limit ?? 0) <= 200); assert.equal((await call(`/reviews/user/${seller.id}`, null)).status, 200);
    // Issue 10: a private document is stored without a public address and leaves the server only as a link that expires.
    const { v2: cloudinary } = await import("cloudinary"), { Writable } = await import("node:stream"), helpers = await import("../utils/helpers.js");
    const { CLOUDINARY_CLOUD_NAME: cloud } = process.env, kept = cloudinary.config(); let options;
    process.env.CLOUDINARY_CLOUD_NAME = "qa-cloud"; cloudinary.config({ cloud_name: "qa-cloud", api_key: "1", api_secret: "qa" });
    const upload = cloudinary.uploader.upload_stream;
    cloudinary.uploader.upload_stream = (value, done) => { options = value; return new Writable({ write(_c, _e, next) { next(); }, final(next) { next(); done(null, { public_id: `docs/${value.public_id}`, version: 7 }); } }); };
    try {
      const stored = await helpers.uploadPrivateDocument(Buffer.from("%PDF-1.4 qa"), { folder: "docs" });
      assert.equal(options.type, "authenticated"); assert.match(stored, /\/raw\/authenticated\/v7\//);
      const from = { protocol: "https", get: () => "api.example.test" };
      let sent; const res = { json: (value) => { sent = value; }, set() {} };
      helpers.signPrivateLinks(from, res, () => {}); res.json({ data: { license: stored, photo: "https://res.cloudinary.com/qa-cloud/image/upload/v1/a.jpg" } });
      assert.match(sent.data.license, /expires_at=\d+/); assert.match(sent.data.license, /signature=/); assert.equal(sent.data.photo.includes("signature"), false);
      assert.deepEqual(helpers.keepSavedDocuments([sent.data.license, "https://evil.example/x.pdf"], [stored]), [stored]);
      await assert.rejects(helpers.uploadPrivateDocument(Buffer.from("<html>"), { folder: "docs" }), /Invalid file type/);
      // A server without storage keys still answers. The link opens a message, never the document, and saving keeps the document.
      cloudinary.config({ cloud_name: "qa-cloud", api_key: undefined, api_secret: undefined });
      res.json({ data: { license: stored } });
      assert.equal(sent.data.license, `https://api.example.test${helpers.UNAVAILABLE_DOCUMENT}#${stored.split("/").pop()}`);
      assert.deepEqual(helpers.keepSavedDocuments([sent.data.license], [stored]), [stored]);
      const notice = await request("/documents/unavailable", null); assert.equal(notice.status, 503); assert.match(await notice.text(), /cannot be opened right now/);
      // Local demo accounts are saved with their password, and no answer ever contains it.
      const demo = new User({ name: "Demo", email: `demo.${marker}@example.test`, password: hash });
      assert.equal(demo.toObject({ transform: false }).password, hash); assert.equal("password" in demo.toJSON(), false);
      const { readFile: source } = await import("node:fs/promises");
      assert.match(await source(new URL("../scripts/localSeed.js", import.meta.url), "utf8"), /doc\.toObject\(\{ transform: false \}\)/);
    } finally {
      cloudinary.uploader.upload_stream = upload; cloudinary.config(kept);
      if (cloud === undefined) delete process.env.CLOUDINARY_CLOUD_NAME; else process.env.CLOUDINARY_CLOUD_NAME = cloud;
    }
    // Issue 3: neither nightly job can stop the server.
    const { readFile } = await import("node:fs/promises");
    const { runExpireListings } = await import("../scripts/expireOldListings.js"), exit = process.exit; let exits = 0; process.exit = () => { exits++; };
    try { await runExpireListings(); await (await import("../scripts/subscriptionExpirationJob.js")).default(); } finally { process.exit = exit; }
    assert.equal(exits, 0); assert.equal(mongoose.connection.readyState, 1);
    for (const name of ["subscriptionExpirationJob", "expireOldListings"]) {
      const source = await readFile(new URL(`../scripts/${name}.js`, import.meta.url), "utf8");
      assert.ok(source.indexOf("process.exit") === -1 || source.indexOf("process.exit") > source.search(/import\.meta\.url|process\.argv/), name);
    }
  });

  await t.test("repeated and five concurrent backfills create one profile and one audit; ineligible dealers and accounts are untouched",async()=>{
    await currentMember(other);
    const ineligible=[customer];
    for(const [label,changes] of [["unpaid",null],["expired",{expiresAt:new Date(Date.now()-1000)}],["suspended",{membership:"suspended"}],["pending",{verification:"pending"}],["rejected",{verification:"rejected"}]]) {
      const account=await user(`backfill-${label}`);ineligible.push(account);
      if(changes){const member=await currentMember(account);await db.collection("businessmemberships").updateOne({_id:member._id},{$set:changes});}
    }
    const response=await Promise.all(Array.from({length:5},()=>apply([other.id,...ineligible.map(x=>x.id)])));
    const results=[];for(const r of response){assert.equal(r.status,200);results.push((await r.json()).data);}
    assert.equal(results.reduce((n,x)=>n+x.created,0),1);assert.ok(results.every(x=>x.ineligible===ineligible.length&&x.failed.length===0));
    assert.equal(await db.collection("inspectionproviders").countDocuments({owner:other._id}),1);
    assert.equal(await db.collection("inspectionproviders").countDocuments({owner:{$in:ineligible.map(x=>x._id)}}),0);
    for(const account of ineligible) assert.equal((await read(`/admin/inspection-marketplace/provider-gaps?owners=${account.id}`,admin)).missing.length,0);
    assert.equal(await db.collection("auditlogs").countDocuments({"details.operation":"inspection_provider_backfill_created",target:other._id}),1);
    const audit=await db.collection("auditlogs").findOne({"details.operation":"inspection_provider_backfill_created",target:other._id});
    assert.equal(Object.hasOwn(audit,"actorEmail"),false);assert.equal(Object.hasOwn(audit,"targetEmail") && audit.targetEmail !== null,false);
    assert.deepEqual(Object.keys(audit.details).sort(),["after","before","operation","owner","provider"].sort());
    const repeat=await apply([dealer.id,other.id,ordinary.id]);assert.equal(repeat.status,200);
    const result=(await repeat.json()).data;assert.equal(result.created,0);assert.equal(result.existing,2);assert.equal(result.ineligible,1);
    assert.equal((await read(`/admin/inspection-marketplace/provider-gaps?owners=${other.id}`,admin)).missing.length,0);
  });
  await t.test("audit failure rolls back the provider in the same dealer transaction and a later retry is safe",async transactionTest=>{
    const account=await user("atomic");await currentMember(account);
    const {default:AuditLog}=await import("../models/auditLogModel.js");
    const mock=transactionTest.mock.method(AuditLog,"create",async()=>{throw new Error("Forced audit boundary failure");});
    try {const response=await apply([account.id]);assert.equal(response.status,200);assert.equal((await response.json()).data.failed.length,1);
      assert.equal(await db.collection("inspectionproviders").countDocuments({owner:account._id}),0);
    } finally {mock.mock.restore();}
    const retry=await apply([account.id]);assert.equal(retry.status,200);assert.equal((await retry.json()).data.created,1);
    assert.equal(await db.collection("auditlogs").countDocuments({"details.operation":"inspection_provider_backfill_created",target:account._id}),1);
  });
  await t.test("public reads use exact markers only and preserve test/local/demo titles and emails",async()=>{
    const owner=await insert("users",{name:"Local demo test dealership",email:`demo.${prefix}@example.test`,role:"dealer",status:"active",isEmailVerified:true},true);
    await currentMember(owner);
    const car=await insert("cars",{title:"My local demo test vehicle",make:"Toyota",model:"Corolla",year:2020,price:1500000,city:"Kasur",postedBy:owner._id,status:"active",isApproved:true},true);
    const excluded=[];
    for(const field of ["_localSeedSource","_localSeedKey","_qaRunPrefix","_scopeAuditPrefix","_adminQaPrefix","_testRunPrefix"]) excluded.push(await insert("cars",{title:"Ordinary vehicle",make:"Toyota",model:"Corolla",year:2020,price:1500000,city:"Kasur",postedBy:owner._id,status:"active",isApproved:true,[field]:marker},true));
    const catalogue=await read(`/cars?limit=1000&hardening=${marker}`,null);
    assert.ok(catalogue.cars.some(x=>x._id===car.id),"An unmarked real-looking title containing local/demo/test must be visible");
    assert.ok(excluded.every(record=>!catalogue.cars.some(x=>x._id===record.id)),"Every explicit marker is excluded");
    const auction=await insert("auctions",{title:"Local demo test auction",status:"live",isActive:true,startTime:new Date(),endTime:new Date(Date.now()+86400000),createdBy:admin._id},true);
    const markedAuction=await insert("auctions",{title:"Ordinary auction",status:"live",isActive:true,startTime:new Date("2099-01-01"),endTime:new Date("2099-01-02"),createdBy:admin._id});
    const auctions=await read("/auctions?status=live&limit=1000",null);
    assert.ok(auctions.some(x=>x._id===auction.id));assert.equal(auctions.some(x=>x._id===markedAuction.id),false);
    assert.equal((await read("/auctions/live",null))._id,auction.id,"Header lookup keeps the unmarked title and excludes the later marked one");
    const profile=await insert("inspectionproviders",{owner:owner._id,kind:"dealer",status:"approved",name:"Local demo test workshop",city:"Kasur",address:"Local test road",
      hours:Array.from({length:7},(_,weekday)=>({weekday,opens:540,closes:1020})),capacity:1,slotMinutes:15,bufferMinutes:15,blockedDates:[],
      services:[{_id:id(),name:"Mechanical inspection",pricePaisas:150000,durationMinutes:30,modes:["onsite"],active:true}]},true);
    assert.ok((await read("/inspection-marketplace/providers",null)).some(x=>x.id===profile.id),"Unmarked business names, addresses and emails are not inferred to be test data");
  });

  const localPassword = randomBytes(24).toString("hex");
  const bcrypt = (await import("bcrypt")).default;
  const passwordHash = await bcrypt.hash(localPassword, 4);
  for (const account of [admin, dealer, other]) await db.collection("users").updateOne({_id:account._id},{$set:{password:passwordHash}});
  const sessionLogin = async (account, rememberMe = false) => {
    const response=await request("/auth/login",null,"POST",{email:account.email,password:localPassword,rememberMe});
    assert.equal(response.status,200);const cookies=response.headers.getSetCookie();
    const refreshCookie=cookies.find(x=>x.startsWith("refreshToken="));assert.ok(refreshCookie,"Refresh cookie is present");
    return {body:await response.json(),cookie:refreshCookie.split(";")[0],refreshCookie,cookies};
  };
  await t.test("Admin email login returns the account metadata needed for the Admin redirect",async()=>{
    const session=await sessionLogin(admin,false);assert.equal(session.body.data.user.role,"admin");
    assert.equal(session.body.data.user.status,"active");
    assert.equal(session.body.data.user._id,admin.id);
  });
  const cookieRequest = (path, cookie, token) => fetch(api+path,{method:"POST",headers:{Cookie:cookie,...(token&&{Authorization:`Bearer ${token}`}),"Content-Type":"application/json","User-Agent":marker},body:"{}"});
  const expiredAccess = account => jwt.sign({id:account.id,type:"access",exp:Math.floor(Date.now()/1000)-60},process.env.JWT_SECRET);
  await t.test("expired access and same-account refresh cookie rotate successfully; remember-me and logout retain their behavior",async()=>{
    for(const [rememberMe,days] of [[false,7],[true,30]]) {
      const session=await sessionLogin(dealer,rememberMe);
      assert.ok(session.refreshCookie.includes(`Max-Age=${days*86400}`),"Remember-me determines cookie duration");
      const old=await db.collection("refreshtokens").findOne({token:session.cookie.slice("refreshToken=".length)});
      assert.ok(Math.abs(old.expiresAt.getTime()-Date.now()-days*86400000)<10000);
      const response=await cookieRequest("/auth/refresh-token",session.cookie,expiredAccess(dealer));assert.equal(response.status,200);
      const data=(await response.json()).data;assert.equal(jwt.verify(data.accessToken,process.env.JWT_SECRET).id,dealer.id);
      const identity=await fetch(api+"/users/me",{headers:{Authorization:`Bearer ${data.accessToken}`}});assert.equal(identity.status,200);
      assert.equal((await identity.json()).data._id,dealer.id);
      const rotated=response.headers.getSetCookie().find(x=>x.startsWith("refreshToken=")).split(";")[0];
      assert.equal((await cookieRequest("/auth/logout",rotated)).status,200);
      assert.equal((await cookieRequest("/auth/refresh-token",rotated,expiredAccess(dealer))).status,401);
    }
  });
  await t.test("a different-account or invalidly signed access token cannot consume another account's refresh cookie",async()=>{
    const session=await sessionLogin(dealer);
    for(const token of [expiredAccess(other),jwt.sign({id:dealer.id,type:"access"},randomBytes(32).toString("hex"))]) {
      const response=await cookieRequest("/auth/refresh-token",session.cookie,token);assert.equal(response.status,401);
      const data=await response.json();assert.equal(data.success,false);assert.equal(data.data?.accessToken,undefined);
      const original=await db.collection("refreshtokens").findOne({token:session.cookie.slice("refreshToken=".length)});
      assert.equal(original.isRevoked,false,"Rejected identity must not rotate or revoke the legitimate refresh cookie");
    }
    assert.equal((await cookieRequest("/auth/refresh-token",session.cookie,expiredAccess(dealer))).status,200);
  });
  await t.test("Google login preserves an existing dealer identity (external Google verification boundary stubbed)",async googleTest=>{
    const {OAuth2Client}=await import("google-auth-library");const before=process.env.GOOGLE_CLIENT_ID;
    process.env.GOOGLE_CLIENT_ID="hardening-client.example.invalid";
    const stub=googleTest.mock.method(OAuth2Client.prototype,"verifyIdToken",async()=>({getPayload:()=>({email:other.email,email_verified:true,name:"Hardening dealer"})}));
    try {
      const response=await request("/auth/google",null,"POST",{token:"local.qa.credential",tokenType:"id"});assert.equal(response.status,200);
      const data=(await response.json()).data;assert.equal(data.user._id,other.id);assert.equal(data.user.role,"dealer");
      assert.equal(jwt.verify(data.accessToken,process.env.JWT_SECRET).id,other.id);
      const cookie=response.headers.getSetCookie().find(x=>x.startsWith("refreshToken=")).split(";")[0];
      assert.equal((await cookieRequest("/auth/logout",cookie)).status,200);
    } finally {stub.mock.restore();if(before===undefined)delete process.env.GOOGLE_CLIENT_ID;else process.env.GOOGLE_CLIENT_ID=before;}
  });

  await t.test("notification audiences deliver Admin, dealer, customer, provider and ordinary-user messages without leaking private notices",async()=>{
    const applicant=await user("notice-applicant");
    const application=await request("/business-membership/application",applicant,"POST",{kind:"dealer",name:"Hardening application"});assert.equal(application.status,200);
    const member=await db.collection("businessmemberships").findOne({owner:applicant._id});assert.ok(member);
    const decision=await request(`/admin/business-membership/${member._id}`,admin,"PATCH",{verification:"rejected",reason:"Hardening proof needs correction"});assert.equal(decision.status,200);
    const garage=await insert("inspectionproviders",{owner:provider._id,kind:"garage",name:"Private hardening garage",status:"pending"});
    const {notifyInspection}=await import("../services/inspectionNotifications.js");
    await notifyInspection({_id:id(),provider:garage._id,customer:customer._id},"Hardening booking status","A private inspection update");
    const global=await insert("notifications",{title:"Global hardening notice",message:"All users",recipient:null,targetRole:null,createdAt:new Date()});
    const individual=await insert("notifications",{title:"Individual hardening notice",message:"Individual role",recipient:null,targetRole:"individual",createdAt:new Date()});
    const dealers=await insert("notifications",{title:"Dealer hardening notice",message:"Dealer role",recipient:null,targetRole:"dealer",createdAt:new Date()});
    const admins=await insert("notifications",{title:"Admin hardening notice",message:"Admin role",recipient:null,targetRole:"admin",createdAt:new Date()});
    const adminNotice=await db.collection("notifications").findOne({"metadata.businessOwner":applicant.id,targetRole:"admin"});assert.ok(adminNotice);
    const dealerNotice=await db.collection("notifications").findOne({recipient:applicant._id,"metadata.event":"verification_rejected"});assert.ok(dealerNotice);assert.match(dealerNotice.message,/proof needs correction/);
    const privateCustomer=await db.collection("notifications").findOne({recipient:customer._id,title:"Hardening booking status"});
    const privateProvider=await db.collection("notifications").findOne({recipient:provider._id,title:"Hardening booking status"});assert.ok(privateCustomer&&privateProvider);
    for(const account of [admin,applicant,dealer,customer,provider,ordinary]) {
      const visible=(await read("/notifications/me?limit=1000",account)).notifications.map(x=>x._id);
      assert.ok(visible.includes(global.id));assert.equal(visible.includes(individual.id),account.role==="individual");
      assert.equal(visible.includes(dealers.id),account.role==="dealer");assert.equal(visible.includes(admins.id),account.role==="admin");
      assert.equal(visible.includes(String(adminNotice._id)),account.role==="admin");
      assert.equal(visible.includes(String(dealerNotice._id)),account.id===applicant.id);
      assert.equal(visible.includes(String(privateCustomer._id)),account.id===customer.id);
      assert.equal(visible.includes(String(privateProvider._id)),account.id===provider.id);
    }
    assert.equal((await request(`/notifications/${privateCustomer._id}/read`,ordinary,"PUT",{})).status,404);
  });

  if (process.env.SELLO_HARDEN_BROWSER === "true") await t.test("hardening browser checks at desktop and mobile",{timeout:240000},async browserTest=>{
    const {preview}=await import("../../client/node_modules/vite/dist/node/index.js");
    const {chromium}=await import("playwright");const {fileURLToPath}=await import("node:url");
    const {mkdir,writeFile}=await import("node:fs/promises");const {tmpdir}=await import("node:os");const {join}=await import("node:path");
    const evidence=join(tmpdir(),`sello-hardening-${prefix}`);await mkdir(evidence,{recursive:true});
    const root=fileURLToPath(new URL("../../client/",import.meta.url)),previous=process.cwd();process.chdir(root);
    const vite=await preview({root,mode:"sandbox",preview:{host:"127.0.0.1",port:5261,strictPort:false,proxy:{"/api":{target:new URL(api).origin},"/socket.io":{target:new URL(api).origin,ws:true}}}});
    const origin=`http://127.0.0.1:${vite.httpServer.address().port}`;const browser=await chromium.launch({channel:"chrome"});const rows=[];
    browserTest.after(async()=>{await browser.close();vite.httpServer.closeAllConnections();await new Promise(resolve=>vite.httpServer.close(resolve));process.chdir(previous);await writeFile(join(evidence,"results.json"),JSON.stringify(rows,null,2));});
    const login=async(page,account,rememberMe)=>{
      await page.goto(origin+"/login");const consent=page.getByRole("button",{name:"Got it",exact:true});if(await consent.isVisible())await consent.click();
      await page.getByPlaceholder("Enter your email",{exact:true}).fill(account.email);await page.getByPlaceholder("Enter your password",{exact:true}).fill(localPassword);
      await page.getByRole("checkbox",{name:"Remember for 30 days",exact:true}).setChecked(rememberMe);
      await page.getByRole("button",{name:"Sign In",exact:true}).click();await page.waitForURL(account.role==="admin"?/\/admin\/dashboard/:/\/dealer\/dashboard/);
    };
    for(const width of [1366,390]) {
      await browserTest.test(`${width}: wrong-password feedback survives the auth mutation and a valid retry succeeds`,async()=>{
        const context=await browser.newContext({viewport:{width,height:900}});
        try {
          const page=await context.newPage();page.setDefaultTimeout(20000);await page.goto(origin+"/login");
          await page.getByPlaceholder("Enter your email",{exact:true}).fill(dealer.email);
          await page.getByPlaceholder("Enter your password",{exact:true}).fill("incorrect-local-password");
          const denied=page.waitForResponse(response=>new URL(response.url()).pathname==="/api/auth/login"&&response.status()===401);
          await page.getByRole("button",{name:"Sign In",exact:true}).click();await denied;
          await page.getByRole("alert").filter({hasText:"Invalid email or password"}).waitFor();
          assert.equal(await page.getByPlaceholder("Enter your email",{exact:true}).inputValue(),dealer.email);
          assert.equal(await page.getByText("Aborted",{exact:true}).count(),0);
          const screenshot=join(evidence,`login-error-${width}.png`);await page.screenshot({path:screenshot,fullPage:true});
          await page.getByPlaceholder("Enter your password",{exact:true}).fill(localPassword);
          await page.getByRole("button",{name:"Sign In",exact:true}).click();await page.waitForURL(/\/dealer\/dashboard/);
          const identity=await page.evaluate(async()=>{const r=await fetch("/api/users/me",{headers:{Authorization:`Bearer ${localStorage.getItem("token")}`}});return{id:(await r.json()).data?._id,status:r.status};});
          assert.deepEqual(identity,{id:dealer.id,status:200});rows.push({case:"login-error-and-retry",width,status:"PASS",screenshot});
        } finally {await context.close();}
      });
      await browserTest.test(`${width}: expired JWT refresh stays on dealer and Admin dashboards and remember-me cookie is preserved`,async()=>{
        for(const account of [dealer,admin]) {
        const context=await browser.newContext({viewport:{width,height:900}});
        try {
          const page=await context.newPage();page.setDefaultTimeout(20000);const rememberMe=width===390;
          await login(page,account,rememberMe);
          const cookie=(await context.cookies()).find(x=>x.name==="refreshToken");assert.ok(cookie);
          assert.ok(Math.abs(cookie.expires-Date.now()/1000-(rememberMe?30:7)*86400)<30,"UI remember-me sets the requested duration");
          const expired=expiredAccess(account);
          await page.evaluate(token=>localStorage.setItem("token",token),expired);
          await context.addCookies([{name:"token",value:expired,url:origin,httpOnly:true,sameSite:"Lax"}]);
          const refresh=page.waitForResponse(response=>new URL(response.url()).pathname==="/api/auth/refresh-token"&&response.status()===200);
          const dashboard=account.role==="admin"?"/admin/dashboard":"/dealer/dashboard?tab=membership";
          await page.goto(origin+dashboard);await refresh;
          await page.locator("h1:visible, h2:visible").first().waitFor();
          const identity=await page.evaluate(async()=>{const response=await fetch("/api/users/me",{headers:{Authorization:`Bearer ${localStorage.getItem("token")}`}});return{status:response.status,id:(await response.json()).data?._id};});
          assert.deepEqual(identity,{status:200,id:account.id});assert.equal(new URL(page.url()).pathname,new URL(origin+dashboard).pathname);
          const fresh=await page.evaluate(()=>localStorage.getItem("token"));assert.equal(jwt.verify(fresh,process.env.JWT_SECRET).id,account.id);
          const screenshot=join(evidence,`refresh-${account.role}-${width}.png`);await page.screenshot({path:screenshot,fullPage:true});rows.push({case:"expired-refresh",role:account.role,width,status:"PASS",screenshot});
        } finally {await context.close();}
        }
      });
      await browserTest.test(`${width}: Admin dry-run requires selected IDs and confirmation before creating a private profile`,async()=>{
        const target=await user(`browser-gap-${width}`);await currentMember(target);
        const context=await browser.newContext({viewport:{width,height:900}});
        try {
          const page=await context.newPage();page.setDefaultTimeout(20000);await login(page,admin,false);await page.goto(origin+"/admin/inspection-marketplace");
          await page.getByRole("button",{name:"Providers",exact:true}).click();
          await page.getByText("Eligible dealers missing an inspection profile",{exact:true}).click();
          const report=page.locator("details").filter({has:page.getByText("Eligible dealers missing an inspection profile",{exact:true})});
          await report.getByText(/dealer accounts scanned;/).waitFor();
          const select=page.getByRole("checkbox",{name:`Select dealer ${target.id}`,exact:true});
          await page.route("**/api/admin/inspection-marketplace/provider-gaps?**",async route=>{
            if(new URL(route.request().url()).searchParams.has("after"))await new Promise(resolve=>setTimeout(resolve,300));
            await route.continue();
          });
          for(let n=0;n<100&&await select.count()===0;n++) {
            const next=report.getByRole("button",{name:"Next report page",exact:true});assert.equal(await next.count(),1,"Target must occur in paginated report");
            const loaded=page.waitForResponse(response=>response.url().includes("/provider-gaps?")&&response.status()===200);await next.click();
            await report.getByText("Loading read-only gap report…",{exact:true}).waitFor();
            assert.equal(await report.getByText(/dealer accounts scanned;/).count(),0,"Previous-page results must not remain actionable while the next cursor loads");
            await loaded;await report.getByText(/dealer accounts scanned;/).waitFor();
          }
          await select.waitFor();assert.equal(await db.collection("inspectionproviders").countDocuments({owner:target._id}),0);
          const applyButton=report.getByRole("button",{name:"Create selected missing profiles",exact:true});assert.equal(await applyButton.isDisabled(),true);
          await select.check();assert.equal(await applyButton.isDisabled(),true);
          await report.getByRole("checkbox",{name:"I reviewed these dealer IDs and confirm creation of private, incomplete provider profiles.",exact:true}).check();assert.equal(await applyButton.isEnabled(),true);
          const applied=page.waitForResponse(response=>new URL(response.url()).pathname.endsWith("/provider-backfill")&&response.status()===200);
          await applyButton.click();const result=(await(await applied).json()).data;assert.equal(result.created,1);
          await report.getByText(/1 provider profiles created;/).waitFor();
          const profile=await db.collection("inspectionproviders").findOne({owner:target._id});assert.equal(profile.status,"pending");assert.equal(profile.setupComplete,false);
          assert.equal(await db.collection("auditlogs").countDocuments({target:target._id,"details.operation":"inspection_provider_backfill_created"}),1);
          const screenshot=join(evidence,`admin-backfill-${width}.png`);await page.screenshot({path:screenshot,fullPage:true});rows.push({case:"admin-backfill",width,status:"PASS",screenshot});
        } finally {await context.close();}
      });
    }
    console.log(`Hardening browser evidence: ${evidence}`);
  });

});
