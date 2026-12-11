const mongoose = require("mongoose");
const userdb = require("../../Creators/userdb");
const creatordb = require("../../Creators/creators");
const messagedb = require("../../Creators/message");
const historydb = require("../../Creators/mainbalance");
const admindb = require("../../Creators/admindb");
const blockdb = require("../../Creators/BlockedDB");
const MYID = require("../../utiils/Getmyname");
const sendEmail = require("../../utiils/sendEmailnot");
const { pushMessageNotification, pushActivityNotification } = require("../../utiils/sendPushnot");

const MAX_GIFT = 100000;
const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

// `balance` is stored as a String, so change it atomically with a pipeline update.
// For a debit the update only matches if the balance is high enough (no double-spend).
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

// GET /api/chat-gold/balance  → what the popup needs when it opens
const getGiftInfo = async (req, res) => {
  try {
    const user = await userdb.findById(req.userId).select("balance creator_verified").lean();
    if (!user) return res.status(404).json({ ok: false, message: "User not found" });
    return res.status(200).json({
      ok: true,
      balance: num(user.balance),
      creator_verified: user.creator_verified === true,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, message: "Something went wrong" });
  }
};

// POST /api/chat-gold/send  { toid, amount }
const sendGoldGift = async (req, res) => {
  const fromid = String(req.userId || ""); // always from the verified token
  const toid = String(req.body?.toid || "");
  const amount = Number(req.body?.amount);

  if (!mongoose.isValidObjectId(fromid) || !mongoose.isValidObjectId(toid)) {
    return res.status(400).json({ ok: false, message: "Invalid recipient" });
  }
  if (!Number.isInteger(amount) || amount < 1 || amount > MAX_GIFT) {
    return res.status(400).json({ ok: false, message: `Enter a whole amount between 1 and ${MAX_GIFT}` });
  }
  if (fromid === toid) {
    return res.status(400).json({ ok: false, message: "You can't send Gold to yourself" });
  }

  try {
    const [sender, receiver] = await Promise.all([userdb.findById(fromid), userdb.findById(toid)]);
    if (!sender) return res.status(404).json({ ok: false, message: "User not found" });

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

    // 1) Take the Gold from the fan (atomic: fails if the balance is too low)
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

    // 2) Credit the creator + record everything. Undo the debit if anything fails.
    const date = String(Date.now());
    const senderTag = sender.username
      ? (String(sender.username).startsWith("@") ? sender.username : `@${sender.username}`)
      : sender.firstname || "A fan";
    const receiverTag = receiver.username
      ? (String(receiver.username).startsWith("@") ? receiver.username : `@${receiver.username}`)
      : receiver.firstname || "creator";

    let creditedUser = false;
    let creditedCreator = false;
    let savedMsg;
    try {
      await userdb.updateOne({ _id: toid }, { $inc: { earnings: amount } });
      creditedUser = true;
      const cr = await creatordb.updateOne({ userid: toid }, { $inc: { earnings: amount } });
      creditedCreator = cr.modifiedCount > 0;

      await historydb.create({
        userid: fromid,
        details: `Gold gift sent to ${receiverTag}`,
        spent: String(amount),
        income: "0",
        date,
      });
      await historydb.create({
        userid: toid,
        details: `Gold gift received from ${senderTag}`,
        spent: "0",
        income: String(amount),
        date,
      });

      savedMsg = await messagedb.create({
        fromid,
        toid,
        content: String(amount),
        coin: true,
        notify: true,
        date,
      });
    } catch (err) {
      console.error("Gold gift failed, rolling back:", err);
      try { await adjustBalance(fromid, amount); } catch (e) { console.error("rollback balance failed", e); }
      try { if (creditedUser) await userdb.updateOne({ _id: toid }, { $inc: { earnings: -amount } }); } catch (e) {}
      try { if (creditedCreator) await creatordb.updateOne({ userid: toid }, { $inc: { earnings: -amount } }); } catch (e) {}
      try { await historydb.deleteMany({ userid: { $in: [fromid, toid] }, date, details: /^Gold gift/ }); } catch (e) {}
      return res.status(500).json({ ok: false, message: "Couldn't send your Gold. You were not charged." });
    }

    // 3) Live message + notifications (none of these can fail the gift)
    const info = (await MYID(fromid).catch(() => null)) || {};
    const messageData = {
      _id: savedMsg._id,
      fromid,
      toid,
      content: String(amount),
      coin: true,
      date,
      notify: true,
    };

    try {
      const io = req.app.get("io");
      if (io) {
        io.to(`user_${toid}`).emit("LiveChat", {
          name: info.name || sender.firstname,
          photolink: info.photolink || "",
          data: messageData,
        });
      }
    } catch (e) { console.error("gift socket emit failed", e); }

    try {
      const fromName = info.name || sender.firstname || "Someone";
      await sendEmail(toid, `New message from ${fromName}`);
      await pushMessageNotification(toid, `New message from ${fromName}`, fromName);
    } catch (e) { console.error("gift message notification failed", e); }

    try {
      const text = `${senderTag} sent you ${amount} Gold`;
      await admindb.create({ userid: toid, message: text, seen: false });
      await pushActivityNotification(toid, text, "gold_gift");
    } catch (e) { console.error("gift activity notification failed", e); }

    return res.status(200).json({
      ok: true,
      balance: num(debited.balance),
      message: messageData,
    });
  } catch (err) {
    console.error("sendGoldGift error:", err);
    return res.status(500).json({ ok: false, message: "Something went wrong" });
  }
};

module.exports = { sendGoldGift, getGiftInfo };