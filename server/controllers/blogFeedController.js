import { Blog } from "../models/blogModel.js";
import { PUBLIC_BLOG_FILTER } from "../services/blogVisibility.js";

export const BLOG_SITEMAP_MAX_URLS = 50000;
export const xmlText = value => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
const site = () => (process.env.FRONTEND_URL || process.env.PRODUCTION_URL || "https://sello.pk").replace(/\/+$/, "");
const articleUrl = blog => `${site()}/blog/${encodeURIComponent(blog.slug || blog._id)}`;
const dateText = value => value && Number.isFinite(+new Date(value)) ? new Date(value).toISOString() : null;
const write = async (res, value) => {
  if (res.destroyed) return false;
  if (!res.write(value)) await new Promise((resolve, reject) => {
    const cleanup = () => { res.off("drain", done); res.off("close", done); res.off("error", failed); };
    const done = () => { cleanup(); resolve(); };
    const failed = error => { cleanup(); reject(error); };
    res.once("drain", done); res.once("close", done); res.once("error", failed);
  });
  return !res.destroyed;
};
async function sendXml(res, render, contentType = "application/xml") {
  res.type(contentType).set("Cache-Control", "public, max-age=60, must-revalidate, no-transform");
  try { await render(); res.end(); }
  catch { if (res.headersSent) res.destroy(); else res.status(500).type("text/plain").end("Blog feed unavailable."); }
}

// Default is the sitemap standard limit. A smaller injected size allows a real
// database test to exercise chunk boundaries without seeding 50,001 records.
export function createBlogSitemapHandlers({ pageSize = BLOG_SITEMAP_MAX_URLS } = {}) {
  if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > BLOG_SITEMAP_MAX_URLS) throw new Error("Invalid sitemap page size.");
  const page = async (req, res) => {
    const number = Number(req.params.page || 1);
    if (!Number.isSafeInteger(number) || number < 1 || !Number.isSafeInteger((number - 1) * pageSize)) return res.status(400).type("text/plain").send("Invalid sitemap page.");
    const total = await Blog.countDocuments({ ...PUBLIC_BLOG_FILTER });
    if (number > Math.max(1, Math.ceil(total / pageSize))) return res.status(404).type("text/plain").send("Sitemap page not found.");
    return sendXml(res, async () => {
      await write(res, '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
      const cursor = Blog.find({ ...PUBLIC_BLOG_FILTER }).select("slug updatedAt publishedAt createdAt")
        .sort({ createdAt: -1, _id: -1 }).skip((number - 1) * pageSize).limit(pageSize).lean().cursor({ batchSize: 100 });
      try {
        for await (const blog of cursor) {
          const modified = dateText(blog.updatedAt || blog.publishedAt || blog.createdAt);
          if (!await write(res, `<url><loc>${xmlText(articleUrl(blog))}</loc>${modified ? `<lastmod>${modified}</lastmod>` : ""}</url>`)) break;
        }
      } finally { await cursor.close(); }
      await write(res, "</urlset>");
    });
  };
  const index = async (req, res) => {
    const total = await Blog.countDocuments({ ...PUBLIC_BLOG_FILTER });
    if (total <= pageSize) return page(req, res);
    const pages = Math.ceil(total / pageSize);
    const origin = `${req.protocol}://${req.get("host")}`;
    return sendXml(res, async () => {
      await write(res, '<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
      for (let n = 1; n <= pages; n++) if (!await write(res, `<sitemap><loc>${xmlText(`${origin}/sitemap-blogs-${n}.xml`)}</loc></sitemap>`)) break;
      await write(res, "</sitemapindex>");
    });
  };
  return { index, page };
}
const handlers = createBlogSitemapHandlers();
export const sendBlogSitemap = handlers.index;
export const sendBlogSitemapPage = handlers.page;
export const sendBlogRss = async (_req, res) => sendXml(res, async () => {
  await write(res, `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>SELLO Blog</title><link>${xmlText(site()+"/blog")}</link><description>Automotive news and guides</description>`);
  const cursor = Blog.find({ ...PUBLIC_BLOG_FILTER }).select("title slug excerpt content publishedAt createdAt")
    .sort({ createdAt: -1, _id: -1 }).lean().cursor({ batchSize: 100 });
  try {
    for await (const blog of cursor) {
      const date = dateText(blog.publishedAt || blog.createdAt);
      const description = blog.excerpt || String(blog.content || "").replace(/<[^>]*>/g, " ").slice(0, 1000);
      if (!await write(res, `<item><title>${xmlText(blog.title)}</title><link>${xmlText(articleUrl(blog))}</link><guid isPermaLink="true">${xmlText(articleUrl(blog))}</guid>${date ? `<pubDate>${new Date(date).toUTCString()}</pubDate>` : ""}<description>${xmlText(description)}</description></item>`)) break;
    }
  } finally { await cursor.close(); }
  await write(res, "</channel></rss>");
}, "application/rss+xml");
