# Blog count and pagination: read-only inventory

Base: latest fetched origin/main 3308f67; isolated branch codex/blog-count-pagination. Production data is unavailable. Findings below describe source, not an asserted production diagnosis.

| Before file:line (main 3308f67) | Query / limit / total / filter finding | Final disposition |
| --- | --- | --- |
| `server/controllers/contentDomainController.js:367` | find(query), skip((page-1)*limit), limit(parseInt(limit)); no maximum. createdAt descending only. countDocuments(query), pages=ceil(total/limit). Admin all or status/category/search/featured/exclude filters; route does not resolve req.user. Global stats use countDocuments and status aggregation, not array length. | FIXED: authenticated reads, positive parameters, maximum 100/page, stable sort and matched count filter. |
| `server/routes/contentDomainRoutes.js:111` | Public/Admin list route lacks optionalAuth; also detail routes and category route do not resolve optional identity. No list caching middleware. | FIXED: resolve optional identity; invalid/expired explicit credentials return401 to trigger refresh. |
| `client/src/pages/admin/BlogsOverview.jsx:40` | 20 per page, status=all. Real pagination.total/pages and stats.total; BUT status/category/search/sort are applied only to the returned 20 rows. totalViews sums one page; comments total hardcoded 0. | FIXED: filters/sort run before pagination; overview counts/views/comments/categories use database reads. |
| `server/controllers/adminController.js:22` | Active Blogs uses countDocuments(status=published); no 100 cap. Growth uses count queries. | FIXED: additive totalBlogs/totalBlogsChange/blogCounts; original published-only metric preserved. |
| `client/src/pages/admin/Dashboard.jsx:142` | Renders metrics returned by /admin/dashboard. Active Blogs title/value originates in adminController.js:276, published-only. | FIXED: web card uses totalBlogs in the existing position; all seven original API metric items stay unchanged. |
| `client/src/redux/services/adminApi.js:409` | Forwards query params unchanged, unwraps data, Blogs RTK tag. Mutations invalidate Admin/public blog tags. No count cap. | FIXED: shape retained; mutations invalidate Admin/Blogs/Categories plus public Blog/Category caches. |
| `client/src/redux/services/api.js:1246` | Forwards page/limit/status/category/search/featured/exclude, unwraps data. Does not forward sort or tag. RTK client cache, no global 100 cap. | FIXED: forwards sort/tag and published-only public category count scope. |
| `client/src/pages/blog/Blog.jsx:16` | Blog landing/schema fetches 12 published articles, deliberate preview. | NOT NEEDED: intentional preview; complete archive remains linked. |
| `client/src/components/features/blog/LatestBlogsSection.jsx:10` | 12 published per page; pagination from API. | FIXED/VERIFIED: bounded responsive pagination; server totals, next/previous and last page work. |
| `client/src/components/features/blog/allBlogs/BlogPosts.jsx:13` | 12 published per page with search/category; real pagination total/pages. Sort only within current page, titleDesc compares b to b. Renders Array(totalPages) even for huge archives. | FIXED: global server sorting and constant-size wrapping controls; no page-local title-sort bug. |
| `client/src/pages/blog/AllBlog.jsx:2` | URL category/search/sort; component local states not fully synchronized on history changes; no tag page. | FIXED: retains archive route, syncs history parameters and supports ?tag= with real server totals. |
| `client/src/components/sections/home/BlogSection.jsx:8` | Six published preview posts, not an archive total. | Not needed: keep intentional six-item widget. |
| `client/src/pages/blog/BlogDetails.jsx:145` | Related posts category/exclude query, then bounded slice; detail per slug/id. | NOT NEEDED as a total: three related posts are intentional. Legacy non-ObjectId editorial categories keep the existing ignored-filter fallback. |
| `server/controllers/contentDomainController.js:538` | Category list unbounded, type/parent/active/vehicle filters. Blog aggregation groups ALL statuses for postCount, including public category cards. No array-length count. | FIXED: Admin all-status/public published counts use aggregation; data array/postCount fields preserved. |
| `client/src/components/features/blog/NewTechnology.jsx:3` | Public category cards link to /blog/all?category=ID; no count rendered. | FIXED: public cards render the real published postCount; no draft-inclusive inferred total. |
| `client/src/pages/admin/BlogCategories.jsx:3` | All blog categories; displays postCount from server. No cap. | VERIFIED: Admin category counts include all statuses; public category counts follow published visibility. |
| `server/controllers/commentController.js:73` | Public approved+pending comments, default 10; Admin all statuses default 20, optional status/search/blogId. Both real countDocuments and pages=ceil(total/limit); createdAt sort. No 100 total cap. | NOT NEEDED for existing comment paging. FIXED the overview placeholder using real comment count; comment visibility unchanged. |
| `client/src/pages/admin/BlogComments.jsx:3` | 20 per page, server status/search; actual API total/pages. | NOT NEEDED: existing real comment totals and page parameters remain. |
| `client/src/pages/admin/BlogMediaLibrary.jsx:3` | Coming Soon; no backend media list or count exists. Blog images/featuredImage stored on blogs. | NOT NEEDED: existing Coming Soon screen has no media count/list API; no media system invented. |
| `server/models/blogModel.js:89` | Existing status+publishedAt, category, author, featured+publishedAt, unique slug; missing createdAt/_id tie-break compounds and tag sort index. BlogView analytics has blog+createdAt. | FIXED: four additive archive/sort indexes, verified locally; existing indexes/fields retained. |
| `client/scripts/lib/api.js:101` | Single page=1,limit=1000,status=published. Ignores pagination; static discovery loses post 1001 onward. | FIXED: 100-row async pages until pagination is exhausted; old collecting helper still supported for SSR. |
| `client/scripts/render-static-html.js:363` | Consumes single-list helper; prerenders substantial articles into manifest. No fixed100 cap itself. | FIXED: all published discovery pages; short articles and legacy ID routes render. Reuses list data for detail/related payloads instead of roughly two extra requests per article, avoiding the production API request-window limit. |
| `client/scripts/generate-sitemap.js:15` | Only latest manifest articles with existing prerendered file; loads manifest/article URLs into memory; no 50,000 split. Missing/old manifest omits published articles. | FIXED: streamed published pages independent of manifests; up to 50,000 URLs/file and sitemap-index output. |
| `server/routes/utilityDomainRoutes.js:49` | Legacy car-only sitemap: limit 5000 cars, six-hour DB cache key sitemap_xml_v1; contains no blog query. | NOT NEEDED for car-only legacy sitemap; new complete blog sitemap is independently discoverable in robots.txt. |
| `server/app.js:177` | Serves client/dist/sitemap.xml when built frontend exists, max-age300. API routes uncached for blogs. | FIXED VIA GENERATOR/FEED: existing root/static serving preserved; complete generated and dynamic blog sitemaps. |
| `server/routes/feedRoutes.js:6` | Only car feed/sitemap routes exist. No RSS blog feed found anywhere. | FIXED: streaming /sitemap-blogs.xml, chunk children, /rss.xml and /blogs/rss.xml; car endpoints unchanged. |
| `server/middlewares/validationMiddleware.js:91` | Generic max100 helper rejects >100 but is NOT mounted on blog routes. Generic createBaseController has countDocuments; blog only uses its delete handler. | NOT NEEDED for shared helper; blog-specific parser now bounds pages without capping totals. |
| `server/utils/dbCache.js:8` | Mongo/in-memory utility cache; blog list/count does not call this. Sitemap legacy caches6h; RTK stores per-query results. | NOT NEEDED as a cap: no blog list/count server cache; corrected RTK invalidation. Dynamic XML/RSS has60-second HTTP cache, no count truncation. |

