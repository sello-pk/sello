import { blogFilter, blogPagination, blogSort, blogVisibility } from "../services/blogQueries.js";
import Comment from "../models/commentModel.js";
import Banner from "../models/bannerModel.js";
import { PUBLIC_BLOG_AUTHOR, publicRecordFilter } from "../services/publicRecordVisibility.js";
import Testimonial, { testimonialPages } from "../models/testimonialModel.js";
import Newsletter from "../models/newsletterModel.js";
import { Blog, BlogView } from "../models/blogModel.js";
import Category from "../models/categoryModel.js";
import mongoose from "mongoose";
import { uploadCloudinary } from "../utils/cloudinary.js";
import sendEmail from "../utils/sendEmail.js";
import Logger from "../utils/logger.js";
import { escapeRegex, listPage } from "../utils/helpers.js";
import { createBaseController } from "../utils/baseController.js";

/* -------------------------------------------------------------------------- */
/*                               BANNER SECTION                               */
/* -------------------------------------------------------------------------- */

const bannerBase = createBaseController(Banner, {
  resourceName: "Banner",
  populateFields: [{ path: "createdBy", select: "name email" }],
  adminOnlyFields: ["createdBy"],
  publicFilter: { isActive: true, placement: "home" },
  useCloudinary: true,
});

/** Banners for the homepage: switched on, inside their dates, in the chosen order. */
export const getHomeBanners = async (_req, res) => {
  try {
    const now = new Date();
    const data = await Banner.find({ isActive: true, placement: "home", startDate: { $lte: now }, $or: [{ endDate: null }, { endDate: { $gte: now } }] })
      .select("title image linkUrl").sort({ order: 1, createdAt: -1 }).limit(8).lean();
    res.set("Cache-Control", "public, max-age=60");
    return res.json({ success: true, data });
  } catch (error) {
    Logger.error("Home banners failed", error);
    return res.status(500).json({ success: false, message: "Server error." });
  }
};

const saveBanner = (save) => (req, res) => {
  const link = String(req.body.linkUrl || "").trim();
  if (link && !/^(\/(?!\/)|https:\/\/)/.test(link)) return res.status(400).json({ success: false, message: "The link must start with / or https://" });
  const { title, isActive, order, startDate, endDate, placement } = req.body;
  if (endDate && startDate && new Date(endDate) <= new Date(startDate)) return res.status(400).json({ success: false, message: "The end must be after the start." });
  req.body = { title, linkUrl: link || null, order: Number(order) || 0, placement: placement === "home" ? "home" : null, isActive: isActive === true || isActive === "true", startDate: startDate || new Date(), endDate: endDate || null };
  return save(req, res);
};

export const { getAll: getAllBanners, getById: getBannerById, delete: deleteBanner } = bannerBase;
export const createBanner = saveBanner(bannerBase.create);
export const updateBanner = saveBanner(bannerBase.update);

/* -------------------------------------------------------------------------- */
/*                            TESTIMONIAL SECTION                             */
/* -------------------------------------------------------------------------- */

const testimonialBase = createBaseController(Testimonial, {
  resourceName: "Testimonial",
  populateFields: [{ path: "createdBy", select: "name email" }],
  adminOnlyFields: ["createdBy"],
  publicFilter: { isActive: true },
  useCloudinary: true,
});

export const {
  getAll: getAllTestimonials,
  getById: getTestimonialById,
  delete: deleteTestimonial,
} = testimonialBase;

export const getPublicTestimonials = async (req, res) => {
  const { placement } = req.query;
  if (!testimonialPages.includes(placement)) {
    return res.status(400).json({ success: false, message: "Invalid testimonial page." });
  }

  try {
    const filter = { ...publicRecordFilter(["name", "company", "text"]), isActive: true, placements: placement };
    if (placement === "home") {
      delete filter.placements;
      filter.$or = [{ placements: "home" }, { placements: { $exists: false } }];
    }
    const data = await Testimonial.find(filter)
      .select("name role company image text rating")
      .sort({ order: 1, createdAt: -1, _id: -1 })
      .lean();
    return res.json({ success: true, data });
  } catch (error) {
    Logger.error("Public testimonial lookup failed", error);
    return res.status(500).json({ success: false, message: "Server error." });
  }
};

