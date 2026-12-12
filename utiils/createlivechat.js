const messagedb = require("../Creators/message");
const { trackReply } = require("./trackReply");

const Livechats = async (newdata) => {
  try {
    const savedMessage = await messagedb.create(newdata);
    // reply stats: fire and forget, must never slow down or break chat
    trackReply(savedMessage).catch(() => {});
    return savedMessage;
  } catch (error) {
    console.error("❌ [LIVECHATS] Error saving message:", error);
    throw error;
  }
};

module.exports = Livechats;