| `client/src/components/features/admin/Pagination.jsx:13` | Existing shared Admin pager accepts actual totalItems/totalPages, defaults20 items/page, shows at most5 nearby page numbers plus first/last. No100 total cap. | NOT NEEDED: reused without changing other Admin pages. |
| `server/utils/baseController.js:22` | Generic list controller uses find/limit/skip, createdAt sort, countDocuments and ceil(count/limit); Blog only uses its delete handler, not its list. | NOT NEEDED: generic list is not the blog list. |
| `server/middlewares/cacheMiddleware.js:15` | Generic GET response cache keys by full URL/query; not mounted on blog list/count routes. | NOT NEEDED: no blog100 cache cap; existing car caching unchanged. |
| `client/src/components/features/blog/BlogCommentsSection.jsx:41` | Ten comments/page; heading uses pagination.total, pages from server. Its all-comment-page button rendering is separate from the blog archive. | NOT NEEDED for blog totals: real comment count already used. |
| `client/src/components/common/StructuredData.jsx:2001` | Blog landing JSON-LD takes up to10 posts from its12-post preview; numberOfItems describes that snippet, not the database archive. | NOT NEEDED: intentional schema preview, not a total cap. |
| `client/src/utils/prerenderedBlog.js:1` | Caches one embedded article payload by matching slug/ID, not a blog list or count. | NOT NEEDED for 100 cutoff; regenerate static pages when publication data changes. |
| `client/src/components/features/blog/BlogsHeroSection.jsx:6` | Static hero/navigation; Browse Blogs links to /blog/all. No list query/count. | NOT NEEDED. |
| `client/src/components/features/blog/ReviewSliderBanner.jsx:6` | Uses testimonial placement=blog; length and six-dot limit count reviews, not blogs. | NOT NEEDED: not a blog archive count. |
| `client/src/components/sections/listings/ListingsCategoryBlogsSection.jsx:8` | Existing hardcoded category guides passed to GuideCards; no Mongo blog query or CMS count. | NOT NEEDED: retained, no content removed or rewritten. |
| `client/src/components/features/auctions/AuctionBlogsSection.jsx:149` | Existing auctionBlogPosts editorial array, not the CMS collection. | NOT NEEDED: retained. |
| `client/src/components/features/CarEstimator/EstimatorBlogsSection.jsx:11` | Existing estimatorBlogPosts editorial array, not the CMS collection. | NOT NEEDED: retained. |
| `client/src/assets/blogs/blogAssets.js:76` | Existing slug-based fallback articles and non-ObjectId editorial category IDs. | RETAINED: legacy related-post fallback stays compatible. |
| `client/src/redux/services/adminApi.js:876` | Blog analytics hook calls /blogs/:id/analytics; no matching server handler was found. BlogView schema exists but supplies no active list count. | NOT NEEDED for this fix: existing unimplemented analytics is reported, not fabricated. |

