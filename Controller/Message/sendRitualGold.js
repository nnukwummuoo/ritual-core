const mongoose = require("mongoose");
const userdb = require("../../Creators/userdb");
const creatordb = require("../../Creators/creators");
const historydb = require("../../Creators/mainbalance");
const admindb = require("../../Creators/admindb");
const blockdb = require("../../Creators/BlockedDB");
const CreatorRitual = require("../../models/CreatorRitual");
const { pushActivityNotification, pushAdminNotification } = require("../../utiils/sendPushnot");
const RitualGift = require("../../models/RitualGift");
const { getViewer } = require("../../utiils/viewerAccess");

const MAX_GIFT = 100000;
const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

const adjustBalance = (userId, delta) => {
  const cur = { $convert: { input: "$balance", to: "double", onError: 0, onNull: 0 } };
  const filter = { _id: userId };
  if (delta < 0) filter.$expr = { $gte: [cur, -delta] };
  return userdb.findOneAndUpdate(
    filter,
    [{ $set: { balance: { $toString: { $add: [cur, delta] } } } }],
    { new: true }
  );
};

// POST /api/ritual-gold/send  { toid, amount, ritualId }
const sendRitualGold = async (req, res) => {
  const fromid = String(req.userId || "");
  const toid = String(req.body?.toid || "");
  const ritualId = String(req.body?.ritualId || "");
  const anonymous = req.body?.anonymous === true;
  const amount = Number(req.body?.amount);

  if (!mongoose.isValidObjectId(fromid) || !mongoose.isValidObjectId(toid) || !mongoose.isValidObjectId(ritualId)) {
    return res.status(400).json({ ok: false, message: "Invalid recipient" });
  }
  if (!Number.isInteger(amount) || amount < 1 || amount > MAX_GIFT) {
    return res.status(400).json({ ok: false, message: `Enter a whole amount between 1 and ${MAX_GIFT}` });
  }
  if (fromid === toid) {
    return res.status(400).json({ ok: false, message: "You can't send Gold to yourself" });
  }

  try {
    const [sender, receiver, ritual] = await Promise.all([
      userdb.findById(fromid),
      userdb.findById(toid),
      CreatorRitual.findById(ritualId).select("userId").lean(),
    ]);
    if (!sender) return res.status(404).json({ ok: false, message: "User not found" });
    if (!ritual || String(ritual.userId) !== toid) {
      return res.status(400).json({ ok: false, message: "This ritual doesn't belong to that creator" });
    }
    if (sender.creator_verified === true) {
      return res.status(403).json({ ok: false, code: "CREATORS_CANNOT_SEND", message: "This action is meant for fans" });
    }
    if (sender.banned === true) {
      return res.status(403).json({ ok: false, message: "Your account can't do this" });
    }
    if (!receiver || receiver.creator_verified !== true || receiver.banned === true) {
      return res.status(400).json({ ok: false, message: "Gold can only be sent to verified creators" });
    }

    const blocked = await blockdb.findOne({
      $or: [
        { userid: fromid, blocked_userid: toid },
        { userid: toid, blocked_userid: fromid },
      ],
    });
    if (blocked) return res.status(403).json({ ok: false, message: "You can't send Gold to this user" });

    const debited = await adjustBalance(fromid, -amount);
    if (!debited) {
      const fresh = await userdb.findById(fromid).select("balance").lean();
      return res.status(400).json({
        ok: false,
        code: "INSUFFICIENT_FUNDS",
        message: "Insufficient balance",
        balance: num(fresh?.balance),
      });
    }

    const date = String(Date.now());
    const senderTag = sender.firstname || "A fan";
    const receiverTag = receiver.firstname || "the creator";

    let creditedUser = false;
    let creditedCreator = false;
    let ritualCounted = false;
    let goldTotal = 0;
    let giftId = null;
    try {
      await userdb.updateOne({ _id: toid }, { $inc: { earnings: amount } });
      creditedUser = true;
      const cr = await creatordb.updateOne({ userid: toid }, { $inc: { earnings: amount } });
creditedCreator = cr.modifiedCount > 0;

      const countedRitual = await CreatorRitual.findByIdAndUpdate(
        ritualId,
        { $inc: { goldTotal: amount } },
        { new: true }
      ).select("goldTotal").lean();
      ritualCounted = true;
      goldTotal = countedRitual?.goldTotal || amount;

      const giftDoc = await RitualGift.create({ ritualId, fromid, toid, amount, anonymous });
      giftId = giftDoc._id;

      await historydb.create({
        userid: fromid,
        details: `Gold gift sent to ${receiverTag} on a ritual`,
        spent: String(amount),
        income: "0",
        date,
      });
      await historydb.create({
        userid: toid,
        details: `Gold gift received from ${anonymous ? "Anonymous gifter" : senderTag} on your ritual`,
        spent: "0",
        income: String(amount),
        date,
      });
    } catch (err) {
      console.error("Ritual gold failed, rolling back:", err);
      try { await adjustBalance(fromid, amount); } catch (e) {}
      try { if (creditedUser) await userdb.updateOne({ _id: toid }, { $inc: { earnings: -amount } }); } catch (e) {}
      try { if (creditedCreator) await creatordb.updateOne({ userid: toid }, { $inc: { earnings: -amount } }); } catch (e) {}
      try { if (ritualCounted) await CreatorRitual.updateOne({ _id: ritualId }, { $inc: { goldTotal: -amount } }); } catch (e) {}
      try { if (giftId) await RitualGift.deleteOne({ _id: giftId }); } catch (e) {}
      try { await historydb.deleteMany({ userid: { $in: [fromid, toid] }, date, details: /^Gold gift/ }); } catch (e) {}
      return res.status(500).json({ ok: false, message: "Couldn't send your Gold. You were not charged." });
    }

   try {
      const text = `🪙 ${anonymous ? "A fan" : senderTag} gifted ${amount} Gold on your ritual`;
      await admindb.create({ userid: toid, message: text, title: "Gold on your ritual", seen: false });
      await pushAdminNotification(toid, text, "gold_gift", {
        title: "Gold on your ritual",
        type: "activity",
        url: "/ritual",
      });
    } catch (e) { console.error("ritual gold notification failed", e); }

    return res.status(200).json({ ok: true, balance: num(debited.balance), goldTotal });
  } catch (err) {
    console.error("sendRitualGold error:", err);
    return res.status(500).json({ ok: false, message: "Something went wrong" });
  }
};

