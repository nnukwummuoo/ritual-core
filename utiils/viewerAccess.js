const jwt = require("jsonwebtoken");
require("dotenv").config();
const userdb = require("../Creators/userdb");

// Optional auth: logged-out visitors are allowed through, they are just "not VIP".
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

// VIP-only content (reviews, review count): active VIP or admin.
const canViewVipContent = async (viewer) => {
  if (!viewer?.userId) return false;
  if (viewer.isAdmin === true || viewer.isAdmin === "true" || viewer.isAdmin === 1) return true;

  const u = await userdb.findById(viewer.userId).select("isVip vipEndDate admin").lean();
  if (!u) return false;
  if (u.admin === true) return true;
  return !!(u.isVip === true && u.vipEndDate && new Date(u.vipEndDate) > new Date());
};

module.exports = { getViewer, canViewVipContent };