No existing blog tag index/page/count endpoint or RSS endpoint was found. This is distinct from categories, related-post previews and hardcoded estimator/auction editorial cards, which are not database blog archives.

Important correction: this checkout requests 20 Admin rows/page. No hardcoded 100 total cap was found. A dataset with 100 published plus 150 draft/scheduled rows can legitimately have a public count100 while incorrectly limiting the unauthenticated Admin list to the same100. The database reproduction will confirm actual behavior rather than assume production has this distribution.

Baseline executed before shared-file edits: 161/161, zero failures/skips, 329.56 seconds. C:/Users/Lenovo/AppData/Local/Temp/sello-blog-baseline.log. Docker startup restored the required writable partner-qa replica set on 127.0.0.1:27151/sello_test. No other database was connected to.


## Executed before/after results

There is no hard 100-blog archive-total limit in this main revision. With 250 marked posts (100 published,100 draft,50 scheduled), the BEFORE Admin request was silently public: total 100 / 5 pages at 20 per page, although its independent summary correctly counted 250. The public archive correctly counted 100 / 9 pages at 12 per page. This is evidence of an Admin identity/filter defect and publication visibility, not proof that the real production database has the same status distribution.

| Case | Before | After | Result / evidence |
| --- | --- | --- | --- |
| Admin list |100 published-only,5 pages;250 summary |250 across 13 pages, all rows reachable | PASS: actual API and UI,250 unique IDs |
| Expired Admin credentials |200 public fallback, cached wrong count |401, existing client refresh can retry authenticated | PASS: reproduced failing assertion, then tested blogs/detail/categories |
| Admin draft/category/search/sort | Filters current 20 rows; draft can appear empty; old article search misses | Global filter/count/sort before skip/limit; page resets | PASS:100 drafts, category63, oldest-record search1, UI last-page/search at both widths |
| Dashboard | Active Blogs 100 (correct published count, not total) | Web Total Blogs 250; original API Active Blogs 100 and seven-item array unchanged | PASS: additive fields and both browser widths |
| Public archive |100 published,9 pages; no proven100 cap | Same100 published,9 pages; complete paging/global sorting/tag filtering | PASS: publication rules preserved; no artificial posts exposed |
|1005 published corpus | Static helper only one request; default page discovery truncates |1005 unique rows over 11 API pages; browser page 84/84 has9 rows at 12/page | PASS: first/middle/last and full traversal, both widths |
| Categories/tags | Public category metadata includes private statuses; no tag endpoint | Published category 25 vs Admin 63; maintenance tag 50; real tag aggregation | PASS: API and category/tag browser views |
| Overview engagement | Page-only views; comments placeholder0 |31125 fixture views, 3 comments, real category count | PASS: aggregates/countDocuments and screenshots |
| Blog sitemap/RSS | No dynamic blog feed; static only prerender manifest and single-page discovery | All published posts, streamed; split/index for large outputs | PASS:1005 URLs/items, real-DB100-URL chunk boundary exercise, default 50,000 limit validation |
| Static HTML | Word gate excludes short published articles; per-article detail/related requests exceed the production 300-request window at 1005 posts | All published routes retained, including short and legacy ID articles; 13 API reads per tested render | PASS: actual renderer CLI for short article, ID article and archive; visible HTML asserted |
| Compatibility | Related hardcoded categories use slugs; some published posts lack publishedAt | Same fields retained; ignored legacy category/exclude fallback and old published posts remain | PASS: API shape, old metric order, slug/detail and unit coverage |

