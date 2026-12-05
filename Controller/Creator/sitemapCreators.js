const mongoose = require("mongoose");
const creators = require("../../Creators/creators");
const userdb = require("../../Creators/userdb");

// Public list of verified, non-banned creators (username only) for the sitemap
const sitemapCreators = async (req, res) => {
  try {
    const portfolios = await creators
      .find({ banned: { $ne: true } })
      .select("userid updatedAt")
      .sort({ updatedAt: -1 })
      .limit(5000)
      .lean();

    const ids = portfolios
      .map((p) => String(p.userid || ""))
      .filter((id) => mongoose.Types.ObjectId.isValid(id));

    const users = ids.length
      ? await userdb.find({ _id: { $in: ids }, creator_verified: true, hide_from_search: { $ne: true } }).select("username").lean()
      : [];
    const nameById = new Map(users.map((u) => [String(u._id), String(u.username || "").replace(/^@/, "")]));

    const list = portfolios
      .map((p) => ({ username: nameById.get(String(p.userid)), updatedAt: p.updatedAt }))
      .filter((x) => x.username && /^[A-Za-z0-9._-]+$/.test(x.username));

    res.set("Cache-Control", "public, max-age=600");
    return res.status(200).json({ ok: true, creators: list });
  } catch (err) {
    return res.status(500).json({ ok: false, message: err.message });
  }
};

module.exports = sitemapCreators;