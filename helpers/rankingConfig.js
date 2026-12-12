const GlobalSettings = require("../Creators/GlobalSettings");

const DEFAULTS = {
  mode: (process.env.RANKING_MODE || "shadow").toLowerCase() === "live" ? "live" : "shadow",
  weights: { reliability: 30, response: 25, popularity: 20, profile: 10 },
  onlineBonus: 15,
  newBoostMax: 20,
  newBoostDays: 30,
  viewCap: 2000,
  jitter: 3,
  shrinkK: 5,
  outcomeWindowDays: 180,
};

const num = (v, min, max, fallback) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

// Every value is clamped, so a typo on the admin page can't break the ranking.
const sanitize = (input = {}, base = DEFAULTS) => ({
  mode: input.mode === "live" ? "live" : input.mode === "shadow" ? "shadow" : base.mode,
  weights: {
    reliability: num(input.weights?.reliability, 0, 100, base.weights.reliability),
    response: num(input.weights?.response, 0, 100, base.weights.response),
    popularity: num(input.weights?.popularity, 0, 100, base.weights.popularity),
    profile: num(input.weights?.profile, 0, 100, base.weights.profile),
  },
  onlineBonus: num(input.onlineBonus, 0, 50, base.onlineBonus),
  newBoostMax: num(input.newBoostMax, 0, 50, base.newBoostMax),
  newBoostDays: Math.round(num(input.newBoostDays, 0, 90, base.newBoostDays)),
  viewCap: Math.round(num(input.viewCap, 100, 100000, base.viewCap)),
  jitter: num(input.jitter, 0, 10, base.jitter),
  shrinkK: num(input.shrinkK, 1, 20, base.shrinkK),
  outcomeWindowDays: Math.round(num(input.outcomeWindowDays, 30, 365, base.outcomeWindowDays)),
});

// In-memory copy, so listing endpoints can read it synchronously (no extra DB call per request)
let cached = sanitize({}, DEFAULTS);

const loadRankingConfig = async () => {
  const s = await GlobalSettings.findOne({ key: "main_config" }).lean();
  cached = sanitize({ ...(s?.rankingConfig || {}), mode: s?.rankingMode }, DEFAULTS);
  return cached;
};

const getCachedConfig = () => cached;

const saveRankingConfig = async (input) => {
  const next = sanitize(input, cached);
  const { mode, ...rest } = next;
  await GlobalSettings.findOneAndUpdate(
    { key: "main_config" },
    { $set: { rankingMode: mode, rankingConfig: rest } },
    { upsert: true }
  );
  cached = next;
  return next;
};

// Re-read every 60s so every API instance picks up admin changes
const startRankingConfigRefresh = () => {
  loadRankingConfig().catch((e) => console.error("ranking config load failed:", e.message));
  const t = setInterval(() => loadRankingConfig().catch(() => {}), 60 * 1000);
  if (t.unref) t.unref();
};

module.exports = { DEFAULTS, sanitize, loadRankingConfig, getCachedConfig, saveRankingConfig, startRankingConfigRefresh };