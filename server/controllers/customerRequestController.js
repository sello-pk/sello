import mongoose from "mongoose";
import CustomerRequest, { REQUEST_TYPES, REQUEST_AREAS } from "../models/customerRequestModel.js";
import ContactForm from "../models/contactFormModel.js";
import Notification from "../models/notificationModel.js";
import User from "../models/userModel.js";
import { createAuditLog, escapeRegex, listPage, Logger, pageInfo } from "../utils/helpers.js";

const OPEN = ["open", "in_progress"];
const refuse = (status, message) => { throw Object.assign(new Error(message), { status }); };
const handle = (work) => async (req, res) => {
  try { await work(req, res); } catch (error) {
    if (error.status) return res.status(error.status).json({ success: false, message: error.message });
    if (error.name === "ValidationError" || error.name === "CastError") return res.status(400).json({ success: false, message: "Check the details and try again." });
    Logger.error("Customer request error", error);
    return res.status(500).json({ success: false, message: "Server error. Please try again later." });
  }
};
const text = (value, min, max, message) => {
  const clean = typeof value === "string" ? value.trim() : "";
  if (clean.length < min || clean.length > max) refuse(400, message);
  return clean;
};
const findRequest = async (filter) => {
  if (!mongoose.isObjectIdOrHexString(filter._id)) refuse(404, "Request not found.");
  return await CustomerRequest.findOne(filter) || refuse(404, "Request not found.");
};
const people = [["user", "name email phone role"], ["assignedTo", "name"], ["resolvedBy", "name"], ["responses.responder", "name role"], ["history.by", "name"]].map(([path, select]) => ({ path, select }));

/** What the customer sees: their own words and SELLO's answers, never a staff member's name or internal notes. */
const customerView = (row) => ({
  _id: row._id, type: row.type, area: row.area, reference: row.reference || "", subject: row.subject, description: row.description, status: row.status, createdAt: row.createdAt, updatedAt: row.updatedAt, resolvedAt: row.resolvedAt,
  responses: (row.responses || []).map(({ message, createdAt, responder }) => ({ message, createdAt, mine: String(responder?._id || responder) === String(row.user?._id || row.user) })),
});

/* ------------------------------- CUSTOMER ------------------------------- */

export const createCustomerRequest = handle(async (req, res) => {
  const { type, area } = req.body || {};
  if (!REQUEST_TYPES.includes(type)) refuse(400, "Choose what this is about.");
  const subject = text(req.body.subject, 5, 150, "Write a subject of 5 to 150 characters.");
  const description = text(req.body.description, 10, 4000, "Describe the problem in 10 to 4,000 characters.");
  if (await CustomerRequest.countDocuments({ user: req.user._id, status: { $in: OPEN } }) >= 10) refuse(429, "You have 10 open requests. Please wait for an answer first.");
  // The customer does not set the priority. Staff do.
  const row = await CustomerRequest.create({ user: req.user._id, type, subject, description, area: REQUEST_AREAS.includes(area) ? area : "other", reference: String(req.body.reference || "").trim().slice(0, 200) });
  await Notification.create({ targetRole: "admin", title: "New customer request", type: "info", message: subject, actionUrl: "/admin/customer-requests", actionText: "Customer requests" }).catch((error) => Logger.warn("Request notice failed", error));
  res.status(201).json({ success: true, message: "We received your request.", data: customerView(row) });
});

export const getMyCustomerRequests = handle(async (req, res) => {
  const paging = listPage({ limit: 20, ...req.query }, 50);
  const filter = { user: req.user._id };
  const [rows, total] = await Promise.all([CustomerRequest.find(filter).sort({ createdAt: -1 }).skip(paging.skip).limit(paging.limit).lean(), CustomerRequest.countDocuments(filter)]);
  res.json({ success: true, data: rows.map(customerView), pagination: pageInfo(paging, total) });
});

export const replyToMyRequest = handle(async (req, res) => {
  const row = await findRequest({ _id: req.params.requestId, user: req.user._id });
  if (row.status === "closed") refuse(409, "This request is closed. Please open a new one.");
  if (row.responses.length >= 100) refuse(409, "This request is too long. Please open a new one.");
  row.responses.push({ responder: req.user._id, message: text(req.body?.message, 2, 2000, "Write a message of up to 2,000 characters.") });
  // A new message from the customer opens a solved request again.
  if (row.status === "resolved") { row.status = "open"; row.resolvedAt = null; row.resolvedBy = null; row.history.push({ status: "open", at: new Date(), by: req.user._id, note: "The customer wrote again" }); }
  await row.save();
  res.json({ success: true, message: "Message sent.", data: customerView(row) });
});

/* --------------------------------- STAFF --------------------------------- */