The source also exposes an existing blog-analytics RTK hook at /blogs/:id/analytics, but no matching server handler or active analytics screen was found. BlogView schema/index exists; this task does not invent that unrelated analytics feature. Media Library remains its existing Coming Soon screen.

## Verification and safety

- Baseline full backend suite:161/161, zero failures/skips,329.56s. Final full command:node --test --test-concurrency=1, with SELLO_AUTO_BROWSER=true, SELLO_HARDEN_BROWSER=true, SELLO_BLOG_BROWSER=true, SELLO_BLOG_STAGE=after, SELLO_TEST_BUILT_CLIENT=true and the explicit guarded local URI. Final:170/170, zero failures/cancelled/skips,467.41s.
- New tests: blogPagination.integration.test.js (250 mixed posts; expired auth; real counts/status/category/tag/validation; real browser screens;1,005 stable rows; sitemap/RSS; actual generator; real chunk boundaries; monitored owner reads/CLI; actual static HTML renderer for short/legacy-ID/archive routes) and blogQueries.test.js (bounds, visibility, literal regex search, legacy inputs, stable sorts, XML escaping and chunk writer). Nine additional Node test results including parents/browser wrapper.
- Sandbox build:node scripts/build-sandbox-qa.mjs,4117 modules,1m26s. The production VITE_API_URL HTTPS guard is unchanged.
- Lint against a clean detached main 3308f67 checkout: main115 errors/47 warnings; branch115 errors/46 warnings. Zero new diagnostics by normalized file/rule/message/severity/multiplicity. This is parity, not globally clean lint.
- Implementation checkpoints:992baa8 (API/UI/counts/feeds),7eddc67 (complete static HTML and bounded request discovery). No pushing or remote PR changes. The separate comparison checkout was clean and detached before being updated to the same main revision; no other feature branch was changed.
- Only sello_test / partner-qa /127.0.0.1:27151 was used. All new database fixtures carry an exact _testRunPrefix and unique namespace; cleanup deletes by that exact marker only. No dropDatabase, destructive migration, seed modification or production write.
- Cleanup verification: zero remaining blog-audit records in blogs/categories/users/comments. Existing local seed counts remain9 users,5 memberships,3 providers,4 cars,3 auctions. Raw safety report:sello-blog-data-safety.json.

