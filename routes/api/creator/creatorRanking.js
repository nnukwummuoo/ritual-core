const express = require("express");
const router = express.Router();
const verifyJwt = require("../../../Middleware/verify");
const isAdmin = require("../../../Middleware/isAdmin");

const creatordb = require("../../../Creators/creators");
const userdb = require("../../../Creators/userdb");
const { runCreatorRanking } = require("../../../jobs/creatorRankingJob");
const { rankCompare, legacyCompare, liveScore, normViews } = require("../../../helpers/creatorRanking");
const { loadRankingConfig, saveRankingConfig, DEFAULTS } = require("../../../helpers/rankingConfig");

// Read / save the ranking settings (admin page)
router.get("/settings", verifyJwt, isAdmin, async (req, res) => {
  try {
    const config = await loadRankingConfig();
    res.json({ ok: true, config, defaults: DEFAULTS });
  } catch (e) {
    res.status(500).json({ ok: false, message: e.message });
  }
});

router.put("/settings", verifyJwt, isAdmin, async (req, res) => {
  try {
    const config = await saveRankingConfig(req.body || {});
    res.json({ ok: true, config });
  } catch (e) {
    res.status(500).json({ ok: false, message: e.message });
  }
});

// Run the job now (so you don't wait until 03:00 the first time)
router.post("/run", verifyJwt, isAdmin, async (req, res) => {
  const r = await runCreatorRanking();
  res.json({ ok: true, ...r });
});

// Shadow comparison: today's order vs the new order, with the score breakdown
router.get("/preview", verifyJwt, isAdmin, async (req, res) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 30, 100);
    const list = await creatordb
      .find({})
      .select("_id userid name createdAt views rankScore rankBoost rankStats hosttype")
      .lean();

    const users = await userdb
      .find({ _id: { $in: list.map((c) => c.userid) } })
      .select("_id active firstname")
      .lean();
    const byId = new Map(users.map((u) => [String(u._id), u]));

    const items = list.map((c) => ({
      ...c,
      isOnline: !!byId.get(String(c.userid))?.active,
      firstname: byId.get(String(c.userid))?.firstname || c.name,
    }));

    const legacy = [...items].sort(legacyCompare);
    const legacyPos = new Map(legacy.map((c, i) => [String(c._id), i + 1]));
    const next = [...items].sort(rankCompare);

    res.json({
      ok: true,
      newOrder: next.slice(0, limit).map((c, i) => ({
        position: i + 1,
        wasPosition: legacyPos.get(String(c._id)),
        name: c.firstname,
        online: c.isOnline,
        views: normViews(c.views),
        score: Math.round(liveScore(c) * 100) / 100,
        boost: c.rankBoost,
        stats: c.rankStats,
      })),
    });
  } catch (e) {
    res.status(500).json({ ok: false, message: e.message });
  }
});

module.exports = router;