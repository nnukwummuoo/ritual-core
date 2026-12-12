const messagedb = require("../Creators/message");
const outcomedb = require("../Creators/bookingOutcome");

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const RESPONSE_WINDOW_DAYS = 90;
const REPLY_SLA_MS = 24 * HOUR;     // a reply within 24h counts as "responded"
const MIN_RESPONSE_SAMPLE = 5;      // fewer fan conversations than this = not enough data
const MIN_COMPLETED_FOR_STATS = 3;  // your rule: under 3 completed = "New to booking"
const MIN_RATE_TO_SHOW = 50;        // your rule: under 50% = hide the percentage

const median = (arr) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

// Friendly bucket instead of an exact (and fake-precise) number
const speedLabel = (mins) => {
  if (mins <= 5) return "5 mins";
  if (mins <= 15) return "15 mins";
  if (mins <= 30) return "30 mins";
  if (mins <= 60) return "an hour";
  if (mins <= 180) return "a few hours";
  return "a day";
};

// ─── Response: reply rate + speed, from real messages (last 90 days) ───
const computeResponseStats = async (creatorUserId) => {
  const cutoff = String(Date.now() - RESPONSE_WINDOW_DAYS * DAY);

  const msgs = await messagedb
    .find({
      $or: [{ toid: creatorUserId }, { fromid: creatorUserId }],
      date: { $gte: cutoff },
      coin: { $ne: true }, // Gold gifts are not conversation
    })
    .select("fromid toid date content")
    .sort({ date: 1 })
    .limit(20000)
    .lean();

  const convo = new Map(); // counterpart id -> { openAt }
  const hitDeltas = [];
  let hits = 0;
  let misses = 0;

  for (const m of msgs) {
    const t = Number(m.date);
    if (!t) continue;

    if (String(m.fromid) === creatorUserId) {
      // creator replied
      const s = convo.get(String(m.toid));
      if (s && s.openAt !== null && (m.content || "").trim().length >= 2) {
        const delta = t - s.openAt;
        if (delta <= REPLY_SLA_MS) {
          hits++;
          hitDeltas.push(delta);
        } else {
          misses++;
        }
        s.openAt = null;
      }
    } else {
      // fan wrote; start a "waiting for reply" clock if none is running
      const key = String(m.fromid);
      let s = convo.get(key);
      if (!s) { s = { openAt: null }; convo.set(key, s); }
      if (s.openAt === null) s.openAt = t;
    }
  }

  // Fan messages still unanswered after 24h are misses; newer ones aren't judged yet
  const now = Date.now();
  for (const s of convo.values()) {
    if (s.openAt !== null && now - s.openAt > REPLY_SLA_MS) misses++;
  }

  const sample = hits + misses;
  return {
    sample,
    rate: sample ? (hits / sample) * 100 : 0,
    medianMins: Math.round(median(hitDeltas) / 60000),
  };
};

// ─── Booking: completion from the bookingOutcomes log (lifetime) ───
const computeBookingStats = async (creatorUserId) => {
  const rows = await outcomedb.aggregate([
    { $match: { creatorUserId } },
    { $group: { _id: "$outcome", n: { $sum: 1 } } },
  ]);
  const c = { completed: 0, creator_cancelled: 0, expired_no_show: 0 };
  rows.forEach((r) => { c[r._id] = r.n; });

  const total = c.completed + c.creator_cancelled + c.expired_no_show;
  return {
    completed: c.completed,
    total,
    rate: total ? (c.completed / total) * 100 : 0,
  };
};

// ─── Display rules (decided here so hidden numbers are never sent) ───
const buildResponseDisplay = (s) => {
  if (s.sample < MIN_RESPONSE_SAMPLE) return { mode: "new" };
  return {
    mode: "full",
    repliesWithin: speedLabel(s.medianMins),
    rate: Math.floor(s.rate), // floor: 99.6 must not show as 100
  };
};

const buildBookingDisplay = (s) => {
  if (s.completed < MIN_COMPLETED_FOR_STATS) return { mode: "new" };
  if (s.rate < MIN_RATE_TO_SHOW) return { mode: "count", completed: s.completed };
  return { mode: "full", completed: s.completed, rate: Math.floor(s.rate) };
};

// 10-minute in-memory cache so a popular portfolio doesn't re-scan messages on every view
const cache = new Map();
const TTL = 10 * 60 * 1000;

const getReputation = async (creatorUserId) => {
  const key = String(creatorUserId);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value;

  const [resp, book] = await Promise.all([
    computeResponseStats(key),
    computeBookingStats(key),
  ]);

  const value = {
    response: buildResponseDisplay(resp),
    booking: buildBookingDisplay(book),
    raw: { response: resp, booking: book }, // for the ranking job later, never sent to the client
  };
  cache.set(key, { at: Date.now(), value });
  return value;
};

module.exports = { getReputation, computeResponseStats, computeBookingStats };