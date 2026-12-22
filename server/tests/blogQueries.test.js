import test from "node:test";
import assert from "node:assert/strict";
import { blogPagination, blogVisibility, blogFilter, blogSort } from "../services/blogQueries.js";
import { createBlogSitemapHandlers, xmlText } from "../controllers/blogFeedController.js";
import { createSitemapWriter } from "../../client/scripts/lib/sitemapWriter.js";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

test("blog pagination bounds page size without capping the archive total",()=>{
  assert.deepEqual(blogPagination({page:"11",limit:"1000"}),{page:11,limit:100,skip:1000});
  for(const params of [{page:0},{page:"NaN"},{page:"1.2"},{limit:-1},{limit:0},{page:Number.MAX_SAFE_INTEGER,limit:100}])assert.throws(()=>blogPagination(params));
});
test("blog status, literal search, tags and sort preserve visibility and stable ordering",async()=>{
  assert.deepEqual(blogVisibility(false),{status:"published"});assert.deepEqual(blogVisibility(true),{});
  assert.deepEqual(blogVisibility(true,"draft"),{status:"draft"});
  assert.ok(blogVisibility(false,"draft").$and);assert.deepEqual(blogSort(),{createdAt:-1,_id:-1});
  assert.deepEqual(blogSort("titleDesc"),{title:-1,_id:-1});assert.throws(()=>blogSort("unknown"));
  const query=await blogFilter({search:"[local]+demo?",tag:"ownership"},false);assert.equal(query.tags,"ownership");
  assert.ok(query.$or[0].title.test("[local]+demo?"));assert.equal(query.$or[0].title.test("localdemo"),false);
  assert.deepEqual(await blogFilter({category:"farm-equipment",exclude:"older-editorial-id"},false),{status:"published"},"Legacy related-post inputs keep their existing fallback behavior");
  assert.equal(Object.hasOwn(query,"publishedAt"),false,"No date gate hides older published records");
});
test("sitemap splitting writes valid bounded chunks and XML escaping is safe",async t=>{
  assert.throws(()=>createBlogSitemapHandlers({pageSize:50001}));assert.throws(()=>createBlogSitemapHandlers({pageSize:0}));
  const root=await mkdtemp(path.join(tmpdir(),"sello-blog-unit-"));
  t.after(async()=>{assert.ok(root.startsWith(path.resolve(tmpdir())+path.sep)&&path.basename(root).startsWith("sello-blog-unit-"));await rm(root,{recursive:true,force:true});});
  const writer=await createSitemapWriter(root,{siteUrl:"https://sello.pk",maxUrls:2});
  for(let n=0;n<5;n++)await writer.add(`<url><loc>https://sello.pk/blog/article-${n}</loc></url>`);
  assert.deepEqual(await writer.finish(),{total:5,files:3});
  const index=await readFile(path.join(root,"sitemap.xml"),"utf8");assert.equal((index.match(/<sitemap>/g)||[]).length,3);
  const counts=[];for(let n=1;n<=3;n++){const xml=await readFile(path.join(root,`sitemap-${n}.xml`),"utf8");counts.push((xml.match(/<url>/g)||[]).length);}
  assert.deepEqual(counts,[2,2,1]);assert.equal(xmlText('<unsafe & "quote">'),"&lt;unsafe &amp; &quot;quote&quot;&gt;");
});
