const mongoose = require("mongoose");
const postdbs = require("../../Creators/post");
const userdb = require("../../Creators/userdb");
const likedbs = require("../../Creators/like");
const commentdbs = require("../../Creators/comment");
const CreatorRitual = require("../../models/CreatorRitual");
const { withStableMediaItems } = require("../../utiils/postMediaUrls");

const SAFE_NAME = /^[A-Za-z0-9._-]+$/;

// Verified creators who have not opted out of search and are not banned
const eligibleUsers = async () => {
  const users = await userdb
    .find({ creator_verified: true, hide_from_search: { $ne: true }, banned: { $ne: true } })
    .select("username firstname lastname")
    .lean();
  const map = new Map();
  for (const u of users) {
    const username = String(u.username || "").replace(/^@/, "");
    if (!SAFE_NAME.test(username)) continue;
    map.set(String(u._id), {
      username,
      name: `${u.firstname || ""} ${u.lastname || ""}`.trim() || username,
    });
  }
  return map;
};

// Non-exclusive text posts from those users
const postFilter = (userIds) => ({
  userid: { $in: userIds },
  isExclusive: { $ne: true },
  content: { $type: "string", $ne: "" },
});

const countsFor = async (posts) => {
  const ids = posts.map((p) => String(p._id));
  const likes = new Map();
  const comments = new Map();
  if (!ids.length) return { likes, comments };
  const group = [{ $match: { postid: { $in: ids } } }, { $group: { _id: "$postid", n: { $sum: 1 } } }];
  const [l, c] = await Promise.all([likedbs.aggregate(group), commentdbs.aggregate(group)]);
  l.forEach((r) => likes.set(r._id, r.n));
  c.forEach((r) => comments.set(r._id, r.n));
  return { likes, comments };
};

const shape = (p, user, counts, max) => ({
  id: String(p._id),
  content: String(p.content || "").slice(0, max),
  createdAt: p.createdAt,
  username: user.username,
  name: user.name,
  likeCount: counts.likes.get(String(p._id)) || 0,
  commentCount: counts.comments.get(String(p._id)) || 0,
});

// First image of a post as a permanent public link (videos are skipped)
const firstImage = (p, req) => {
  try {
    const fixed = withStableMediaItems(p, req);
    const item = (fixed.mediaItems || []).find((m) => m && m.type === "image" && m.url);
    let url = item ? item.url : "";
    if (!url && p.postfilepublicid && String(p.posttype || "").toLowerCase() !== "video") {
      url = `${req.protocol}://${req.get("host")}/api/image/view?publicId=${encodeURIComponent(p.postfilepublicid)}`;
    }
    return url ? url.replace(/^http:\/\//, "https://") : null;
  } catch {
    return null;
  }
};

// PUBLIC: GET /public-feed?page=1&limit=30   (limit up to 5000 for the sitemap)
const listPublicPosts = async (req, res) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 30, 1), 5000);
    const page = Math.max(parseInt(req.query.page) || 1, 1);

    const users = await eligibleUsers();
    const filter = postFilter([...users.keys()]);

    const [rows, total] = await Promise.all([
      postdbs
        .find(filter)
       .select("userid content createdAt mediaItems postfilepublicid posttype")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      postdbs.countDocuments(filter),
    ]);

    const counts = await countsFor(rows);
    const posts = rows.map((p) => ({ ...shape(p, users.get(String(p.userid)), counts, 600), image: firstImage(p, req) }));

    res.set("Cache-Control", "public, max-age=300");
    return res.status(200).json({ ok: true, posts, total, page, limit });
  } catch (err) {
    console.error("public-feed list error:", err);
    return res.status(200).json({ ok: true, posts: [], total: 0, page: 1, limit: 30 });
  }
};

