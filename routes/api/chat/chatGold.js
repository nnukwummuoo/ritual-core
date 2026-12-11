const express = require("express");
const router = express.Router();
const verifyJwt = require("../../../Middleware/verify");
const { sendGoldGift, getGiftInfo } = require("../../../Controller/Message/sendGoldGift");

router.get("/balance", verifyJwt, getGiftInfo);
router.post("/send", verifyJwt, sendGoldGift);

module.exports = router;