const saveTestimonial = (save) => (req, res) => {
  if (req.body?.placements !== undefined) {
    let placements = req.body.placements;
    if (typeof placements === "string") {
      try {
        placements = JSON.parse(placements);
      } catch {
        placements = null;
      }
    }
    if (!Array.isArray(placements) || !placements.every((page) => testimonialPages.includes(page))) {
      return res.status(400).json({ success: false, message: "Invalid testimonial pages." });
    }
    req.body.placements = [...new Set(placements)];
  }
  return save(req, res);
};

export const createTestimonial = saveTestimonial(testimonialBase.create);
export const updateTestimonial = saveTestimonial(testimonialBase.update);

// Custom logic for public reviews
export const createPublicReview = async (req, res) => {
  try {
    const { name, role, company, text, rating } = req.body;
    if (!name || !text)
      return res
        .status(400)
        .json({ success: false, message: "Name and text required." });

    let imageUrl = null;
    if (req.file) imageUrl = await uploadCloudinary(req.file.buffer);

    const testimonial = await Testimonial.create({
      name,
      role,
      company,
      text,
      rating: rating || 5,
      image: imageUrl,
      isActive: false, // Needs approval
      createdBy: req.user?._id || null,
    });

    return res.status(201).json({
      success: true,
      message: "Review submitted for approval.",
      data: testimonial,
    });
  } catch (err) {
    Logger.error("Public Review Error", err);
    return res.status(500).json({ success: false, message: "Server error." });
  }
};

/* -------------------------------------------------------------------------- */
/*                             NEWSLETTER SECTION                             */
/* -------------------------------------------------------------------------- */

export const subscribeNewsletter = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email || !/^\S+@\S+\.\S+$/.test(email))
      return res
        .status(400)
        .json({ success: false, message: "Invalid email." });

    const normalizedEmail = email.toLowerCase();
    let subscriber = await Newsletter.findOne({ email: normalizedEmail });

    if (subscriber) {
      if (subscriber.status === "subscribed")
        return res
          .status(200)
          .json({ success: true, message: "Already subscribed." });
      subscriber.status = "subscribed";
      subscriber.subscribedAt = new Date();
      subscriber.unsubscribedAt = null;
      await subscriber.save();
    } else {
      subscriber = await Newsletter.create({
        email: normalizedEmail,
        status: "subscribed",
        source: "website",
      });
    }

    try {
      await sendEmail(
        normalizedEmail,
        "Welcome up Sello Newsletter!",
        "<h1>Welcome!</h1><p>You have subscribed successfully.</p>",
      );
    } catch (e) {
      Logger.warn("Newsletter email failed", e);
    }

    return res.status(201).json({
      success: true,
      message: "Subscribed successfully.",
      data: subscriber,
    });
  } catch (err) {
    Logger.error("Newsletter Error", err);
    return res.status(500).json({ success: false, message: "Server error." });
  }
};

export const unsubscribeNewsletter = async (req, res) => {
  try {
    const { email } = req.body;
    const subscriber = await Newsletter.findOne({
      email: email?.toLowerCase(),
    });
    if (!subscriber)
      return res
        .status(404)
        .json({ success: false, message: "Email not found." });

    subscriber.status = "unsubscribed";
    subscriber.unsubscribedAt = new Date();
    await subscriber.save();

    return res.status(200).json({ success: true, message: "Unsubscribed." });
  } catch (err) {
    Logger.error("Unsubscribe Error", err);
    return res.status(500).json({ success: false, message: "Server error." });
  }
};

export const getAllSubscribers = async (req, res) => {
  try {
    const { limit, skip } = listPage({ limit: 50, ...req.query }, 100);
    const status = ["subscribed", "unsubscribed", "pending"].includes(req.query.status) ? req.query.status : null;
    const search = String(req.query.search || "").trim().slice(0, 100);
    const query = { ...(status ? { status } : {}), ...(search ? { email: new RegExp(escapeRegex(search), "i") } : {}) };
    const subscribers = await Newsletter.find(query)
      .sort({ subscribedAt: -1 })
      .skip(skip)
      .limit(limit);
    const total = await Newsletter.countDocuments(query);
    return res.status(200).json({
      success: true,
      data: { subscribers, total, pages: Math.ceil(total / limit) },
    });
  } catch (err) {
    Logger.error("Get Subscribers Error", err);
    return res.status(500).json({ success: false, message: "Server error." });
  }
};

