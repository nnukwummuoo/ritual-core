const cron = require("node-cron");
const mongoose = require("mongoose");
const { processAutoRenewal } = require("../Controller/VIP/autoRenewal");

// Same lock model as the ranking job (declared once, shared)
const JobLock =
  mongoose.models.JobLock ||
  mongoose.model("JobLock", new mongoose.Schema({ name: { type: String, unique: true }, lockedUntil: Date }));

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
    if (e.code === 11000) return false;
    throw e;
  }
};

const runVipRenewal = async () => {
  if (!(await acquire("vipRenewal", 10 * 60 * 1000))) return;
  try {
    await processAutoRenewal();
  } catch (err) {
    console.error("❌ [VIP] renewal job failed:", err);
  } finally {
    await JobLock.updateOne({ name: "vipRenewal" }, { $set: { lockedUntil: null } });
  }
};

const scheduleVipRenewal = () => {
  cron.schedule("5 * * * *", runVipRenewal, { scheduled: true, timezone: "UTC" });
  setTimeout(runVipRenewal, 30 * 1000);
  console.log("👑 [VIP] auto-renewal scheduled (hourly)");
};

module.exports = { scheduleVipRenewal, runVipRenewal };