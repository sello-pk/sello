import { handlesSupport } from "../middlewares/permissionMiddleware.js";
import { sendAutoReply } from "../utils/chatbot.js";
import { Chat, Message } from "../models/chatModel.js";
import User from "../models/userModel.js";
import Notification from "../models/notificationModel.js";
import CustomerRequest, { REQUEST_AREAS, REQUEST_TYPES } from "../models/customerRequestModel.js";
import { createAuditLog, escapeRegex, listPage, pageInfo } from "../utils/helpers.js";
import mongoose from "mongoose";
import Logger from "../utils/logger.js";
import { latestMessages } from "./carChatController.js";

const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const handle = (work) => async (req, res) => {
  try { await work(req, res); } catch (error) {
    if (error.status) return res.status(error.status).json({ success: false, message: error.message });
    Logger.error("Support chat error", error);
    return res.status(500).json({ success: false, message: "Server error. Please try again later." });
  }
};
const words = (value, max) => typeof value === "string" ? value.trim().slice(0, max) : "";
const plainChat = (chat) => { const row = chat.toObject ? chat.toObject({ flattenMaps: true }) : chat; return row; };
const customerOf = (chat) => chat.participants.find((person) => person && person.role !== "admin") || null;

/** Active staff who may read and answer support chats, oldest account first. */
export const supportStaff = async () => {
  const staff = await User.find({ role: "admin", status: "active" }).select("name role adminRole roleId permissions status").sort({ createdAt: 1 }).lean(), able = [];
  for (const person of staff) if (await handlesSupport(person)) able.push({ _id: person._id, name: person.name, adminRole: person.adminRole });
  return able;
};
const findSupportChat = async (id) => {
  const chat = mongoose.isObjectIdOrHexString(id) ? await Chat.findOne({ _id: id, chatType: "support" }) : null;
  return chat || fail(404, "Support chat not found.");
};
const files = async (req) => {
  if (!req.files?.length) return [];
  const { uploadCloudinary } = await import("../utils/cloudinary.js");
  const links = (await Promise.all(req.files.map((file) => uploadCloudinary(file.buffer).catch((error) => { Logger.error("Support chat file failed", { reason: error.message }); return null; })))).filter(Boolean);
  return links.length ? links : fail(502, "The file could not be uploaded. Please try again.");
};
/** Tells the customer about a staff answer, in the site and in an open chat window. */
export const tellCustomer = async (chat, staffId, io) => {
  const title = "SELLO answered you", message = "There is a new message in your support chat.", actionUrl = "/help-center";
  for (const recipient of chat.participants.filter((id) => String(id) !== String(staffId))) {
    if (!await User.exists({ _id: recipient, role: { $ne: "admin" } })) continue;
    // No notice for somebody who has this chat open and sees the answer arrive.
    const rooms = io?.sockets?.adapter?.rooms, here = rooms?.get(`chat:${chat._id}`);
    if (here && [...(rooms.get(`user:${recipient}`) || [])].some((id) => here.has(id))) continue;
    await Notification.create({ recipient, title, message, type: "info", actionUrl, actionText: "Open support" }).catch((error) => Logger.warn("Chat notice failed", { reason: error.message }));
    io?.to(`user:${recipient}`).emit("new-notification", { title, message, chatId: String(chat._id), actionUrl });
  }
};

