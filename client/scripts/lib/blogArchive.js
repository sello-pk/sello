import { API_BASE_URL, fetchAllPublishedBlogs, fetchJson, fetchPublishedBlogBySlug } from "./api.js";

// Blog list payloads already contain complete public articles. Reuse them rather
// than making a detail and related-post request for every route (production has
// a 300-request rate window). Category counts still come from the real API count.
export async function loadPublishedBlogArchive() {
  const { blogs } = await fetchAllPublishedBlogs();
  const [page, categoryPayload] = await Promise.all([
    fetchJson(`${API_BASE_URL}/blogs?page=1&limit=12&status=published`),
    fetchJson(`${API_BASE_URL}/categories?blogStatus=published`),
  ]);
  const allCategories = categoryPayload?.data || categoryPayload || [];
  const categories = allCategories.filter(category => category.type === "blog" && category.isActive === true);
  const counts = new Map(allCategories.map(category => [String(category._id), category.postCount]));
  const blogsBySlug = new Map(), relatedDataBySlug = new Map(), topByCategory = new Map();
  for (const item of blogs) {
    if (!item?.slug && !item?._id) continue;
    let article = item;
    if (typeof item.content !== "string") {
      const response = item.slug ? await fetchPublishedBlogBySlug(item.slug) : await fetchJson(`${API_BASE_URL}/blogs/${encodeURIComponent(item._id)}`);
      article = response?.data || response || item;
    }
    const route = String(article.slug || article._id);
    blogsBySlug.set(route, article);
    if (article.category?._id) {
      const category = String(article.category._id), top = topByCategory.get(category) || [];
      if (top.length < 4) top.push(article);
      topByCategory.set(category, top);
    }
  }
  for (const [route, article] of blogsBySlug) {
    const category = article.category?._id && String(article.category._id);
    if (!category) continue;
    if (!Number.isFinite(counts.get(category))) throw new Error("Published category count unavailable for static rendering.");
    const total = Math.max(0, counts.get(category) - 1);
    relatedDataBySlug.set(route, {
      blogs: (topByCategory.get(category) || []).filter(other => String(other._id) !== String(article._id)).slice(0, 3),
      pagination: { total, page: 1, limit: 3, pages: Math.ceil(total / 3) },
    });
  }
  return { categories, listData: page?.data || page, blogsBySlug, relatedDataBySlug };
}
