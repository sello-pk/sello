import mongoose from "mongoose";
import AuditLog from "../models/auditLogModel.js";
import { ensureDealerInspectionProvider } from "./dealerInspectionProvisioning.js";

export const INSPECTION_BACKFILL_CONFIRMATION = "CREATE_MISSING_INSPECTION_PROFILES";
export const INSPECTION_BACKFILL_BATCH_SIZE = 20;

// The HTTP caller authenticates Admin authority. Each dealer and its audit record
// commit together; no membership, verification, price or legacy allow is changed.
export async function applyDealerInspectionBackfill(owners, actor) {
  const topology = await mongoose.connection.db.command({ hello: 1 });
  if (!topology.setName && topology.msg !== "isdbgrid") {
    throw Object.assign(new Error("Inspection backfill requires a transaction-capable MongoDB replica set."), { status: 503 });
  }
  const results = [];
  for (const owner of [...new Set(owners)]) {
    let result;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        result = await mongoose.connection.transaction(async session => {
          const provider = await ensureDealerInspectionProvider(owner, { session });
          if (!provider) return { owner, status: "ineligible" };
          if (!provider.$locals.autoProvisionCreated) return { owner, provider: provider.id, status: "existing" };
          // Do not use the best-effort audit helper: audit failure must roll back.
          await AuditLog.create([{
            actor: actor._id, action: "settings_changed", target: owner,
            details: { operation: "inspection_provider_backfill_created", owner, provider: provider.id,
              before: null, after: { status: "pending", setupComplete: false } },
          }], { session, ordered: true });
          return { owner, provider: provider.id, status: "created" };
        });
        break;
      } catch (error) {
        // A competing upsert can finish first. Start a fresh snapshot and read it.
        if (error.code === 11000 && attempt < 2) continue;
        result = { owner, status: "failed", code: "BACKFILL_FAILED" };
        break;
      }
    }
    results.push(result);
  }
  return { processed: results.length, created: results.filter(row => row.status === "created").length,
    existing: results.filter(row => row.status === "existing").length,
    ineligible: results.filter(row => row.status === "ineligible").length,
    failed: results.filter(row => row.status === "failed"), results };
}
