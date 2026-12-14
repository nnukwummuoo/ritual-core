const express = require("express");
const router = express.Router();
const { submitRating, getCreatorRatings, getAllCreatorRatings, getAllUserRatings, checkUserRating } = require("../../../Controller/Review/submitRating");
const verifyJwt = require("../../../Middleware/verify");
const jwt = require("jsonwebtoken");

// Token optional: sets req.userId when a valid token is sent, never rejects
const optionalAuth = (req, res, next) => {
  req.userId = null;
  const h = req.headers.authorization || req.headers.Authorization;
  if (h && h.startsWith("Bearer ")) {
    try {
      const d = jwt.verify(h.split(" ")[1], process.env.ACCESS_TOKEN_SECRET);
      req.userId = d.UserInfo.userId;
    } catch (e) { /* treated as logged out */ }
  }
  next();
};

// Submit a rating for a completed request
router.post("/submit", verifyJwt, submitRating);

// Get ALL ratings for a specific creator portfolio (both fan-to-creator and creator-to-creator)
router.get("/creator/:creatorId/all", getAllCreatorRatings);

// Get ALL ratings for a specific user (for user profile page)
router.get("/user/:userId/all", getAllUserRatings);

// Get ratings for a specific creator or fan
router.get("/user/:userId/:ratingType", getCreatorRatings);

// Check if a user has already rated a specific request
router.get("/check/:requestId/:userId/:ratingType", optionalAuth, checkUserRating);

module.exports = router;