/** A customer has one open support chat. A new message goes into it, whoever answers it. */
export const createSupportChat = handle(async (req, res) => {
  const subject = words(req.body?.subject, 150), message = words(req.body?.message, 4000), io = req.app.get("io");
  if (!subject || !message) fail(400, "Subject and initial message are required.");
  const priority = ["low", "medium", "high", "urgent"].includes(req.body.priority) ? req.body.priority : "medium";
  const now = new Date();
  let chat = await Chat.findOne({ chatType: "support", participants: req.user._id, status: "open" }).sort({ lastMessageAt: -1 }), created = false;
  if (!chat) {
    const [first] = await supportStaff();
    if (!first) Logger.error("Nobody in the staff can answer support chats. Give somebody a role with support rights.");
    chat = new Chat({ participants: [req.user._id, ...(first ? [first._id] : [])], chatType: "support", subject, priority, status: "open" });
    created = true;
  }
  Object.assign(chat, { subject, lastMessage: message, lastMessageAt: now, isActive: true });
  if (req.body.priority) chat.priority = priority;
  for (const id of chat.participants.map(String)) if (id !== req.user.id) chat.unreadCount.set(id, (chat.unreadCount.get(id) || 0) + 1);
  await chat.save();
  const first = await Message.create({ chat: chat._id, sender: req.user._id, message, messageType: "text" });
  await first.populate("sender", "name avatar role");
  await chat.populate("participants", "name avatar role");
  io?.to("support:room").emit("new-support-chat", { chat: plainChat(chat), message: first, chatId: chat.id, userName: req.user.name });
  io?.to(`chat:${chat._id}`).emit("new-message", { message: first, chatId: chat.id });
  sendAutoReply(chat, io);
  res.status(created ? 201 : 200).json({ success: true, message: created ? "Support chat created successfully." : "Message added to existing support chat.", data: { chat: plainChat(chat), message: first } });
});

/**
 * Get User's Support Chats
 */
