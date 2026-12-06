const creators = require("../../Creators/creators");
const userdb = require("../../Creators/userdb");

const SAFE_NAME = /^[A-Za-z0-9._-]+$/;

// PUBLIC: minimal data for server-rendered SEO tags. Never returns private fields.
const getCreatorSeo = async (req, res) => {
  try {
    const username = String(req.params.username || "").replace(/^@/, "");
    if (!SAFE_NAME.test(username)) return res.status(200).json({ ok: true, indexable: false });

    const escaped = username.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const user = await userdb
      .findOne({ username: new RegExp("^@?" + escaped + "$", "i") })
      .select("username firstname lastname creator_verified hide_from_search banned")
      .lean();

    // Fans, unverified users and opted-out creators are never indexable
    if (!user || user.creator_verified !== true || user.hide_from_search === true || user.banned === true) {
      return res.status(200).json({ ok: true, indexable: false });
    }

    const portfolio = await creators
      .findOne({ userid: String(user._id) })
      .select("description city state hosttype creatorfiles updatedAt")
      .lean();
    if (!portfolio) return res.status(200).json({ ok: true, indexable: false });

    const photo = (portfolio.creatorfiles || [])
      .map((f) => f?.creatorfilelink)
      .find((l) => typeof l === "string" && /^https?:\/\//.test(l));

    const name = `${user.firstname || ""} ${user.lastname || ""}`.trim();
    const place = [portfolio.city, portfolio.state].filter(Boolean).join(", ");

    res.set("Cache-Control", "public, max-age=300");
    return res.status(200).json({
      ok: true,
      indexable: true,
      creator: {
        username: String(user.username || "").replace(/^@/, ""),
        name: name || String(user.username || "").replace(/^@/, ""),
        description: String(portfolio.description || "").slice(0, 300),
        location: place,
        photo: photo || null,
        updatedAt: portfolio.updatedAt || null,
      },
    });
 } catch (err) {
    console.error("creator-seo error:", err);
    return res.status(200).json({ ok: true, indexable: false });
  }
};

// PRIVATE (verifyJwt): read own setting
const getMyVisibility = async (req, res) => {
  try {
    const user = await userdb.findById(req.userId).select("creator_verified hide_from_search").lean();
    if (!user || user.creator_verified !== true) return res.status(403).json({ ok: false, message: "Creators only" });
    return res.status(200).json({ ok: true, hidden: user.hide_from_search === true });
  } catch (err) {
    return res.status(500).json({ ok: false, message: err.message });
  }
};

// PRIVATE (verifyJwt): change own setting
const setMyVisibility = async (req, res) => {
  try {
    const hidden = req.body?.hidden;
    if (typeof hidden !== "boolean") return res.status(400).json({ ok: false, message: "hidden must be true or false" });

    const user = await userdb.findById(req.userId).select("creator_verified").lean();
    if (!user || user.creator_verified !== true) return res.status(403).json({ ok: false, message: "Creators only" });

    await userdb.updateOne({ _id: req.userId }, { $set: { hide_from_search: hidden } });
    return res.status(200).json({ ok: true, hidden });
  } catch (err) {
    return res.status(500).json({ ok: false, message: err.message });
  }
};

module.exports = { getCreatorSeo, getMyVisibility, setMyVisibility };