export const getAllCustomerRequests = handle(async (req, res) => {
  const { status, priority, type, assignedTo } = req.query;
  const paging = listPage({ limit: 20, ...req.query }, 100);
  const search = String(req.query.search || "").trim().slice(0, 100);
  const query = {};
  if (status === "overdue") Object.assign(query, { status: { $in: OPEN }, dueAt: { $lt: new Date() } });
  else if (["open", "in_progress", "resolved", "closed"].includes(status)) query.status = status;
  if (["low", "medium", "high", "urgent"].includes(priority)) query.priority = priority;
  if (REQUEST_TYPES.includes(type)) query.type = type;
  if (assignedTo === "me") query.assignedTo = req.user._id;
  if (assignedTo === "nobody") query.assignedTo = null;
  if (search) {
    const pattern = new RegExp(escapeRegex(search), "i");
    const users = await User.find({ $or: [{ name: pattern }, { email: pattern }] }).limit(200).distinct("_id");
    query.$or = [{ subject: pattern }, { description: pattern }, { user: { $in: users } }, ...(mongoose.isObjectIdOrHexString(search) ? [{ _id: search }] : [])];
  }
  const [requests, total] = await Promise.all([
    CustomerRequest.find(query).populate(people).sort({ createdAt: -1 }).skip(paging.skip).limit(paging.limit).lean(), CustomerRequest.countDocuments(query),
  ]);
  res.json({ success: true, data: { requests, pagination: pageInfo(paging, total) } });
});

export const getCustomerRequestById = handle(async (req, res) => {
  const row = await findRequest({ _id: req.params.requestId });
  res.json({ success: true, data: await row.populate(people) });
});

/** Staff who can answer requests, for the owner list. */
export const getRequestOwners = handle(async (_req, res) => {
  res.json({ success: true, data: await User.find({ role: "admin", status: "active", deletedAt: null }).select("name adminRole").sort({ name: 1 }).limit(200).lean() });
});

export const updateCustomerRequest = handle(async (req, res) => {
  const row = await findRequest({ _id: req.params.requestId });
  const { status, priority, assignedTo, dueAt } = req.body || {};
  const before = { status: row.status, priority: row.priority, assignedTo: row.assignedTo, dueAt: row.dueAt };
  const note = String(req.body?.note || "").trim().slice(0, 300);
  if (status !== undefined && status !== row.status) {
    if (["resolved", "closed"].includes(status) && !row.responses.length && note.length < 5) refuse(400, "Answer the customer first, or write why no answer is needed.");
    row.status = status;
    const done = ["resolved", "closed"].includes(status);
    row.resolvedAt = done ? new Date() : null;
    row.resolvedBy = done ? req.user._id : null;
  }
  if (priority !== undefined) row.priority = priority;
  if (assignedTo !== undefined) {
    if (assignedTo && !(mongoose.isObjectIdOrHexString(assignedTo) && await User.exists({ _id: assignedTo, role: "admin", status: "active" }))) refuse(400, "Choose an active staff member.");
    row.assignedTo = assignedTo || null;
  }
  if (dueAt !== undefined) {
    const date = dueAt ? new Date(dueAt) : null;
    if (date && Number.isNaN(+date)) refuse(400, "Choose a valid date.");
    row.dueAt = date;
  }
  row.history.push({ status: row.status, at: new Date(), by: req.user._id, note });
  await row.save();
  await createAuditLog(req.user, "customer_request_changed", { request: row.id, subject: row.subject, before, after: { status: row.status, priority: row.priority, assignedTo: row.assignedTo, dueAt: row.dueAt }, reason: note || undefined }, null, req);
  if (before.status !== row.status && row.status === "resolved") await tellCustomer(row, "Your request is solved", `SELLO marked "${row.subject}" as solved. Write again if you still need help.`);
  res.json({ success: true, message: "Saved.", data: await row.populate(people) });
});

const tellCustomer = (row, title, message) => Notification.create({
  recipient: row.user._id || row.user, title, message, type: "info", actionUrl: "/my-requests", actionText: "My requests", metadata: { emailPending: true },
}).catch((error) => Logger.warn("Request notice failed", error));

export const addResponse = handle(async (req, res) => {
  const row = await findRequest({ _id: req.params.requestId });
  row.responses.push({ responder: req.user._id, message: text(req.body?.message, 2, 2000, "Write an answer of up to 2,000 characters.") });
  if (row.status === "open") row.status = "in_progress";
  if (!row.assignedTo) row.assignedTo = req.user._id;
  await row.save();
  await tellCustomer(row, "SELLO answered your request", `There is a new answer to "${row.subject}".`);
  await createAuditLog(req.user, "customer_request_answered", { request: row.id, subject: row.subject }, null, req);
  res.json({ success: true, message: "Answer sent.", data: await row.populate(people) });
});

export const deleteCustomerRequest = handle(async (req, res) => {
  const row = await findRequest({ _id: req.params.requestId });
  if (row.about?.kind) refuse(409, "This request belongs to a dispute or complaint, so it stays on record.");
  await CustomerRequest.deleteOne({ _id: row._id });
  await createAuditLog(req.user, "customer_request_deleted", { request: row.id, subject: row.subject, customer: String(row.user) }, null, req);
  res.json({ success: true, message: "Customer request deleted successfully." });
});

export const getCustomerRequestStatistics = handle(async (_req, res) => {
  const count = (Model, filter) => Model.countDocuments(filter);
  const [open, working, overdue, unowned, resolved, contactNew, contactWorking] = await Promise.all([
    count(CustomerRequest, { status: "open" }), count(CustomerRequest, { status: "in_progress" }), count(CustomerRequest, { status: { $in: OPEN }, dueAt: { $lt: new Date() } }),
    count(CustomerRequest, { status: { $in: OPEN }, assignedTo: null }), count(CustomerRequest, { status: { $in: ["resolved", "closed"] } }),
    count(ContactForm, { status: "new" }), count(ContactForm, { status: "in_progress" }),
  ]);
  res.json({ success: true, data: { open, working, overdue, unowned, resolved, contactNew, contactWorking } });
});
