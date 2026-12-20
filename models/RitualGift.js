const mongoose = require("mongoose");

const ritualGiftSchema = new mongoose.Schema(
  {
    ritualId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    fromid: { type: String, required: true },
    toid: { type: String, required: true },
    amount: { type: Number, required: true },
    anonymous: { type: Boolean, default: false },
  },
  { timestamps: true }
);

module.exports = mongoose.models.RitualGift || mongoose.model("RitualGift", ritualGiftSchema);