## Owner count script: exact use and read-only proof

Set MONGO_URI securely in the process environment to the intended database, then from the repository root run:

```powershell
node server/scripts/countBlogs.js
```

The script does not read .env files or print the URI. It requires an explicit database name. It prints totalBlogs,countsByStatus,countsByCategory,newestPublishedDate,oldestPublishedDate,publicApiCount. Published-date ranges fall back to createdAt only when publishedAt is missing; public visibility remains status=published without a new date cutoff.

Actual CLI and monitored implementation were executed locally. The only observed MongoDB commands were aggregate and endSessions; no inserts/updates/deletes/index commands. A separate controlled 3-post case verified total 3/public 2/category 3, the 2025-01-01 oldest date, 2026-12-01 newest date from missing-publishedAt fallback, exclusion of a 2099 draft date, and identical before/after document hashes. The three posts and their marked author/category were removed by exact prefix afterwards. Evidence:sello-blog-owner-counts.json and sello-blog-owner-proof.json in the Temp log directory.

## Index and deployment notes (owner action; not executed on production)

Existing status+publishedAt, category,author, featured+publishedAt and unique slug indexes remain. Added non-unique indexes:createdAt/_id; status/createdAt/_id; category/status/createdAt/_id; tags/status/createdAt/_id. Native listIndexes checks verified the default status/archive index and existing unique slug index in sello_test.

With the repository's current Mongoose defaults, autoIndex can build the declared indexes at connection/model initialization unless deployment overrides it. On a large production collection, review explain plans and capacity first, plan controlled additive createIndexes builds and monitor disk/CPU/write latency. Modern MongoDB builds still need brief locks at the start/end; do not promise zero impact. Do not run syncIndexes or drop existing indexes. No production index operation or data migration was performed.

Deploy API before the client so additive stats/filter fields are available. Rebuild the static SEO sitemap against the correct public API; the dynamic blog sitemap/RSS remains independent of SSR manifests. The dynamic feed routes must be reachable at the canonical API host listed in robots.txt. Generated sitemap chunks must be deployed alongside sitemap.xml. The renderer now reuses complete list articles and related-post data; the 1005-post exercise made 13 API reads per invocation. Archives large enough to require hundreds of discovery pages still need an owner-reviewed build request budget; the production rate limiter was not weakened. Check mobile/external consumers follow pagination metadata when requesting more than the 100-row per-page maximum.

## Production facts / decisions still needed

This checkout cannot prove how many production posts exist. Run the owner count script yourself with a read-only database account and share counts only, never the URI/credentials. If publicApiCount is 100, pagination cannot recover unpublished or absent historical records: review statuses or backups/source data separately; no automatic publishing or migration was performed. If publicApiCount exceeds 100 while the deployed API reports 100, compare deployed revision/database configuration and API pagination metadata. Production index timing, host routing/cache behavior and external mobile-client rollout need owner verification.

Local verdict: confirmed defects fixed and regression green; historical production counts remain unverified because production access is intentionally unavailable.

## Current code references

