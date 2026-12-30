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
  const { mkdtemp, mkdir: makeFolder, writeFile, rm: removeFolder } = await import("node:fs/promises"), { tmpdir } = await import("node:os"), { join: joinPath } = await import("node:path");
  const site = process.env.SELLO_SITE_DIR = await mkdtemp(joinPath(tmpdir(), "sello-site-")); t.after(() => removeFolder(site, { recursive: true, force: true }));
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
      ["auditlogs", { actor: { $in: users } }], ["securityevents", { userId: { $in: users } }], ["invites", { email: { $regex: `^${marker}` } }], ["bids", { bidder: { $in: users } }], ["bidauditlogs", { bidder: { $in: users } }], ["proxybids", { user: { $in: users } }],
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
  const user = (key, role="dealer") => insert("users", { name:`Hardening ${key}`, email:`${marker}.${key}@example.test`, role, status:"active", isEmailVerified:true, ...(role==="admin"&&{adminRole:"Owner"}) });
  const admin=await user("admin","admin"), dealer=await user("dealer"), other=await user("other"), customer=await user("customer","individual"), provider=await user("provider","individual"), ordinary=await user("ordinary","individual");
  const currentMember = owner => insert("businessmemberships", { owner: owner._id, kind:"dealer", name:"Eligible business", verification:"approved", membership:"enabled", startsAt:new Date(Date.now()-86400000), expiresAt:new Date(Date.now()+86400000) });
  // Only the Safepay network calls are replaced, and only while a test sets safepay.fake.
  const safepay={fake:null},gateway=await import("../services/safepayCheckout.js");
  await t.mock.module("../services/safepayCheckout.js",{namedExports:{...gateway,createSafepayCheckout:config=>safepay.fake||gateway.createSafepayCheckout(config)}});
  // The same for OpenAI: no test ever sends a real, paid request.
  const openai={fake:null,sent:[]},webFetch=(await import("node-fetch")).default;
  await t.mock.module("node-fetch",{defaultExport:async(url,options)=>{if(!String(url).startsWith("https://api.openai.com"))return webFetch(url,options);const body=JSON.parse(options.body);openai.sent.push({url:String(url),body});return openai.fake(String(url),body);}});
  const {app}=await import("../app.js"); http=app.listen(0,"127.0.0.1"); await once(http,"listening");
  const api=`http://127.0.0.1:${http.address().port}/api`;
  const bearer = account => jwt.sign({ id:account.id, type:"access" },process.env.JWT_SECRET);
  const request = (path, account, method="GET", body) => fetch(api+path,{method,headers:{...(account&&{Authorization:`Bearer ${bearer(account)}`}),...(body&&{"Content-Type":"application/json"}),"User-Agent":marker},body:body?JSON.stringify(body):undefined});
  const read = async (path, account) => {const response=await request(path,account);assert.equal(response.status,200);return(await response.json()).data;};
  const confirmation="CREATE_MISSING_INSPECTION_PROFILES";
  // A real small photo, and an upload service that keeps nothing.
  const photo=()=>new Blob([Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDACgcHiMeGSgjISMtKygwPGRBPDc3PHtYXUlkkYCZlo+AjIqgtObDoKrarYqMyP/L2u71////m8H////6/+b9//j/2wBDASstLTw1PHZBQXb4pYyl+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj/wAARCAAIAAgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAT/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCkBNKf/9k=","base64")],{type:"image/jpeg"});
  const withPhotos=async work=>{
    const { v2:cloudinary }=await import("cloudinary"),{ Writable }=await import("node:stream"),upload=cloudinary.uploader.upload_stream,kept={...cloudinary.config()},sent=[];
    cloudinary.config({cloud_name:"qa-cloud",api_key:"1",api_secret:"qa"});
    cloudinary.uploader.upload_stream=(options,done)=>new Writable({write(_c,_e,next){next();},final(next){next();sent.push(options);done(null,{public_id:`x${sent.length}`,secure_url:`https://res.cloudinary.com/qa-cloud/image/upload/v1/x${sent.length}.jpg`,version:1});}});
    try { return await work(sent); } finally { cloudinary.uploader.upload_stream=upload;cloudinary.config(kept); }
  };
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
  // These three groups test races of one staff member with large amounts. The approval limit has its own test below.
  const savedLimit=await db.collection("settings").findOne({key:"moneyApprovalLimit"});await db.collection("settings").deleteMany({key:"moneyApprovalLimit"});await db.collection("settings").insertOne({key:"moneyApprovalLimit",value:1e9});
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
    const approve = (who) => call(`/payments/admin/deposit/${deposit.id}`, who, "PUT", { action: "approve" }), secondAdmin = await user("deposit-second", "admin");
    const firstStep = await Promise.all(Array.from({ length: 5 }, () => approve(admin))); assert.equal(firstStep.filter((r) => r.status === 202).length, 1, JSON.stringify(firstStep.map((r) => r.status)));
    assert.equal((await approve(admin)).status, 403, "One person cannot confirm twice"); assert.equal((await wallet(two)).balance, start, "One confirmation moves no money");
    const approvals = await Promise.all(Array.from({ length: 5 }, () => approve(secondAdmin)));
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
      for (const who of [await person("money-norole", "admin", { adminRole: null }), manager, finance, writer, seller, ordinary, null]) {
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
      assert.ok(["deposit", "penalty", "buyerFee", "extension"].every((key) => !start[key].enabled) && !start.deductions.refundEnabled && !start.deductions.losingBidderEnabled); assert.deepEqual([start.buyerFee.amountPkr, start.buyerFee.enabled], [2000, false], "The proposed amount is shown, but it is off"); assert.equal(start.paymentHours, 48);
      const [plain, free] = await open([{}]), one = await bidder("money-one"), two = await bidder("money-two");
      const freeTerms = (await call(`/auctions/car/${free.id}`, null)).body.data.bidderTerms; assert.match(freeTerms.lines.join(" "), /No penalty is taken/); assert.equal(freeTerms.deposit, 0);
      await refused(400, /reason/, `${base}/deposit`, owner, "PUT", { enabled: true, mode: "fixed", fixedPkr: 50000 });
      for (const body of [{ enabled: true }, { enabled: true, mode: "fixed", fixedPkr: -5 }, { enabled: true, mode: "percent", percent: 101 }, { enabled: true, mode: "fixed", fixedPkr: 5, minPkr: 10, maxPkr: 5 }, { enabled: "yes", mode: "fixed", fixedPkr: 5 }]) assert.equal((await save("deposit", body)).status, 400);
      const types = (await ok(base, owner)).categories, off = types.map((category) => ({ category, enabled: false, fixedPkr: 1000 })), only = off.map((row) => row.category === "Bike" ? { ...row, enabled: true, fixedPkr: 7000 } : row), held = async (category, deposit) => (await ok(`${base}/preview`, owner, "POST", { vehicleValue: 2000000, category, deposit })).deposit;
      assert.equal((await save("deposit", { enabled: true, categories: off })).status, 400, "Every type is off"); assert.equal((await save("deposit", { enabled: true, categories: only.map((row) => ({ ...row, enabled: true, fixedPkr: null })) })).status, 400, "On without any amount");
      assert.deepEqual([await held("Bike", { categories: only }), await held("Car", { categories: only }), await held("Car", { mode: "fixed", fixedPkr: 9000, categories: [{ category: "Bike", enabled: false }] })], [7000, 0, 9000]);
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

  await db.collection("settings").deleteMany({key:"moneyApprovalLimit"});if(savedLimit)await db.collection("settings").insertOne(savedLimit);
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

  // ---- Admin Panel, wallet, content, inspection and estimator rules (26 December 2026) ----
  const owner=await insert("users",{name:"Hardening owner",email:`${marker}.chief@example.test`,role:"admin",adminRole:"Owner",status:"active",isEmailVerified:true});
  const staff=async(key,adminRole)=>insert("users",{name:`Hardening ${key}`,email:`${marker}.st-${key}@example.test`,role:"admin",adminRole,status:"active",isEmailVerified:true,permissions:{}});
  const manager=await staff("manager","Admin Manager"),finance=await staff("finance","Finance Manager"),finance2=await staff("finance2","Finance Manager"),moderator=await staff("moderator","Listings Moderator"),writer=await staff("writer","Content Writer");
  const roleless=await insert("users",{name:"Hardening no role",email:`${marker}.norole@example.test`,role:"admin",status:"active",isEmailVerified:true});
  const answer=async(path,account,method,body,headers)=>{const response=await fetch(api+path,{method:method||"GET",headers:{Authorization:`Bearer ${bearer(account)}`,"Content-Type":"application/json","User-Agent":marker,...headers},body:body?JSON.stringify(body):undefined});return{status:response.status,...(await response.json().catch(()=>({})))};};
  const {default:Role}=await import("../models/roleModel.js");
  await (await import("../controllers/roleController.js")).initializeRoles?.();
  const roleId=async name=>String((await Role.findOne({name}))._id);

  await t.test("staff cannot raise their own rights, and an Admin account without a role has none",async()=>{
    for(const [who,target,role] of [[manager,manager,"Owner"],[manager,writer,"Owner"],[manager,writer,"Finance Manager"],[roleless,roleless,"Owner"],[finance,finance,"Owner"]])
      assert.equal((await answer(`/roles/assign/${target.id}`,who,"PUT",{roleId:await roleId(role),reason:"Trying to get more rights"})).status,403,`${who.name} to ${role}`);
    assert.equal((await answer("/roles/invite",manager,"POST",{fullName:"X",email:`${marker}.invite@example.test`,role:"Owner",roleId:await roleId("Owner")})).status,403);
    for(const path of ["/admin/users","/admin/dashboard","/payments/admin/wallets","/settings"]) assert.equal((await answer(path,roleless)).status,403,path);
    assert.equal((await db.collection("users").findOne({_id:writer._id})).adminRole,"Content Writer");
    assert.notEqual((await answer(`/admin/users/${owner.id}`,manager,"DELETE")).status,200);
    assert.equal((await db.collection("users").findOne({_id:owner._id})).status,"active");
  });

  await t.test("the server checks staff rights on every area, not only the menu",async()=>{
    for(const [who,method,path] of [[writer,"GET","/admin/users"],[writer,"GET","/payments/admin/wallets"],[writer,"GET","/settings"],[moderator,"PUT",`/auctions/admin/${owner.id}/end`],[moderator,"GET","/payments/admin/wallets"],[finance,"GET","/roles/staff"],[finance,"POST","/billing/promotions"],[customer,"GET","/admin/users"],[customer,"GET","/admin/audit-logs"]])
      assert.equal((await answer(path,who,method,method==="GET"?undefined:{})).status,403,`${who.name} ${method} ${path}`);
    assert.equal((await answer("/roles/staff",manager)).status,200);assert.equal((await answer("/payments/admin/wallets",finance)).status,200);
  });

  await t.test("wallet changes need a reason and a second person, never the own wallet, and are fully recorded",async()=>{
    const path=`/payments/admin/wallet/${ordinary.id}`,change={type:"credit",amount:700,reason:"Correction after a failed top up"};
    assert.equal((await answer(`/payments/admin/wallet/${finance.id}`,finance,"PUT",change)).status,403);
    assert.equal((await answer(path,finance,"PUT",{type:"credit",amount:700})).status,400);
    const asked=await answer(path,finance,"PUT",change);assert.equal(asked.status,202);assert.equal(asked.pendingApproval,true);
    assert.equal((await db.collection("wallets").findOne({user:ordinary._id}))?.balance||0,0);
    const decide=`/payments/admin/wallet-adjustments/${asked.data.adjustment._id}`;
    assert.equal((await answer(decide,finance,"PUT",{action:"approve"})).status,403);
    assert.equal((await answer(decide,finance2,"PUT",{action:"approve"})).status,200);assert.equal((await answer(decide,finance2,"PUT",{action:"approve"})).status,409);
    assert.equal((await db.collection("wallets").findOne({user:ordinary._id})).balance,700);
    const row=await db.collection("wallettransactions").findOne({user:ordinary._id});
    assert.equal(String(row.actor),finance.id);assert.equal(String(row.approvedBy),finance2.id);assert.equal(row.reason,change.reason);assert.equal(row.amount,700);
    const log=await db.collection("auditlogs").find({actor:{$in:[finance._id,finance2._id]},action:"financial_access"}).toArray();assert.equal(log.length,2);
    await db.collection("walletadjustments").deleteMany({user:ordinary._id});
  });

  await t.test("independent review: Owners, invitations, deposits and refunds cannot be bypassed",async()=>{
    const account=who=>db.collection("users").findOne({_id:who._id}), money=async who=>(await db.collection("wallets").findOne({user:who._id}))?.balance||0;
    const rooms=[],oldIo=app.get("io");app.set("io",{in:room=>({disconnectSockets:()=>rooms.push(room)}),to:()=>({emit(){}}),emit(){}});
    try {
      // 1. A staff account never becomes a dealer, so an Owner cannot be demoted, suspended or verified through customer screens.
      for(const [path,body] of [[`/admin/dealers/${owner.id}/verify`,{}],[`/admin/dealers/${owner.id}/verify`,{verified:false}],[`/admin/auction-access/review/${owner.id}`,{type:"dealer",action:"approve"}],[`/admin/users/${owner.id}/verify`,{}],[`/admin/users/${owner.id}`,{status:"suspended"}]])
        assert.equal((await answer(path,manager,"PUT",body)).status,403,path);
      assert.deepEqual([(await account(owner)).role,(await account(owner)).status],["admin","active"]);
      const closing=await insert("accountdeletionrequests",{user:owner._id,reason:"QA",status:"pending",createdAt:new Date()});
      assert.equal((await answer(`/account-deletion/admin/review/${closing.id}`,manager,"PUT",{status:"approved"})).status,409);assert.equal((await account(owner)).deletedAt||null,null);

      // 2 and 3. Another person's invitation link is not shown, and rights hidden in an edit are still seen.
      const financeRole=await roleId("Finance Manager"),writerRole=await roleId("Content Writer"),mail=key=>`${marker}.${key}@example.test`;
      const sent=await answer("/roles/invite",owner,"POST",{fullName:"New finance",email:mail("inv-finance"),role:"Finance Manager",roleId:financeRole});assert.equal(sent.status,201,sent.message);
      const plain=await answer("/roles/invite",owner,"POST",{fullName:"New writer",email:mail("inv-writer"),role:"Content Writer",roleId:writerRole});assert.equal(plain.status,201);
      const seen=async who=>(await answer("/roles/invites/all",who)).data.find(row=>row.email===mail("inv-finance"));
      assert.equal((await seen(manager)).token,undefined);assert.ok((await seen(owner)).token);
      const edit=(id,body)=>answer(`/roles/invites/${id}`,manager,"PUT",body),saved=id=>db.collection("invites").findOne({_id:new mongoose.Types.ObjectId(id)});
      assert.equal((await edit(plain.data.invite._id,{roleId:financeRole,permissions:{managePayments:false,manageCommission:false,viewFinancialReports:false}})).status,403);
      assert.equal((await edit(sent.data.invite._id,{roleId:writerRole})).status,403,"A more senior invitation is not changed by a junior");
      assert.equal(String((await saved(plain.data.invite._id)).roleId),writerRole);
      const renamed=await edit(plain.data.invite._id,{fullName:"New writer two"});assert.equal(renamed.status,200,renamed.message);assert.equal(String((await saved(plain.data.invite._id)).invitedBy),manager.id,"The editor answers for the invitation");
      assert.equal((await answer(`/roles/invites/${sent.data.invite._id}/resend`,manager,"POST",{})).status,403);
      const kept=(await saved(plain.data.invite._id)).token;assert.equal((await answer(`/roles/invites/${plain.data.invite._id}`,owner,"PUT",{roleId:financeRole})).status,200);
      assert.notEqual((await saved(plain.data.invite._id)).token,kept);assert.equal((await answer(`/roles/invite/${kept}/accept`,manager,"POST",{password:"Fixture-only-123!"})).status,404,"A link from before the change does not open the new rights");

      // 9 and 10. A junior cannot take rights from a senior, use a deleted role, or copy a standard role name.
      assert.equal((await answer(`/roles/assign/${finance2.id}`,manager,"PUT",{roleId:writerRole,reason:"QA demotion"})).status,403);
      assert.equal((await answer("/roles/invite",manager,"POST",{fullName:"Q",email:finance2.email,role:"Content Writer",roleId:writerRole})).status,403);assert.equal((await account(finance2)).adminRole,"Finance Manager");
      assert.equal((await answer("/roles",owner,"POST",{name:`decoy ${prefix}`,displayName:"Finance Manager",accessLevel:"MEDIUM",purpose:"QA",permissions:{}})).status,400);
      const old=await insert("roles",{name:`old ${prefix}`,displayName:"Finance Manager",accessLevel:"MEDIUM",purpose:"QA",permissions:{},isActive:false,isPreset:false},true);
      assert.equal((await answer("/roles/invite",manager,"POST",{fullName:"Q",email:writer.email,role:"Custom",roleId:old.id})).status,400);assert.equal((await account(writer)).adminRole,"Content Writer");

      // 4. A list instead of a word is not a refund decision, and the money check always runs.
      await insert("wallets",{user:other._id,balance:9000,totalBidHeld:0,isActive:true});const refund=await insert("refundrequests",{user:other._id,amount:5000,platformFee:0,platformFeePercent:0,netRefund:5000,type:"withdrawal",reason:"QA",status:"pending",history:[],createdAt:new Date()});
      for(const action of [["process"],["approve"],{process:1},null])assert.equal((await answer(`/payments/admin/refund/${refund.id}`,finance,"PUT",{action,paymentMethod:"cash"})).status,400);
      assert.equal((await db.collection("refundrequests").findOne({_id:refund._id})).status,"pending");assert.equal(await money(other),9000);

      // 5. A cash deposit and a token payment need two staff members. The first one moves no money.
      const cash=await insert("deposits",{user:other._id,amount:50000,method:"cash_office",transactionId:"",status:"pending",createdAt:new Date()}),token=await insert("tokenpayments",{user:other._id,amount:10000,paymentMethod:"jazzcash",transactionId:`${prefix}TOKEN`,status:"pending",createdAt:new Date()});
      const both=[[`/payments/admin/deposit/${cash.id}`,"approve",finance,finance2],[`/auctions/admin/token-payments/${token.id}`,"verify",finance,finance2]];let expected=9000;
      for(const [path,action,one,two] of both){
        const first=await answer(path,one,"PUT",{action});assert.equal(first.status,202,`${path} ${first.message}`);assert.equal(first.pendingApproval,true);assert.equal(await money(other),expected);
        assert.equal((await answer(path,one,"PUT",{action})).status,403);assert.equal(await money(other),expected);
        const done=await Promise.all([1,2,3].map(()=>answer(path,two,"PUT",{action})));assert.equal(done.filter(r=>r.status===200).length,1,JSON.stringify(done.map(r=>[r.status,r.message])));
        expected+=path.includes("token")?10000:50000;assert.equal(await money(other),expected);
      }

      // A confirmation from someone who was suspended since then does not count, and customers do not see staff names.
      const third=await staff("finance3","Finance Manager"),again=await insert("deposits",{user:other._id,amount:400,method:"cash_office",transactionId:"",status:"pending",createdAt:new Date()}),confirm=who=>answer(`/payments/admin/deposit/${again.id}`,who,"PUT",{action:"approve"});
      assert.equal((await confirm(third)).status,202);await db.collection("users").updateOne({_id:third._id},{$set:{status:"suspended"}});assert.equal((await confirm(finance2)).status,202,"The count starts again");assert.equal(await money(other),expected);assert.equal((await confirm(finance)).status,200);
      assert.doesNotMatch(JSON.stringify((await answer("/payments/deposits",other)).data),/firstApproval|Hardening finance/);

      // Own payments outside the wallet, and rights that were saved on an account without a role.
      const ownOrder=await insert("paymentorders",{type:"featured_listing",buyer:finance._id,status:"manual_review",amountPaisas:100,manualPayment:{method:"bank_transfer"},createdAt:new Date()});assert.equal((await answer(`/billing/admin/featured-orders/${ownOrder.id}/review`,finance,"PATCH",{action:"approve",reason:"QA"})).status,403);
      await db.collection("users").updateOne({_id:roleless._id},{$set:{permissions:{managePayments:true,viewListings:true}}});assert.equal((await answer("/payments/admin/wallets",roleless)).status,403);

      // 6. An Admin account without a role reaches nothing, also where only "is this an Admin" was asked before.
      const chat=await insert("chats",{participants:[other._id,owner._id],chatType:"support",isActive:true,status:"open",createdAt:new Date()});
      for(const [method,path] of [["GET",`/support-chat/${chat.id}/messages`],["GET","/support-chat/my-chats"],["DELETE",`/blogs/comments/${chat.id}`],["GET",`/auctions/my/submissions/by-car/${chat.id}`],["PATCH",`/inspection-marketplace/provider/bookings/${chat.id}/cancel`],["GET","/payments/wallet"]])
        assert.equal((await answer(path,roleless,method,method==="GET"?undefined:{reason:"QA"})).status,403,`${method} ${path}`);
      assert.equal((await answer("/users/me",roleless)).status,200,"The own profile still opens");
      assert.equal((await answer(`/support-chat/${chat.id}/messages`,writer)).status,403,"A role without support rights cannot read support chats");assert.equal((await answer(`/support-chat/${chat.id}/messages`,manager)).status,200);

      // 7. A suspended or changed staff member loses the live connection at once.
      const leaving=await staff("leaving","Content Writer");assert.equal((await answer(`/roles/staff/${leaving.id}/status`,owner,"PUT",{status:"suspended",reason:"QA suspension"})).status,200);assert.ok(rooms.includes(`user:${leaving.id}`));

      // 8. Inspection payouts: a finance right is needed and nobody decides on their own payout.
      const payout=who=>insert("wallettransactions",{user:who._id,type:"inspection_withdrawal",amount:-100,balance:0,status:"pending",inspectionPayout:{key:`${prefix}${who.id}`,state:"requested",destination:"QA"},createdAt:new Date()}),decide=(row,who)=>answer(`/admin/inspection-marketplace/withdrawals/${row.id}`,who,"PATCH",{action:"rejected",reason:"QA"});
      const own=await payout(finance);assert.equal((await decide(own,finance)).status,403);assert.equal((await decide(own,manager)).status,403);
      assert.equal((await db.collection("wallettransactions").findOne({_id:own._id})).inspectionPayout.state,"requested");

      // Owners who suspend each other at the same moment never leave SELLO without one.
      const extra=await insert("users",{name:"Hardening second owner",email:mail("chief2"),role:"admin",adminRole:"Owner",status:"active",isEmailVerified:true}),others=await db.collection("users").find({role:"admin",status:"active",adminRole:{$in:["Owner","Super Admin"]},_id:{$nin:[owner._id,extra._id]}}).project({_id:1}).toArray(),hidden=others.map(row=>row._id);
      await db.collection("users").updateMany({_id:{$in:hidden}},{$set:{status:"inactive"}});
      try{
        await Promise.all([[owner,extra],[extra,owner]].map(([who,target])=>answer(`/roles/staff/${target.id}/status`,who,"PUT",{status:"suspended",reason:"QA at the same time"})));
        assert.ok(await db.collection("users").countDocuments({role:"admin",status:"active",adminRole:"Owner"})>=1);
      }finally{await db.collection("users").updateMany({_id:{$in:[...hidden,owner._id]}},{$set:{status:"active"}});}
    } finally { app.set("io",oldIo); }
  });

  await t.test("public figures follow registrations, listings, sales and paid auctions by themselves",async()=>{
    const {readPublicSiteStats}=await import("../services/publicSiteStats.js"),count=async()=>{const s=await readPublicSiteStats();return [s.registeredUsers,s.activeListings,s.carsSold,s.verifiedDealers];};
    const from=async start=>(await count()).map((value,i)=>value-start[i]);let start=await count();
    const person=async(key,role,extra={})=>insert("users",{name:`Figure ${key}`,email:`${marker}.fig-${key}@example.test`,role,status:"active",...extra},true);
    const seller=await person("seller","individual");await person("dealer","dealer",{dealerInfo:{verified:true}});await person("off","individual",{status:"suspended"});await person("staff","admin",{adminRole:"Owner"});
    assert.deepEqual(await from(start),[2,0,0,1],"Staff and suspended accounts do not count");
    start=await count();const car=(extra={})=>insert("cars",{postedBy:seller._id,title:"Figure car",make:"Toyota",model:"Figure",year:2020,price:2000000,city:"Okara",vehicleType:"Car",status:"active",isApproved:true,...extra},true);
    const direct=await car(),auctioned=await car();await car({isApproved:false});await car({status:"deleted"});await car({status:"expired"});assert.deepEqual(await from(start),[0,2,0,0]);
    assert.equal((await answer(`/cars/${direct.id}/sold`,seller,"PUT",{isSold:true})).status,200);assert.deepEqual(await from(start),[0,1,1,0]);
    assert.equal((await answer(`/cars/${direct.id}/sold`,seller,"PUT",{isSold:false})).status,200);assert.deepEqual(await from(start),[0,2,0,0],"A cancelled sale is not a sale");

    // An auction win is not a sale. The vehicle is sold when it is paid and released to the buyer.
    const sale=await insert("auctions",{title:`Figures ${prefix}`,status:"completed",startTime:new Date(0),endTime:new Date(0),createdBy:admin._id}),lot=await insert("auctioncars",{auction:sale._id,car:auctioned._id,startingBid:50000,finalPrice:90000,status:"sold",winner:customer._id,submittedBy:seller._id});
    const escrow=await insert("escrows",{auctionCar:lot._id,buyer:customer._id,amount:90000,amountDue:0,paidAt:new Date(),status:"in_escrow",paymentDeadline:new Date(Date.now()+9e6)});assert.deepEqual(await from(start),[0,2,0,0]);
    assert.equal((await answer(`/auctions/admin/escrow/${escrow.id}`,admin,"PUT",{status:"released"})).status,200);assert.deepEqual(await from(start),[0,1,1,0]);
    const listing=await db.collection("cars").findOne({_id:auctioned._id});assert.deepEqual([listing.status,listing.isSold,Boolean(listing.soldAt)],["sold",true,true]);
    // The same sale from an older version, where the listing was not marked, counts once and not as an active listing.
    await db.collection("cars").updateOne({_id:auctioned._id},{$set:{status:"active",isSold:false}});assert.deepEqual(await from(start),[0,1,1,0]);
    await insert("listinghistories",{oldListingId:direct._id,title:"Archived sale",finalStatus:"sold",isAutoDeleted:true},true);assert.deepEqual(await from(start),[0,1,2,0],"An archived sale stays in the figure");
    // Cities come from active listings only. Reviews come from the reviews that are published on the site.
    const figures=await readPublicSiteStats(),place=await car({city:`Qacity ${prefix}`}),also=await car({city:` qacity ${prefix} `});assert.equal((await readPublicSiteStats()).listingCities,figures.listingCities+1,"One city in two spellings counts once");
    await db.collection("cars").updateMany({_id:{$in:[place._id,also._id]}},{$set:{status:"expired"}});assert.equal((await readPublicSiteStats()).listingCities,figures.listingCities);
    const review=await insert("testimonials",{name:"Figure review",text:"Good",rating:5,isActive:true},true);await insert("testimonials",{name:"Figure hidden",text:"Hidden",rating:1,isActive:false},true);assert.equal((await readPublicSiteStats()).publishedReviews,figures.publishedReviews+1);
    await db.collection("testimonials").updateOne({_id:review._id},{$set:{isActive:false}});assert.equal((await readPublicSiteStats()).publishedReviews,figures.publishedReviews);
  });

  await t.test("above PKR 100,000 two people are needed for refunds, sale payments and payouts, and always to add money",async()=>{
    const {needsSecondPerson,moneyApprovalLimit}=await import("../services/staffControls.js"),keep=await db.collection("settings").findOne({key:"moneyApprovalLimit"});await db.collection("settings").deleteMany({key:"moneyApprovalLimit"});
    try {
      assert.equal(await moneyApprovalLimit(),100000);assert.deepEqual([await needsSecondPerson(99999),await needsSecondPerson(100000),await needsSecondPerson(100001)],[false,false,true]);
      const one=await staff("limit-one","Finance Manager"),two=await staff("limit-two","Finance Manager"),payer=await user("limit-payer","individual");await insert("wallets",{user:payer._id,balance:900000,totalBidHeld:0,totalDeposited:900000,isActive:true});
      const balance=async()=>(await db.collection("wallets").findOne({user:payer._id})).balance;
      // Token refunds
      const token=async(amount,n)=>{const row=await insert("tokenpayments",{user:payer._id,amount,paymentMethod:"jazzcash",transactionId:`${prefix}lim${n}`,status:"verified",walletCreditedAt:new Date()});await insert("wallettransactions",{user:payer._id,type:"token_deposit",amount,reference:row._id,referenceModel:"TokenPayment"});return row;},back=(row,who)=>answer(`/auctions/admin/token-refund/${row.id}`,who,"PUT");
      const small=await token(100000,1),large=await token(100001,2);
      assert.equal((await back(small,one)).status,200);assert.equal(await balance(),800000);
      assert.equal((await back(large,one)).status,202);assert.equal((await back(large,one)).status,403);assert.equal(await balance(),800000,"No money moved");
      await db.collection("users").updateOne({_id:one._id},{$set:{status:"suspended"}});assert.equal((await back(large,two)).status,202,"The confirmation of a suspended person does not count");await db.collection("users").updateOne({_id:one._id},{$set:{status:"active"}});
      assert.equal((await back(large,one)).status,200);assert.equal(await balance(),699999);
      // Sale payments
      const release=async(amount)=>{const row=await insert("escrows",{auctionCar:id(),buyer:payer._id,amount,amountDue:0,paidAt:new Date(),status:"in_escrow",paymentDeadline:new Date(Date.now()+9e6)});return who=>answer(`/auctions/admin/escrow/${row.id}`,who,"PUT",{status:"refunded"});};
      const edge=await release(100000),above=await release(100001);assert.equal((await edge(one)).status,200);assert.equal((await above(one)).status,202);assert.equal((await above(one)).status,403);assert.equal((await above(two)).status,200);
      // Adding money by hand needs two people at every amount.
      const before=await balance();assert.equal((await answer(`/payments/admin/wallet/${payer.id}`,one,"PUT",{type:"credit",amount:10,reason:"Correction after a call"})).status,202);assert.equal(await balance(),before);
    } finally { await db.collection("settings").deleteMany({key:"moneyApprovalLimit"});if(keep)await db.collection("settings").insertOne(keep); }
  });

  await t.test("the emailed sign-in code is mandatory for staff on the live server",async()=>{
    const {staffLoginCodeOn}=await import("../services/staffControls.js"),keep={...process.env},agent=await staff("code-agent","Support Agent");
    try {
      process.env.NODE_ENV="production";process.env.ENABLE_EMAIL_NOTIFICATIONS="false";delete process.env.STAFF_LOGIN_CODE;assert.equal(await staffLoginCodeOn(),true,"A missing email setup never opens the panel");
      const login=async()=>{const r=await request("/auth/login",null,"POST",{email:`${marker}.st-code-agent@example.test`,password:"Code-pass-123"});return{status:r.status,...(await r.json())};};await db.collection("users").updateOne({_id:agent._id},{$set:{password:await (await import("bcrypt")).default.hash("Code-pass-123",4)}});
      const refused=await login();assert.equal(refused.status,503);assert.equal(refused.data?.token,undefined);
      for(let i=0;i<4;i++)await login();const stopped=await login();assert.equal(stopped.status,429,"Five unused codes in an hour");
      assert.equal((await answer("/auth/staff-login-code",admin,"PUT",{enabled:false})).status,400);assert.equal(await staffLoginCodeOn(),true);
      process.env.STAFF_LOGIN_CODE="off";assert.equal(await staffLoginCodeOn(),false,"The way back in is only on the server");
    } finally { for(const key of ["NODE_ENV","ENABLE_EMAIL_NOTIFICATIONS","STAFF_LOGIN_CODE"])if(keep[key]===undefined)delete process.env[key];else process.env[key]=keep[key]; }
  });

  await t.test("a fee, deposit or penalty with a later start date does not reach auctions that open before it",async()=>{
    const {currentAuctionPolicy}=await import("../services/auctionFinance.js"),rows=db.collection("auctionfinancesettings"),keep=await rows.find({}).toArray();
    const put=async(date)=>{await rows.deleteMany({});await rows.insertOne({key:"auction",version:1,deposit:{enabled:true,mode:"fixed",fixedPkr:5000,categories:[]},penalty:{enabled:true,mode:"full",selloSharePercent:50},buyerFee:{enabled:true,amountPkr:2000,effectiveFrom:date},deductions:{}});return currentAuctionPolicy();};
    try { assert.equal((await put(new Date(Date.now()+864e5))).buyerFee.enabled,false);const now=await put(new Date(Date.now()-864e5));assert.deepEqual([now.buyerFee.enabled,now.deposit.enabled,now.penalty.enabled],[true,true,true]);
      await rows.updateOne({key:"auction"},{$set:{"deposit.effectiveFrom":new Date(Date.now()+864e5)}});const later=await currentAuctionPolicy();assert.deepEqual([later.deposit.enabled,later.penalty.enabled],[false,false],"No penalty without a deposit"); }
    finally { await rows.deleteMany({});if(keep.length)await rows.insertMany(keep); }
  });

  await t.test("a won vehicle is shown as Sale in progress and is sold only after the release",async()=>{
    const engine=await import("../services/auctionEngine.js"),{logWalletTxn}=await import("../services/auctionHolds.js"),{readPublicSiteStats}=await import("../services/publicSiteStats.js"),{runAuctionLifecycle}=await import("../controllers/auctionController.js");
    const seller=await insert("users",{name:"Progress seller",email:`${marker}.prog-seller@example.test`,role:"individual",status:"active"},true),buyer=await user("prog-buyer","individual");await insert("wallets",{user:buyer._id,balance:0,totalBidHeld:240000,totalDeposited:240000,isActive:true});
    const sale=await insert("auctions",{title:`Progress ${prefix}`,status:"live",startTime:new Date(0),endTime:new Date(Date.now()+9e6),createdBy:admin._id}),active=async()=>(await readPublicSiteStats()).activeListings;
    const win=async()=>{const car=await insert("cars",{postedBy:seller._id,title:"Progress car",make:"Toyota",model:"Progress",year:2021,price:80000,city:"Okara",vehicleType:"Car",status:"active",isApproved:true},true);
      const lot=await insert("auctioncars",{auction:sale._id,car:car._id,startingBid:50000,currentBid:80000,currentBidder:buyer._id,status:"live",submittedBy:seller._id});await insert("bids",{auctionCar:lot._id,auction:sale._id,bidder:buyer._id,amount:80000,isWinning:true,bidType:"online"});
      const before=await active();assert.equal((await engine.settleLot(lot._id,{logWalletTxn})).sold,true);return{car,lot,before,escrow:await db.collection("escrows").findOne({auctionCar:lot._id})};};
    const now=async car=>{const row=await db.collection("cars").findOne({_id:car._id});return[row.status,Boolean(row.isSold),row.saleInProgress===true];},put=(escrow,status)=>answer(`/auctions/admin/escrow/${escrow._id}`,admin,"PUT",{status});
    const shown=async car=>{const r=await request(`/cars/${car.id}`);return(await r.json()).data;};

    const won=await win();assert.deepEqual(await now(won.car),["active",false,true]);assert.equal(await active(),won.before-1,"It is not an available listing any more");assert.equal((await shown(won.car)).saleInProgress,true);
    // A removed listing in the viewing history must not break the recommendations, and a sale in progress is not recommended.
    const other=await insert("cars",{postedBy:seller._id,title:"Progress other",make:"Toyota",model:"Progress",year:2021,price:80000,city:"Okara",vehicleType:"Car",status:"active",isApproved:true,isBoosted:true,boostPriority:9999},true);await insert("recentlyvieweds",{user:customer._id,car:id(),viewedAt:new Date()},true);await insert("recentlyvieweds",{user:customer._id,car:other._id,viewedAt:new Date()},true);
    const advised=await answer("/recommendations/recommended",customer,"GET");assert.equal(advised.status,200);assert.equal(advised.data.some(x=>x._id===won.car.id),false);
    // Nobody can offer it, sell it, delete it or start a purchase chat while the sale is open.
    assert.equal((await answer(`/cars/${won.car.id}/sold`,seller,"PUT",{isSold:true})).status,409);assert.equal((await answer(`/cars/${won.car.id}/relist`,seller,"POST")).status,409);assert.equal((await answer(`/cars/${won.car.id}`,seller,"DELETE")).status,409);
    assert.equal((await answer(`/car-chat/car/${won.car.id}`,customer,"POST")).status,409);
    await db.collection("cars").updateOne({_id:won.car._id},{$unset:{saleInProgress:1}});await runAuctionLifecycle({});assert.deepEqual(await now(won.car),["active",false,true],"The two-minute job repairs a missing mark");
    const mine=(await answer("/cars/my/listings?status=in_progress",seller,"GET"));assert.deepEqual([mine.data.stats.in_progress,mine.data.cars.map(x=>x._id)],[1,[won.car.id]],"The seller finds it under Sale in progress");
    if(won.escrow.status==="pending")assert.equal((await put(won.escrow,"in_escrow")).status,200);
    assert.equal((await put(won.escrow,"disputed")).status,200);assert.deepEqual(await now(won.car),["active",false,true]);
    assert.equal((await put(won.escrow,"released")).status,200);assert.deepEqual(await now(won.car),["sold",true,false]);assert.equal((await answer(`/cars/${won.car.id}/relist`,seller,"POST")).status<500,true);

    // A returned sale and an unpaid sale follow the existing rule: the listing is available again.
    const returned=await win();assert.equal((await put(returned.escrow,"refunded")).status,200);assert.deepEqual(await now(returned.car),["active",false,false]);assert.equal(await active(),returned.before);
    const unpaid=await win();await db.collection("escrows").updateOne({_id:unpaid.escrow._id},{$set:{status:"pending",amountDue:80000,paidAt:null,paymentDeadline:new Date(Date.now()-1000)}});await engine.processExpiredEscrows({});
    assert.equal((await db.collection("escrows").findOne({_id:unpaid.escrow._id})).status,"expired");assert.deepEqual(await now(unpaid.car),["active",false,false]);
  });

  await t.test("Safepay refunds of staff follow the PKR 100,000 rule and are requested once",async()=>{
    const keys=["SAFEPAY_SANDBOX_ENABLED","SAFEPAY_SANDBOX_SECRET_KEY","SAFEPAY_SANDBOX_PUBLIC_KEY","SAFEPAY_SANDBOX_WEBHOOK_SECRET","SAFEPAY_SANDBOX_INTENT","SAFEPAY_SANDBOX_RETURN_URL"],keep=keys.map(key=>process.env[key]),asked=[];
    const limit=await db.collection("settings").findOne({key:"moneyApprovalLimit"});await db.collection("settings").deleteMany({key:"moneyApprovalLimit"});
    keys.forEach((key,i)=>{process.env[key]=["true","k".repeat(40),"p".repeat(40),"w".repeat(64),"CYBERSOURCE","http://localhost:5173/profile"][i];});
    safepay.fake={requestFullRefund:async order=>{asked.push(String(order._id));},fetchTracker:async token=>{const order=await db.collection("paymentorders").findOne({safepayTracker:token});return{token,environment:"sandbox",mode:"payment",state:"TRACKER_ENDED",purchase_totals:{quote_amount:{amount:order.amountPaisas,currency:"PKR"}}};}};
    try {
      const one=await staff("safe-one","Finance Manager"),two=await staff("safe-two","Finance Manager"),payer=await user("safe-payer","individual");let n=0;
      const order=(type,target,pkr,extra={})=>insert("paymentorders",{buyer:payer._id,type,target,product:id(),amountPaisas:pkr*100,currency:"PKR",productSnapshot:{name:"QA"},idempotencyKey:`${prefix}safe${++n}`,status:"paid",safepayTracker:`track_${prefix}_${n}`,safepayEnvironment:"sandbox",...extra});
      const cancelled=async pkr=>{const bookingId=id(),row=await order("inspection_booking",bookingId,pkr);await db.collection("marketplaceinspectionbookings").insertOne({_id:bookingId,customer:payer._id,provider:id(),service:id(),mode:"onsite",status:"cancelled",startsAt:new Date(),endsAt:new Date(),occupiedUntil:new Date(),order:row._id,cancellation:{refundRequired:true,at:new Date()},idempotencyKey:String(bookingId)});if(!owned.has("marketplaceinspectionbookings"))owned.set("marketplaceinspectionbookings",[]);owned.get("marketplaceinspectionbookings").push(bookingId);return{row,ask:who=>answer(`/admin/inspection-marketplace/bookings/${bookingId}/refund`,who,"POST"),manual:(who,body)=>answer(`/admin/inspection-marketplace/bookings/${bookingId}/manual-refund`,who,"PUT",body)};};
      const member=async pkr=>{const row=await order("business_membership",id(),pkr);return{row,ask:who=>answer(`/admin/business-membership/orders/${row.id}/refund`,who,"POST",{reason:"The application was refused"})};};
      for(const make of [member,cancelled]) {
        const edge=await make(100000),above=await make(100001);
        const small=await edge.ask(one);assert.equal(small.status,202,small.message);assert.equal(asked.filter(x=>x===edge.row.id).length,1,"One person for exactly 100,000");assert.equal((await edge.ask(two)).status,409);assert.equal(asked.filter(x=>x===edge.row.id).length,1,"Never asked twice");
        const first=await above.ask(one);assert.equal(first.status,202);assert.equal(first.data.status,"waiting");assert.match(first.data.message,/No money has moved/);assert.equal((await above.ask(one)).status,403);assert.equal(asked.includes(above.row.id),false);
        await db.collection("users").updateOne({_id:one._id},{$set:{status:"suspended"}});assert.equal((await above.ask(two)).data.status,"waiting","The first person was suspended");await db.collection("users").updateOne({_id:one._id},{$set:{status:"active"}});
        const race=await Promise.all([above.ask(one),above.ask(one),above.ask(one)]);assert.equal(race.filter(r=>r.status===202).length,1,JSON.stringify(race.map(r=>[r.status,r.message])));assert.equal(asked.filter(x=>x===above.row.id).length,1);
      }
      for(const operation of ["membership_refund_first_confirmation","inspection_refund_first_confirmation"])assert.ok(await db.collection("auditlogs").findOne({"details.operation":operation,actor:one._id}),operation);
      // The refund that a customer chooses needs no staff member, is asked once and is recorded once.
      const own=await cancelled(250000),choose=async(who=payer)=>answer(`/inspection-marketplace/bookings/${own.row.target}/resolution`,who,"POST",{choice:"refund"}),count=row=>asked.filter(x=>x===row.id).length;
      assert.equal((await choose(customer)).status,409,"Only the customer of the booking can choose");assert.equal((await choose()).data.refund,"pending");await choose();await choose();assert.equal(count(own.row),1);assert.equal((await own.ask(two)).status,409);assert.equal(count(own.row),1);
      const {reconcileInspectionRefund,reconcileInspectionPayments}=await import("../services/inspectionPayment.js");await reconcileInspectionRefund(own.row._id,"refunded","safe-ref-1");await reconcileInspectionRefund(own.row._id,"refunded","safe-ref-1");
      const settled=await db.collection("paymentorders").findOne({_id:own.row._id});assert.deepEqual([settled.status,settled.inspectionRefund.status],["refunded","completed"]);await reconcileInspectionPayments();assert.equal(count(own.row),1);
      // When Safepay gives no clear answer, the refund waits for a person and is never sent again by itself.
      const unclear=await cancelled(3000),send=safepay.fake.requestFullRefund;safepay.fake.requestFullRefund=async row=>{await send(row);throw new Error("timeout");};
      assert.equal((await answer(`/inspection-marketplace/bookings/${unclear.row.target}/resolution`,payer,"POST",{choice:"refund"})).data.refund,"queued");safepay.fake.requestFullRefund=send;await reconcileInspectionPayments();
      assert.equal((await db.collection("paymentorders").findOne({_id:unclear.row._id})).inspectionRefund.status,"needs_review");assert.equal(count(unclear.row),1);
      // A refund that was paid outside Safepay always needs two people who both still work here.
      const hand=await cancelled(500);assert.equal((await hand.manual(one,{action:"record",reference:"BANK-1"})).status,200);assert.equal((await hand.manual(one,{action:"verify"})).status,403);
      await db.collection("users").updateOne({_id:one._id},{$set:{status:"suspended"}});assert.equal((await hand.manual(two,{action:"verify"})).status,409);assert.equal((await hand.manual(two,{action:"verify"})).status,403);
      await db.collection("users").updateOne({_id:one._id},{$set:{status:"active"}});assert.equal((await hand.manual(one,{action:"verify"})).status,200);assert.equal((await hand.ask(two)).status,409,"A finished refund cannot be asked again");
    } finally { safepay.fake=null;keys.forEach((key,i)=>{if(keep[i]===undefined)delete process.env[key];else process.env[key]=keep[i];});if(limit)await db.collection("settings").insertOne(limit); }
  });

  await t.test("the release check names every charge that is switched on",async()=>{
    const {chargesThatAreOn}=await import("../scripts/checkProduction.js"),{AuctionFinanceSetting}=await import("../models/auctionFinanceModel.js"),fees=db.collection("salefeesettings"),rows=AuctionFinanceSetting.collection,saved=await rows.findOne({key:"auction"}),before=await chargesThatAreOn(db),row=id();
    try {
      await rows.updateOne({key:"auction"},{$set:{"buyerFee.enabled":true,"penalty.enabled":true}},{upsert:true});await fees.insertOne({_id:row,accountType:`qa_${prefix}`,rules:[{channel:"auction",enabled:false},{channel:"direct",enabled:true}]});
      const now=await chargesThatAreOn(db);for(const label of ["Buyer fee","Penalty",`Seller fee (qa_${prefix})`])assert.ok(now.includes(label),label);
    } finally { await fees.deleteOne({_id:row});await rows.deleteOne({key:"auction"});if(saved)await rows.insertOne(saved); }
    assert.deepEqual(await chargesThatAreOn(db),before);
  });

  await t.test("saved search emails stay off until the Owner turns them on, reach only the test mailbox and are never sent twice",async()=>{
    const {createServer}=await import("node:net"),{EMAIL_CONFIG}=await import("../config/index.js"),{sendSavedSearchAlerts}=await import("../services/savedSearchAlerts.js"),mails=[];let broken=false;
    const smtp=createServer(socket=>{let body=null,to="";socket.write("220 qa\r\n");socket.on("error",()=>{});socket.on("data",chunk=>{for(const line of chunk.toString().split("\r\n")){if(body!==null){if(line==="."){mails.push({to,body:body.replace(/=\n/g,"").replace(/=3D/g,"=")});body=null;socket.write("250 ok\r\n");}else body+=line+"\n";}else if(/^EHLO/.test(line))socket.write("250-qa\r\n250 AUTH PLAIN\r\n");else if(/^AUTH/.test(line))socket.write("235 ok\r\n");else if(/^RCPT TO:<(.*)>/.test(line)){to=line.match(/<(.*)>/)[1];socket.write(broken?"550 no\r\n":"250 ok\r\n");}else if(/^DATA/.test(line)){body="";socket.write("354 go\r\n");}else if(/^QUIT/.test(line)){socket.end("221 bye\r\n");}else if(line)socket.write("250 ok\r\n");}});}).listen(0,"127.0.0.1");await once(smtp,"listening");
    const mail={...EMAIL_CONFIG},settings=db.collection("settings"),keep=await settings.findOne({key:"savedSearchEmails"}),HOUR=36e5;let clock=Date.now();const later=hours=>sendSavedSearchAlerts(new Date(clock+=hours*HOUR));
    try {
      Object.assign(EMAIL_CONFIG,{HOST:"127.0.0.1",PORT:smtp.address().port,MAIL:"qa@example.test",PASSWORD:"qa"});process.env.ENABLE_EMAIL_NOTIFICATIONS="true";await settings.deleteMany({key:"savedSearchEmails"});const {sendEmail}=await import("../utils/helpers.js");await sendEmail("warm@example.test","x","x").catch(()=>{});mails.length=0;/* An earlier test used another mail server. */await (await import("../models/savedSearchModel.js")).default.deleteMany({});
      const person=await user("search-person","individual"),fresh=await insert("users",{name:"Search new",email:`${marker}.search-new@example.test`,role:"individual",status:"active",isEmailVerified:false});
      const body=(name,extra)=>({name,searchCriteria:{make:"Qatest",priceMax:900000,city:"Multan"},emailAlerts:true,...extra}),site=async()=>(await(await request("/public/site-settings")).json()).data.savedSearchEmails;
      // Off: nothing is offered, promised or sent.
      assert.equal(await site(),false);assert.equal((await answer("/saved-searches",person,"POST",body("Early"))).status,409);assert.equal((await answer("/saved-searches",person,"POST",{name:"Quiet",searchCriteria:{make:"Qatest"}})).data.emailAlerts,false);assert.equal((await later(0)).off,true);
      assert.equal((await answer("/settings",manager,"POST",{key:"savedSearchEmails",value:true})).status,403);assert.equal((await answer("/settings",admin,"POST",{key:"savedSearchEmails",value:true})).status,200);assert.equal(await site(),true);
      const search=(await answer("/saved-searches",person,"POST",body("Multan cars",{alertFrequency:"weekly"}))).data;assert.equal(search.alertFrequency,"weekly");assert.equal((await answer("/saved-searches",customer,"GET")).data.length,0,"Private to its owner");assert.equal((await answer(`/saved-searches/${search._id}`,customer,"PUT",{emailAlerts:false})).data,null);
      const advert=(extra={})=>insert("cars",{postedBy:provider._id,title:"Qatest <b>Mehran</b>",make:"Qatest",model:"Mehran",year:2015,price:800000,city:"multan",vehicleType:"Car",status:"active",isApproved:true,createdAt:new Date(Date.now()+1000),...extra},true);
      await advert();await advert({price:950000});await advert({city:"Lahore"});await advert({isApproved:false});await advert({saleInProgress:true});await advert({createdAt:new Date(Date.now()-864e5)});await advert({postedBy:person._id});
      // Without a test mailbox nothing leaves this server. With one, only that mailbox gets it.
      delete process.env.SAVED_SEARCH_TEST_MAILBOX;assert.deepEqual([(await later(0)).failed,mails.length],[1,0]);process.env.SAVED_SEARCH_TEST_MAILBOX="mailbox@example.test";
      assert.equal((await later(0.5)).checked,0,"The next try is after an hour");const rounds=await Promise.all([later(1),later(0),later(0)]);assert.equal(rounds.reduce((sum,r)=>sum+r.sent,0),1);assert.equal(mails.length,1);
      assert.equal(mails[0].to,"mailbox@example.test");assert.match(mails[0].body,/1 new advert matches/);assert.doesNotMatch(mails[0].body,/<b>Mehran/);
      await advert({title:"Qatest second"});assert.equal((await later(24)).checked,0,"Weekly");await later(24*6+1);assert.equal(mails.length,2);assert.match(mails[1].body,/Qatest second/);assert.equal((mails[1].body.match(/<li>/g)||[]).length,1,"The first advert is not sent again");await later(24*7+1);assert.equal(mails.length,2,"No news, no email");
      // A failure is counted and tried again.
      await advert({title:"Qatest third"});broken=true;assert.equal((await later(24*7+1)).failed,1);assert.equal((await db.collection("savedsearches").findOne({name:"Multan cars"})).alertFailures,1);broken=false;assert.equal((await later(1.1)).sent,1);assert.match(mails.at(-1).body,/Qatest third/);
      // The link stops the emails without signing in. A changed link does nothing.
      const [,stopId,stopKey]=mails.at(-1).body.match(/searchEmail=stop&(?:amp;)?id=([a-f0-9]{24})&(?:amp;)?key=([a-f0-9]{64})/),use=async(action,searchId,key)=>(await request("/saved-searches/email-link",null,"POST",{action,id:searchId,key})).status;
      assert.equal(await use("stop",stopId,"0".repeat(64)),400);assert.equal(await use("confirm",stopId,stopKey),400);assert.equal(await use("stop",stopId,stopKey),200);await advert({title:"Qatest fourth"});await later(24*8);assert.equal(mails.length,3);
      // An address that was never confirmed gets one question and no adverts.
      await answer("/saved-searches",fresh,"POST",body("New person"));await advert({title:"Qatest fifth",createdAt:new Date(Date.now()+5000)});await later(1);assert.equal(mails.length,4);assert.match(mails[3].body,/Confirm these emails/);await later(25);assert.equal(mails.length,4);
      const [,okId,okKey]=mails[3].body.match(/searchEmail=confirm&(?:amp;)?id=([a-f0-9]{24})&(?:amp;)?key=([a-f0-9]{64})/);assert.equal(await use("confirm",okId,okKey),200);await later(25);assert.match(mails.at(-1).body,/Qatest fifth/);
    } finally { Object.assign(EMAIL_CONFIG,mail);process.env.ENABLE_EMAIL_NOTIFICATIONS="false";delete process.env.SAVED_SEARCH_TEST_MAILBOX;smtp.close();await settings.deleteMany({key:"savedSearchEmails"});if(keep)await settings.insertOne(keep);await db.collection("savedsearches").deleteMany({user:{$in:owned.get("users")||[]}}); }
  });

  await t.test("public tools refuse values that could block the server",async()=>{
    for(const years of [1e9,0,1.5,"x",undefined])assert.equal((await answer("/tools/resale",customer,"POST",{currentValue:2000000,years})).status,400);
    assert.equal((await answer("/tools/resale",customer,"POST",{currentValue:2000000,years:5,make:"Toyota"})).data.yearData.length,6);
  });

  await t.test("support chat: owners, one request for one chat, figures and records",async()=>{
    const io=app.get("io"),sent=[];app.set("io",{to:room=>({emit:(name)=>sent.push([room,name])}),in:()=>({disconnectSockets(){}}),sockets:{adapter:{rooms:new Map([[`user:${customer.id}`,new Set(["x"])]])}}});
    try {
      const agent=await staff("chat-agent","Support Agent"),agent2=await staff("chat-agent2","Support Agent"),chatOf=()=>db.collection("chats").findOne({participants:customer._id,chatType:"support"});
      const start=await answer("/support-chat",customer,"POST",{subject:"Refund question",message:"Where is my refund?"});assert.equal(start.status,201,start.message);
      const id=String((await chatOf())._id),first=await db.collection("users").findOne({_id:(await chatOf()).participants[1]});assert.equal(first.role,"admin");assert.notEqual(String(first._id),roleless.id,"Only staff with support rights get a chat");
      assert.equal((await answer("/support-chat",customer,"POST",{subject:"Refund question",message:"Second message"})).status,200);assert.equal(await db.collection("chats").countDocuments({participants:customer._id,chatType:"support"}),1);
      const row=async who=>(await answer(`/support-chat/admin?chatId=${id}`,who)).data.chats[0];let seen=await row(agent);
      assert.deepEqual([seen.customerName,seen.online,Boolean(seen.waitingSince),seen.assignedTo],[customer.name||"Hardening case customer",true,true,null]);

      // Giving a chat to somebody: only support staff may do it and only support staff can receive it.
      const give=(who,to,chat=id)=>answer(`/support-chat/${chat}/assign`,who,"PUT",{assignedTo:to});
      assert.equal((await give(writer,agent.id)).status,403);assert.equal((await give(agent,writer.id)).status,400);assert.equal((await give(agent,customer.id)).status,400);assert.equal((await give(agent,agent2.id)).status,200);
      assert.equal((await row(agent)).assignedTo.name,"Hardening chat-agent2");assert.equal(await db.collection("notifications").countDocuments({recipient:agent2._id,title:/given to you/}),1);
      assert.equal((await answer("/support-chat/admin?owner=me",agent2)).data.chats.length,1);assert.equal((await answer("/support-chat/admin?owner=nobody",agent)).data.chats.some(chat=>chat._id===id),false);

      // An answer by any support staff member arrives, is counted once and ends the waiting time.
      const unread=async()=>(await chatOf()).unreadCount?.[customer.id]||0;assert.equal(await unread(),0);
      assert.equal((await answer(`/support-chat/${id}/admin-response`,agent,"POST",{message:"We check it now."})).status,201);assert.equal(await unread(),1);seen=await row(agent);assert.equal(seen.waitingSince,null);assert.equal(seen.assignedTo.name,"Hardening chat-agent2","The owner stays");
      assert.equal(await db.collection("notifications").countDocuments({recipient:customer._id,title:"SELLO answered you",actionUrl:"/help-center"}),1);

      // One chat, one open request. Both staff members press at the same moment.
      const open=who=>answer(`/support-chat/${id}/request`,who,"POST",{subject:"Refund is late",type:"complaint",area:"payment",priority:"high"});
      assert.equal((await open(writer)).status,403);const both=await Promise.all([open(agent),open(agent2)]);assert.equal(both.filter(r=>r.status===201).length,1,JSON.stringify(both.map(r=>[r.status,r.message])));
      const cases=await db.collection("customerrequests").find({user:customer._id,chat:new mongoose.Types.ObjectId(id)}).toArray();assert.equal(cases.length,1);assert.match(cases[0].description,/Where is my refund\?\nSecond message/);assert.equal(cases[0].area,"payment");
      const again=await open(agent);assert.equal(again.existing,true);assert.equal(String((await row(agent)).request._id),String(cases[0]._id));
      assert.ok((await answer("/customer-requests/mine",customer)).data.some(item=>item.subject==="Refund is late"));assert.equal((await answer(`/customer-requests?search=${cases[0]._id}`,agent)).data.requests.length,1);

      // Supervisors see the figures. Opening a chat is recorded and does not mark it as read.
      assert.equal((await answer(`/support-chat/${id}/messages`,customer,"POST",{message:"Thank you, any news?"})).status,201);assert.equal((await answer("/support-chat/admin/overview",writer)).status,403);assert.equal((await answer("/support-chat/admin/overview",customer)).status,403);
      const figures=(await answer("/support-chat/admin/overview",manager)).data,mine=figures.staff.find(person=>person._id===agent.id);assert.ok(figures.waiting>=1&&figures.longest.some(item=>item._id===id));assert.equal(mine.messages,1);assert.equal(typeof mine.answerMinutes,"number");
      assert.equal((await answer(`/chat/${id}/messages`,manager)).data.messages.length,4);assert.ok(await db.collection("messages").findOne({chat:new mongoose.Types.ObjectId(id),message:/any news/,isRead:{$ne:true}}));
      for(const action of ["support_chat_assigned","customer_request_opened_from_chat","chat_opened"])assert.ok(await db.collection("auditlogs").findOne({action,"details.chat":id}),action);

      // A finished chat opens again when the customer writes, and a request keeps the number the customer gave.
      assert.equal((await answer(`/support-chat/${id}/status`,agent,"PUT",{status:"resolved"})).status,200);assert.equal((await answer(`/support-chat/${id}/messages`,customer,"POST",{message:"One more thing"})).status,201);assert.equal((await chatOf()).status,"open");
      const direct=await answer("/customer-requests",customer,"POST",{type:"support",area:"listing",subject:"My advert is hidden",description:"Please check my advert.",reference:"AD-123"});assert.equal(direct.data.reference,"AD-123");
      assert.ok(sent.some(([room,name])=>room==="support:room"&&name==="new-support-message"));
    } finally { app.set("io",io); }
  });

  await t.test("customer deposits and vehicle prices are not SELLO income",async()=>{
    const {moneySummary}=await import("../services/moneySummary.js");const before=await moneySummary();
    await insert("tokenpayments",{user:customer._id,amount:123456,status:"verified",paymentMethod:"bank_transfer",walletCreditedAt:new Date(),createdAt:new Date()});
    await insert("escrows",{auctionCar:owner._id,auction:owner._id,buyer:customer._id,seller:dealer._id,amount:4567890,amountDue:4567890,status:"in_escrow",paidAt:new Date(),paymentDeadline:new Date(),createdAt:new Date()});
    const after=await moneySummary();assert.equal(after.total,before.total);
  });

  await t.test("a planned notice stays hidden until its time and is then delivered once",async()=>{
    const {deliverScheduledNotices}=await import("../services/notificationDelivery.js");const title=`Planned ${marker}`,at=new Date(Date.now()+3600000);
    const made=await answer("/notifications",owner,"POST",{title,message:"For later only",audience:"all",scheduledFor:at.toISOString()});assert.ok([200,201].includes(made.status),JSON.stringify(made));
    const seen=async()=>JSON.stringify((await answer("/notifications/me?limit=50",customer)).data||{}).includes(title);
    await deliverScheduledNotices(null);assert.equal(await seen(),false);assert.equal((await db.collection("notifications").findOne({title})).delivery,"scheduled");
    await db.collection("notifications").updateMany({title},{$set:{scheduledFor:new Date(Date.now()-1000)}});await deliverScheduledNotices(null);
    assert.equal((await db.collection("notifications").findOne({title})).delivery,"sent");assert.equal(await seen(),true);await db.collection("notifications").deleteMany({title});
  });

  await t.test("promo codes are checked on the server",async()=>{
    const {priceWithPromotion}=await import("../services/promotions.js");const code=`T${prefix}`.toUpperCase();
    const promo=await insert("promotions",{title:"Test",promoCode:code,discountType:"percentage",discountValue:10,usageLimit:5,minPurchaseAmount:0,startDate:new Date(Date.now()-1000),endDate:new Date(Date.now()+86400000),isActive:true,status:"active",targetAudience:"dealers",appliesTo:["featured"]});
    const price=(user,product="featured",text=code)=>priceWithPromotion({code:text,user,product,amountPaisas:100000});
    assert.equal((await price(dealer)).amountPaisas,90000);
    await assert.rejects(price(customer),/not for your type/);await assert.rejects(price(dealer,"membership"),/cannot be used/);await assert.rejects(price(dealer,"featured","PROMO123"),/not valid/);
    await db.collection("promotions").updateOne({_id:promo._id},{$set:{endDate:new Date(Date.now()-1)}});await assert.rejects(price(dealer),/not valid|ended/);
  });

  await t.test("a paid or Admin-granted garage makes an inspection without a booking, and bookings use the same form and report",async()=>{
    const garage=await user("direct"),stranger=await user("direct-other"),member=await currentMember(garage),{ createHash }=await import("node:crypto"),{ deflateSync }=await import("node:zlib");
    const access=async(who=garage)=>(await read("/inspection-marketplace/direct/access",who)), members=db.collection("businessmemberships");
    const day=new Date(Date.now()+30*86400000);
    // Paid, with no bookings, prices or hours.
    let now=await access();assert.equal(now.allowed,true,now.reason||"");assert.equal(await db.collection("marketplaceinspectionbookings").countDocuments({provider:{$in:await db.collection("inspectionproviders").distinct("_id",{owner:garage._id})}}),0);assert.ok(now.me.name);
    // Free without a grant is refused, on the page and on the API. A grant by Admin opens it. The bulk migration does not.
    const body={customer:{name:"Walk In",phone:"03001234567"},vehicle:{category:"Bike",make:"Honda",model:"Cd70",year:2020}};
    const start=(who=garage,key=marker,value=body)=>answer("/inspection-marketplace/direct",who,"POST",value,{"Idempotency-Key":key});
    await members.updateOne({_id:member._id},{$set:{noExpiry:true,expiresAt:day}});assert.equal((await access()).allowed,false,"free without a grant");assert.equal((await start()).status,403);
    await members.updateOne({_id:member._id},{$set:{migratedAt:day,complimentaryGrant:{grantedAt:day,grantedBy:owner._id,expiresAt:day,reason:"Migration"}}});assert.equal((await access()).allowed,false,"bulk migration");
    await members.updateOne({_id:member._id},{$set:{complimentaryGrant:{grantedAt:new Date(),grantedBy:owner._id,expiresAt:day,reason:"Partner garage"}}});assert.equal((await access()).allowed,true,"granted by Admin");
    await db.collection("users").updateOne({_id:garage._id},{$set:{"dealerFeatureBlocks.inspections":true}});assert.equal((await start()).status,403,"Admin block wins");await db.collection("users").updateOne({_id:garage._id},{$set:{"dealerFeatureBlocks.inspections":false}});
    for(const who of [customer,stranger]) { if(who===stranger) await db.collection("businessmemberships").deleteMany({owner:stranger._id});assert.equal((await access(who)).allowed,false);assert.equal((await start(who)).status,403); }
    assert.equal((await start(writer)).status,403,"staff without the right");assert.equal((await answer("/inspection-marketplace/direct",garage,"POST",{...body,customer:{name:"",phone:""}},{"Idempotency-Key":`${marker}x`})).status,400);
    const started=await start();assert.equal(started.status,201,started.message);assert.equal((await start()).data.id,started.data.id,"a second click makes no second inspection");
    const booked=await insert("marketplaceinspectionbookings",{provider:(await db.collection("inspectionproviders").findOne({owner:garage._id}))._id,customer:customer._id,contact:{name:"Booked",phone:"03001234568"},vehicle:{category:"Bike",make:"Honda",model:"Cd70",year:2020,registration:"LEA-1"},mode:"onsite",serviceName:"Basic",startsAt:new Date(),endsAt:new Date(),occupiedUntil:new Date(),status:"in_progress",totalPaisas:0,providerPayablePaisas:0,commissionPaisas:0,idempotencyKey:marker});
    const {inspectionLayout,inspectionReference,panelLabels,paperChecks}=await import("../../client/src/utils/inspectionForm.js");const layout=inspectionLayout("Bike");assert.ok(panelLabels.original);
    assert.deepEqual([paperChecks.biometric,paperChecks.smartCard,paperChecks.tokenTax],["Biometric Verification","Smart Card Available","Token Tax Paid"]);
    const crc=bytes=>{let c=~0;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=c>>>1^(c&1?0xedb88320:0);}return ~c>>>0;}, chunk=(type,data)=>{const head=Buffer.concat([Buffer.from(type),data]),size=Buffer.alloc(4),sum=Buffer.alloc(4);size.writeUInt32BE(data.length);sum.writeUInt32BE(crc(head));return Buffer.concat([size,head,sum]);};
    const png=Buffer.concat([Buffer.from("89504e470d0a1a0a","hex"),chunk("IHDR",Buffer.from("00000001000000010802000000","hex")),chunk("IDAT",deflateSync(Buffer.from([0,11,23,54]))),chunk("IEND",Buffer.alloc(0))]), signature=`data:image/png;base64,${png.toString("base64")}`;
    const form={version:2,inspector:"Ali",registrationCity:"Lahore",inspectionDate:new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Karachi"}).format(new Date()),overallCondition:"good",overall:"The bike is in good order.",remarks:"Ride tested",accident:"minor",findings:{engine:"Starts easily",body:"Tank repainted",suspension:"Rear tyre is new",electrical:"Battery is weak"},signature,
      vehicle:{registration:"ABC-123",mileage:"15000"},conditions:Object.fromEntries(layout.parts.map(([key])=>[key,{condition:"good",note:""}])),panels:Object.fromEntries(layout.panels.map(([key])=>[key,"original"])),papers:{originalPapers:"not_checked",smartCard:"yes",biometric:"no",tokenTax:"yes"},checklist:[]};
    const upload=(url,who,n=1)=>{const data=new FormData();for(let i=0;i<n;i++)data.append("photos",new Blob([png],{type:"image/png"}),"p.png");return fetch(api+url,{method:"POST",headers:{Authorization:`Bearer ${bearer(who)}`,"User-Agent":marker},body:data}).then(async r=>({status:r.status,...await r.json()}));};
    for(const [record,source] of [[started.data.id,"direct"],[booked.id,"booking"]]) {
      const url=`/inspection-marketplace/provider/bookings/${record}`;
      // Save, open again, change. Photos stay with the draft, never more than five, and nobody else can touch it.
      assert.equal((await answer(`${url}/report-draft`,garage,"PUT",{...form,overall:"",signature:""})).status,200,source);
      let photos=(await upload(`${url}/report-photos`,garage,2)).data;assert.equal(photos.length,2);assert.equal((await upload(`${url}/report-photos`,garage,4)).status,409);assert.equal((await upload(`${url}/report-photos`,stranger)).status,404);
      photos=(await answer(`${url}/report-photos/${photos[0].id}`,garage,"DELETE")).data;assert.equal(photos.length,1);
      const again=await read(`${url}/report-draft`,garage);assert.equal(again.findings.body,"Tank repainted");assert.equal(again.papers.biometric,"no");assert.equal(again.photos.length,1);assert.equal((await answer(`${url}/report-draft`,stranger)).status,404);
      for(const [wrong,message] of [[{signature:""},/Inspector Signature/],[{papers:{...form.papers,biometric:"not_checked"}},/Biometric Verification/],[{accident:""},/Accident/],[{overall:""},/Summary/],[{conditions:{}},/Engine/],[{signature:"data:image/png;base64,AAAA"},/Sign/]]) { const refused=await answer(`${url}/report`,garage,"PUT",{...form,...wrong});assert.equal(refused.status,400);assert.match(refused.message,message); }
      const done=await answer(`${url}/report`,garage,"PUT",form);assert.equal(done.status,200,`${source} ${done.message}`);
      const report=await read(`/inspection-marketplace/bookings/${record}/report`,garage);assert.equal(report.source,source);assert.equal(report.version,2);assert.equal(report.vehicle.model,"Cd70");
      assert.equal(report.vehicle.registration,source==="direct"?"ABC-123":"LEA-1","a booked detail is never replaced");assert.equal(report.vehicle.mileage,15000);assert.equal(report.customer.name,source==="direct"?"Walk In":"Booked");
      assert.deepEqual([report.accident,report.findings.electrical,report.papers.tokenTax,report.documentation.biometricVerification,report.photos.length],["minor","Battery is weak","yes",false,1]);
      assert.equal(createHash("sha1").update(Buffer.from(report.signature.base64,"base64")).digest("hex"),createHash("sha1").update(png).digest("hex"));assert.equal(inspectionReference(report.id),`SI-${record.toUpperCase()}`);
      assert.equal((await answer(`${url}/report-draft`,garage,"PUT",form)).status,404,"a finished report is closed");assert.equal((await upload(`${url}/report-photos`,garage)).status,404);
    }
    assert.equal((await answer(`/inspection-marketplace/bookings/${started.data.id}/report`,customer)).status,404,"no SELLO customer owns a direct report");
    assert.equal((await answer(`/inspection-marketplace/bookings/${started.data.id}/share`,stranger,"POST",{})).status,404);
    const link=await answer(`/inspection-marketplace/bookings/${started.data.id}/share`,garage,"POST",{includePhotos:true});assert.equal(link.status,201);
    const shared=await read(`/inspection-marketplace/inspection-share/${link.data.token}`);assert.equal(shared.source,"direct");assert.equal(shared.findings.engine,"Starts easily");assert.ok(shared.signature.base64);assert.equal(shared.customer,undefined);assert.doesNotMatch(JSON.stringify({...shared,photos:0,signature:0}),/Walk In|03001234567/);
    // A business can skip the map. Only home visits need it, because the distance is counted from there.
    const setup=modes=>answer("/inspection-marketplace/provider/settings",garage,"PUT",{name:"No Pin",city:"Kasur",address:"Main Bazar 5",mobileRadiusKm:10,hours:[{weekday:1,opens:540,closes:1020}],services:[{name:"Full check",pricePaisas:300000,durationMinutes:60,active:true,modes}]});
    const skipped=await setup(["onsite"]);assert.equal(skipped.status,200,skipped.message);assert.equal(skipped.data.latitude,undefined);const visits=await setup(["onsite","mobile"]);assert.equal(visits.status,400);assert.match(visits.message,/home visits/);
    // The PDF is a file at a web address, so it opens without pop-ups. The rights are checked when the address is made.
    const pdfUrl=(who,record=started.data.id)=>answer(`/inspection-marketplace/bookings/${record}/report-pdf`,who,"POST",{}), pdfFile=async path=>{const response=await fetch(api+path);return{status:response.status,type:response.headers.get("content-type"),name:response.headers.get("content-disposition"),bytes:Buffer.from(await response.arrayBuffer())};};
    for(const who of [stranger,customer])assert.equal((await pdfUrl(who)).status,404);assert.equal((await fetch(`${api}/inspection-marketplace/bookings/${started.data.id}/report-pdf`,{method:"POST"})).status,401);
    for(const [who,record] of [[garage,started.data.id],[owner,started.data.id],[garage,booked.id],[customer,booked.id]]){const made=await pdfUrl(who,record);assert.equal(made.status,201,made.message);const file=await pdfFile(made.data.path);assert.deepEqual([file.status,file.type,file.bytes.subarray(0,5).toString()],[200,"application/pdf","%PDF-"]);assert.match(file.name,/^inline; filename="SELLO-inspection-SI-[0-9A-F]{24}\.pdf"$/);assert.match((await pdfFile(`${made.data.path}?download=1`)).name,/^attachment/);}
    assert.equal((await pdfFile(`/inspection-marketplace/report-pdf/${bearer(garage)}`)).status,404,"a login is not a PDF address");
    assert.equal((await pdfFile(`/inspection-marketplace/inspection-share/${link.data.token}/pdf`)).status,200);assert.equal((await pdfFile(`/inspection-marketplace/inspection-share/${"0".repeat(48)}/pdf`)).status,404);
    const {inspectionPdf}=await import("../services/inspectionPdf.js");assert.equal((await inspectionPdf({id:"old",inspector:"Ali",providerName:"SELLO",completedAt:new Date(),vehicle:{make:"Honda"},mechanical:"Good",ratings:{mechanical:"good"},documentation:{}})).subarray(0,5).toString(),"%PDF-","reports made before the current form");
    // An Owner works from the SELLO office profile, and an unfinished inspection can be stopped.
    const office=await start(owner,`${marker}-office`);assert.equal(office.status,201,office.message);assert.ok((await read("/inspection-marketplace/provider/bookings",owner)).some(row=>row._id===office.data.id));
    assert.equal((await answer(`/inspection-marketplace/direct/${office.data.id}`,garage,"DELETE")).status,409);assert.equal((await answer(`/inspection-marketplace/direct/${office.data.id}`,owner,"DELETE")).status,200);
    assert.equal((await read("/inspection-marketplace/provider/bookings",garage)).filter(row=>[started.data.id,booked.id].includes(row._id)).length,2);
    const made=await db.collection("marketplaceinspectionbookings").find({"directCustomer.name":"Walk In"}).project({_id:1}).toArray();
    await db.collection("inspectionreportphotos").deleteMany({booking:{$in:[...made.map(row=>row._id),booked._id]}});await db.collection("marketplaceinspectionbookings").deleteMany({_id:{$in:made.map(row=>row._id)}});
    assert.equal((await answer("/inspections/book",customer,"POST",{})).status,410,"the old second booking system is closed");
  });

  await t.test("commercial and farm details: saved, edited, searched, compared, inspected and valued without touching mileage",()=>withPhotos(async()=>{
    const { COMMERCIAL_FIELD_NAMES }=await import("../../client/src/utils/commercialFields.js"),{ searchFilter }=await import("../services/savedSearchAlerts.js"),{ default:Car }=await import("../models/carModel.js");
    const owner=await user("commercial","individual"),word=`Qq${prefix}`;
    const send=async(path,method,fields,status)=>{const body=new FormData();for(const [key,value] of Object.entries(fields))body.append(key,String(value));if(path==="/cars")body.append("images",photo(),"a.jpg");else body.append("existingImages","https://res.cloudinary.com/x/image/upload/a.jpg");const response=await fetch(api+path,{method,headers:{Authorization:`Bearer ${bearer(owner)}`,"User-Agent":marker},body});const json=await response.json();assert.equal(response.status,status,`${path} ${JSON.stringify(json).slice(0,300)}`);return json;};
    const base=(vehicleType,extra)=>({vehicleType,make:word,model:`${vehicleType}model`,year:2020,condition:"Used",price:1000000+Math.floor(Math.random()*900000),city:"Okara",country:"Pakistan",contactNumber:"+923001112233",fuelType:"Diesel",...extra});
    const cases={
      Farm:{hoursUsed:2500,equipmentType:"Tractor",implements:"Rotavator and trolley",equipmentCapacity:"85 HP"},Truck:{bodyType:"Dump Truck",payloadTons:7.5},
      Bus:{bodyType:"Coach",seatingCapacity:45,permitAvailable:"Yes",routePermitDetails:"Lahore to Okara"},Van:{bodyType:"Cargo Van",seatingCapacity:3,cargoCapacityKg:800},
      Car:{seatingCapacity:7,transmission:"Manual",warranty:"No",ownerType:"Owner"},
    };
    const saved={};
    for(const [type,extra] of Object.entries(cases)){
      const made=(await send("/cars","POST",base(type,extra),201)).data;saved[type]=made._id;const row=await Car.findById(made._id).lean();
      for(const [key,value] of Object.entries(extra))assert.equal(row[key],value,`${type}.${key}`);
      const page=await read(`/cars/${made._id}`,owner);for(const [key,value] of Object.entries(extra))assert.equal(page[key],value,`page ${type}.${key}`);
      for(const key of COMMERCIAL_FIELD_NAMES)if(!(key in extra))assert.ok(row[key]==null,`${type} must not save ${key}`);
    }
    // A detail of another vehicle type is ignored, and a wrong value is refused with a clear message.
    const bike=(await send("/cars","POST",base("Bike",{payloadTons:5,hoursUsed:9,seatingCapacity:2}),201)).data;for(const key of COMMERCIAL_FIELD_NAMES)assert.ok(bike[key]==null);
    for(const [type,extra,text] of [["Truck",{payloadTons:-1},/Payload/],["Truck",{payloadTons:"heavy"},/Payload/],["Farm",{hoursUsed:12.5},/whole number/],["Farm",{hoursUsed:200001},/Hours used/],["Farm",{equipmentType:"Spaceship"},/Equipment type/],["Bus",{permitAvailable:"Maybe"},/permit/],["Bus",{seatingCapacity:0},/Seating/],["Van",{cargoCapacityKg:99999},/Cargo/],["Farm",{implements:"x".repeat(301)},/300/]])
      assert.match((await send("/cars","POST",base(type,extra),400)).message,text);
    // Editing: a new value is saved, an emptied one is removed, one that was not sent stays.
    const edit=(type,extra,status=200)=>send(`/cars/${saved[type]}`,"PUT",base(type,extra),status);
    await edit("Truck",{payloadTons:9});assert.equal((await Car.findById(saved.Truck)).payloadTons,9);assert.equal((await Car.findById(saved.Truck)).bodyType,"Dump Truck");
    await edit("Truck",{payloadTons:""});assert.equal((await Car.findById(saved.Truck)).payloadTons,null);await edit("Truck",{});assert.equal((await Car.findById(saved.Truck)).payloadTons,null);await edit("Truck",{payloadTons:7.5});
    await edit("Van",{cargoCapacityKg:0},400);assert.equal((await Car.findById(saved.Van)).cargoCapacityKg,800,"a refused edit changes nothing");
    // An older farm advert: its kilometres stay, are never shown or used as hours, and survive an edit.
    const old=await insert("cars",{postedBy:owner._id,title:word,...base("Farm",{}),mileage:4000,status:"active",isApproved:true,images:[],createdAt:new Date()},true),oldId=String(old._id);
    const opened=await read(`/cars/${oldId}`,owner);assert.equal(opened.mileage,4000);assert.equal(opened.hoursUsed,undefined);
    await send(`/cars/${oldId}`,"PUT",base("Farm",{equipmentType:"Harvester"}),200);let after=await Car.findById(oldId).lean();assert.equal(after.mileage,4000);assert.ok(after.hoursUsed==null);assert.equal(after.equipmentType,"Harvester");
    // Search: each filter alone, and together.
    const found=async query=>{const response=await fetch(`${api}/cars?make=${word}&limit=100&${new URLSearchParams(query)}`);assert.equal(response.status,200);const body=await response.json(),list=body.cars||body.data?.cars||body.data;return list.map(row=>String(row._id)).sort();};
    const only=async(query,...types)=>assert.deepEqual(await found(query),types.map(type=>String(saved[type]||type)).sort(),JSON.stringify(query));
    await only({hoursUsedMin:2000},"Farm");await only({hoursUsedMax:2000});await only({hoursUsedMax:5000},"Farm");await only({equipmentType:"Tractor"},"Farm");await only({equipmentType:"Harvester"},oldId);await only({equipmentType:"{$ne:1}"},...Object.keys(saved),oldId,String(bike._id));
    await only({payloadTonsMin:7,payloadTonsMax:8},"Truck");await only({payloadTonsMin:8});await only({cargoCapacityKgMin:500},"Van");await only({permitAvailable:"Yes"},"Bus");await only({permitAvailable:"No"});
    await only({seatingCapacityMin:3},"Bus","Van","Car");await only({seatingCapacityMin:3,seatingCapacityMax:10},"Van","Car");await only({seatingCapacityMin:3,vehicleType:"Bus",bodyType:"Coach",permitAvailable:"Yes",fuelType:"Diesel",priceMin:1000},"Bus");await only({seatingCapacityMin:3,vehicleType:"Bus",bodyType:"Mini Bus"});await only({bodyType:"Dump Truck"},"Truck");
    // Saved searches use the same rules.
    const criteria={make:word,vehicleType:["Farm"],hoursUsedMax:3000,equipmentType:["Tractor"]},stored=(await answer("/saved-searches",owner,"POST",{name:word,searchCriteria:criteria}));assert.ok(stored);
    const back=await (await import("../models/savedSearchModel.js")).default.findOne({user:owner._id,name:word}).lean();assert.equal(back.searchCriteria.hoursUsedMax,3000);assert.deepEqual(back.searchCriteria.equipmentType,["Tractor"]);
    assert.deepEqual((await Car.find({$and:searchFilter(back.searchCriteria)}).distinct("_id")).map(String),[String(saved.Farm)]);await (await import("../models/savedSearchModel.js")).default.deleteOne({_id:back._id});
    // Comparison.
    const compared=await (await fetch(`${api}/cars/compare?ids=${saved.Farm},${saved.Truck},${saved.Bus}`)).json();assert.equal(compared.listings.length,3);assert.equal(compared.listings[0].hoursUsed,2500);assert.equal(compared.listings[1].payloadTons,7.5);assert.equal(compared.listings[2].seatingCapacity,45);
    const picker=await (await fetch(`${api}/cars/compare?make=${word}&vehicleType=Truck`)).json();assert.deepEqual(picker.listings.map(row=>row._id),[String(saved.Truck)]);
    // Inspection booking: hours for farm, kilometres for the others. Kilometres of an old farm advert are not used.
    const { InspectionProvider,MarketplaceInspectionBooking:Booking }=await import("../models/inspectionMarketplaceModel.js");
    const office=await InspectionProvider.create({owner:admin._id,kind:"okara_office",status:"approved",setupComplete:true,name:`${marker} office`,city:"Okara",address:"QA",hours:Array.from({length:7},(_,weekday)=>({weekday,opens:0,closes:1440})),capacity:20,slotMinutes:30,bufferMinutes:0,vehicleCategories:["Car","Farm","Truck"],services:[{name:"Full",pricePaisas:100000,durationMinutes:30,modes:["onsite"],active:true}]});
    const { inspectionSettingsKey }=await import("../services/inspectionSettings.js"),settingsBefore=await db.collection("settings").findOne({key:inspectionSettingsKey});
    try{
      await db.collection("settings").updateOne({key:inspectionSettingsKey},{$set:{value:{...(settingsBefore?.value||{}),vehicleCategories:["Car","Farm","Truck"]}}},{upsert:true});{let hour=30;for(const [listing,expected] of [[saved.Farm,2500],[oldId,undefined]]){
        const start=new Date(Math.ceil(Date.now()/36e5)*36e5+(hour+=2)*36e5),response=await fetch(`${api}/inspection-marketplace/bookings`,{method:"POST",headers:{Authorization:`Bearer ${bearer(owner)}`,"Content-Type":"application/json","Idempotency-Key":`${prefix}${hour}`},body:JSON.stringify({providerId:office.id,serviceId:office.services[0].id,mode:"onsite",start:start.toISOString(),listingId:listing})});
        const made=await response.json();assert.equal(response.status,201,JSON.stringify(made));assert.equal((await Booking.findById(made.data.id)).vehicle.mileage,expected);await db.collection("paymentorders").deleteMany({target:new mongoose.Types.ObjectId(made.data.id)});await Booking.deleteOne({_id:made.data.id});
      }}
    }finally{await InspectionProvider.deleteOne({_id:office._id});if(settingsBefore)await db.collection("settings").replaceOne({key:inspectionSettingsKey},settingsBefore);else await db.collection("settings").deleteOne({key:inspectionSettingsKey});}
    // Estimator: the hours of other farm adverts count, their kilometres never do.
    delete process.env.OPENAI_API_KEY;delete process.env.OPENAI_KEY;const farm=`Ff${prefix}`,make=await insert("categories",{name:farm,slug:`${farm}-m`.toLowerCase(),type:"car",subType:"make",vehicleType:"Farm",isActive:true});
    await insert("categories",{name:`${farm}m`,slug:`${farm}-mm`.toLowerCase(),type:"car",subType:"model",vehicleType:"Farm",parentCategory:make._id,isActive:true});
    for(const price of [1900000,2000000,2050000,2100000]) await insert("cars",{postedBy:owner._id,title:farm,make:farm,model:`${farm}m`,year:2020,price,city:"Okara",vehicleType:"Farm",status:"active",isApproved:true,createdAt:new Date()});
    const estimate=async()=>{const value=await answer("/valuations",owner,"POST",{category:"Farm",make:farm,model:`${farm}m`,year:2020,condition:"good",usage:9000,details:{drive:"4 wheel drive",horsepower:"50"}});assert.equal(value.status,201,JSON.stringify(value).slice(0,300));return value.data.estimation.averagePrice;};
    const plain=await estimate();await Car.updateMany({make:farm},{$set:{mileage:900}});assert.equal(await estimate(),plain,"kilometres are not read as hours");await Car.updateMany({make:farm},{$set:{hoursUsed:900}});assert.notEqual(await estimate(),plain,"saved hours are used");
  }));
  await t.test("a deleted vehicle and an unknown category answer 404, also while an old prepared page exists",{skip:process.env.SELLO_TEST_BUILT_CLIENT!=="true"},async()=>{
    const { buildCarPath }=await import("../utils/carUrls.js"),origin=new URL(api).origin,owner=await user("gone","individual"),word=`Gg${prefix}`;
    const row=()=>insert("cars",{postedBy:owner._id,title:word,make:word,model:"Gone",year:2020,price:900000,city:"Okara",vehicleType:"Car",status:"active",isApproved:true,images:[],createdAt:new Date()},true),cars=[await row(),await row(),await row()];
    const paths=cars.map(buildCarPath),page=async path=>{const response=await fetch(origin+path,{redirect:"manual"});return[response.status,await response.text()];};
    for(const path of paths){await makeFolder(joinPath(site,"current",path),{recursive:true});await writeFile(joinPath(site,"current",path,"index.html"),"prepared page");}await writeFile(joinPath(site,"current","app-shell.html"),'<html><head></head><body><div id="root"></div></body></html>');
    try{
      for(const path of paths)assert.deepEqual(await page(path),[200,"prepared page"]);
      assert.equal((await answer(`/cars/${cars[0].id}`,owner,"DELETE")).status,200);await db.collection("cars").deleteOne({_id:cars[1]._id});await db.collection("cars").updateOne({_id:cars[2]._id},{$set:{status:"sold",isSold:true}});
      for(const path of paths.slice(0,2)){const [status,text]=await page(path);assert.equal(status,404,path);assert.match(text,/noindex/);assert.ok(!text.includes("prepared page"));}
      assert.equal((await page(paths[2]))[0],200,"a sold vehicle keeps its page");
      for(const path of ["/listings/nosuchcategory","/listings/constructor","/listings/cars/other","/listings/nosuch/guide/1"])assert.equal((await page(path))[0],404,path);
      for(const slug of ["","/categories","/cars","/bikes","/e-bikes","/buses","/trucks","/vans","/farm"])assert.equal((await page(`/listings${slug}`))[0],200,slug);
    }finally{await removeFolder(joinPath(site,"current"),{recursive:true,force:true});}
  });
  await t.test("staff are told once when the website is no longer refreshed, and once when it works again",async()=>{
    const { watchWebsite }=await import("../services/notificationDelivery.js"),file=joinPath(site,"refresh-status.json"),ago=minutes=>new Date(Date.now()-minutes*60000).toISOString(),notices=()=>db.collection("notifications").find({"metadata.website":true,createdAt:{$gte:from}}).sort({createdAt:1}).toArray(),from=new Date();
    try{
      await writeFile(file,JSON.stringify({lastGood:ago(5)}));assert.equal(await watchWebsite(),null);
      const since=ago(45);await writeFile(file,JSON.stringify({lastGood:since,failures:3,error:"API down"}));await Promise.all([watchWebsite(),watchWebsite(),watchWebsite()]);await watchWebsite();
      let told=await notices();assert.equal(told.length,1);assert.equal(told[0].targetRole,"admin");assert.match(told[0].message,/API down/);assert.equal(told[0].metadata.emailPermission,"managePlatformSettings");
      await writeFile(file,JSON.stringify({lastGood:ago(0),failures:0,outage:since,outageEnded:ago(0)}));await watchWebsite();await watchWebsite();
      told=await notices();assert.deepEqual(told.map(row=>row.type),["error","success"]);
    }finally{await db.collection("notifications").deleteMany({"metadata.website":true,createdAt:{$gte:from}});await removeFolder(file,{force:true});}
  });
  await t.test("the estimator keeps the Car calculation and values the other six categories only from three or more real prices",async()=>{
    const { VALUATION_CATEGORIES }=await import("../utils/vehicleValuation.js"),{ calculateEstimation }=await import("../utils/valuationHelper.js");
    delete process.env.OPENAI_API_KEY;delete process.env.OPENAI_KEY;
    const name=`Zz${prefix}`,make=await insert("categories",{name,slug:`${name}-m`.toLowerCase(),type:"car",subType:"make",vehicleType:"Bike",isActive:true});
    await insert("categories",{name:`${name}m`,slug:`${name}-mm`.toLowerCase(),type:"car",subType:"model",vehicleType:"Bike",parentCategory:make._id,isActive:true});
    // The tool allows a limited number of estimates for one person, so the test changes the person.
    const people=[];let calls=0;const send=async body=>{if(calls++%25===0)people.push(await user(`estimate-${people.length}`,"individual"));return answer("/valuations",people.at(-1),"POST",body);};
    const ask={category:"Bike",make:name,model:`${name} m`,year:2020,condition:"good",usage:20000,details:{engineCc:"70",accident:"none"}};
    const none=await send(ask);assert.equal(none.status,200);assert.equal(none.data.insufficient,true);assert.match(none.data.message,/^Not enough price data\. .*at least 3/);
    for(const [n,price] of [100000,110000,120000,125000].entries()) await insert("cars",{postedBy:dealer._id,title:name,make:name,model:`${name}m`,year:2019+n%3,price,city:"Lahore",vehicleType:"Bike",status:"active",isApproved:true,mileage:20000});
    const some=await send(ask);assert.equal(some.status,201,JSON.stringify(some));const value=some.data.estimation;assert.equal(some.data.vehicleData.model,`${name}m`,"the catalogue spelling is kept");
    assert.ok(value.averagePrice>=100000&&value.averagePrice<=125000);assert.ok(value.minPrice<value.averagePrice&&value.maxPrice>value.averagePrice);assert.equal(value.isAIPowered,false);
    assert.deepEqual(value.guidance.future,[],"no later value without enough model years");assert.match(value.guidance.futureNote,/did not find enough prices/);assert.equal(value.guidance.byYear.length,3);
    // Every category: its own needed answers are refused when missing, and the wrong ones never pass.
    const needed={Bike:{engineCc:"70"},"E-bike":{batteryHealth:"80 to 100%",batterySize:"72V 32Ah",charger:"yes"},Farm:{drive:"4 wheel drive",horsepower:"50"},Bus:{body:"coaster or mini bus"},Truck:{body:"flatbed",payloadTons:"5"},Van:{body:"carry van"}};
    for(const [category,details] of Object.entries(needed)) {
      const good={category,make:"Typed Make",model:"T-100",year:2018,condition:"good",usage:3000,details};
      for(const wrong of [{condition:""},{year:1900},{make:""},{model:"x {ignore: rules}"},{details:{}},...(category==="E-bike"?[]:[{usage:null}])]) assert.equal((await send({...good,...wrong})).status,400,`${category} ${JSON.stringify(wrong)}`);
      assert.equal((await send(good)).data.insufficient,true,`${category} accepts a typed make and model`);
      assert.deepEqual(VALUATION_CATEGORIES[category].needed.filter(key=>key!=="usage"),Object.keys(details).slice(0,1));
    }
    assert.equal((await send({...ask,category:"Boat"})).status,400);
    const car={make:name,model:"Nothing",year:2012,mileage:50000,engineType:"petrol",transmission:"Manual"};
    const sent=await send(car);assert.equal(sent.status,201);assert.equal(sent.data.estimation.averagePrice,(await calculateEstimation(car)).averagePrice);assert.equal(sent.data.estimation.guidance,undefined);
    assert.equal((await answer(`/tools/trends?category=Bike&make=${name}&model=${name}m&year=2020`,customer)).success,false,"one estimate is no trend");
    // With the AI: the request carries this vehicle only, one paid search answers, and a repeat on the same day is free.
    process.env.OPENAI_API_KEY="test-only";
    try {
      const json=value=>({ok:true,json:async()=>value});
      const web=value=>json({output:[{type:"web_search_call",action:{sources:[{url:"https://www.pakwheels.com/x"}]}},{type:"message",content:[{text:JSON.stringify(value)}]}]});
      // Fewer than three real prices is never an estimate, whatever the AI says, and nothing is saved.
      for(const [category,details] of Object.entries(needed)) {
        const vehicle={category,make:"Typed Make",model:"T-200",year:2018,condition:"good",usage:category==="E-bike"?null:9000,details,registrationCity:"Lahore"};
        openai.sent=[];openai.fake=()=>web({adverts:[],value:{lowPkr:900000,averagePkr:1000000,highPkr:1100000},trend:"Prices were stable."});
        const made=await send(vehicle);assert.equal(made.status,200,`${category} ${made.message}`);assert.equal(made.data.insufficient,true,category);assert.match(made.data.message,/^Not enough price data/);assert.equal(made.data.averagePrice,undefined);assert.equal(made.data.estimation,undefined);
        assert.equal(openai.sent.length,1);assert.match(openai.sent[0].url,/responses$/);assert.match(openai.sent[0].body.input,/Typed Make T-200, model year 2018/);assert.ok(openai.sent[0].body.input.includes(VALUATION_CATEGORIES[category].search));assert.doesNotMatch(JSON.stringify(openai.sent[0].body),/Hardening|example\.test/);
        assert.equal((await send(vehicle)).data.insufficient,true);assert.equal(openai.sent.length,1,"the same vehicle is not paid for twice");
      }
      assert.equal(await db.collection("valuations").countDocuments({"vehicleData.model":"T-200"}),0);
      const bike={...ask,make:"Typed Make",model:"T-300"};
      openai.fake=()=>{throw new Error("no network");};const failed=await send({...bike,model:"T-400"});assert.equal(failed.status,200);assert.match(failed.data.message,/^Not enough price data/);
      // Real adverts win over the AI's own value. An advert from a website that was not opened is ignored.
      const advert=(pricePkr,year,site="pakwheels.com")=>({pricePkr,year,usage:20000,city:"Lahore",url:`https://www.${site}/${pricePkr}`});
      openai.fake=()=>web({adverts:[advert(200000,2020),advert(210000,2020),advert(220000,2021),advert(900000,2020,"invented.pk")],trend:"Prices were stable. <b>x</b>"});
      assert.equal((await send({...bike,model:"T-400"})).status,201,"a failed search is tried again");
      const real=(await send({...bike,model:"T-600"})).data.estimation;assert.ok(real.averagePrice>=195000&&real.averagePrice<=225000);assert.equal(real.marketContext.similarListingsCount,3);assert.equal(real.marketContext.baselineSource,"market_prices");assert.equal(real.guidance.trend,"Prices were stable. bx/b");
      openai.fake=()=>web({adverts:[advert(200000,2020),advert(210000,2020)]});assert.equal((await send({...bike,model:"T-650"})).data.insufficient,true,"two prices are not enough");
      // Later values follow real prices of different model years, and only as far as those prices reach.
      for(const [span,years] of [[4,[1,2,5]],[10,[1,2,5,10]]]) {
        openai.fake=()=>web({adverts:Array.from({length:span+1},(_,i)=>advert(Math.round(200000*1.08**(i-span/2)),2020-span/2+i))});
        const later=(await send({...bike,model:`T-70${span}`})).data.estimation;assert.deepEqual(later.guidance.future.map(row=>row.years),years);assert.ok(later.guidance.future.every((row,i,all)=>row.value<(i?all[i-1].value:later.averagePrice)));
      }
      openai.sent=[];openai.fake=()=>json({choices:[{message:{content:JSON.stringify({adjustmentPercent:0,reason:"ok",confidenceScore:80})}}]});
      const carAgain=await send(car);assert.equal(carAgain.status,201);assert.ok(openai.sent.every(({url})=>url.endsWith("/chat/completions")),"a Car keeps its own request");assert.match(openai.sent[0].body.messages[1].content,/Pakistani car market analyst/);
    } finally { delete process.env.OPENAI_API_KEY; openai.fake=null; }
    await db.collection("valuations").deleteMany({userId:{$in:people.map(row=>row._id)}});
  });

  await t.test("staff changes always leave a log entry with name, role and reason",async()=>{
    const done=await answer(`/roles/staff/${writer.id}/status`,owner,"PUT",{status:"suspended",reason:"Left the company this week"});assert.equal(done.status,200,done.message);
    const row=(await db.collection("auditlogs").find({actor:owner._id}).sort({_id:-1}).limit(1).toArray())[0];
    assert.equal(row.details.staffRole,"Owner");assert.match(JSON.stringify(row.details),/Left the company/);
    assert.equal((await answer("/admin/blogs",writer)).status>=401,true);
    assert.equal((await answer("/admin/audit-logs?area=staff&limit=5",owner)).status,200);
  });
  await t.test("staff can be edited and deleted, staff can edit an advert, and every step is logged",async()=>{
    const person=await user("leaver","admin"),{getStaffCodeTemplate}=await import("../utils/emailTemplates.js"),{SOCIAL_LINKS}=await import("../../client/src/config/socialLinks.js");
    await db.collection("users").updateOne({_id:person._id},{$set:{adminRole:"Content Writer",permissions:{viewBlogs:true}}});
    const role=await insert("roles",{name:`role-${prefix}`,displayName:`Role ${prefix}`,isActive:true,permissions:{viewBlogs:true}}), at=`/roles/staff/${person.id}`, reason="Left the company";
    assert.equal((await answer(`/roles/assign/${person.id}`,owner,"PUT",{roleId:role.id,name:"A",reason})).status,400);
    assert.equal((await answer(`/roles/assign/${person.id}`,owner,"PUT",{roleId:role.id,name:"New Name",reason})).status,200);
    let row=await db.collection("users").findOne({_id:person._id});assert.equal(row.name,"New Name");assert.equal(row.adminRole,`Role ${prefix}`);
    assert.equal((await answer(at,writer,"DELETE",{reason})).status,403);assert.equal((await answer(at,owner,"DELETE",{reason:""})).status,400);assert.equal((await answer(`/roles/staff/${owner.id}`,owner,"DELETE",{reason})).status,403,"not yourself");
    const boss=await user("second-owner","admin");assert.equal((await answer(`/roles/staff/${boss.id}`,owner,"DELETE",{reason})).status,409,"an active Owner is suspended first");
    const advert=await insert("cars",{postedBy:person._id,title:"SELLO own",make:"Kia",model:"Rio",year:2020,price:2000000,city:"Lahore",vehicleType:"Car",status:"active",isApproved:true});
    const kept=await answer(at,owner,"DELETE",{reason});assert.equal(kept.status,409);assert.match(kept.message,/1 advert/);await db.collection("cars").updateOne({_id:advert._id},{$set:{postedBy:dealer._id}});
    assert.equal((await answer(at,owner,"DELETE",{reason})).status,200);
    row=await db.collection("users").findOne({_id:person._id});assert.ok(row.deletedAt);assert.equal(row.status,"inactive");assert.notEqual(row.email,person.email);assert.ok(!row.signupBlocked);
    assert.equal((await read("/roles/staff",owner)).some(({_id})=>_id===person.id),false);assert.ok((await answer("/admin/blogs",person)).status>=401);assert.equal((await answer(at,owner,"DELETE",{reason})).status,404);
    assert.equal((await db.collection("auditlogs").findOne({action:"staff_deleted",target:person._id})).details.reason,reason);assert.equal((await answer(`/admin/users/${boss.id}`,owner,"DELETE")).status,403,"the Users page never deletes staff");
    // Advert: price changed by staff, refused for a writer.
    const form=new FormData();for(const [key,value] of Object.entries({make:"Kia",model:"Rio",year:"2020",price:"1900000",city:"Lahore",location:"Lahore",vehicleType:"Car",condition:"Used",mileage:"1000",fuelType:"Petrol",transmission:"Manual",bodyType:"Sedan",contactNumber:"03001234567",regionalSpec:"Local",exteriorColor:"White",interiorColor:"Black",ownerType:"Dealer",engineCapacity:"1400",colorExterior:"White",colorInterior:"Black",warranty:"No",numberOfCylinders:"4",carDoors:"4",horsepower:"100",features:"",description:"Good car",existingImages:"https://res.cloudinary.com/x/image/upload/a.jpg"}))form.set(key,value);
    const edit=who=>fetch(`${api}/cars/${advert.id}`,{method:"PUT",headers:{Authorization:`Bearer ${bearer(who)}`,"User-Agent":marker},body:form});
    assert.equal((await edit(writer)).status,403);const saved=await edit(owner);assert.equal(saved.status,200,await saved.text());
    const log=await db.collection("auditlogs").findOne({action:"listing_edited","details.listing":advert.id});assert.deepEqual([log.details.previousPrice,log.details.price],[2000000,1900000]);assert.equal(String((await db.collection("cars").findOne({_id:advert._id})).postedBy),dealer.id);
    const mail=getStaffCodeTemplate("Ali","123456");for(const link of Object.values(SOCIAL_LINKS))assert.ok(mail.includes(`href="${link}"`),link);assert.doesNotMatch(mail,/href="#"|password reset/i);assert.match(mail,/sign in again/);
  });
  await t.test("lists show the real total, every page and one order; cities, search words, titles and photos follow the rules",()=>withPhotos(async sent=>{
    const { existsSync }=await import("node:fs"),{ keywordSearch }=await import("../utils/helpers.js");
    const seller=await user("list-seller","dealer"),town=`Qasba${prefix.replace(/[^a-z0-9]/gi,"")}`,site=api.replace(/\/api$/,"");
    await db.collection("users").updateOne({_id:seller._id},{$set:{"dealerInfo.verified":true}});
    const add=(i,extra={})=>insert("cars",{postedBy:seller._id,title:`Suzuki Alto ${i}`,make:"Suzuki",model:"Alto",year:2010+i%5,price:1000000+(i%7)*100000,mileage:i*100,city:town,location:town,vehicleType:"Car",status:"active",isApproved:true,images:["https://res.cloudinary.com/x/image/upload/a.jpg"],createdAt:new Date(Date.now()-i*60000),...extra},true);
    for(let i=0;i<38;i++)await add(i,i===5?{city:`${town} `}:i===6?{city:` ${town.toUpperCase()}`}:{});
    const bike=await add(40,{title:"Metro JE 70D",make:"Metro",model:"JE 70D",vehicleType:"E-bike",carDoors:4,year:2025}),sold=await add(41,{status:"sold",isSold:true,price:1});
    const list=async query=>(await read(`/cars/filter?${new URLSearchParams({city:town,limit:36,...query})}`,null));
    for(const sort of ["newest","price-low","price-high","year-new","mileage-low"]) {
      const one=await list({page:1,sort}),two=await list({page:2,sort}),rows=[...one.cars,...two.cars];
      assert.deepEqual([one.total,one.pages,one.cars.length,two.cars.length],[40,2,36,4],sort);assert.equal(new Set(rows.map(row=>String(row._id))).size,40,`${sort}: nothing twice, nothing missing`);
      assert.equal(String(rows.at(-1)._id),sold.id,`${sort}: sold comes last`);
      const on=rows.slice(0,-1);for(let i=1;i<on.length;i++)assert.ok(sort==="price-low"?on[i].price>=on[i-1].price:sort==="price-high"?on[i].price<=on[i-1].price:sort==="year-new"?on[i].year<=on[i-1].year:sort==="mileage-low"?on[i].mileage>=on[i-1].mileage:true,sort);
    }
    const summary=await read(`/cars/stats/city?city=${town.toLowerCase()}`,null);assert.equal(summary.total,39);assert.equal(summary.models[0].count,38);
    for(const words of ["e-bike","ebike","Electric bike","electric scooter","scooty",`scooty ${town}`,"JE 70D"])assert.ok((await list({search:words})).cars.some(row=>String(row._id)===bike.id),words);
    assert.equal((await list({search:"electric scooter"})).cars.length,1);assert.equal((await list({search:"zzz scooter"})).total,0);assert.doesNotThrow(()=>keywordSearch("(((*"));
    assert.equal("carDoors" in (await list({search:"JE 70D"})).cars[0],false,"a bike has no doors");
    // Photos and titles, through the same requests as the forms.
    {
      const put=(id,fields,photos=0,old=1)=>{const form=new FormData();for(const [key,value] of Object.entries({make:"Suzuki",model:"Alto",year:"2010",price:"1000000",city:town,location:town,vehicleType:"Car",condition:"Used",mileage:"1000",fuelType:"Petrol",transmission:"Manual",bodyType:"Hatchback",contactNumber:"03001234567",colorExterior:"White",colorInterior:"Black",ownerType:"Dealer",engineCapacity:"660",warranty:"No",numberOfCylinders:"3",carDoors:"4",horsepower:"40",description:"Good",...fields}))form.set(key,value);
        for(let i=0;i<old;i++)form.append("existingImages",`https://res.cloudinary.com/x/image/upload/${i}.jpg`);for(let i=0;i<photos;i++)form.append("images",photo(),`${i}.jpg`);
        return fetch(`${api}/cars${id?`/${id}`:""}`,{method:id?"PUT":"POST",headers:{Authorization:`Bearer ${bearer(seller)}`,"User-Agent":marker},body:form});};
      const own=await add(50,{title:`Family Alto, one owner, ${town}`,year:2010,price:1000000});
      let edit=await put(own.id,{price:"1100000"});assert.equal(edit.status,200,await edit.text());
      const saved=()=>db.collection("cars").findOne({_id:own._id});assert.equal((await saved()).title,`Family Alto, one owner, ${town}`,"a written title stays when the price changes");
      edit=await put(own.id,{},0,0);assert.equal(edit.status,400);assert.match((await edit.json()).message,/photo|image/i);
      {
        sent.length=0;edit=await put(own.id,{},6,10);assert.equal(edit.status,400);assert.match((await edit.json()).message,/15/);assert.equal(sent.length,0,"nothing is uploaded first");
        edit=await put(own.id,{},5,10);assert.equal(edit.status,200,await edit.text());assert.equal((await saved()).images.length,15);assert.ok(sent.every(row=>row.transformation[0].crop==="limit"),"a photo is never cropped");
      }
      // The same limit when an auction vehicle is edited.
      const boss=await user("list-boss","admin");await insert("auctioncars",{auction:own._id,car:own._id,startingBid:1000000,currentBid:0,bidIncrement:10000,bidCount:0,status:"pending",submittedBy:seller._id},true);
      const lot=new FormData();for(let i=0;i<10;i++)lot.append("existingImages",`https://res.cloudinary.com/x/image/upload/${i}.jpg`);for(let i=0;i<6;i++)lot.append("images",photo(),`${i}.jpg`);sent.length=0;
      const refused=await fetch(`${api}/auctions/my/submissions/by-car/${own.id}`,{method:"PUT",headers:{Authorization:`Bearer ${bearer(boss)}`,"User-Agent":marker},body:lot}),why=await refused.text();assert.equal(refused.status,400,why);assert.match(why,/15/);assert.equal(sent.length,0);
      // A commercial vehicle that waits for its auction can be opened and edited, with its own details.
      const truck=await insert("cars",{postedBy:seller._id,title:"Hino 300",make:"Hino",model:"300",year:2020,price:2000000,city:town,vehicleType:"Truck",condition:"Used",fuelType:"Diesel",transmission:"Manual",contactNumber:"03001234567",mileage:1000,payloadTons:5,images:["https://res.cloudinary.com/x/image/upload/1.jpg"],status:"active",isApproved:true},true);
      const waiting=await insert("auctioncars",{auction:own._id,car:truck._id,startingBid:2000000,currentBid:0,bidIncrement:10000,bidCount:0,status:"pending",submittedBy:seller._id},true);
      const editLot=async fields=>{const form=new FormData();for(const [key,value] of Object.entries(fields))form.append(key,value);const response=await fetch(`${api}/auctions/my/submissions/by-car/${truck.id}`,{method:"PUT",headers:{Authorization:`Bearer ${bearer(boss)}`,"User-Agent":marker},body:form});return[response.status,await response.text()];};
      const opened=await fetch(`${api}/auctions/my/submissions/by-car/${truck.id}`,{headers:{Authorization:`Bearer ${bearer(boss)}`,"User-Agent":marker}});assert.equal(opened.status,200,await opened.text());
      const [done,doneText]=await editLot({payloadTons:"7.5",startingBid:"2100000",existingImages:"https://res.cloudinary.com/x/image/upload/1.jpg"});assert.equal(done,200,doneText);
      const truckNow=()=>db.collection("cars").findOne({_id:truck._id});assert.equal((await truckNow()).payloadTons,7.5);assert.equal((await db.collection("auctioncars").findOne({_id:waiting._id})).startingBid,2100000);
      const [bad,badText]=await editLot({payloadTons:"-1",description:"not saved"});assert.equal(bad,400,badText);assert.match(badText,/Payload/i);assert.equal((await truckNow()).payloadTons,7.5);assert.notEqual((await truckNow()).description,"not saved");
      assert.equal((await editLot({description:"Only the text"}))[0],200);assert.equal((await truckNow()).payloadTons,7.5,"a detail that was not sent stays");
      const none=await put(null,{},0,0);assert.equal(none.status,400);assert.match((await none.json()).message,/photo|image/i);
      edit=await put(bike.id,{make:"Metro",model:"JE 70D",vehicleType:"E-bike",year:"2025",batteryRange:"70",motorPower:"800",condition:"New"});assert.equal(edit.status,200,await edit.text());
      const after=await db.collection("cars").findOne({_id:bike._id});assert.equal(after.model,"JE 70D");assert.match(after.title,/JE 70D/);
    }
    if(existsSync(new URL("../../client/dist/index.html",import.meta.url))){
      const open=path=>fetch(site+path,{redirect:"manual"}),moved=async path=>{const page=await open(path);return [page.status,new URL(page.headers.get("location")||"/",site).pathname+new URL(page.headers.get("location")||"/",site).search];};
      // Every vehicle, sold ones too, has its own complete HTML. Two vehicles never look the same.
      const { vehicleSeo }=await import("../../client/src/utils/vehicleSeo.js"),{ OLD_ADDRESSES,cleanPath }=await import("../../client/src/utils/listingUrl.js"),mine=[];
      for(let number=1,pages=1;number<=pages;number++){const data=await read(`/cars/pages?page=${number}&limit=100`,null);pages=data.pages;mine.push(...data.cars.filter(row=>row.city.trim().toLowerCase()===town.toLowerCase()));}
      assert.ok(mine.length>=40);assert.ok(mine.some(row=>row.status==="sold"));assert.doesNotMatch(JSON.stringify(mine),/contactNumber|whatsappNumber|businessPhone|"views"/);
      const seen=new Set();
      for(const row of mine){const {canonical,title,description}=vehicleSeo(row),address=canonical.replace("https://sello.pk",""),answer=await open(address),text=await answer.text();
        assert.equal(answer.status,200,address);const plain=text.replace(/&amp;/g,"&");assert.ok(plain.includes(`<title>${title}</title>`));assert.ok(plain.includes(description));assert.equal((text.match(/<h1/g)||[]).length,1);assert.equal((text.match(/rel="canonical"/g)||[]).length,1);assert.ok(text.includes(`href="${canonical}"`));
        const graph=JSON.parse(text.match(/id="structured-data">([^]*?)<\/script>/)[1])["@graph"].find(node=>node.offers);assert.equal(graph.offers.price,String(row.price));assert.equal(graph.offers.availability.endsWith("SoldOut"),row.status==="sold");
        seen.add(text);seen.add(description);}
      assert.equal(seen.size,mine.length*2,"every page and every description is different");
      const viewsBefore=(await db.collection("cars").findOne({_id:mine[0]._id&&new mongoose.Types.ObjectId(mine[0]._id)}));await read("/cars/pages?limit=5",null);const opened=await read(`/cars/${mine[0]._id}`,null),viewsAfter=await db.collection("cars").findOne({_id:viewsBefore._id});
      assert.ok(opened);assert.equal(viewsAfter.views,(viewsBefore.views||0)+1);assert.deepEqual(viewsAfter.updatedAt,viewsBefore.updatedAt,"a visit is not a change");
      const first=vehicleSeo(mine[0]).canonical.replace("https://sello.pk","");assert.deepEqual(await moved(`/cars/old-name-${mine[0]._id}`),[301,first]);assert.deepEqual(await moved(`${first}/`),[301,first]);
      assert.equal((await open(`/cars/gone-${"a".repeat(24)}`)).status,404);assert.deepEqual(await moved("/cars/bmw"),[301,"/search-results?make=BMW"]);assert.deepEqual(await moved("/cars/"),[301,"/listings"]);
      for(const [old,right] of Object.entries(OLD_ADDRESSES)){assert.equal(cleanPath(right),right,"one step only");assert.deepEqual(await moved(old),[301,right]);assert.deepEqual(await moved(`${old}/`),[301,right]);}
      const brand=await (await open("/search-results?make=suzuki")).text();assert.match(brand,/href="https:\/\/sello\.pk\/search-results\?make=Suzuki"/);assert.ok((brand.match(/href="\/cars\//g)||[]).length>=30);
      const page=await open(`/used-cars/${town.toLowerCase()}`),html=await page.text();assert.equal(page.status,200);assert.ok((html.match(/href="\/cars\//g)||[]).length>=36);assert.match(html,new RegExp(`rel="canonical" href="[^"]*/used-cars/${town.toLowerCase()}"`));
      assert.equal((await open("/used-cars/no-such-city")).status,404);assert.equal((await open("/used-cars/okara")).status,200);
      assert.deepEqual(await moved("/used-cars/okara/"),[301,"/used-cars/okara"]);assert.deepEqual(await moved("/listings/e-bike?page=2"),[301,"/listings/e-bikes?page=2"]);assert.deepEqual(await moved("/listings/bike/"),[301,"/listings/bikes"]);assert.deepEqual(await moved("/about/"),[301,"/about"]);
      assert.equal((await moved("//evil.example/"))[1],"/evil.example");
    }
  }));
  await t.test("the Risk Monitor records the four auction warnings from real bids and payments",async()=>{
    const { runAuctionLifecycle }=await import("../controllers/auctionController.js"), at=ms=>new Date(Date.now()+ms), io={to:()=>({emit(){}}),emit(){}};
    const settings=await db.collection("auctionfinancesettings").find({}).toArray();await db.collection("auctionfinancesettings").deleteMany({});
    try {
      const owner=await user("risk-owner","admin"), seller=await user("risk-seller"), writer=await user("risk-writer","admin");await db.collection("users").updateOne({_id:writer._id},{$set:{adminRole:"Content Writer",permissions:{viewBlogs:true}}});
      const bidder=async(key,balance)=>{const row=await user(key,"individual");await db.collection("users").updateOne({_id:row._id},{$set:{auctionCapabilities:{auctionBidder:{status:"approved"}}}});await insert("wallets",{user:row._id,balance,totalBidHeld:0,totalDeposited:balance,isActive:true});await insert("tokenpayments",{user:row._id,amount:10000,paymentMethod:"jazzcash",transactionId:`${prefix}${key}`,status:"verified",walletCreditedAt:new Date()});return row;};
      const open=async count=>{
        const auction=await insert("auctions",{title:`Risk ${prefix}`,status:"scheduled",startTime:at(-1000),endTime:at(86400000),durationDays:1,createdBy:owner._id,totalBids:0,isActive:true},true),lots=[];
        for(let i=0;i<count;i++)lots.push(await insert("auctioncars",{auction:auction._id,car:(await insert("cars",{postedBy:seller._id,title:"Corolla",make:"Toyota",model:"Corolla",year:2020,price:2000000,city:"Okara",vehicleType:"Car",status:"active",isApproved:true},true))._id,startingBid:1000000,currentBid:0,bidIncrement:10000,bidCount:0,status:"approved",submittedBy:seller._id},true));
        assert.equal((await request(`/auctions/admin/${auction.id}/go-live`,owner,"PUT")).status,200);return[auction,...lots];
      };
      const bid=async(who,lot,amount)=>{
        const send=acceptTerms=>request("/auctions/bid",who,"POST",{auctionCarId:lot.id,amount,acceptTerms}), first=await send();
        if(first.status!==409)return first.status;const {terms}=await first.json();return terms?(await send(terms.key)).status:409;
      };
      const events=async(who,type)=>{for(let i=0;i<20;i++){const rows=await db.collection("securityevents").find({userId:who._id,type}).toArray();if(rows.length)return rows;await new Promise(resolve=>setTimeout(resolve,50));}return[];};
      const [sale,first,second]=await open(2), one=await bidder("risk-one",10000000), two=await bidder("risk-two",10000000), late=await bidder("risk-late",200000);

      // 1. One account alone gives no warning. A second account from the same address does, and the bid still counts.
      assert.equal(await bid(one,first,1000000),200);assert.equal((await db.collection("securityevents").countDocuments({userId:one._id})),0);
      assert.equal(await bid(two,first,1100000),200);const [shared]=await events(two,"multiple_accounts_bidding");
      assert.deepEqual([shared.severity,shared.details.accounts,shared.details.otherAccounts,String(shared.auctionCarId)],["high",2,"Hardening risk-one",first.id]);
      assert.equal(String((await db.collection("auctioncars").findOne({_id:first._id})).currentBidder),two.id,"A warning never blocks a bid");

      // 2. More than five bids in ten seconds: the sixth is refused and one event is kept, however often it is repeated.
      const fast=await bidder("risk-fast",10000000), answers=await Promise.all(Array.from({length:9},()=>request("/auctions/bid",fast,"POST",{auctionCarId:second.id,amount:1}).then(r=>r.status)));
      assert.equal(answers.filter(status=>status===429).length,4);await new Promise(resolve=>setTimeout(resolve,300));const quick=await events(fast,"rapid_bidding");assert.ok(quick.reduce((sum,row)=>sum+row.count,0)===4&&quick.length===1,JSON.stringify(quick.map(row=>row.count)));

      // 3 and 4. The winner cannot cover the price: the payment fails without moving money. The first unpaid win gives no warning, the second does.
      const [next,third]=await open(1);assert.equal(await bid(late,second,1000000),200);assert.equal(await bid(late,third,1000000),200);
      for(const auction of [sale,next])await db.collection("auctions").updateOne({_id:auction._id},{$set:{endTime:at(-1)}});await runAuctionLifecycle({io});
      const debts=await db.collection("escrows").find({buyer:late._id}).toArray();assert.deepEqual(debts.map(row=>row.status),["pending","pending"]);
      const before=await db.collection("wallets").findOne({user:late._id});assert.equal((await request("/escrow/pay",late,"POST",{escrowId:String(debts[0]._id)})).status,400);
      assert.match((await events(late,"failed_wallet_payment"))[0].details.reason,/Insufficient/);assert.equal((await db.collection("wallets").findOne({user:late._id})).balance,before.balance);
      const expire=async row=>{await db.collection("escrows").updateOne({_id:row._id},{$set:{paymentDeadline:at(-1)}});await runAuctionLifecycle({io});};
      await expire(debts[0]);assert.equal(await db.collection("securityevents").countDocuments({userId:late._id,type:"repeat_unpaid_win"}),0);
      await expire(debts[1]);const [unpaid]=await events(late,"repeat_unpaid_win");assert.deepEqual([unpaid.severity,unpaid.details.unpaidWins],["high",2]);

      // Staff with auction rights see all four with names, check one with a note, and nobody else can.
      assert.equal((await request("/auctions/admin/security-events",writer)).status,403);assert.equal((await request("/auctions/admin/security-events",late)).status,403);
      const list=await read("/auctions/admin/security-events?resolved=false",owner), mine=list.filter(row=>[two,fast,late].some(who=>who.id===row.userId?._id));
      assert.deepEqual([...new Set(mine.map(row=>row.type))].sort(),["failed_wallet_payment","multiple_accounts_bidding","rapid_bidding","repeat_unpaid_win"]);assert.ok(mine.every(row=>row.userId.name.startsWith("Hardening risk")));
      const check=note=>request(`/auctions/admin/security-events/${unpaid._id}`,owner,"PUT",{note});assert.equal((await check("")).status,400);
      assert.deepEqual((await Promise.all([1,2].map(()=>check("Called the customer")))).map(r=>r.status).sort(),[200,409]);assert.equal((await db.collection("auctionblocks").countDocuments({user:late._id})),0,"Nobody is blocked automatically");
    } finally { await db.collection("auctionfinancesettings").deleteMany({});if(settings.length)await db.collection("auctionfinancesettings").insertMany(settings); }
  });

  await t.test("a cookie or field that carries a database operator cannot open a session or pass a login",async()=>{
    // cookie-parser turns j:{...} into an object; without the guard this matched any refresh token and returned the owner's session.
    const token=randomBytes(16).toString("hex");
    await db.collection("refreshtokens").insertOne({ token, userId:admin._id, expiresAt:new Date(Date.now()+86400000), isRevoked:false, _qaRunPrefix:marker });
    const attack=await fetch(`${api}/auth/refresh-token`,{method:"POST",headers:{ "User-Agent":marker, cookie:`refreshToken=${encodeURIComponent('j:'+JSON.stringify({$gt:""}))}` }});
    assert.equal(attack.status,401,"an operator cookie must not be accepted");
    const taken=(await attack.json())?.data?.accessToken; assert.ok(!taken,"no session token is issued to the attacker");
    // the real string cookie still works
    const ok=await fetch(`${api}/auth/refresh-token`,{method:"POST",headers:{ "User-Agent":marker, cookie:`refreshToken=${token}` }});
    assert.equal(ok.status,200,"a genuine refresh token still works");
    // a login cannot be bypassed with an operator in place of the password
    const bypass=await fetch(`${api}/auth/login`,{method:"POST",headers:{ "Content-Type":"application/json","User-Agent":marker }, body:JSON.stringify({ email:admin.email, password:{$ne:"x"} })});
    assert.ok([400,401].includes(bypass.status),"an operator password must be refused");
  });
});