/* -------------------------------------------------------------------------- */
/*                                BLOG SECTION                                */
/* -------------------------------------------------------------------------- */

const blogBase = createBaseController(Blog, {
  resourceName: "Blog",
  populateFields: [
    { path: "author", select: "name email" },
    { path: "category", select: "name slug image" },
  ],
  useCloudinary: true,
  idParam: "blogId",
  uploadField: "featuredImage",
});

export const { delete: deleteBlog } = blogBase;

// Visitors see the editorial team as the author. Admin sees the real account.
const blogForReader = (blog, isAdmin) => isAdmin ? blog : { ...(blog.toObject?.() ?? blog), author: PUBLIC_BLOG_AUTHOR };

const normalizeBlogSlug = (value = "") =>
  String(value)
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");

const EMBED_HOSTS = /^(?:www\.)?(?:youtube\.com|youtube-nocookie\.com|player\.vimeo\.com|google\.com|maps\.google\.com|facebook\.com|instagram\.com|tiktok\.com|dailymotion\.com)$/;
let purifier;
/** Keep article formatting, pictures, tables and videos. Remove scripts and anything that can run code. */
export const cleanBlogHtml = async (html) => {
  if (typeof html !== "string") return html;
  if (!purifier) {
    ({ default: purifier } = await import("isomorphic-dompurify"));
    purifier.addHook("uponSanitizeElement", (node, { tagName }) => {
      if (tagName !== "iframe") return;
      let host = "";
      try { host = new URL(node.getAttribute("src"), "https://sello.pk").hostname; } catch { /* not a link */ }
      if (!EMBED_HOSTS.test(host)) node.remove();
    });
  }
  return purifier.sanitize(html, {
    ADD_TAGS: ["iframe"],
    ADD_ATTR: ["target", "allow", "allowfullscreen", "frameborder", "scrolling", "loading"],
    FORBID_TAGS: ["style", "form", "input", "button", "textarea", "select", "object", "embed", "base", "meta", "link"],
  });
};

export const createBlog = async (req, res) => {
  try {
    const {
      title,
      content,
      category,
      tags,
      status,
      excerpt,
      readTime,
      isFeatured,
      metaTitle,
      metaDescription,
      metaKeywords,
    } = req.body;
    if (!title || !content)
      return res
        .status(400)
        .json({ success: false, message: "Title and content required." });

    let imageUrl = null;
    if (req.file) {
      const { uploadCloudinary } = await import("../utils/cloudinary.js");
      imageUrl = await uploadCloudinary(req.file.buffer);
    }

    const desiredSlug = normalizeBlogSlug(req.body?.slug || title);
    if (!desiredSlug) {
      return res.status(400).json({
        success: false,
        message: "A valid slug could not be generated from title/slug.",
      });
    }

    const existingSlug = await Blog.findOne({ slug: desiredSlug }).select("_id");
    if (existingSlug) {
      return res.status(409).json({
        success: false,
        message: "Slug already exists. Please choose a different slug.",
      });
    }

    const blog = await Blog.create({
      title,
      content: await cleanBlogHtml(content),
      excerpt:
        excerpt || content.substring(0, 150).replace(/<[^>]*>?/gm, "") + "...",
      category: category || null,
      tags: typeof tags === "string" ? JSON.parse(tags) : tags,
      status: status || "draft",
      featuredImage: imageUrl,
      isFeatured: isFeatured === "true",
      readTime: parseInt(readTime) || 5,
      author: req.user._id,
      slug: desiredSlug,
      ...(metaTitle && { metaTitle }),
      ...(metaDescription && { metaDescription }),
      ...(metaKeywords && { metaKeywords }),
    });

    return res.status(201).json({ success: true, data: blog });
  } catch (err) {
    Logger.error("Create Blog Error", err);
    return res.status(500).json({ success: false, message: "Server error." });
  }
};

