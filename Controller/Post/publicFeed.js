const mongoose = require("mongoose");
const postdbs = require("../../Creators/post");
const userdb = require("../../Creators/userdb");
const likedbs = require("../../Creators/like");
const commentdbs = require("../../Creators/comment");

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
        .select("userid content createdAt")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      postdbs.countDocuments(filter),
    ]);

    const counts = await countsFor(rows);
    const posts = rows.map((p) => shape(p, users.get(String(p.userid)), counts, 600));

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
      .select("userid content createdAt")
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
      postdbs.find(filter).select("userid content createdAt").sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      postdbs.countDocuments(filter),
    ]);

    const counts = await countsFor(rows);
    const clean = String(user.username || "").replace(/^@/, "");
    const info = { username: clean, name: `${user.firstname || ""} ${user.lastname || ""}`.trim() || clean };
    const posts = rows.map((p) => shape(p, info, counts, 600));

    res.set("Cache-Control", "public, max-age=300");
    return res.status(200).json({ ok: true, posts, total, page, limit });
  } catch (err) {
    console.error("public-feed user error:", err);
    return res.status(200).json(empty);
  }
};

module.exports = { listPublicPosts, getPublicPost, listUserPosts };