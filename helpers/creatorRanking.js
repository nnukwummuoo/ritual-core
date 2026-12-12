const creatordb = require("../Creators/creators");
const outcomedb = require("../Creators/bookingOutcome");
const { computeResponseStats } = require("./creatorReputation");

const DAY = 24 * 60 * 60 * 1000;

const WEIGHT = { reliability: 30, response: 25, popularity: 20, profile: 10 };
const ONLINE_BONUS = 15;
const NEW_BOOST_MAX = 20;
const NEW_BOOST_DAYS = 30;
const VIEW_CAP = 2000;
const SHRINK_K = 5;
const OUTCOME_WINDOW_DAYS = 180;
const JITTER = 3;
const CONCURRENCY = 8;

const clamp01 = (n) => Math.max(0, Math.min(1, n));
const normViews = (v) => (Array.isArray(v) ? v.length : Number(v) || 0);

const hash = (str) => {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
  return Math.abs(h);
};
// Seeded by creator + date: stable all day, different tomorrow
const jitterFor = (id) =>
  ((hash(String(id) + new Date().toISOString().slice(0, 10)) % 601) / 100) - JITTER;

const speedFactor = (mins) => (mins <= 15 ? 1 : mins <= 60 ? 0.85 : mins <= 180 ? 0.65 : 0.4);

const inChunks = async (items, size, fn) => {
  const out = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  }
  return out;
};

// ─── Nightly: compute and store a base score for every creator ───
const computeAllScores = async () => {
  const now = Date.now();
  const cutoff = new Date(now - OUTCOME_WINDOW_DAYS * DAY);

  const list = await creatordb
    .find({})
    .select("_id userid createdAt views creatorfiles description daysava timeava")
    .lean();

  // Booking outcomes: recent count full, older count half. Lifetime misses kept for boost rule.
  const rows = await outcomedb.aggregate([
    {
      $group: {
        _id: { c: "$creatorUserId", o: "$outcome" },
        weighted: { $sum: { $cond: [{ $gte: ["$at", cutoff] }, 1, 0.5] } },
        raw: { $sum: 1 },
      },
    },
  ]);
  const book = new Map();
  for (const r of rows) {
    const k = String(r._id.c);
    const b = book.get(k) || { good: 0, bad: 0, rawBad: 0 };
    if (r._id.o === "completed") b.good += r.weighted;
    else { b.bad += r.weighted; b.rawBad += r.raw; }
    book.set(k, b);
  }
  let g = 0, t = 0;
  book.forEach((b) => { g += b.good; t += b.good + b.bad; });
  const avgCompletion = t >= 10 ? g / t : 0.8;

  // Response stats per creator (message scans), limited concurrency
  const resp = new Map();
  await inChunks(list, CONCURRENCY, async (c) => {
    try { resp.set(String(c.userid), await computeResponseStats(String(c.userid))); }
    catch { resp.set(String(c.userid), { sample: 0, rate: 0, medianMins: 0 }); }
  });
  let hitsAll = 0, sampleAll = 0;
  resp.forEach((r) => { hitsAll += (r.rate / 100) * r.sample; sampleAll += r.sample; });
  const avgResponse = sampleAll >= 20 ? hitsAll / sampleAll : 0.7;

  const ops = list.map((c) => {
    const uid = String(c.userid);

    // Reliability (shrunk toward platform average)
    const b = book.get(uid) || { good: 0, bad: 0, rawBad: 0 };
    const reliability = (b.good + SHRINK_K * avgCompletion) / (b.good + b.bad + SHRINK_K);

    // Responsiveness
    const r = resp.get(uid) || { sample: 0, rate: 0, medianMins: 0 };
    const hits = (r.rate / 100) * r.sample;
    const shrunkRate = (hits + SHRINK_K * avgResponse) / (r.sample + SHRINK_K);
    const speed = r.sample >= 5 ? speedFactor(r.medianMins) : 0.5;
    const responsiveness = 0.65 * shrunkRate + 0.35 * speed;

    // Popularity (log scale, capped: stops the rich-get-richer runaway)
    const popularity = clamp01(Math.log(1 + normViews(c.views)) / Math.log(1 + VIEW_CAP));

    // Profile quality
    const photos = (c.creatorfiles || []).filter((f) => f?.creatorfilelink).length;
    const profile =
      (photos >= 3 ? 0.4 : photos >= 1 ? 0.2 : 0) +
      ((c.description || "").trim().length >= 50 ? 0.3 : 0) +
      ((c.daysava || []).length && (c.timeava || []).length ? 0.3 : 0);

    // New creator boost: 30 days, fading, cancelled the moment they miss a booking
    const ageDays = (now - new Date(c.createdAt || now).getTime()) / DAY;
    const boost =
      ageDays < NEW_BOOST_DAYS && b.rawBad === 0
        ? NEW_BOOST_MAX * (1 - ageDays / NEW_BOOST_DAYS)
        : 0;

    const base =
      WEIGHT.reliability * reliability +
      WEIGHT.response * responsiveness +
      WEIGHT.popularity * popularity +
      WEIGHT.profile * profile;

    const rankScore = Math.max(0, base + boost + jitterFor(c._id));

    return {
      updateOne: {
        filter: { _id: c._id },
        update: {
          $set: {
            rankScore: Math.round(rankScore * 100) / 100,
            rankBoost: Math.round(boost * 100) / 100,
            rankStats: {
              reliability: +reliability.toFixed(3),
              responsiveness: +responsiveness.toFixed(3),
              popularity: +popularity.toFixed(3),
              profile: +profile.toFixed(3),
              replySample: r.sample,
              completed: b.good,
              misses: b.rawBad,
            },
            rankUpdatedAt: new Date(),
          },
        },
      },
    };
  });

  if (ops.length) await creatordb.bulkWrite(ops, { ordered: false });
  return ops.length;
};

// ─── Request time: used by the 4 listing controllers ───
const liveScore = (c) => (Number(c.rankScore) || 0) + (c.isOnline ? ONLINE_BONUS : 0);
const rankCompare = (a, b) => liveScore(b) - liveScore(a) || normViews(b.views) - normViews(a.views);

// Today's behaviour: online first, then views
const legacyCompare = (a, b) => {
  if (a.isOnline && !b.isOnline) return -1;
  if (!a.isOnline && b.isOnline) return 1;
  return normViews(b.views) - normViews(a.views);
};

// RANKING_MODE: "shadow" (default, old order, safe) | "live" (new score) 
const applyRanking = (items, legacy = legacyCompare) => {
  const mode = (process.env.RANKING_MODE || "shadow").toLowerCase();
  items.sort(mode === "live" ? rankCompare : legacy);
  return items;
};

module.exports = { computeAllScores, applyRanking, rankCompare, legacyCompare, liveScore, normViews };