export const updateBlog = async (req, res) => {
  try {
    const { blogId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(blogId)) {
      return res.status(400).json({ success: false, message: "Invalid blog ID." });
    }

    const data = { ...req.body };
    if (data.content !== undefined) data.content = await cleanBlogHtml(data.content);

    if (req.file) {
      data.featuredImage = await uploadCloudinary(req.file.buffer);
    }

    if (data.tags && typeof data.tags === "string") {
      try {
        data.tags = JSON.parse(data.tags);
      } catch {
        data.tags = data.tags.split(",").map((t) => t.trim()).filter(Boolean);
      }
    }

    if (data.slug || data.title) {
      const nextSlug = normalizeBlogSlug(data.slug || data.title);
      if (!nextSlug) {
        return res.status(400).json({
          success: false,
          message: "A valid slug could not be generated from title/slug.",
        });
      }

      const conflict = await Blog.findOne({
        slug: nextSlug,
        _id: { $ne: blogId },
      }).select("_id");

      if (conflict) {
        return res.status(409).json({
          success: false,
          message: "Slug already exists. Please choose a different slug.",
        });
      }

      data.slug = nextSlug;
    }

    const blog = await Blog.findByIdAndUpdate(blogId, data, { new: true });
    if (!blog) {
      return res.status(404).json({ success: false, message: "Blog not found." });
    }

    return res.status(200).json({ success: true, data: blog });
  } catch (err) {
    Logger.error("Update Blog Error", err);
    return res.status(500).json({ success: false, message: "Server error." });
  }
};

export const getAllBlogs = async (req, res) => {
  try {
    const isAdmin = req.user?.role === "admin";
    const { page, limit, skip } = blogPagination(req.query);
    const query = await blogFilter(req.query, isAdmin);
    const sort = blogSort(req.query.sort);
    const visible = blogVisibility(isAdmin);
    const [blogs, total, groups, globalTotal, comments, categories] = await Promise.all([
      Blog.find(query).populate("author", "name email avatar").populate("category", "name slug image")
        .sort(sort).skip(skip).limit(limit).lean(),
      Blog.countDocuments(query),
      Blog.aggregate([{ $match: visible }, { $group: { _id: "$status", count: { $sum: 1 }, views: { $sum: "$views" } } }]),
      Blog.countDocuments(visible),
      isAdmin ? Comment.countDocuments({}) : Promise.resolve(undefined),
      isAdmin ? Category.countDocuments({ type: "blog" }) : Promise.resolve(undefined),
    ]);
    // Overview stats are global to the caller's visibility, not the returned page.
    const metrics = { total: globalTotal, published: 0, draft: 0, pending: 0, archived: 0, scheduled: 0, totalViews: 0 };
    for (const group of groups) {
      const status = group._id || "pending";
      metrics[status] = (metrics[status] || 0) + group.count;
      metrics.totalViews += group.views || 0;
    }
    if (isAdmin) { metrics.totalComments = comments; metrics.totalCategories = categories; }
    if (isAdmin && blogs.length) {
      const counts = new Map((await Comment.aggregate([{ $match: { blog: { $in: blogs.map((blog) => blog._id) } } }, { $group: { _id: "$blog", count: { $sum: 1 } } }])).map((row) => [String(row._id), row.count]));
      for (const blog of blogs) blog.commentCount = counts.get(String(blog._id)) || 0;
    }
    return res.status(200).json({ success: true, data: {
      blogs: blogs.map((blog) => blogForReader(blog, isAdmin)), pagination: { total, page, pages: Math.ceil(total / limit), limit }, stats: metrics,
    } });
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ success: false, message: error.message });
    Logger.error("Get Blogs Error", error);
    return res.status(500).json({ success: false, message: "Server error." });
  }
};

export const getBlogTags = async (req, res) => {
  try {
    const query = await blogFilter(req.query, req.user?.role === "admin");
    const tags = await Blog.aggregate([{ $match: query }, { $unwind: "$tags" },
      { $group: { _id: { tag: "$tags", blog: "$_id" } } },
      { $group: { _id: "$_id.tag", count: { $sum: 1 } } }, { $sort: { _id: 1 } }]);
    return res.json({ success: true, data: tags.map(row => ({ tag: row._id, count: row.count })) });
  } catch (error) {
    return res.status(error.status || 500).json({ success: false, message: error.status === 400 ? error.message : "Could not load blog tags." });
  }
};