| File:line | Entry point |
| --- | --- |
| `server/services/blogQueries.js:7` | `export function blogPagination` |
| `server/services/blogQueries.js:22` | `export async function blogFilter` |
| `server/controllers/contentDomainController.js:369` | `export const getAllBlogs` |
| `server/routes/contentDomainRoutes.js:40` | `const blogReadAuth` |
| `server/controllers/contentDomainController.js:403` | `export const getBlogTags` |
| `server/controllers/contentDomainController.js:502` | `export const getAllCategories` |
| `server/controllers/adminController.js:41` | `const [totalBlogs` |
| `client/src/pages/admin/Dashboard.jsx:145` | `const metrics =` |
| `client/src/pages/admin/BlogsOverview.jsx:40` | `useGetAllBlogsQuery({` |
| `client/src/components/features/blog/BlogPagination.jsx:1` | `export default` |
| `server/controllers/blogFeedController.js:27` | `export function createBlogSitemapHandlers` |
| `server/controllers/blogFeedController.js:63` | `export const sendBlogRss` |
| `client/scripts/lib/api.js:101` | `export async function* iteratePublishedBlogPages` |
| `client/scripts/lib/blogArchive.js:6` | `loadPublishedBlogArchive`: reuse complete articles and real category counts |
| `client/scripts/ssr-entry.jsx:45` | `seedBlogList` / `seedArticle`: archive sort and legacy ID query cache hydration |
| `client/scripts/generate-sitemap.js:91` | `async function main` |
| `client/scripts/lib/sitemapWriter.js:5` | `export async function createSitemapWriter` |
| `server/scripts/countBlogs.js:7` | `export async function countBlogsFromEnvironment` |

## Changed files

- `client/public/robots.txt`
- `client/scripts/generate-sitemap.js`
- `client/scripts/lib/api.js`
- `client/scripts/lib/blogArchive.js`
- `client/scripts/render-static-html.js`
- `client/scripts/ssr-entry.jsx`
- `client/scripts/lib/sitemapWriter.js`
- `client/src/components/features/blog/BlogPagination.jsx`
- `client/src/components/features/blog/LatestBlogsSection.jsx`
- `client/src/components/features/blog/NewTechnology.jsx`
- `client/src/components/features/blog/allBlogs/BlogPosts.jsx`
- `client/src/pages/admin/BlogsOverview.jsx`
- `client/src/pages/admin/Dashboard.jsx`
- `client/src/pages/blog/AllBlog.jsx`
- `client/src/redux/services/adminApi.js`
- `client/src/redux/services/api.js`
- `server/controllers/adminController.js`
- `server/controllers/blogFeedController.js`
- `server/controllers/contentDomainController.js`
- `server/docs/blog-count-pagination-audit.md`
- `server/models/blogModel.js`
- `server/routes/contentDomainRoutes.js`
- `server/routes/feedRoutes.js`
- `server/routes/utilityDomainRoutes.js`
- `server/scripts/countBlogs.js`
- `server/services/blogQueries.js`
- `server/services/blogVisibility.js`
- `server/tests/blogPagination.integration.test.js`
- `server/tests/blogQueries.test.js`

## Screenshot comparisons

BEFORE is an exact rebuilt main 3308f67 client/API in the detached comparison checkout. AFTER UI is 992baa8; the later 7eddc67 static-renderer fix does not change those browser screens. Both used fresh, equivalent marked fixtures in sello_test. Left/right originals are unaltered pixels; white padding aligns dimensions. Native XML viewer full-page capture can exceed the 390px viewport (411px image), which is labeled in the comparison. No screenshots are generated or fabricated.

