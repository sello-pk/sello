import CustomerRequest from "../models/customerRequestModel.js";
import Logger from "../utils/logger.js";

/**
 * Auction disputes and inspection complaints keep their own money and status rules. Each one also opens a customer
 * request, so staff work from one list. The link says where the decision is made.
 */
export async function openCase({ user, kind, record, subject, description }) {
  try {
    await CustomerRequest.updateOne({ "about.kind": kind, "about.record": String(record), status: { $in: ["open", "in_progress"] } }, {
      $setOnInsert: { user, type: kind === "escrow" ? "dispute" : "complaint", priority: "high", status: "open", subject: String(subject).slice(0, 150),
        description: String(description || subject).slice(0, 4000), about: { kind, record: String(record) } },
    }, { upsert: true, runValidators: true, setDefaultsOnInsert: true });
  } catch (error) { Logger.error("A dispute was saved but its customer request was not opened", { kind, record: String(record), message: error.message }); }
}

export async function closeCase({ kind, record, by, note }) {
  try {
    const at = new Date();
    await CustomerRequest.updateMany({ "about.kind": kind, "about.record": String(record), status: { $in: ["open", "in_progress"] } }, {
      $set: { status: "resolved", resolvedAt: at, resolvedBy: by }, $push: { history: { status: "resolved", by, at, note: String(note || "").slice(0, 300) } },
    });
  } catch (error) { Logger.error("Customer request could not be closed", { kind, record: String(record), message: error.message }); }
}
