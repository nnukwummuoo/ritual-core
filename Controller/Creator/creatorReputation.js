const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
require("dotenv").config();

const creators = require("../../Creators/creators");
const userdb = require("../../Creators/userdb");
const { getReputation } = require("../../helpers/creatorReputation");

// Optional auth: logged-out visitors are allowed, they just see the locked state.
const getViewer = (req) => {
  const h = req.headers.authorization || req.headers.Authorization;
  if (!h?.startsWith("Bearer ")) return null;
  try {
    const d = jwt.verify(h.split(" ")[1], process.env.ACCESS_TOKEN_SECRET);
    return { userId: d.UserInfo.userId, isAdmin: d.UserInfo.isAdmin };
  } catch {
    return null;
  }
};

const canSeeStats = async (viewer) => {
  if (!viewer?.userId) return false;
  if (viewer.isAdmin === true || viewer.isAdmin === "true" || viewer.isAdmin === 1) return true;

  const u = await userdb.findById(viewer.userId).select("isVip vipEndDate").lean();
  return !!(u?.isVip && u.vipEndDate && new Date(u.vipEndDate) > new Date());
};

const getCreatorReputation = async (req, res) => {
  try {
    const { portfolioId } = req.params;
    if (!mongoose.isValidObjectId(portfolioId)) {
      return res.status(400).json({ ok: false, message: "Invalid portfolio id" });
    }

    const creator = await creators.findById(portfolioId).select("userid").lean();
    if (!creator) return res.status(404).json({ ok: false, message: "Creator not found" });

    const viewer = getViewer(req);
    const allowed = await canSeeStats(viewer);

    // Not VIP: don't even compute, and send zero numbers.
    if (!allowed) return res.status(200).json({ ok: true, locked: true });

    const rep = await getReputation(String(creator.userid));
    return res.status(200).json({
      ok: true,
      locked: false,
      response: rep.response,
      booking: rep.booking,
    });
  } catch (err) {
    console.error("getCreatorReputation error:", err);
    return res.status(500).json({ ok: false, message: "Could not load stats" });
  }
};

module.exports = getCreatorReputation;