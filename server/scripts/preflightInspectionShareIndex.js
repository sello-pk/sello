import mongoose from "mongoose";
import dotenv from "dotenv";

dotenv.config({ quiet: true });
const uri = process.env.SELLO_TEST_URI;
if (!/^mongodb(?:\+srv)?:\/\/[^/?#]+\/sello_test(?:\?[^#]*)?$/.test(uri || "")) {
  throw new Error("Set SELLO_TEST_URI with database sello_test.");
}
const client = new mongoose.mongo.MongoClient(uri);
try {
  await client.connect();
  if (client.db().databaseName !== "sello_test") throw new Error("Refusing a database other than sello_test.");
  const rows = client.db().collection("marketplaceinspectionbookings");
  const explicitNull = await rows.countDocuments({ "reportShare.token": { $type: 10 } });
  const duplicates = await rows.aggregate([
    { $match: { "reportShare.token": { $exists: true } } },
    { $group: { _id: "$reportShare.token", count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
    { $count: "groups" },
  ]).toArray();
  console.log(JSON.stringify({ explicitNull, duplicateGroups: duplicates[0]?.groups || 0 }));
} finally {
  await client.close();
}
