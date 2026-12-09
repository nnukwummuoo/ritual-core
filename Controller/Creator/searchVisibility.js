const creators = require("../../Creators/creators");
const userdb = require("../../Creators/userdb");
const followerdb = require("../../Creators/followers");

const SAFE_NAME = /^[A-Za-z0-9._-]+$/;

// PUBLIC: minimal data for server-rendered SEO tags. Never returns private fields.
const getCreatorSeo = async (req, res) => {
  try {
    const username = String(req.params.username || "").replace(/^@/, "");
    if (!SAFE_NAME.test(username)) return res.status(200).json({ ok: true, indexable: false });

    const escaped = username.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
   const [user] = await userdb.aggregate([
      { $match: { username: new RegExp("^@?" + escaped + "$", "i") } },
      { $limit: 1 },
      {
        $project: {
          username: 1,
          firstname: 1,
          lastname: 1,
          bio: 1,
          creator_verified: 1,
          hide_from_search: 1,
          banned: 1,
          
        },
      },
    ]);

    // Fans, unverified users and opted-out creators are never indexable
    if (!user || user.creator_verified !== true || user.hide_from_search === true || user.banned === true) {
      return res.status(200).json({ ok: true, indexable: false });
    }

    const portfolio = await creators
      .findOne({ userid: String(user._id) })
      .select("description price city state hosttype timeava daysava tours creatorfiles updatedAt")
      .lean();
    if (!portfolio) return res.status(200).json({ ok: true, indexable: false });

    const photo = (portfolio.creatorfiles || [])
      .map((f) => f?.creatorfilelink)
      .find((l) => typeof l === "string" && /^https?:\/\//.test(l));

    const name = `${user.firstname || ""} ${user.lastname || ""}`.trim();
    const place = [portfolio.city, portfolio.state].filter(Boolean).join(", ");
    const [followerCount, followingCount] = await Promise.all([
      followerdb.countDocuments({ userid: String(user._id) }),
      followerdb.countDocuments({ followerid: String(user._id) }),
    ]);
    const flat = (v) =>
      []
        .concat(v || [])
        .flatMap((x) => String(x).split(/[\s,]+/))
        .map((s) => s.trim())
        .filter(Boolean);
    const now = new Date();
    const tours = (portfolio.tours || [])
      .filter((t) => t?.endDate && new Date(t.endDate) >= now)
      .map((t) => ({ city: t.city || "", state: t.state || "", startDate: t.startDate, endDate: t.endDate }));

    res.set("Cache-Control", "public, max-age=300");
    return res.status(200).json({
      ok: true,
      indexable: true,
      creator: {
        username: String(user.username || "").replace(/^@/, ""),
        name: name || String(user.username || "").replace(/^@/, ""),
        description: String(portfolio.description || "").slice(0, 3000),
        hosttype: String(portfolio.hosttype || ""),
        price: (String(portfolio.price || "").match(/\d+(\.\d+)?/) || [""])[0],
        bio: String(user.bio || "").slice(0, 1000),
       followerCount,
        followingCount,
        days: flat(portfolio.daysava),
        hours: flat(portfolio.timeava),
        tours,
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