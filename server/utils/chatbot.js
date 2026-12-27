import Settings from "../models/settingsModel.js";
import { Message } from "../models/chatModel.js";
import Logger from "./logger.js";

/**
 * Automatic reply in Support Chat. Off until staff switches it on.
 * It is one fixed text written by staff, never an AI answer, and it is sent once per quiet period.
 */
const KEY = "chatAutoReply";
const QUIET = 12 * 3_600_000;

export const readAutoReply = async () => {
  const saved = (await Settings.findOne({ key: KEY }).lean())?.value;
  return { enabled: saved?.enabled === true, message: typeof saved?.message === "string" ? saved.message : "" };
};

export const saveAutoReply = async ({ enabled, message }, user) => {
  const value = { enabled: enabled === true, message: typeof message === "string" ? message.trim().slice(0, 500) : "" };
  if (value.enabled && value.message.length < 10) throw Object.assign(new Error("Write the reply first. It needs at least 10 characters."), { statusCode: 400 });
  await Settings.findOneAndUpdate({ key: KEY }, { $set: { value, type: "object", category: "general", updatedBy: user._id } }, { upsert: true, runValidators: true });
  return value;
};

/** Answers a customer when nobody from the staff wrote in this chat during the last 12 hours. */
export const sendAutoReply = async (chat, io) => {
  try {
    const { enabled, message } = await readAutoReply();
    if (!enabled || !message || await Message.exists({ chat: chat._id, createdAt: { $gte: new Date(Date.now() - QUIET) }, $or: [{ isBot: true }, { isAdminReply: true }] })) return null;
    const reply = await Message.create({ chat: chat._id, sender: null, message, messageType: "text", isBot: true });
    io?.to(`chat:${chat._id}`).emit("new-message", { message: reply, chat, chatId: String(chat._id) });
    return reply;
  } catch (error) {
    Logger.error("Support chat auto reply failed", { reason: error.message });
    return null;
  }
};
