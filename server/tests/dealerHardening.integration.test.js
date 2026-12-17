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
      ["auditlogs", { actor: { $in: users } }], ["refreshtokens", { userId: { $in: users } }],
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
  await t.test("repeated and five concurrent backfills create one profile and one audit; ineligible accounts are untouched",async()=>{
    await currentMember(other);
    const response=await Promise.all(Array.from({length:5},()=>apply([other.id,customer.id])));
    const results=[];for(const r of response){assert.equal(r.status,200);results.push((await r.json()).data);}
    assert.equal(results.reduce((n,x)=>n+x.created,0),1);assert.ok(results.every(x=>x.ineligible===1&&x.failed.length===0));
    assert.equal(await db.collection("inspectionproviders").countDocuments({owner:other._id}),1);
    assert.equal(await db.collection("inspectionproviders").countDocuments({owner:customer._id}),0);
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

});
