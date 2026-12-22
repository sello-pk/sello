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
