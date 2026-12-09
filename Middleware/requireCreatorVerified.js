const userdb = require("../Creators/userdb");

// Use AFTER verifyJwt / verifyJwtBody (needs req.userId).
// Only verified creators pass, and only for their own data.
const requireCreatorVerified = async (req, res, next) => {
  try {
    const user = await userdb
      .findById(req.userId)
      .select("creator_verified banned")
      .lean();

    if (!user || user.creator_verified !== true || user.banned === true) {
      return res.status(403).json({ ok: false, message: "Creators only" });
    }

    // A :userId in the URL must be the logged-in user, not somebody else
    if (req.params?.userId && String(req.params.userId) !== String(req.userId)) {
      return res.status(403).json({ ok: false, message: "Not allowed" });
    }

    if (req.body && typeof req.body === "object" && "userid" in req.body) {
      req.body.userid = req.userId;
    }
    next();
  } catch (err) {
    return res.status(500).json({ ok: false, message: err.message });
  }
};

module.exports = requireCreatorVerified;