// PUBLIC: GET /public-feed/:id  (includes comment text, no commenter identity)
const getPublicPost = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(200).json({ ok: true, post: null });

    const users = await eligibleUsers();
    const row = await postdbs
      .findOne({ _id: req.params.id, ...postFilter([...users.keys()]) })
     .select("userid content createdAt mediaItems postfilepublicid posttype")
      .lean();
    if (!row) return res.status(200).json({ ok: true, post: null });

    const counts = await countsFor([row]);
    const comments = await commentdbs
      .find({ postid: String(row._id), content: { $type: "string", $ne: "" } })
      .sort({ createdAt: 1 })
      .limit(20)
      .select("content createdAt")
      .lean();

    const post = {
      ...shape(row, users.get(String(row.userid)), counts, 3000),
      image: firstImage(row, req),
      comments: comments.map((c) => ({ content: String(c.content).slice(0, 500), createdAt: c.createdAt })),
    };

    res.set("Cache-Control", "public, max-age=300");
    return res.status(200).json({ ok: true, post });
  } catch (err) {
    console.error("public-feed single error:", err);
    return res.status(200).json({ ok: true, post: null });
  }
};

// PUBLIC: GET /public-feed/user/:username?page=1&limit=20
const listUserPosts = async (req, res) => {
  const empty = { ok: true, posts: [], total: 0, page: 1, limit: 20 };
  try {
    const username = String(req.params.username || "").replace(/^@/, "");
    if (!SAFE_NAME.test(username)) return res.status(200).json(empty);

    const escaped = username.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const user = await userdb
      .findOne({ username: new RegExp("^@?" + escaped + "$", "i") })
      .select("username firstname lastname creator_verified hide_from_search banned")
      .lean();
    if (!user || user.creator_verified !== true || user.hide_from_search === true || user.banned === true) {
      return res.status(200).json(empty);
    }

    const limit = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 100);
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const filter = {
      userid: String(user._id),
      isExclusive: { $ne: true },
      content: { $type: "string", $ne: "" },
    };

    const [rows, total] = await Promise.all([
      postdbs.find(filter).select("userid content createdAt mediaItems postfilepublicid posttype").sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      postdbs.countDocuments(filter),
    ]);

    const counts = await countsFor(rows);
    const clean = String(user.username || "").replace(/^@/, "");
    const info = { username: clean, name: `${user.firstname || ""} ${user.lastname || ""}`.trim() || clean };
    const posts = rows.map((p) => ({ ...shape(p, info, counts, 600), image: firstImage(p, req) }));

    res.set("Cache-Control", "public, max-age=300");
    return res.status(200).json({ ok: true, posts, total, page, limit });
  } catch (err) {
    console.error("public-feed user error:", err);
    return res.status(200).json(empty);
  }
};

// ───────────── Rituals (public) ─────────────
const ritualPipeline = (match, skip, limit) => [
  { $match: match },
  { $sort: { createdAt: -1 } },
  { $skip: skip },
  { $limit: limit },
  {
    $project: {
      userId: 1,
      title: 1,
      subtitles: "$panels.subtitle",
      likes: 1,
      views: 1,
      createdAt: 1,
      expiresAt: 1,
      isExpired: 1,
      commentCount: { $size: { $ifNull: ["$comments", []] } },
    },
  },
];

const ritualShape = (r, user) => ({
  id: String(r._id),
  title: r.title,
  cover: r.coverImage || (r.panels || []).find((p) => p && p.imageUrl)?.imageUrl || null,
  subtitles: (r.subtitles || []).map((s) => String(s || "").trim()).filter(Boolean),
  createdAt: r.createdAt,
  expiresAt: r.expiresAt,
  isExpired: !!r.isExpired,
  likeCount: r.likes || 0,
  views: r.views || 0,
  commentCount: r.commentCount || 0,
  username: user.username,
  name: user.name,
});

const findEligibleByUsername = async (rawName) => {
  const username = String(rawName || "").replace(/^@/, "");
  if (!SAFE_NAME.test(username)) return null;
  const escaped = username.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const user = await userdb
    .findOne({ username: new RegExp("^@?" + escaped + "$", "i") })
    .select("username firstname lastname creator_verified hide_from_search banned")
    .lean();
  if (!user || user.creator_verified !== true || user.hide_from_search === true || user.banned === true) return null;
  const clean = String(user.username || "").replace(/^@/, "");
  return { id: String(user._id), username: clean, name: `${user.firstname || ""} ${user.lastname || ""}`.trim() || clean };
};

