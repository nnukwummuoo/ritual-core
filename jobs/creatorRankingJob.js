const cron = require("node-cron");
const mongoose = require("mongoose");
const { computeAllScores } = require("../helpers/creatorRanking");
const { sweepUnanswered } = require("../utiils/trackReply");

// Tiny Mongo lock so two API instances never run the job at once
const JobLock =
  mongoose.models.JobLock ||
  mongoose.model(
    "JobLock",
    new mongoose.Schema({ name: { type: String, unique: true }, lockedUntil: Date })
  );

const acquire = async (name, ms) => {
  const now = new Date();
  try {
    const r = await JobLock.findOneAndUpdate(
      { name, $or: [{ lockedUntil: { $lt: now } }, { lockedUntil: null }] },
      { $set: { lockedUntil: new Date(now.getTime() + ms) } },
      { upsert: true, new: true }
    );
    return !!r;
  } catch (e) {
    if (e.code === 11000) return false; // someone else holds it
    throw e;
  }
};

const release = (name) => JobLock.updateOne({ name }, { $set: { lockedUntil: null } });

const runCreatorRanking = async () => {
  if (!(await acquire("creatorRanking", 30 * 60 * 1000))) {
    console.log("⏭️ [Ranking] another instance is running it");
    return { ran: false };
  }
  try {
    const t0 = Date.now();
    const swept = await sweepUnanswered(); // count fan messages left unanswered for 24h+
    if (swept) console.log(`🏆 [Ranking] recorded ${swept} unanswered conversations`);
    const n = await computeAllScores();
    console.log(`🏆 [Ranking] updated ${n} creators in ${Date.now() - t0}ms`);
    return { ran: true, updated: n };
  } catch (err) {
    console.error("❌ [Ranking] failed:", err);
    return { ran: false, error: err.message };
  } finally {
    await release("creatorRanking");
  }
};

const scheduleCreatorRanking = () => {
  // 03:00 UTC every day
  cron.schedule("0 3 * * *", runCreatorRanking, { scheduled: true, timezone: "UTC" });
  console.log("🏆 [Ranking] nightly job scheduled (03:00 UTC)");
};

module.exports = { scheduleCreatorRanking, runCreatorRanking };