export const getUserSupportChats = async (req, res) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized.",
      });
    }

    const chats = await Chat.find({
      chatType: "support",
      participants: { $in: [req.user._id] },
    })
      .populate("participants", "name avatar role")
      .sort({ lastMessageAt: -1 });

    // Convert Maps to objects for JSON serialization
    const chatsData = chats.map((chat) => {
      const chatObj = chat.toObject();
      if (chatObj.unreadCount instanceof Map) {
        chatObj.unreadCount = Object.fromEntries(chatObj.unreadCount);
      }
      return chatObj;
    });

    return res.status(200).json({
      success: true,
      message: "Support chats retrieved successfully.",
      data: chatsData,
    });
  } catch (error) {
    Logger.error("Get User Support Chats Error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Server error. Please try again later.",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
};

/**
 * Get Support Chat Messages (User)
 */
export const getSupportChatMessages = async (req, res) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized.",
      });
    }

    const { chatId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(chatId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid chat ID.",
      });
    }

    const chat = await Chat.findById(chatId);
    if (!chat) {
      return res.status(404).json({
        success: false,
        message: "Chat not found.",
      });
    }

    // Only the people in a chat, and staff who handle support, can read it.
    if (
      !(chat.chatType === "support" && await handlesSupport(req.user)) &&
      !chat.participants.some((p) => p.toString() === req.user._id.toString())
    ) {
      return res.status(403).json({
        success: false,
        message: "You don't have access to this chat.",
      });
    }

    const { messages, hasMore } = await latestMessages(chatId, req.query.limit);

    // Mark messages as read for current user
    await Message.updateMany(
      {
        chat: chatId,
        sender: { $ne: req.user._id },
        isRead: false,
      },
      {
        $set: {
          isRead: true,
          readAt: new Date(),
        },
      }
    );

    // Update unread count
    chat.unreadCount.set(req.user._id.toString(), 0);
    await chat.save();

    return res.status(200).json({
      success: true,
      message: "Messages retrieved successfully.",
      data: messages,
      hasMore,
    });
  } catch (error) {
    Logger.error("Get Support Chat Messages Error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Server error. Please try again later.",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
};

/**
 * Send Message in Support Chat (User)
 */
export const sendSupportMessage = async (req, res) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized.",
      });
    }

    const { chatId } = req.params;
    const { message } = req.body, messageType = "text";

    if (!message || !message.trim()) {
      return res.status(400).json({
        success: false,
        message: "Message is required.",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(chatId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid chat ID.",
      });
    }

    const chat = await Chat.findById(chatId);
    if (!chat) {
      return res.status(404).json({
        success: false,
        message: "Chat not found.",
      });
    }

    // Check if user is participant
    if (
      !chat.participants.some((p) => p.toString() === req.user._id.toString())
    ) {
      return res.status(403).json({
        success: false,
        message: "You don't have access to this chat.",
      });
    }

    const uploadedAttachments = await files(req);

    // Create message
    const newMessage = await Message.create({
      chat: chatId,
      sender: req.user._id,
      message: message.trim(),
      messageType: messageType,
      attachments: uploadedAttachments,
      isAdminReply: false,
    });

    // Update chat
    chat.lastMessage = message.trim();
    chat.lastMessageAt = new Date();
    chat.isActive = true;
    chat.status = "open"; // A new message opens a finished chat again.

    // Update unread count for other participants
    chat.participants.forEach((participantId) => {
      if (participantId.toString() !== req.user._id.toString()) {
        const currentUnread =
          chat.unreadCount.get(participantId.toString()) || 0;
        chat.unreadCount.set(participantId.toString(), currentUnread + 1);
      }
    });

    await chat.save();

    const populatedMessage = await Message.findById(newMessage._id).populate(
      "sender",
      "name avatar role"
    );

    // Emit user message via socket if available
    const io = req.app.get("io");
    if (io) {
      // Emitting message via socket

      // Emit to the specific chat room (for users who have joined)
      io.to(`chat:${chatId}`).emit("new-message", {
        message: populatedMessage,
        chat: chat,
        chatId: chatId,
      });

      // Also emit to admin room for real-time notifications
      io.to("support:room").emit("new-support-message", {
        message: populatedMessage,
        chat: chat,
        chatId: chatId,
        userName: req.user.name,
      });
    } else {
      // Socket.io not available for message emission
    }
    if (req.user.role !== "admin") sendAutoReply(chat, io);

    return res.status(201).json({
      success: true,
      message: "Message sent successfully.",
      data: populatedMessage,
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ success: false, message: error.message });
    Logger.error("Send Support Message Error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Server error. Please try again later.",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
};

/** Who wrote last in each chat. The automatic reply does not count as an answer. */
const lastWriters = async (ids) => {
  const last = new Map();
  for (const row of await Message.find({ chat: { $in: ids }, isDeleted: { $ne: true }, isBot: { $ne: true } }).select("chat sender isAdminReply createdAt").sort({ createdAt: 1 }).lean()) {
    const before = last.get(String(row.chat)), staff = Boolean(row.isAdminReply);
    // The waiting time starts at the first message after the last answer.
    last.set(String(row.chat), staff ? { staff } : before && !before.staff ? before : { staff, since: row.createdAt });
  }
  return last;
};

export const getAllSupportChats = handle(async (req, res) => {
  const paging = listPage({ limit: 20, ...req.query }, 100), { status, priority, owner } = req.query;
  const search = words(req.query.search, 100), query = { chatType: "support" };
  if (["open", "resolved", "closed"].includes(status)) query.status = status;
  if (["low", "medium", "high", "urgent"].includes(priority)) query.priority = priority;
  if (mongoose.isObjectIdOrHexString(req.query.chatId)) query._id = req.query.chatId;
  if (owner === "me") query.assignedTo = req.user._id;
  if (owner === "nobody") query.assignedTo = null;
  if (search) {
    const pattern = new RegExp(escapeRegex(search), "i");
    query.$or = [{ subject: pattern }, { lastMessage: pattern }, { participants: { $in: await User.find({ role: { $ne: "admin" }, $or: [{ name: pattern }, { email: pattern }] }).limit(200).distinct("_id") } }];
  }
  const [rows, total] = await Promise.all([
    Chat.find(query).populate("participants", "name email avatar role").populate("assignedTo", "name").populate("request", "subject status").sort({ lastMessageAt: -1 }).skip(paging.skip).limit(paging.limit),
    Chat.countDocuments(query),
  ]);
  const last = await lastWriters(rows.map((row) => row._id)), rooms = req.app.get("io")?.sockets?.adapter?.rooms;
  const chats = rows.map((chat) => {
    const row = plainChat(chat), user = customerOf(row), writer = last.get(String(row._id));
    return { ...row, user, customerName: user?.name || "Deleted account", online: user ? Boolean(rooms?.has(`user:${user._id}`)) : false,
      waitingSince: row.status === "open" && writer && !writer.staff ? writer.since : null };
  });
  res.json({ success: true, message: "Support chats retrieved successfully.", data: { chats, pagination: pageInfo(paging, total) } });
});

export const sendAdminResponse = handle(async (req, res) => {
  const message = words(req.body?.message, 4000), io = req.app.get("io");
  if (!message && !req.files?.length) fail(400, "Message is required.");
  const chat = await findSupportChat(req.params.chatId), attachments = await files(req);
  const saved = await Message.create({ chat: chat._id, sender: req.user._id, message: message || "File", messageType: "text", attachments, isAdminReply: true });
  // Whoever answers first owns the chat, until it is given to somebody else.
  if (!chat.assignedTo) chat.assignedTo = req.user._id;
  if (!chat.participants.some((id) => String(id) === req.user.id)) chat.participants.push(req.user._id);
  Object.assign(chat, { lastMessage: message || "File", lastMessageAt: new Date(), isActive: true });
  if (chat.status !== "open") chat.status = "open";
  for (const id of chat.participants.map(String)) if (id !== req.user.id) chat.unreadCount.set(id, (chat.unreadCount.get(id) || 0) + 1);
  chat.unreadCount.set(req.user.id, 0);
  await chat.save();
  await saved.populate("sender", "name avatar role");
  io?.to(`chat:${chat._id}`).emit("new-message", { message: saved, chatId: chat.id });
  io?.to("support:room").emit("new-support-message", { message: saved, chatId: chat.id, userName: req.user.name });
  await tellCustomer(chat, req.user._id, io);
  res.status(201).json({ success: true, message: "Response sent successfully.", data: saved });
});

export const getSupportStaff = handle(async (_req, res) => { res.json({ success: true, data: await supportStaff() }); });

/** Gives a chat to a staff member, or back to nobody. The new owner gets a notice and every change is in the Activity Log. */
export const assignSupportChat = handle(async (req, res) => {
  const chat = await findSupportChat(req.params.chatId), to = req.body?.assignedTo || null, before = chat.assignedTo ? String(chat.assignedTo) : null;
  const person = to ? (await supportStaff()).find((row) => String(row._id) === String(to)) : null;
  if (to && !person) fail(400, "Choose an active staff member who can answer support chats.");
  if (String(to || "") === String(before || "")) return res.json({ success: true, message: "Nothing changed." });
  const saved = await Chat.findOneAndUpdate({ _id: chat._id, assignedTo: chat.assignedTo || null }, { $set: { assignedTo: person?._id || null }, ...(person ? { $addToSet: { participants: person._id } } : {}) }, { new: true });
  if (!saved) fail(409, "Another staff member just changed the owner. Refresh and look again.");
  await createAuditLog(req.user, "support_chat_assigned", { chat: chat.id, subject: chat.subject, from: before, to: person ? String(person._id) : null, toName: person?.name || "Nobody" }, null, req);
  if (person && String(person._id) !== req.user.id) await Notification.create({ recipient: person._id, title: "A support chat was given to you", message: chat.subject || "Support chat", type: "info", actionUrl: `/admin/support-chat?chatId=${chat.id}`, actionText: "Open chat" }).catch((error) => Logger.warn("Chat notice failed", { reason: error.message }));
  req.app.get("io")?.to("support:room").emit("support-chat-changed", { chatId: chat.id });
  res.json({ success: true, message: person ? `${person.name} answers this chat now.` : "This chat has no owner now." });
});

/** Opens a customer request from a chat. The customer, the chat and the words are taken over, and a chat never has two open requests. */
export const requestFromChat = handle(async (req, res) => {
  const chat = await findSupportChat(req.params.chatId);
  await chat.populate("participants", "name role");
  const customer = customerOf(chat);
  if (!customer) fail(409, "The customer's account does not exist any more.");
  const open = async (id) => id && CustomerRequest.findOne({ _id: id, status: { $in: ["open", "in_progress"] } }).select("subject status").lean();
  const present = await open(chat.request);
  if (present) return res.json({ success: true, existing: true, message: "This chat already has an open request.", data: present });
  const { type = "support", area = "other", priority = "medium" } = req.body || {}, subject = words(req.body?.subject, 150) || chat.subject;
  if (!REQUEST_TYPES.includes(type) || !REQUEST_AREAS.includes(area) || !["low", "medium", "high", "urgent"].includes(priority)) fail(400, "Choose a type, a topic and a priority.");
  if (subject.length < 5) fail(400, "Write a subject of 5 to 150 characters.");
  const said = await Message.find({ chat: chat._id, sender: customer._id, isDeleted: { $ne: true } }).sort({ createdAt: -1 }).limit(5).select("message").lean();
  const _id = new mongoose.Types.ObjectId();
  // The chat is claimed first, so two staff members who press at the same moment get one request.
  if (!await Chat.findOneAndUpdate({ _id: chat._id, request: chat.request || null }, { $set: { request: _id } })) fail(409, "Another staff member just opened a request for this chat. Refresh and look again.");
  try {
    const row = await CustomerRequest.create({ _id, user: customer._id, type, area, priority, subject, chat: chat._id, assignedTo: chat.assignedTo || req.user._id,
      description: (said.reverse().map((item) => item.message).join("\n") || subject).slice(0, 4000), history: [{ status: "open", at: new Date(), by: req.user._id, note: "Opened from a support chat." }] });
    await createAuditLog(req.user, "customer_request_opened_from_chat", { request: row.id, chat: chat.id, subject }, customer._id, req);
    await Notification.create({ recipient: customer._id, title: "SELLO opened a request for you", message: subject, type: "info", actionUrl: "/my-requests", actionText: "My requests" }).catch((error) => Logger.warn("Request notice failed", { reason: error.message }));
    res.status(201).json({ success: true, message: "The request is in Customer Requests now.", data: { _id: row._id, subject: row.subject, status: row.status } });
  } catch (error) { await Chat.updateOne({ _id: chat._id, request: _id }, { $set: { request: chat.request || null } }); throw error; }
});

/** For supervisors: who is waiting, who owns what and how fast staff answered in the last 30 days. */
export const getSupportOverview = handle(async (_req, res) => {
  const since = new Date(Date.now() - 30 * 86_400_000);
  const [open, staff] = await Promise.all([
    Chat.find({ chatType: "support", status: "open" }).select("assignedTo subject lastMessageAt participants").populate("participants", "name role").lean(), supportStaff()]);
  const last = await lastWriters(open.map((row) => row._id));
  const waiting = open.filter((row) => last.get(String(row._id))?.staff === false).map((row) => ({ _id: row._id, subject: row.subject, customer: customerOf(row)?.name || "Deleted account", since: last.get(String(row._id)).since, owner: row.assignedTo }));
  const recent = await Chat.find({ chatType: "support", lastMessageAt: { $gte: since } }).distinct("_id"), figures = new Map(), asked = new Map();
  for (const row of await Message.find({ chat: { $in: recent }, createdAt: { $gte: since }, isBot: { $ne: true } }).select("chat sender isAdminReply createdAt").sort({ createdAt: 1 }).lean()) {
    const chat = String(row.chat);
    if (!row.isAdminReply) { if (!asked.has(chat)) asked.set(chat, row.createdAt); continue; }
    const id = String(row.sender), figure = figures.get(id) || { messages: 0, times: [], chats: new Set() };
    figure.messages += 1; figure.chats.add(chat);
    if (asked.has(chat)) { figure.times.push((row.createdAt - asked.get(chat)) / 60_000); asked.delete(chat); }
    figures.set(id, figure);
  }
  const middle = (list) => { if (!list.length) return null; const sorted = [...list].sort((a, b) => a - b), half = sorted.length >> 1; return Math.round(sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2); };
  const names = new Map(staff.map((person) => [String(person._id), person]));
  for (const person of await User.find({ _id: { $in: [...figures.keys()].filter((id) => !names.has(id)) } }).select("name adminRole").lean()) names.set(String(person._id), { ...person, left: true });
  const nameOf = (id) => id ? names.get(String(id))?.name || "Former staff member" : null;
  res.json({ success: true, data: {
    open: open.length, unowned: open.filter((row) => !row.assignedTo).length, waiting: waiting.length, answerMinutes: middle([...figures.values()].flatMap((row) => row.times)),
    longest: waiting.sort((a, b) => a.since - b.since).slice(0, 20).map((row) => ({ ...row, owner: nameOf(row.owner) })),
    staff: [...names.values()].map((person) => { const id = String(person._id), figure = figures.get(id);
      return { _id: id, name: person.name, role: person.left ? "No support role now" : person.adminRole, open: open.filter((row) => String(row.assignedTo) === id).length, waiting: waiting.filter((row) => String(row.owner) === id).length,
        chats: figure?.chats.size || 0, messages: figure?.messages || 0, answerMinutes: middle(figure?.times || []) }; }),
  } });
});

export const updateSupportChatStatus = handle(async (req, res) => {
  const chat = await findSupportChat(req.params.chatId), { status, priority } = req.body || {}, before = { status: chat.status, priority: chat.priority };
  if (["open", "resolved", "closed"].includes(status)) chat.status = status;
  if (["low", "medium", "high", "urgent"].includes(priority)) chat.priority = priority;
  await chat.save();
  await createAuditLog(req.user, "support_chat_changed", { chat: chat.id, subject: chat.subject, before, after: { status: chat.status, priority: chat.priority } }, null, req);
  req.app.get("io")?.to("support:room").emit("support-chat-changed", { chatId: chat.id });
  res.json({ success: true, message: "Chat status updated successfully.", data: plainChat(chat) });
});

/**
 * Delete Support Chat (Admin)
 */
export const deleteSupportChat = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only admins can delete support chats.",
      });
    }

    const { chatId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(chatId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid chat ID.",
      });
    }

    const chat = await Chat.findById(chatId);
    if (!chat || chat.chatType !== "support") {
      return res.status(404).json({
        success: false,
        message: "Support chat not found.",
      });
    }

    // Delete all messages associated with this chat
    await Message.deleteMany({ chat: chatId });

    // Delete the chat
    await chat.deleteOne();

    return res.status(200).json({
      success: true,
      message: "Support chat and all messages deleted successfully.",
    });
  } catch (error) {
    Logger.error("Delete Support Chat Error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Server error. Please try again later.",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
};

/**
 * Create Admin Chat with User (Admin)
 */
export const createAdminChatWithUser = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only admins can start chats with users.",
      });
    }

    const { userId } = req.params;
    const { subject, message } = req.body;

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user ID.",
      });
    }

    // Check if user exists
    const targetUser = await User.findById(userId);
    if (!targetUser) {
      return res.status(404).json({
        success: false,
        message: "User not found.",
      });
    }

    // Check if chat already exists between admin and this user
    const existingChat = await Chat.findOne({
      chatType: "support",
      participants: { $all: [req.user._id, targetUser._id] },
      status: { $in: ["open", "active"] },
    }).populate("participants", "name avatar role");

    if (existingChat) {
      return res.status(200).json({
        success: true,
        message: "Chat already exists.",
        data: existingChat,
      });
    }

    // Create new chat
    const chat = await Chat.create({
      participants: [req.user._id, targetUser._id],
      chatType: "support",
      subject: subject || `Support Chat with ${targetUser.name}`,
      priority: "medium",
      status: "open",
      lastMessage:
        message || "Hello! I'm from the support team. How can I help you?",
      lastMessageAt: new Date(),
      unreadCount: new Map([[targetUser._id.toString(), 1]]),
    });

    // Create initial message from admin if provided
    if (message && message.trim()) {
      await Message.create({
        chat: chat._id,
        sender: req.user._id,
        message: message.trim(),
        messageType: "text",
      });
    }

    // Populate and return
    const populatedChat = await Chat.findById(chat._id).populate(
      "participants",
      "name avatar role"
    );

    // Convert Map to object for JSON serialization
    const chatData = populatedChat.toObject();
    if (chatData.unreadCount instanceof Map) {
      chatData.unreadCount = Object.fromEntries(chatData.unreadCount);
    }

    return res.status(201).json({
      success: true,
      message: "Chat created successfully.",
      data: chatData,
    });
  } catch (error) {
    Logger.error("Create Admin Chat Error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Server error. Please try again later.",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
};

/**
 * Get Support Chat Messages for Admin (Admin)
 */
export const getSupportChatMessagesAdmin = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only admins can view support chat messages.",
      });
    }

    const { chatId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(chatId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid chat ID.",
      });
    }

    const chat = await Chat.findById(chatId);
    if (!chat) {
      return res.status(404).json({
        success: false,
        message: "Chat not found.",
      });
    }

    const { messages, hasMore } = await latestMessages(chatId, req.query.limit);

    return res.status(200).json({
      success: true,
      message: "Messages retrieved successfully.",
      data: messages,
      hasMore,
    });
  } catch (error) {
    Logger.error("Get Support Chat Messages Admin Error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Server error. Please try again later.",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
};

/**
 * Edit Support Message (User/Admin - own messages only)
 */
export const editSupportMessage = async (req, res) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized.",
      });
    }

    const { messageId } = req.params;
    const { message } = req.body;

    if (!message || !message.trim()) {
      return res.status(400).json({
        success: false,
        message: "Message is required.",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(messageId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid message ID.",
      });
    }

    const messageDoc = await Message.findById(messageId);
    if (!messageDoc) {
      return res.status(404).json({
        success: false,
        message: "Message not found.",
      });
    }

    // Check if message is deleted
    if (messageDoc.isDeleted) {
      return res.status(400).json({
        success: false,
        message: "Cannot edit deleted message.",
      });
    }

    // Check if user is the sender (users can only edit their own messages)
    if (messageDoc.sender.toString() !== req.user._id.toString()) {
      return res.status(403).json({
        success: false,
        message: "You can only edit your own messages.",
      });
    }

    // Check if user is participant in the chat
    const chat = await Chat.findById(messageDoc.chat);
    if (!chat) {
      return res.status(404).json({
        success: false,
        message: "Chat not found.",
      });
    }

    if (
      !chat.participants.some((p) => p.toString() === req.user._id.toString())
    ) {
      return res.status(403).json({
        success: false,
        message: "You don't have access to this chat.",
      });
    }

    const previousMessage = messageDoc.message;
    // Update message
    messageDoc.message = message.trim();
    messageDoc.editedAt = new Date();
    messageDoc.isEdited = true;
    await messageDoc.save();

    // Update chat last message if this was the last message
    if (chat.lastMessage === previousMessage) {
      chat.lastMessage = message.trim();
      await chat.save();
    }

    const populatedMessage = await Message.findById(messageDoc._id).populate(
      "sender",
      "name avatar role"
    );

    // Emit via socket if available
    const io = req.app.get("io");
    if (io) {
      io.to(`chat:${messageDoc.chat}`).emit("message-updated", {
        message: populatedMessage,
        chatId: messageDoc.chat,
      });
    }

    return res.status(200).json({
      success: true,
      message: "Message updated successfully.",
      data: populatedMessage,
    });
  } catch (error) {
    Logger.error("Edit Support Message Error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Server error. Please try again later.",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
};

export const deleteSupportMessage = async (req, res) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized.",
      });
    }

    const { messageId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(messageId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid message ID.",
      });
    }

    const messageDoc = await Message.findById(messageId);
    if (!messageDoc) {
      return res.status(404).json({
        success: false,
        message: "Message not found.",
      });
    }

    // Check if message is already deleted
    if (messageDoc.isDeleted) {
      return res.status(400).json({
        success: false,
        message: "Message is already deleted.",
      });
    }

    // Check if user is the sender (users can only delete their own messages)
    if (messageDoc.sender.toString() !== req.user._id.toString()) {
      return res.status(403).json({
        success: false,
        message: "You can only delete your own messages.",
      });
    }

    // Check if user is participant in the chat
    const chat = await Chat.findById(messageDoc.chat);
    if (!chat) {
      return res.status(404).json({
        success: false,
        message: "Chat not found.",
      });
    }

    if (
      !chat.participants.some((p) => p.toString() === req.user._id.toString())
    ) {
      return res.status(403).json({
        success: false,
        message: "You don't have access to this chat.",
      });
    }

    // Soft delete
    messageDoc.isDeleted = true;
    messageDoc.deletedAt = new Date();
    await messageDoc.save();

    // Emit via socket if available
    const io = req.app.get("io");
    if (io) {
      io.to(`chat:${messageDoc.chat}`).emit("message-deleted", {
        messageId: messageDoc._id,
        chatId: messageDoc.chat,
      });
    }

    return res.status(200).json({
      success: true,
      message: "Message deleted successfully.",
    });
  } catch (error) {
    Logger.error("Delete Support Message Error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Server error. Please try again later.",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
};
