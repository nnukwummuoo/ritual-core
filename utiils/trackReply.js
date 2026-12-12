const creatordb = require("../Creators/creators");
const threaddb = require("../Creators/replyThread");
const dailydb = require("../Creators/replyDaily");

const SLA_MS = 24 * 60 * 60 * 1000;
const BUCKETS = [["b5", 5], ["b15", 15], ["b30", 30], ["b60", 60], ["b180", 180], ["b1440", 1440]];

// Is this user a creator? Cached 10 min so chat stays fast.
const cache = new Map();
const TTL = 10 * 60 * 1000;
const isCreator = async (uid) => {
  const hit = cache.get(uid);
  if (hit && Date.now() - hit.at < TTL) return hit.v;
  const v = !!(await creatordb.exists({ userid: uid }));
  cache.set(uid, { v, at: Date.now() });
  return v;
};

const dayInfo = (d) => {
  const day = new Date(d).toISOString().slice(0, 10);
  return { day, dayDate: new Date(`${day}T00:00:00.000Z`) };
};

const bump = (creatorUserId, at, inc) => {
  const { day, dayDate } = dayInfo(at);
  return dailydb.updateOne(
    { creatorUserId, day },
    { $setOnInsert: { dayDate }, $inc: inc },
    { upsert: true }
  );
};

// Called once per saved message. Never throws, never blocks chat.
const trackReply = async (msg) => {
  try {
    if (!msg || msg.coin === true) return; // Gold gifts are not conversation
    const from = String(msg.fromid);
    const to = String(msg.toid);
    const text = (msg.content || "").trim();
    const t = Number(msg.date) || Date.now();

    // 1) Fan wrote to a creator → start the "waiting" clock if none is running
    if (await isCreator(to)) {
      try {
        await threaddb.updateOne(
          { creatorUserId: to, fanUserId: from, openAt: null },
          { $set: { openAt: new Date(t), missCounted: false } },
          { upsert: true }
        );
      } catch (e) {
        if (e.code !== 11000) throw e; // 11000 = clock already running, fine
      }
    }

    // 2) Creator wrote to someone who was waiting → close the clock, record it
    if (text.length >= 2 && (await isCreator(from))) {
      const th = await threaddb.findOneAndUpdate(
        { creatorUserId: from, fanUserId: to, openAt: { $ne: null } },
        { $set: { openAt: null, missCounted: false } },
        { new: false }
      );
      if (th && !th.missCounted) {
        const open = new Date(th.openAt).getTime();
        const delta = t - open;
        if (delta >= 0 && delta <= SLA_MS) {
          const mins = delta / 60000;
          const bucket = BUCKETS.find(([, lim]) => mins <= lim)?.[0] || "b1440";
          await bump(from, open, { hits: 1, [bucket]: 1 });
        } else {
          await bump(from, open, { misses: 1 });
        }
      }
      // if missCounted is already true, the sweep recorded it; nothing more to add
    }
  } catch (err) {
    console.error("trackReply failed:", err.message);
  }
};

// Run nightly: fan messages still unanswered after 24h count as a miss (once).
const sweepUnanswered = async () => {
  const cutoff = new Date(Date.now() - SLA_MS);
  const stale = await threaddb
    .find({ openAt: { $ne: null, $lt: cutoff }, missCounted: false })
    .limit(5000)
    .lean();

  let n = 0;
  for (const th of stale) {
    const r = await threaddb.updateOne({ _id: th._id, missCounted: false }, { $set: { missCounted: true } });
    if (r.modifiedCount) { await bump(th.creatorUserId, th.openAt, { misses: 1 }); n++; }
  }
  return n;
};

module.exports = { trackReply, sweepUnanswered, bump, BUCKETS, SLA_MS };