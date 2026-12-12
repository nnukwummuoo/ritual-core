const mongoose = require("mongoose");

// One row per (creator, fan) pair: is the fan currently waiting for an answer?
const replyThread = new mongoose.Schema({
  creatorUserId: { type: String, required: true },
  fanUserId: { type: String, required: true },
  openAt: { type: Date, default: null },     // when the unanswered fan message arrived
  missCounted: { type: Boolean, default: false },
});

replyThread.index({ creatorUserId: 1, fanUserId: 1 }, { unique: true });
replyThread.index({ openAt: 1, missCounted: 1 });

module.exports = mongoose.model("replyThread", replyThread);