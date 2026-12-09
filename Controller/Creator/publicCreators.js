const creators = require("../../Creators/creators");
const userdb = require("../../Creators/userdb");

// PUBLIC + crawlable: verified creators who have NOT opted out of search.
// Only public portfolio info; paged so crawlers can follow ?page=N links.
const publicCreators = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(60, Math.max(1, parseInt(req.query.limit, 10) || 24));

    const users = await userdb
      .find({ creator_verified: true, hide_from_search: { $ne: true }, banned: { $ne: true } })
      .select("username firstname lastname")
      .lean();
    const userById = new Map(users.map((u) => [String(u._id), u]));
    const ids = [...userById.keys()];

    const filter = { userid: { $in: ids } };
    const total = await creators.countDocuments(filter);
    const portfolios = await creators
      .find(filter)
      .select("userid name price hosttype city state location description creatorfiles updatedAt")
      .sort({ updatedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean();

    const list = portfolios
      .map((p) => {
        const u = userById.get(String(p.userid));
        const username = String(u?.username || "").replace(/^@/, "");
        if (!username || !/^[A-Za-z0-9._-]+$/.test(username)) return null;
        const photo = (p.creatorfiles || [])
          .map((f) => f?.creatorfilelink)
          .find((l) => typeof l === "string" && /^https?:\/\//.test(l));
        const fullName = `${u.firstname || ""} ${u.lastname || ""}`.trim();
        return {
          username,
          name: fullName || p.name || username,
          hosttype: p.hosttype || "",
          price: String(p.price || "").replace(/[^0-9]/g, ""),
          location: [p.city, p.state, String(p.location || "").split(",")[0].trim()].filter(Boolean).join(", "),
          description: String(p.description || "").slice(0, 200),
          photo: photo || null,
        };
      })
      .filter(Boolean);

    res.set("Cache-Control", "public, max-age=300");
    return res.status(200).json({ ok: true, creators: list, total, page, limit });
  } catch (err) {
    console.error("public-creators error:", err);
    return res.status(500).json({ ok: false, message: err.message });
  }
};

module.exports = publicCreators;