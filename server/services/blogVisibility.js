// Preserve existing publication semantics: status alone controls public visibility.
// Older published posts without publishedAt remain public; no date gate is added.
export const PUBLIC_BLOG_FILTER = Object.freeze({ status: "published" });