// GET /public-feed/rituals?page=1&limit=30   (ids=1 → sitemap mode)
const listPublicRituals = async (req, res) => {
  const empty = { ok: true, rituals: [], total: 0, page: 1, limit: 30 };
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 30, 1), 5000);
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const users = await eligibleUsers();
    const match = { userId: { $in: [...users.keys()] } };

    const [rows, total] = await Promise.all([
      CreatorRitual.aggregate(ritualPipeline(match, (page - 1) * limit, limit)),
      CreatorRitual.countDocuments(match),
    ]);

    res.set("Cache-Control", "public, max-age=300");
    if (req.query.ids === "1") {
      return res.status(200).json({
        ok: true,
        rituals: rows.map((r) => ({ id: String(r._id), createdAt: r.createdAt })),
        total, page, limit,
      });
    }
    const rituals = rows.map((r) => ritualShape(r, users.get(String(r.userId))));
    return res.status(200).json({ ok: true, rituals, total, page, limit });
  } catch (err) {
    console.error("public-feed rituals error:", err);
    return res.status(200).json(empty);
  }
};

// GET /public-feed/rituals/user/:username?page=1&limit=20
const listUserRituals = async (req, res) => {
  const empty = { ok: true, rituals: [], total: 0, page: 1, limit: 20 };
  try {
    const owner = await findEligibleByUsername(req.params.username);
    if (!owner) return res.status(200).json(empty);

    const limit = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 100);
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const match = { userId: owner.id };

    const [rows, total] = await Promise.all([
      CreatorRitual.aggregate(ritualPipeline(match, (page - 1) * limit, limit)),
      CreatorRitual.countDocuments(match),
    ]);

    res.set("Cache-Control", "public, max-age=300");
    return res.status(200).json({ ok: true, rituals: rows.map((r) => ritualShape(r, owner)), total, page, limit });
  } catch (err) {
    console.error("public-feed user rituals error:", err);
    return res.status(200).json(empty);
  }
};

// GET /public-feed/ritual/:id   (never increments views)
const getPublicRitual = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(200).json({ ok: true, ritual: null });
    const r = await CreatorRitual.findById(req.params.id)
      .select("userId title coverImage panels.subtitle panels.imageUrl likes views comments.text comments.createdAt createdAt expiresAt isExpired")
      .lean();
    if (!r || !mongoose.Types.ObjectId.isValid(String(r.userId))) return res.status(200).json({ ok: true, ritual: null });

    const u = await userdb
      .findById(r.userId)
      .select("username firstname lastname creator_verified hide_from_search banned")
      .lean();
    if (!u || u.creator_verified !== true || u.hide_from_search === true || u.banned === true) {
      return res.status(200).json({ ok: true, ritual: null });
    }
    const clean = String(u.username || "").replace(/^@/, "");
    if (!SAFE_NAME.test(clean)) return res.status(200).json({ ok: true, ritual: null });

    const owner = { username: clean, name: `${u.firstname || ""} ${u.lastname || ""}`.trim() || clean };
    const ritual = {
      ...ritualShape(
        { ...r, subtitles: (r.panels || []).map((p) => p.subtitle), commentCount: (r.comments || []).length },
        owner
      ),
      comments: (r.comments || [])
        .filter((c) => c.text)
        .map((c) => ({ content: String(c.text).slice(0, 500), createdAt: c.createdAt })),
    };

    res.set("Cache-Control", "public, max-age=300");
    return res.status(200).json({ ok: true, ritual });
  } catch (err) {
    console.error("public-feed ritual error:", err);
    return res.status(200).json({ ok: true, ritual: null });
  }
};

module.exports = {
  listPublicPosts, getPublicPost, listUserPosts,
  listPublicRituals, listUserRituals, getPublicRitual,
};