const mongoose = require("mongoose");
require("dotenv").config();

const messagedb = require("../Creators/message");
const creatordb = require("../Creators/creators");
const dailydb = require("../Creators/replyDaily");
const threaddb = require("../Creators/replyThread");

const SLA_MS = 24 * 60 * 60 * 1000;
const BUCKETS = [["b5", 5], ["b15", 15], ["b30", 30], ["b60", 60], ["b180", 180], ["b1440", 1440]];

(async () => {
  await mongoose.connect(process.env.DB || process.env.MONGODB_URI);

  const existing = await dailydb.countDocuments({});
  if (existing > 0 && !process.argv.includes("--force")) {
    console.log("Reply stats already exist. Re-running would drop counters older than your message retention. Use --force to rebuild anyway.");
    return mongoose.disconnect();
  }
  await dailydb.deleteMany({});
  await threaddb.deleteMany({});

  const creatorSet = new Set((await creatordb.find({}).select("userid").lean()).map((c) => String(c.userid)));
  const msgs = await messagedb
    .find({ coin: { $ne: true } })
    .select("fromid toid date content")
    .sort({ date: 1 })
    .lean();

  const days = new Map(); // "creator|day" -> counters
  const add = (creator, atMs, inc) => {
    const day = new Date(atMs).toISOString().slice(0, 10);
    const k = `${creator}|${day}`;
    const row = days.get(k) || { creator, day, inc: {} };
    for (const [f, v] of Object.entries(inc)) row.inc[f] = (row.inc[f] || 0) + v;
    days.set(k, row);
  };

  const open = new Map(); // "creator|fan" -> openAt ms
  for (const m of msgs) {
    const t = Number(m.date);
    if (!t) continue;
    const from = String(m.fromid), to = String(m.toid);

    if (creatorSet.has(to)) {
      const k = `${to}|${from}`;
      if (!open.has(k)) open.set(k, t);
    }
    if (creatorSet.has(from) && (m.content || "").trim().length >= 2) {
      const k = `${from}|${to}`;
      if (open.has(k)) {
        const openAt = open.get(k);
        const delta = t - openAt;
        if (delta >= 0 && delta <= SLA_MS) {
          const mins = delta / 60000;
          const b = BUCKETS.find(([, lim]) => mins <= lim)?.[0] || "b1440";
          add(from, openAt, { hits: 1, [b]: 1 });
        } else {
          add(from, openAt, { misses: 1 });
        }
        open.delete(k);
      }
    }
  }

  // still unanswered: miss if older than 24h, otherwise leave an open thread
  const now = Date.now();
  const threadOps = [];
  for (const [k, openAt] of open) {
    const [creator, fan] = k.split("|");
    const stale = now - openAt > SLA_MS;
    if (stale) add(creator, openAt, { misses: 1 });
    threadOps.push({
      updateOne: {
        filter: { creatorUserId: creator, fanUserId: fan },
        update: { $set: { openAt: new Date(openAt), missCounted: stale } },
        upsert: true,
      },
    });
  }

  const dayOps = [...days.values()].map((r) => ({
    updateOne: {
      filter: { creatorUserId: r.creator, day: r.day },
      update: { $setOnInsert: { dayDate: new Date(`${r.day}T00:00:00.000Z`) }, $inc: r.inc },
      upsert: true,
    },
  }));

  if (dayOps.length) await dailydb.bulkWrite(dayOps, { ordered: false });
  if (threadOps.length) await threaddb.bulkWrite(threadOps, { ordered: false });

  console.log(`Backfilled ${dayOps.length} daily rows, ${threadOps.length} open threads`);
  await mongoose.disconnect();
})().catch((e) => { console.error(e); process.exit(1); });