export const getBlogBySlug = async (req, res) => {
  try {
    const blog = await Blog.findOne({ slug: req.params.slug })
      .populate("author", "name email avatar")
      .populate("category", "name slug image");

    if (!blog) {
      return res.status(404).json({
        success: false,
        message: "Blog not found.",
      });
    }

    // For public access, only return published blogs
    // For admin access, return any blog
    const isAdmin = req.user && req.user.role === "admin";

    if (!isAdmin && blog.status !== "published") {
      return res.status(404).json({
        success: false,
        message: "Blog not found.",
      });
    }

    return res.status(200).json({
      success: true,
      data: blogForReader(blog, isAdmin),
    });
  } catch (err) {
    Logger.error("Get Blog By Slug Error", err);
    return res.status(500).json({
      success: false,
      message: "Server error.",
    });
  }
};

export const getBlogById = async (req, res) => {
  try {
    const { blogId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(blogId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid blog ID.",
      });
    }

    const blog = await Blog.findById(blogId)
      .populate("author", "name email avatar")
      .populate("category", "name slug image");

    if (!blog) {
      return res.status(404).json({
        success: false,
        message: "Blog not found.",
      });
    }

    // For public access, only return published blogs
    // For admin access, return any blog
    const isAdmin = req.user && req.user.role === "admin";

    if (!isAdmin && blog.status !== "published") {
      return res.status(404).json({
        success: false,
        message: "Blog not found.",
      });
    }

    return res.status(200).json({
      success: true,
      data: blogForReader(blog, isAdmin),
    });
  } catch (err) {
    Logger.error("Get Blog By ID Error", err);
    return res.status(500).json({
      success: false,
      message: "Server error.",
    });
  }
};

/* -------------------------------------------------------------------------- */
/*                              CATEGORY SECTION                              */
/* -------------------------------------------------------------------------- */

export const getAllCategories = async (req, res) => {
  try {
    const { type, subType, parentCategory, isActive, vehicleType } = req.query;
    const isAdmin = req.user?.role === "admin";

    const query = {};
    if (type) query.type = type;
    if (subType) query.subType = subType;
    if (parentCategory) query.parentCategory = parentCategory;
    if (isActive !== undefined)
      query.isActive = isActive === "true" || isActive === true;
    if (vehicleType) query.vehicleType = vehicleType;

    // The public vehicle and location lists are long, so visitors get only what the forms and filters use.
    const longList = !isAdmin && (type === "car" || type === "location");
    const [categories, postCounts] = await Promise.all([
      (isAdmin ? Category.find(query).populate("createdBy", "name email")
        : Category.find(query).select(longList ? "name slug image type subType vehicleType parentCategory isActive order" : "-createdBy"))
        .populate("parentCategory", longList ? "name" : "name slug vehicleType")
        .sort({ order: 1, createdAt: -1 })
        .lean(),
      longList ? [] : Blog.aggregate([{ $match: blogVisibility(req.user?.role === "admin", req.query.blogStatus) }, { $group: { _id: "$category", count: { $sum: 1 } } }]),
    ]);

    // Map post counts to categories
    const countMap = {};
    postCounts.forEach((c) => {
      if (c._id) countMap[c._id.toString()] = c.count;
    });

    if (longList) {
      res.set("Cache-Control", "public, max-age=300");
      res.vary("Authorization");
      return res.status(200).json({ success: true, data: categories });
    }

    const data = categories.map((cat) => ({
      ...cat,
      postCount: countMap[cat._id.toString()] || 0,
    }));

    return res.status(200).json({ success: true, data });
  } catch (err) {
    Logger.error("Get All Categories Error", err);
    Logger.error("Get All Categories Detailed Error:", err);
    return res.status(500).json({
      success: false,
      message: "Server error.",
      error: process.env.NODE_ENV === "development" ? err.message : undefined,
    });
  }
};
