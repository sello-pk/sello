import mongoose from "mongoose";
import { Chat, Message, QuickReply } from "../models/chatModel.js";
import Logger from "../utils/logger.js";
import { readAutoReply, saveAutoReply } from "../utils/chatbot.js";

/**
 * Chatbot Controller
 * Handles chatbot configuration, statistics, and quick replies
 */

/** The automatic reply of Support Chat: on or off, and its text. */
export const getChatbotConfig = async (req, res) => {
  try {
    res.json({ success: true, data: await readAutoReply() });
  } catch (error) {
    Logger.error("Get auto reply error", { reason: error.message });
    res.status(500).json({ success: false, message: "Could not load the automatic reply" });
  }
};

export const updateChatbotConfig = async (req, res) => {
  try {
    const data = await saveAutoReply(req.body || {}, req.user);
    res.json({ success: true, message: data.enabled ? "Automatic reply is on" : "Automatic reply is off", data });
  } catch (error) {
    if (error.statusCode !== 400) Logger.error("Save auto reply error", { reason: error.message });
    res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : "Could not save the automatic reply" });
  }
};

/**
 * Get Chatbot Statistics
 */
export const getChatbotStats = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only admins can view chatbot statistics.",
      });
    }

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    // Get support chat statistics
    const [
      totalSupportChats,
      activeChats,
      pendingChats,
      resolvedChats,
      unresolvedChats,
      botMessages,
    ] = await Promise.all([
      Chat.countDocuments({ chatType: "support" }),
      Chat.countDocuments({ chatType: "support", status: "open" }),
      Chat.countDocuments({
        chatType: "support",
        status: "open",
        priority: { $in: ["high", "urgent"] },
      }),
      Chat.countDocuments({ chatType: "support", status: "resolved" }),
      Chat.countDocuments({
        chatType: "support",
        status: "open",
        priority: { $nin: ["urgent", "high"] },
      }),
      Message.countDocuments({ isBot: true }),
    ]);

    const stats = {
      activeChats,
      pending: pendingChats,
      resolved: resolvedChats,
      unresolved: unresolvedChats,
      totalConversations: totalSupportChats,
      totalMessages: botMessages,
    };

    return res.status(200).json({
      success: true,
      message: "Chatbot statistics retrieved successfully.",
      data: stats,
    });
  } catch (error) {
            Logger.error("Get Chatbot Stats Error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Server error. Please try again later.",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
};

/**
 * Get All Quick Replies
 */
export const getQuickReplies = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only admins can view quick replies.",
      });
    }

    const { category, isActive } = req.query;
    const query = {};
    if (category) query.category = category;
    if (isActive !== undefined) query.isActive = isActive === "true";

    const quickReplies = await QuickReply.find(query)
      .populate("createdBy", "name email")
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      message: "Quick replies retrieved successfully.",
      data: quickReplies,
    });
  } catch (error) {
            Logger.error("Get Quick Replies Error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Server error. Please try again later.",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
};

/**
 * Create Quick Reply
 */
export const createQuickReply = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only admins can create quick replies.",
      });
    }

    const { title, message, category } = req.body;

    if (!title || !message) {
      return res.status(400).json({
        success: false,
        message: "Title and message are required.",
      });
    }

    const quickReply = await QuickReply.create({
      title,
      message,
      category: category || "general",
      createdBy: req.user._id,
    });

    const populated = await QuickReply.findById(quickReply._id).populate(
      "createdBy",
      "name email",
    );

    return res.status(201).json({
      success: true,
      message: "Quick reply created successfully.",
      data: populated,
    });
  } catch (error) {
            Logger.error("Create Quick Reply Error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Server error. Please try again later.",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
};

/**
 * Update Quick Reply
 */
export const updateQuickReply = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only admins can update quick replies.",
      });
    }

    const { replyId } = req.params;
    const { title, message, category, isActive } = req.body;

    if (!mongoose.Types.ObjectId.isValid(replyId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid quick reply ID.",
      });
    }

    const quickReply = await QuickReply.findById(replyId);
    if (!quickReply) {
      return res.status(404).json({
        success: false,
        message: "Quick reply not found.",
      });
    }

    if (title) quickReply.title = title;
    if (message) quickReply.message = message;
    if (category) quickReply.category = category;
    if (isActive !== undefined) quickReply.isActive = isActive;

    await quickReply.save();

    const populated = await QuickReply.findById(quickReply._id).populate(
      "createdBy",
      "name email",
    );

    return res.status(200).json({
      success: true,
      message: "Quick reply updated successfully.",
      data: populated,
    });
  } catch (error) {
            Logger.error("Update Quick Reply Error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Server error. Please try again later.",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
};

/**
 * Delete Quick Reply
 */
export const deleteQuickReply = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only admins can delete quick replies.",
      });
    }

    const { replyId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(replyId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid quick reply ID.",
      });
    }

    const quickReply = await QuickReply.findByIdAndDelete(replyId);
    if (!quickReply) {
      return res.status(404).json({
        success: false,
        message: "Quick reply not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Quick reply deleted successfully.",
    });
  } catch (error) {
            Logger.error("Delete Quick Reply Error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Server error. Please try again later.",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
};

/**
 * Use Quick Reply (increment usage count)
 */
export const useQuickReply = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only admins can use quick replies.",
      });
    }

    const { replyId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(replyId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid quick reply ID.",
      });
    }

    const quickReply = await QuickReply.findById(replyId);
    if (!quickReply) {
      return res.status(404).json({
        success: false,
        message: "Quick reply not found.",
      });
    }

    quickReply.usageCount = (quickReply.usageCount || 0) + 1;
    await quickReply.save();

    return res.status(200).json({
      success: true,
      message: "Quick reply used successfully.",
      data: quickReply,
    });
  } catch (error) {
            Logger.error("Use Quick Reply Error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Server error. Please try again later.",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
};