// GET /api/ritual-gold/gifters/:ritualId  (login optional)
// Amounts are only sent to the ritual's owner. Anonymous gifters carry no identity at all.
const getRitualGifters = async (req, res) => {
  try {
    const ritualId = String(req.params.ritualId || "");
    if (!mongoose.isValidObjectId(ritualId)) return res.status(400).json({ ok: false, message: "Invalid ritual" });

    const ritual = await CreatorRitual.findById(ritualId).select("userId").lean();
    if (!ritual) return res.status(404).json({ ok: false, message: "Ritual not found" });

    const viewer = getViewer(req);
    const isOwner = !!viewer?.userId && String(viewer.userId) === String(ritual.userId);

    const rows = await RitualGift.aggregate([
      { $match: { ritualId: new mongoose.Types.ObjectId(ritualId) } },
      { $group: { _id: { fromid: "$fromid", anonymous: "$anonymous" }, total: { $sum: "$amount" } } },
      { $sort: { total: -1 } },
      { $limit: 100 },
    ]);

    const ids = [...new Set(rows.filter((r) => !r._id.anonymous).map((r) => r._id.fromid))];
    const users = await userdb
      .find({ _id: { $in: ids } })
      .select("firstname photolink isVip vipEndDate")
      .lean();
    const byId = new Map(users.map((u) => [String(u._id), u]));
    const now = new Date();

    const gifters = rows.map((r) => {
      if (r._id.anonymous) {
        return { anonymous: true, name: "Anonymous gifter", ...(isOwner ? { amount: r.total } : {}) };
      }
      const u = byId.get(String(r._id.fromid)) || {};
      return {
        anonymous: false,
        userid: String(r._id.fromid),
        name: u.firstname || "A fan",
        photolink: u.photolink || "",
        isVip: !!(u.isVip && u.vipEndDate && new Date(u.vipEndDate) > now),
        vipEndDate: u.vipEndDate || null,
        ...(isOwner ? { amount: r.total } : {}),
      };
    });

    return res.status(200).json({ ok: true, isOwner, gifters });
  } catch (err) {
    console.error("getRitualGifters error:", err);
    return res.status(500).json({ ok: false, message: "Something went wrong" });
  }
};

module.exports = { sendRitualGold, getRitualGifters };