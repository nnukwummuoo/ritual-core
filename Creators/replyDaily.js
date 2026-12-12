const mongoose = require("mongoose");

// One small row per creator per day. No message content, safe to keep after messages are deleted.
const replyDaily = new mongoose.Schema({
  creatorUserId: { type: String, required: true },
  day: { type: String, required: true },     // "YYYY-MM-DD" (UTC)
  dayDate: { type: Date, required: true },   // used for the auto-expiry index
  hits: { type: Number, default: 0 },        // replied within 24h
  misses: { type: Number, default: 0 },      // replied late, or never
  b5: { type: Number, default: 0 },          // reply-speed histogram (minutes)
  b15: { type: Number, default: 0 },
  b30: { type: Number, default: 0 },
  b60: { type: Number, default: 0 },
  b180: { type: Number, default: 0 },
  b1440: { type: Number, default: 0 },
});

replyDaily.index({ creatorUserId: 1, day: 1 }, { unique: true });
replyDaily.index({ dayDate: 1 }, { expireAfterSeconds: 120 * 24 * 60 * 60 }); // auto-delete after 120 days

module.exports = mongoose.model("replyDaily", replyDaily);