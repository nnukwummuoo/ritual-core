const mongoose = require("mongoose");
const Scheme = mongoose.Schema;

// One row per FINISHED booking that counts for a creator's reliability.
// Survives the request being deleted (creator cancel deletes the request).
const bookingOutcome = new Scheme(
  {
    requestId: { type: String, required: true, unique: true }, // one outcome per booking, first one wins
    creatorUserId: { type: String, required: true, index: true },
    fanUserId: { type: String, required: false },
    type: { type: String, required: false }, // "Fan meet" | "Fan date"
    outcome: {
      type: String,
      required: true,
      enum: ["completed", "creator_cancelled", "expired_no_show"],
    },
    completedBy: { type: String, required: false }, // "fan" | "admin"
    source: { type: String, default: "live" },      // "live" | "backfill"
    at: { type: Date, required: true, default: Date.now },
  },
  { timestamps: true }
);

bookingOutcome.index({ creatorUserId: 1, at: -1 });

module.exports = mongoose.model("bookingOutcome", bookingOutcome);