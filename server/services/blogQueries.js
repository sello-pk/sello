import mongoose from "mongoose";
import User from "../models/userModel.js";
import { PUBLIC_BLOG_FILTER } from "./blogVisibility.js";

const invalid = message => { throw Object.assign(new Error(message), { status: 400 }); };
const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function blogPagination(params) {
  const page = Number(params.page ?? 1), requested = Number(params.limit ?? 10);
  if (!Number.isSafeInteger(page) || page < 1) invalid("Page must be a positive integer.");
  if (!Number.isSafeInteger(requested) || requested < 1) invalid("Limit must be a positive integer.");
  const limit = Math.min(requested, 100), skip = (page - 1) * limit;
  if (!Number.isSafeInteger(skip)) invalid("Page is too large.");
  return { page, limit, skip };
}
export function blogVisibility(isAdmin, status) {
  if (status && !["all", "published", "draft", "scheduled", "pending", "archived"].includes(status)) invalid("Choose a valid blog status.");
  if (!isAdmin) return status && !["all", "published"].includes(status)
    ? { $and: [{ ...PUBLIC_BLOG_FILTER }, { status }] } : { ...PUBLIC_BLOG_FILTER };
  if (!status || status === "all") return {};
  return status === "pending" ? { status: { $in: ["pending", null, ""] } } : { status };
}
export async function blogFilter(params, isAdmin) {
  const query = blogVisibility(isAdmin, params.status);
  // Older editorial/related-post clients send category slugs rather than IDs.
  // Preserve the existing ignored-filter behavior for those legacy inputs.
  if (mongoose.isObjectIdOrHexString(params.category)) query.category = new mongoose.Types.ObjectId(params.category);
  if (mongoose.isObjectIdOrHexString(params.exclude)) query._id = { $ne: new mongoose.Types.ObjectId(params.exclude) };
  if (params.isFeatured !== undefined) query.isFeatured = params.isFeatured === "true";
  if (params.tag) {
    if (typeof params.tag !== "string" || params.tag.length > 200) invalid("Choose a valid tag.");
    query.tags = params.tag;
  }
  if (params.search) {
    if (typeof params.search !== "string" || params.search.length > 500) invalid("Search must be at most 500 characters.");
    const regex = new RegExp(escape(params.search), "i");
    query.$or = [{ title: regex }, { excerpt: regex }, { content: regex }];
    if (isAdmin) {
      const authors = await User.find({ name: regex }).select("_id").lean();
      if (authors.length) query.$or.push({ author: { $in: authors.map(author => author._id) } });
    }
  }
  return query;
}
export function blogSort(value = "newest") {
  const sorts = {
    newest: { createdAt: -1, _id: -1 }, oldest: { createdAt: 1, _id: 1 },
    mostViewed: { views: -1, createdAt: -1, _id: -1 },
    titleAsc: { title: 1, _id: 1 }, titleDesc: { title: -1, _id: -1 },
  };
  if (!Object.hasOwn(sorts, value)) invalid("Choose a valid blog sort order.");
  return sorts[value];
}
