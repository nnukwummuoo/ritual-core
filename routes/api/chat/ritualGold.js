const express = require("express");
const router = express.Router();
const verifyJwt = require("../../../Middleware/verify");
const { sendRitualGold, getRitualGifters } = require("../../../Controller/Message/sendRitualGold");

router.post("/send", verifyJwt, sendRitualGold);
router.get("/gifters/:ritualId", getRitualGifters);

module.exports = router;