| Screen | Viewport | Paired screenshot |
| --- | --- | --- |
| admin-summary | 1366 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-blog-comparison-3160dfee15de/paired-admin-summary-1366.png) |
| admin-engagement | 1366 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-blog-comparison-3160dfee15de/paired-admin-engagement-1366.png) |
| admin-list | 1366 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-blog-comparison-3160dfee15de/paired-admin-list-1366.png) |
| admin-pagination | 1366 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-blog-comparison-3160dfee15de/paired-admin-pagination-1366.png) |
| admin-draft-filter | 1366 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-blog-comparison-3160dfee15de/paired-admin-draft-filter-1366.png) |
| admin-dashboard | 1366 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-blog-comparison-3160dfee15de/paired-admin-dashboard-1366.png) |
| admin-categories | 1366 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-blog-comparison-3160dfee15de/paired-admin-categories-1366.png) |
| public-list | 1366 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-blog-comparison-3160dfee15de/paired-public-list-1366.png) |
| public-category | 1366 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-blog-comparison-3160dfee15de/paired-public-category-1366.png) |
| blog-sitemap | 1366 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-blog-comparison-3160dfee15de/paired-blog-sitemap-1366.png) |
| admin-summary | 390 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-blog-comparison-3160dfee15de/paired-admin-summary-390.png) |
| admin-engagement | 390 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-blog-comparison-3160dfee15de/paired-admin-engagement-390.png) |
| admin-list | 390 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-blog-comparison-3160dfee15de/paired-admin-list-390.png) |
| admin-pagination | 390 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-blog-comparison-3160dfee15de/paired-admin-pagination-390.png) |
| admin-draft-filter | 390 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-blog-comparison-3160dfee15de/paired-admin-draft-filter-390.png) |
| admin-dashboard | 390 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-blog-comparison-3160dfee15de/paired-admin-dashboard-390.png) |
| admin-categories | 390 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-blog-comparison-3160dfee15de/paired-admin-categories-390.png) |
| public-list | 390 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-blog-comparison-3160dfee15de/paired-public-list-390.png) |
| public-category | 390 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-blog-comparison-3160dfee15de/paired-public-category-390.png) |
| blog-sitemap | 390 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-blog-comparison-3160dfee15de/paired-blog-sitemap-390.png) |

Additional AFTER evidence: C:/Users/Lenovo/AppData/Local/Temp/sello_blog_7f75fb1293d7-after (30 screenshots plus results.json, including old-post search, global sorting, tag filtering and 1005-post last page at both widths). The latest results also record three real static-renderer CLI outputs with 13 API reads each. The earlier 3160dfee15de screenshots are the matching AFTER images used in the 20 paired comparisons above; the later change affects build scripts only.

Logs: sello-blog-baseline.log; sello-blog-before.log; sello-blog-failing-regressions.log; sello-blog-expired-before.log; sello-blog-core-final.log; sello-blog-final-suite.log; sello-blog-build.log; sello-blog-lint-{main,branch}.json; sello-blog-lint-comparison.json; sello-blog-owner-{counts,proof}.json; sello-blog-data-safety.json. All are under C:/Users/Lenovo/AppData/Local/Temp and are not committed. Secret-pattern scan found no credentialed MongoDB URI, private-key, live-payment/AWS pattern or changed .env file in git diff main; report: sello-blog-secret-scan.json.


QA harness note: the isolated blog browser API does not initialize Socket.IO. A real-time-connecting toast may appear equally in BEFORE/AFTER Admin captures; this is a harness limitation, not a claim of testing notification delivery here. The full existing suite separately exercises Socket.IO and account workflows. All exercised blog search/filter/pagination requests, XML feeds and count-script reads use the real local database/API. Blog create/edit forms are not claimed as exercised by this count-specific browser test.

The final full-suite existing membership browser harness also records two explicitly expected 404 console entries (one per viewport); see sello-playwright-LZfgJa/browser-errors.json. These are recorded as expected by that existing test and are not omitted from this report. The passing suite does not certify unrelated unimplemented analytics/media features.

Final Git scope: 29 changed files against main 3308f67, all listed above. Branch codex/blog-count-pagination; no remote push or PR edit. No schema field was renamed/removed, no data was republished, and no production database or index operation was attempted.
