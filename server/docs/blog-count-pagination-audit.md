# Blog count and pagination: read-only inventory

Base: latest fetched origin/main 3308f67; isolated branch codex/blog-count-pagination. Production data is unavailable. Findings below describe source, not an asserted production diagnosis.

| File:line | Query / limit / total / filter finding | Disposition |
| --- | --- | --- |
| `server/controllers/contentDomainController.js:367` | find(query), skip((page-1)*limit), limit(parseInt(limit)); no maximum. createdAt descending only. countDocuments(query), pages=ceil(total/limit). Admin all or status/category/search/featured/exclude filters; route does not resolve req.user. Global stats use countDocuments and status aggregation, not array length. | Fix auth, bounded paging, stable sorting and filter scope. |
| `server/routes/contentDomainRoutes.js:111` | Public/Admin list route lacks optionalAuth; also detail routes and category route do not resolve optional identity. No list caching middleware. | Fix scoped optional auth. |
| `client/src/pages/admin/BlogsOverview.jsx:40` | 20 per page, status=all. Real pagination.total/pages and stats.total; BUT status/category/search/sort are applied only to the returned 20 rows. totalViews sums one page; comments total hardcoded 0. | Move filters/sort to server, use aggregate engagement counts. |
| `server/controllers/adminController.js:22` | Active Blogs uses countDocuments(status=published); no 100 cap. Growth uses count queries. | Preserve active count; add true all-status total and status breakdown. |
| `client/src/pages/admin/Dashboard.jsx:142` | Renders metrics returned by /admin/dashboard. Active Blogs title/value originates in adminController.js:276, published-only. | Inspect actual dashboard mapping before changing. |
| `client/src/redux/services/adminApi.js:409` | Forwards query params unchanged, unwraps data, Blogs RTK tag. Mutations invalidate Admin/public blog tags. No count cap. | Keep shape; add categories invalidation if count refresh requires it. |
| `client/src/redux/services/api.js:1246` | Forwards page/limit/status/category/search/featured/exclude, unwraps data. Does not forward sort or tag. RTK client cache, no global 100 cap. | Forward additive sort/tag. |
| `client/src/pages/blog/Blog.jsx:16` | Blog landing/schema fetches 12 published articles, deliberate preview. | Keep preview; complete archive stays linked. |
| `client/src/components/features/blog/LatestBlogsSection.jsx:10` | 12 published per page; pagination from API. | Verify all pages reachable/mobile controls. |
| `client/src/components/features/blog/allBlogs/BlogPosts.jsx:13` | 12 published per page with search/category; real pagination total/pages. Sort only within current page, titleDesc compares b to b. Renders Array(totalPages) even for huge archives. | Server sort and bounded pagination controls. |
| `client/src/pages/blog/AllBlog.jsx:2` | URL category/search/sort; component local states not fully synchronized on history changes; no tag page. | Keep existing archive; support additive tag filter. |
| `client/src/components/sections/home/BlogSection.jsx:8` | Six published preview posts, not an archive total. | Not needed: keep intentional six-item widget. |
| `client/src/pages/blog/BlogDetails.jsx:145` | Related posts category/exclude query, then bounded slice; detail per slug/id. | Keep related preview, verify exclude and sort stability. |
| `server/controllers/contentDomainController.js:538` | Category list unbounded, type/parent/active/vehicle filters. Blog aggregation groups ALL statuses for postCount, including public category cards. No array-length count. | Scope counts to actual visible posts; preserve fields. |
| `client/src/components/features/blog/NewTechnology.jsx:3` | Public category cards link to /blog/all?category=ID; no count rendered. | Render actual returned postCount, no inferred counts. |
| `client/src/pages/admin/BlogCategories.jsx:3` | All blog categories; displays postCount from server. No cap. | Verify Admin all-status counts. |
| `server/controllers/commentController.js:73` | Public approved+pending comments, default10; Admin all statuses default20, optional status/search/blogId. Both real countDocuments and pages=ceil(total/limit); createdAt sort. No 100 total cap. | No visibility change; engagement totals must use real reads. |
| `client/src/pages/admin/BlogComments.jsx:3` | 20 per page, server status/search; actual API total/pages. | Not needed for blog cap; smoke test. |
| `client/src/pages/admin/BlogMediaLibrary.jsx:3` | Coming Soon; no backend media list or count exists. Blog images/featuredImage stored on blogs. | Report existing limitation, no unrelated media feature. |
| `server/models/blogModel.js:89` | Existing status+publishedAt, category, author, featured+publishedAt, unique slug; missing createdAt/_id tie-break compounds and tag sort index. BlogView analytics has blog+createdAt. | Additive indexes only, no production index execution. |
| `client/scripts/lib/api.js:101` | Single page=1,limit=1000,status=published. Ignores pagination; static discovery loses post1001 onward. | Add paged async iteration; preserve compatibility helper. |
| `client/scripts/render-static-html.js:363` | Consumes single-list helper; prerenders substantial articles into manifest. No fixed100 cap itself. | Paged helper fixes route discovery; sitemap must not depend on prerender eligibility. |
| `client/scripts/generate-sitemap.js:15` | Only latest manifest articles with existing prerendered file; loads manifest/article URLs into memory; no 50,000 split. Missing/old manifest omits published articles. | Stream all published pages and chunk/index output. |
| `server/routes/utilityDomainRoutes.js:49` | Legacy car-only sitemap: limit5000 cars, six-hour DB cache key sitemap_xml_v1; contains no blog query. | Keep car behavior; provide discoverable independent complete blog sitemap. |
| `server/app.js:177` | Serves client/dist/sitemap.xml when built frontend exists, max-age300. API routes uncached for blogs. | Generated static sitemap and linked dynamic blog feed must be complete. |
| `server/routes/feedRoutes.js:6` | Only car feed/sitemap routes exist. No RSS blog feed found anywhere. | Add streaming blog sitemap and RSS; keep car endpoints. |
| `server/middlewares/validationMiddleware.js:91` | Generic max100 helper rejects >100 but is NOT mounted on blog routes. Generic createBaseController has countDocuments; blog only uses its delete handler. | Do not change shared helper; apply blog-specific validated bounded parameters. |
| `server/utils/dbCache.js:8` | Mongo/in-memory utility cache; blog list/count does not call this. Sitemap legacy caches6h; RTK stores per-query results. | No cache can be identified as a 100-blog count cap. |

No existing blog tag index/page/count endpoint or RSS endpoint was found. This is distinct from categories, related-post previews and hardcoded estimator/auction editorial cards, which are not database blog archives.

Important correction: this checkout requests 20 Admin rows/page. No hardcoded 100 total cap was found. A dataset with 100 published plus 150 draft/scheduled rows can legitimately have a public count100 while incorrectly limiting the unauthenticated Admin list to the same100. The database reproduction will confirm actual behavior rather than assume production has this distribution.

Baseline executed before shared-file edits: 161/161, zero failures/skips, 329.56 seconds. C:/Users/Lenovo/AppData/Local/Temp/sello-blog-baseline.log. Docker startup restored the required writable partner-qa replica set on 127.0.0.1:27151/sello_test. No other database was connected to.
