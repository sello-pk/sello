import mongoose from "mongoose";
import { eligibleDealerInspectionGaps } from "../services/dealerInspectionProvisioning.js";

// Read-only. Intentionally no .env/production fallback and no provisioning call.
const uri = process.env.SELLO_TEST_URI;
const parsed = uri && new URL(uri);
if (!parsed || parsed.protocol !== "mongodb:" || parsed.hostname !== "127.0.0.1" ||
    parsed.port !== "27151" || parsed.pathname !== "/sello_test") throw new Error("Explicit local sello_test URI required.");
try {
  await mongoose.connect(uri);
  if (mongoose.connection.name !== "sello_test" || (await mongoose.connection.db.command({ hello: 1 })).setName !== "partner-qa") {
    throw new Error("Refusing another database or replica set.");
  }
  const missing = []; let after;
  do { const page = await eligibleDealerInspectionGaps({ after }); missing.push(...page.missing); after = page.next; } while (after);
  console.log(JSON.stringify({ database: "sello_test", readOnly: true, missing }, null, 2));
} finally { await mongoose.disconnect(); }
