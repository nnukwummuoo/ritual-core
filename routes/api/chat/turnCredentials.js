const express = require("express");
const crypto = require("crypto");
const router = express.Router();
const verifyJwt = require("../../../Middleware/verify");

// Short-lived ICE servers for video calls (self-hosted coturn)
router.get("/", verifyJwt, (req, res) => {
  const secret = process.env.TURN_SECRET;
  const ip = process.env.TURN_SERVER_IP;
  if (!secret || !ip) {
    return res.status(500).json({ message: "TURN is not configured" });
  }

  const expires = Math.floor(Date.now() / 1000) + 3600; // 1 hour
  const username = `${expires}:${req.userId}`;
  const credential = crypto
    .createHmac("sha1", secret)
    .update(username)
    .digest("base64");

  return res.json({
    iceServers: [
      { urls: `stun:${ip}:3478` },
      {
        urls: [`turn:${ip}:3478?transport=udp`, `turn:${ip}:3478?transport=tcp`],
        username,
        credential,
      },
    ],
  });
});

module.exports = router;