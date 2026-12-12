const mongoose = require("mongoose");
const creatordb = require("../Creators/creators");
const userdb = require("../Creators/userdb");

// request.creator_portfolio_id can be the creator's user id OR the portfolio _id.
// Always resolve to the creator's USER id.
const resolveCreatorUserId = async (creatorPortfolioId) => {
  if (!creatorPortfolioId) return null;
  const key = String(creatorPortfolioId);

  let profile = await creatordb.findOne({ userid: key }).select("userid").lean();
  if (!profile && mongoose.isValidObjectId(key)) {
    profile = await creatordb.findById(key).select("userid").lean();
  }
  return String(profile?.userid || key);
};

// Who is making this call, relative to this request?  "admin" | "fan" | "creator" | null
// Decided from the verified JWT (req.userId), never from the request body.
const getRequestRole = async (req, request) => {
  const me = String(req.userId || "");
  if (!me) return null;

  if (req.isAdmin === true || req.isAdmin === "true" || req.isAdmin === 1) return "admin";

  if (me === String(request.userid)) return "fan";

  const creatorUserId = await resolveCreatorUserId(request.creator_portfolio_id);
  if (creatorUserId && me === creatorUserId) return "creator";

  const u = await userdb.findById(me).select("admin").lean();
  if (u?.admin === true) return "admin";

  return null;
};

module.exports = { getRequestRole, resolveCreatorUserId };