import mongoose from "mongoose";
import { pathToFileURL } from "node:url";
import { PUBLIC_BLOG_FILTER } from "../services/blogVisibility.js";

// No dotenv, Mongoose connection/model initialization, migrations or index builds.
// The URI is taken only from this process's environment and is never printed.
export async function countBlogsFromEnvironment({ onCommand } = {}) {
  const uri = process.env.MONGO_URI;
  if (!uri) throw Object.assign(new Error("Set MONGO_URI in the process environment."), { code: "MISSING_MONGO_URI" });
  let parsed;
  try { parsed = new URL(uri); } catch { throw new Error("MONGO_URI is invalid."); }
  if (!["mongodb:", "mongodb+srv:"].includes(parsed.protocol) || !parsed.pathname.slice(1)) {
    throw new Error("MONGO_URI must explicitly name a database.");
  }
  const client = new mongoose.mongo.MongoClient(uri, { serverSelectionTimeoutMS: 10000, monitorCommands: Boolean(onCommand) });
  if (onCommand) client.on("commandStarted", event => onCommand(event.commandName));
  try {
    await client.connect();
    const blogs = client.db().collection("blogs");
    const [totalBlogs, statuses, categories, dates, publicApiCount] = await Promise.all([
      blogs.countDocuments({}),
      blogs.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }, { $sort: { _id: 1 } }]).toArray(),
      blogs.aggregate([{ $group: { _id: "$category", count: { $sum: 1 } } },
        { $lookup: { from: "categories", localField: "_id", foreignField: "_id", as: "category" } },
        { $project: { _id: 0, categoryId: "$_id", name: { $ifNull: [{ $arrayElemAt: ["$category.name", 0] }, "Uncategorized or missing category"] }, count: 1 } },
        { $sort: { count: -1, categoryId: 1 } }]).toArray(),
      blogs.aggregate([{ $match: { ...PUBLIC_BLOG_FILTER } }, { $group: { _id: null,
        newest: { $max: { $ifNull: ["$publishedAt", "$createdAt"] } }, oldest: { $min: { $ifNull: ["$publishedAt", "$createdAt"] } },
      } }]).toArray(),
      blogs.countDocuments({ ...PUBLIC_BLOG_FILTER }),
    ]);
    const countsByStatus = {};
    for (const row of statuses) {
      const status = row._id == null ? "missing" : row._id === "" ? "empty" : String(row._id);
      countsByStatus[status] = (countsByStatus[status] || 0) + row.count;
    }
    return { totalBlogs, countsByStatus,
      countsByCategory: categories, newestPublishedDate: dates[0]?.newest || null, oldestPublishedDate: dates[0]?.oldest || null,
      publishedDateFallback: "createdAt when publishedAt is missing", publicApiCount };
  } finally { await client.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { console.log(JSON.stringify(await countBlogsFromEnvironment(), null, 2)); }
  catch (error) {
    // Driver errors can contain a connection string: expose names/codes only.
    console.error(`Blog count failed: ${error.name}${error.code ? ` (${error.code})` : ""}. Check MONGO_URI, database permissions and connectivity.`);
    process.exitCode = 1;
  }
}
