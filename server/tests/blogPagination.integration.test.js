import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";

const before = process.env.SELLO_BLOG_STAGE === "before";
test(`blog pagination ${before ? "before reproduction" : "regression"} on guarded sello_test`, { timeout: 600000 }, async t => {
  const uri=process.env.SELLO_TEST_URI;assert.ok(uri,"Explicit local test URI required");const target=new URL(uri);
  assert.equal(target.protocol,"mongodb:");assert.equal(target.hostname,"127.0.0.1");assert.equal(target.port,"27151");assert.equal(target.pathname,"/sello_test");
  const client=new mongoose.mongo.MongoClient(uri,{serverSelectionTimeoutMS:5000});await client.connect();const db=client.db();
  assert.equal(db.databaseName,"sello_test");const hello=await db.command({hello:1});assert.equal(hello.setName,"partner-qa");assert.equal(hello.isWritablePrimary,true);
  mongoose.connection.setClient(client);
  Object.assign(process.env,{MONGO_URI:uri,NODE_ENV:"development",ENABLE_EMAIL_NOTIFICATIONS:"false",SAFEPAY_LIVE_ENABLED:"false",SAFEPAY_SANDBOX_ENABLED:"false",JWT_SECRET:randomBytes(32).toString("hex"),DEBUG_AUTH:"false"});
  const prefix=randomBytes(6).toString("hex"),marker=`sello_blog_${prefix}`,evidence=join(tmpdir(),`${marker}-${before?"before":"after"}`);await mkdir(evidence,{recursive:true});
  let sequence=0,http;const records=[],screenshots=[],facts={marker,stage:before?"before":"after"};
  const id=()=>new mongoose.Types.ObjectId(prefix+(++sequence).toString(16).padStart(12,"0"));
  const insert=async(collection,data)=>{const record={...data,_id:id(),_testRunPrefix:marker};await db.collection(collection).insertOne(record);records.push(collection);return record;};
  t.after(async()=>{
    if(http){http.closeAllConnections();await new Promise(resolve=>http.close(resolve));}
    assert.equal(db.databaseName,"sello_test");
    for(const collection of [...new Set(records)].reverse())await db.collection(collection).deleteMany({_testRunPrefix:marker});
    await writeFile(join(evidence,"results.json"),JSON.stringify({...facts,screenshots},null,2));
    await mongoose.disconnect();console.log(`Blog evidence: ${evidence}`);
  });
  const admin=await insert("users",{name:`Blog auditor ${prefix}`,email:`${marker}@example.test`,role:"admin",status:"active",isEmailVerified:true});
  const category=[];for(let n=0;n<4;n++)category.push(await insert("categories",{name:`${marker} category ${n}`,slug:`${marker}-category-${n}`,type:"blog",isActive:true,order:n}));
  const baseline={total:await db.collection("blogs").countDocuments(),published:await db.collection("blogs").countDocuments({status:"published"}),
    views:(await db.collection("blogs").aggregate([{$group:{_id:null,total:{$sum:"$views"}}}]).toArray())[0]?.total||0,comments:await db.collection("comments").countDocuments()};
  const image="data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="#050B20"/><text x="30" y="200" fill="white" font-size="30">Blog pagination audit</text></svg>');
  const corpus=[];
  for(let n=0;n<250;n++){
    const date=new Date(Date.UTC(2025,9,1)+Math.floor((249-n)/5)*86400000*9);
    const record={_id:id(),_testRunPrefix:marker,title:`${marker} article ${String(n).padStart(4,"0")}`,slug:`${marker}-article-${n}`,content:"<p>"+"Automotive ownership news and practical buying advice. ".repeat(30)+"</p>",excerpt:"Automotive news, ownership advice, maintenance information and practical car buying guides for local readers.",featuredImage:image,author:admin._id,category:category[n%4]._id,tags:["ownership",n%2?"maintenance":"buying"],status:n<100?"published":n<200?"draft":"scheduled",views:n,createdAt:date,updatedAt:date,publishedAt:n<100?date:new Date("2099-01-01")};if(n===99)delete record.publishedAt;corpus.push(record);
  }
  records.push("blogs");await db.collection("blogs").insertMany(corpus);
  for(const status of ["approved","pending","rejected"])await insert("comments",{blog:corpus[0]._id,user:admin._id,content:"Marked pagination audit comment",status,createdAt:new Date()});
  const {pathToFileURL}=await import("node:url");
  if(process.env.SELLO_BLOG_BASELINE_ROOT&&!before)throw new Error("Baseline checkout is allowed only for BEFORE reproduction");
  const appModule=before&&process.env.SELLO_BLOG_BASELINE_ROOT?pathToFileURL(join(process.env.SELLO_BLOG_BASELINE_ROOT,"server/app.js")).href:new URL("../app.js",import.meta.url).href;
  const {app}=await import(appModule);http=app.listen(0,"127.0.0.1");await once(http,"listening");const origin=`http://127.0.0.1:${http.address().port}`,api=origin+"/api";
  const token=jwt.sign({id:String(admin._id),type:"access"},process.env.JWT_SECRET);
  const request=(path,authed=false)=>fetch(api+path,{headers:authed?{Authorization:`Bearer ${token}`}:{}});
  const read=async(path,authed=false)=>{const response=await request(path,authed);assert.equal(response.status,200);return(await response.json()).data;};
  const scope=`search=${marker}`;
  facts.small={databaseTotal:250,databasePublished:100,baseline,admin:await read(`/blogs?${scope}&status=all&limit=20`,true),public:await read(`/blogs?${scope}&limit=12`),dashboard:await read("/admin/dashboard",true)};
  // Persist counts/IDs only, never credentials or article payloads.
  facts.small.admin={pagination:facts.small.admin.pagination,stats:facts.small.admin.stats};facts.small.public={pagination:facts.small.public.pagination};
  if(before){
    assert.equal(facts.small.admin.pagination.total,100,"Reproduced missing Admin auth: only published records are listed");
    assert.equal(facts.small.public.pagination.total,100,"Only 100 of 250 fixtures are published; this is visibility, not a cap");
  } else {
    await t.test("250 mixed blogs: Admin total and scoped status/search/category counts use the same server filters",async()=>{
      assert.equal(facts.small.admin.pagination.total,250);assert.equal(facts.small.admin.stats.total,baseline.total+250);
      assert.equal(facts.small.admin.stats.totalViews,baseline.views+31125);assert.equal(facts.small.admin.stats.totalComments,baseline.comments+3);
      assert.equal(facts.small.admin.stats.totalCategories,await db.collection("categories").countDocuments({type:"blog"}));
      const all=[];for(let page=1;page<=13;page++){const data=await read(`/blogs?${scope}&status=all&limit=20&page=${page}`,true);assert.equal(data.pagination.pages,13);all.push(...data.blogs.map(row=>row._id));}
      assert.equal(new Set(all).size,250);assert.deepEqual(new Set(all),new Set(corpus.map(row=>String(row._id))));
      for(const key of ["total","page","pages","limit"])assert.ok(Object.hasOwn(facts.small.admin.pagination,key));
      for(const key of ["total","published","draft","pending","archived","scheduled"])assert.ok(Object.hasOwn(facts.small.admin.stats,key));
      assert.equal((await request(`/blogs/slug/${corpus[100].slug}`,true)).status,200);assert.equal((await request(`/blogs/slug/${corpus[100].slug}`)).status,404);
      assert.equal((await request(`/blogs/slug/${corpus[99].slug}`)).status,200,"Legacy published posts without publishedAt stay public");
      for(const [status,expected] of [["published",100],["draft",100],["scheduled",50]]){
        const result=await read(`/blogs?${scope}&status=${status}&limit=20`,true);assert.equal(result.pagination.total,expected);assert.equal(result.pagination.pages,Math.ceil(expected/20));assert.ok(result.blogs.every(row=>row.status===status));
      }
      const byCategory=await read(`/blogs?category=${category[0]._id}&status=all&limit=20`,true);assert.equal(byCategory.pagination.total,63);
      const old=await read(`/blogs?search=${corpus[249].title}&status=all`,true);assert.equal(old.pagination.total,1);assert.equal(old.blogs[0]._id,String(corpus[249]._id));
      const pub=await read(`/blogs?${scope}&status=published`);assert.equal(pub.pagination.total,100);
      const privateResponse=await read(`/blogs?${scope}&status=draft`);assert.equal(privateResponse.pagination.total,0,"Anonymous clients must not receive private draft posts");
      const dashboard=facts.small.dashboard;assert.equal(dashboard.totalBlogs,baseline.total+250);assert.equal(dashboard.blogCounts.published,baseline.published+100);
      assert.equal(dashboard.metrics.find(metric=>metric.title==="Active Blogs").value,baseline.published+100);
      assert.equal(dashboard.metrics.length,7,"Existing metric array shape remains intact; the web renders additive totalBlogs");
      assert.deepEqual(dashboard.metrics.slice(0,7).map(row=>row.title),["Total Users","Total Dealers","Active Listings","Active Blogs","Customer Requests","Cars Sold","Total Revenue"],"Existing dashboard metric order stays compatible");
    });
    await t.test("expired Admin credentials return 401 instead of silently caching the public count",async()=>{
      const expired=jwt.sign({id:String(admin._id),type:"access",exp:Math.floor(Date.now()/1000)-60},process.env.JWT_SECRET);
      for(const path of [`/blogs?${scope}&status=all`,`/blogs/slug/${corpus[100].slug}`,"/categories?type=blog"]){
        const response=await fetch(api+path,{headers:{Authorization:`Bearer ${expired}`}});assert.equal(response.status,401);
      }
    });
    await t.test("real category/tag counts match visible posts; sorting and invalid pagination work",async()=>{
      for(const [authed,total] of [[false,25],[true,63]]){
        const cats=await read("/categories?type=blog",authed);assert.equal(cats.find(row=>row._id===String(category[0]._id)).postCount,total);
      }
      const publicAdmin=await read("/categories?type=blog&blogStatus=published",true);assert.equal(publicAdmin.find(row=>row._id===String(category[0]._id)).postCount,25);
      const {Blog}=await import("../models/blogModel.js");await Blog.init();const indexes=await db.collection("blogs").listIndexes().toArray();
      assert.ok(indexes.some(row=>JSON.stringify(row.key)===JSON.stringify({status:1,createdAt:-1,_id:-1})));
      assert.ok(indexes.some(row=>row.key.slug===1&&row.unique));
      assert.equal((await read("/blogs?search=%5B&status=all",true)).pagination.total,0,"Search punctuation is literal and valid");
      const tagged=await read(`/blogs?${scope}&tag=maintenance&limit=20`);assert.equal(tagged.pagination.total,50);
      const tags=await read(`/blogs/tags?${scope}`);assert.equal(tags.find(row=>row.tag==="ownership").count,100);
      for(const args of ["page=-1","page=no","limit=0","limit=-5","page=1.2"]){assert.equal((await request(`/blogs?${args}`)).status,400);}
      const limited=await read(`/blogs?${scope}&limit=1000`);assert.equal(limited.pagination.limit,100);assert.equal(limited.blogs.length,100);
      const oldest=[...corpus].sort((a,b)=>+a.createdAt-+b.createdAt||String(a._id).localeCompare(String(b._id)))[0];
      for(const [sort,expected] of [["oldest",oldest],["titleDesc",corpus[249]],["mostViewed",corpus[249]]]){
        const data=await read(`/blogs?${scope}&status=all&limit=1&sort=${sort}`,true);assert.equal(data.blogs[0]._id,String(expected._id));
      }
    });
  }
  if(process.env.SELLO_BLOG_BROWSER==="true")await t.test("real blog screens at 1366 and 390 px",{timeout:240000},async browserTest=>{
    const {preview}=await import("../../client/node_modules/vite/dist/node/index.js");const {chromium}=await import("playwright");const {fileURLToPath}=await import("node:url");
    const root=before&&process.env.SELLO_BLOG_BASELINE_ROOT?join(process.env.SELLO_BLOG_BASELINE_ROOT,"client"):fileURLToPath(new URL("../../client/",import.meta.url)),previous=process.cwd();process.chdir(root);
    const vite=await preview({root,mode:"sandbox",preview:{host:"127.0.0.1",port:5271,strictPort:false,proxy:{"/api":{target:origin},"/sitemap-blogs.xml":{target:origin},"/socket.io":{target:origin,ws:true}}}});
    const web=`http://127.0.0.1:${vite.httpServer.address().port}`,browser=await chromium.launch({channel:"chrome"});
    browserTest.after(async()=>{await browser.close();vite.httpServer.closeAllConnections();await new Promise(resolve=>vite.httpServer.close(resolve));process.chdir(previous);});
    for(const width of [1366,390]){
      const context=await browser.newContext({viewport:{width,height:900}}),publicContext=await browser.newContext({viewport:{width,height:900}});
      await context.addInitScript(({token,user})=>{localStorage.setItem("token",token);localStorage.setItem("user",JSON.stringify(user));localStorage.setItem("sello-cookie-consent-v1","1");},{token,user:{_id:String(admin._id),name:admin.name,email:admin.email,role:"admin",status:"active"}});
      const page=await context.newPage(),pub=await publicContext.newPage();page.setDefaultTimeout(20000);pub.setDefaultTimeout(20000);
      const shot=async(p,name)=>{const path=join(evidence,`${name}-${width}.png`);await p.screenshot({path,fullPage:true});screenshots.push({name,width,path});};
      try{
        await page.goto(web+"/admin/blogs");await page.getByText(corpus[0].title,{exact:true}).waitFor();
        await page.getByText("Total Posts",{exact:true}).scrollIntoViewIfNeeded();await shot(page,"admin-summary");
        const searched=!before&&page.waitForResponse(response=>new URL(response.url()).pathname==="/api/blogs"&&new URL(response.url()).searchParams.get("search")===marker&&response.status()===200);
        await page.getByPlaceholder("Search blogs by title, excerpt, or author...").fill(marker);
        if(searched)await searched;
        await page.getByText(corpus[0].title,{exact:true}).waitFor();
        await page.getByText("Total Views",{exact:true}).scrollIntoViewIfNeeded();await shot(page,"admin-engagement");
        await page.locator("thead").scrollIntoViewIfNeeded();await shot(page,"admin-list");
        await page.getByRole("button",{name:"Go to next page",exact:true}).scrollIntoViewIfNeeded();await shot(page,"admin-pagination");
        await page.getByRole("button",{name:"Filter draft blogs",exact:true}).click();
        if(!before)await page.getByText(corpus[100].title,{exact:true}).waitFor();
        await page.locator("thead").scrollIntoViewIfNeeded();await shot(page,"admin-draft-filter");
        if(!before){
          await page.getByRole("button",{name:"Filter all blogs",exact:true}).click();await page.getByText(corpus[0].title,{exact:true}).waitFor();
          await page.getByRole("button",{name:"Go to page 13",exact:true}).click();await page.getByText(corpus[249].title,{exact:true}).waitFor();
          await page.getByRole("button",{name:"Go to previous page",exact:true}).scrollIntoViewIfNeeded();await shot(page,"admin-last-page");
          const found=page.waitForResponse(response=>new URL(response.url()).pathname==="/api/blogs"&&new URL(response.url()).searchParams.get("search")===corpus[249].title&&response.status()===200);
          await page.getByPlaceholder("Search blogs by title, excerpt, or author...").fill(corpus[249].title);assert.equal((await(await found).json()).data.pagination.total,1);
          await page.getByText(corpus[249].title,{exact:true}).waitFor();await page.locator("thead").scrollIntoViewIfNeeded();await shot(page,"admin-search-old");
        }
        await page.goto(web+"/admin/dashboard");await page.getByText(before?"Active Blogs":"Total Blogs",{exact:true}).scrollIntoViewIfNeeded();await shot(page,"admin-dashboard");
        await page.goto(web+"/admin/blogs/categories");await page.getByText(category[0].name,{exact:true}).scrollIntoViewIfNeeded();await shot(page,"admin-categories");
        await pub.goto(web+`/blog/all?search=${marker}`);await pub.getByRole("link",{name:`Read blog post: ${corpus[0].title}`,exact:true}).waitFor();
        const consent=pub.getByRole("button",{name:"Got it",exact:true});if(await consent.isVisible())await consent.click();
        await shot(pub,"public-list");
        if(!before){
          await pub.getByRole("button",{name:"Go to next page",exact:true}).click();await pub.getByText(/Page 2 of/).waitFor();
          await pub.getByRole("button",{name:"Go to previous page",exact:true}).click();await pub.getByText(/Page 1 of/).waitFor();
          assert.ok(await pub.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"Archive controls fit the viewport");
        }
        await pub.goto(web+`/blog/all?category=${category[0]._id}`);await pub.getByRole("link",{name:`Read blog post: ${corpus[0].title}`,exact:true}).waitFor();await shot(pub,"public-category");
        if(!before){
          const oldest=corpus.slice(0,100).sort((a,b)=>+a.createdAt-+b.createdAt||String(a._id).localeCompare(String(b._id)))[0];
          await pub.goto(web+`/blog/all?search=${marker}&sort=oldest`);await pub.getByRole("link",{name:`Read blog post: ${oldest.title}`,exact:true}).waitFor();await shot(pub,"public-global-sort");
          const tagged=pub.waitForResponse(response=>new URL(response.url()).pathname==="/api/blogs"&&new URL(response.url()).searchParams.get("tag")==="maintenance"&&response.status()===200);
          await pub.goto(web+`/blog/all?search=${marker}&tag=maintenance`);assert.equal((await(await tagged).json()).data.pagination.total,50);
          await pub.getByText(/Page 1 of 5/).waitFor();await shot(pub,"public-tag");
        }
        await pub.goto(web+"/sitemap-blogs.xml");await shot(pub,"blog-sitemap");
      }finally{await context.close();await publicContext.close();}
    }
  });
  if(!before)await t.test("1005 published blogs: all pages, stable IDs, sitemap/RSS and read-only owner script",async()=>{
    // Remove only this prefix's 250 small-case posts; no seed or pre-existing data changes.
    await db.collection("blogs").deleteMany({_testRunPrefix:marker});
    const largeCategory=await insert("categories",{name:`${marker} large`,slug:`${marker}-large`,type:"blog",isActive:true});
    const large=[];for(let n=0;n<1005;n++)large.push({...corpus[0],_id:id(),title:`${marker} large ${n}`,slug:`${marker}-large-${n}`,category:largeCategory._id,status:"published",createdAt:new Date(Date.UTC(2025,0,1)+Math.floor(n/7)*86400000),updatedAt:new Date(Date.UTC(2025,0,1)+n*86400000)});
    large[1003].content="<p>Brief archive update.</p>";large[1003].excerpt="Short published news.";
    delete large[1004].slug; // Native older-shaped record; public ID routes must still work.
    await db.collection("blogs").insertMany(large);
    const expected=[...large].sort((a,b)=>+b.createdAt-+a.createdAt||String(b._id).localeCompare(String(a._id))).map(row=>String(row._id));const seen=[];
    for(let page=1;page<=11;page++){
      const data=await read(`/blogs?category=${largeCategory._id}&page=${page}&limit=100`);assert.equal(data.pagination.total,1005);assert.equal(data.pagination.pages,11);assert.equal(data.pagination.page,page);
      assert.ok(Array.isArray(data.blogs));assert.ok(data.stats);seen.push(...data.blogs.map(row=>row._id));
    }
    assert.deepEqual(seen,expected);assert.equal(new Set(seen).size,1005);
    const sitemap=await fetch(origin+"/sitemap-blogs.xml");assert.equal(sitemap.status,200);const xml=await sitemap.text();assert.equal((xml.match(new RegExp(`${marker}-large-`,"g"))||[]).length,1004);assert.ok(xml.includes(`/blog/${large[1004]._id}`));
    const rss=await fetch(origin+"/rss.xml");assert.equal(rss.status,200);const feed=await rss.text();assert.equal((feed.match(/<item>/g)||[]).length,baseline.published+1005);
    process.env.VITE_API_URL=api;
    const {fetchAllPublishedBlogs}=await import("../../client/scripts/lib/api.js?blogAudit="+prefix);
    const discovered=await fetchAllPublishedBlogs();const expectedIds=new Set(expected);assert.deepEqual(discovered.blogs.filter(row=>expectedIds.has(row._id)).map(row=>row._id),expected);
    const {createBlogSitemapHandlers}=await import("../controllers/blogFeedController.js");
    const {default:express}=await import("express");const chunks=express(),handlers=createBlogSitemapHandlers({pageSize:100});
    chunks.get("/sitemap-blogs.xml",handlers.index);chunks.get("/sitemap-blogs-:page.xml",handlers.page);
    const chunkServer=chunks.listen(0,"127.0.0.1");await once(chunkServer,"listening");const chunkOrigin=`http://127.0.0.1:${chunkServer.address().port}`;
    try {
      const index=await(await fetch(chunkOrigin+"/sitemap-blogs.xml")).text();const paths=[...index.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match=>match[1]);assert.equal(paths.length,Math.ceil((baseline.published+1005)/100));
      let urls=0;for(const path of paths){const part=await(await fetch(path)).text();const count=(part.match(/<url>/g)||[]).length;assert.ok(count<=100);urls+=count;}assert.equal(urls,baseline.published+1005);
    }finally{chunkServer.closeAllConnections();await new Promise(resolve=>chunkServer.close(resolve));}
    const {execFile}=await import("node:child_process");const {promisify}=await import("node:util");const {readFile}=await import("node:fs/promises");const {fileURLToPath}=await import("node:url");
    const sitemapOutput=join(evidence,"generated-sitemap");
    await promisify(execFile)(process.execPath,[fileURLToPath(new URL("../../client/scripts/generate-sitemap.js",import.meta.url))],{env:{...process.env,VITE_API_URL:api,SELLO_SITEMAP_OUTPUT_DIR:sitemapOutput},timeout:60000,maxBuffer:1024*1024});
    const generated=await readFile(join(sitemapOutput,"sitemap.xml"),"utf8");assert.equal((generated.match(new RegExp(`${marker}-large-`,"g"))||[]).length,1004);assert.ok(generated.includes(`/blog/${large[1004]._id}`));
    const {countBlogsFromEnvironment}=await import("../scripts/countBlogs.js");const commands=[];
    const counts=await countBlogsFromEnvironment({onCommand:name=>commands.push(name)});assert.equal(counts.totalBlogs,baseline.total+1005);assert.equal(counts.publicApiCount,baseline.published+1005);
    assert.ok(commands.every(name=>["aggregate","count","getMore","killCursors","endSessions"].includes(name)),"Owner script issues read commands only");
    const cli=await promisify(execFile)(process.execPath,[fileURLToPath(new URL("../scripts/countBlogs.js",import.meta.url))],{env:{...process.env,MONGO_URI:uri},timeout:20000,maxBuffer:1024*1024});
    assert.equal(JSON.parse(cli.stdout).totalBlogs,baseline.total+1005);assert.ok(!cli.stdout.includes(uri)&&!cli.stderr.includes(uri),"CLI never prints the URI");

    const {copyFile}=await import("node:fs/promises");const ssg=[];
    for(const route of [large[1003].slug,String(large[1004]._id),"all"]){
      const out=join(evidence,"static-html-"+route);await mkdir(out,{recursive:true});
      await copyFile(fileURLToPath(new URL("../../client/dist/index.html",import.meta.url)),join(out,"index.html"));
      let reads=0;const track=req=>{if((req.originalUrl||req.url).includes("/blogs")||(req.originalUrl||req.url).includes("/categories"))reads++;};http.on("request",track);
      try{
        await promisify(execFile)(process.execPath,[fileURLToPath(new URL("../../client/scripts/render-static-html.js",import.meta.url))],{env:{...process.env,VITE_API_URL:api,VITE_GOOGLE_CLIENT_ID:"",ONLY_ROUTE:"/blog/"+route,SELLO_STATIC_OUTPUT_DIR:out,SELLO_CONCURRENCY:"1"},timeout:90000,maxBuffer:8*1024*1024});
      }finally{http.off("request",track);}
      const html=await readFile(join(out,"blog",route,"index.html"),"utf8");
      if(route==="all")assert.ok(html.includes(`aria-label="Read blog post: ${large[1004].title}"`),"The sorted archive query is seeded into visible SSR HTML");
      else assert.ok(/class="[^"]*blog-detail-body/.test(html),"Article body must render, not just a JSON payload or skeleton");
      if(route===large[1003].slug)assert.ok(html.includes("Brief archive update."));
      assert.ok(reads<=20,"1005-post discovery stays below the production300-request window; no per-post API storm");
      ssg.push({route,apiReads:reads,path:join(out,"blog",route,"index.html")});
    }
    facts.large={total:1005,pages:11,uniqueRows:seen.length,ownerScriptCommands:[...new Set(commands)],staticHtml:ssg};
    if(process.env.SELLO_BLOG_BROWSER==="true"){
      const {preview}=await import("../../client/node_modules/vite/dist/node/index.js");const {chromium}=await import("playwright");
      const root=fileURLToPath(new URL("../../client/",import.meta.url)),previous=process.cwd();process.chdir(root);
      const vite=await preview({root,mode:"sandbox",preview:{host:"127.0.0.1",port:5272,strictPort:false,proxy:{"/api":{target:origin}}}});
      const web=`http://127.0.0.1:${vite.httpServer.address().port}`,browser=await chromium.launch({channel:"chrome"});
      try{
        for(const width of [1366,390]){
          const context=await browser.newContext({viewport:{width,height:900}});
          try{
            const page=await context.newPage();page.setDefaultTimeout(20000);await page.goto(web+`/blog/all?category=${largeCategory._id}`);
            await page.getByText(/Page 1 of 84/).waitFor();const consent=page.getByRole("button",{name:"Got it",exact:true});if(await consent.isVisible())await consent.click();
            const response=page.waitForResponse(row=>new URL(row.url()).pathname==="/api/blogs"&&new URL(row.url()).searchParams.get("page")==="84"&&row.status()===200);
            await page.getByRole("button",{name:"Go to page 84",exact:true}).click();const last=(await(await response).json()).data;
            assert.equal(last.pagination.total,1005);assert.equal(last.pagination.pages,84);assert.equal(last.blogs.length,9);
            await page.getByText(/Page 84 of 84/).waitFor();const path=join(evidence,`public-1005-last-page-${width}.png`);await page.screenshot({path,fullPage:true});screenshots.push({name:"public-1005-last-page",width,path});
            await page.getByRole("button",{name:"Go to previous page",exact:true}).click();await page.getByText(/Page 83 of 84/).waitFor();
            assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
          }finally{await context.close();}
        }
      }finally{await browser.close();vite.httpServer.closeAllConnections();await new Promise(resolve=>vite.httpServer.close(resolve));process.chdir(previous);}
    }

  });
});
