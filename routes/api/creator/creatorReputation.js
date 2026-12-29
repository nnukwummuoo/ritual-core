const express = require("express");
const router = express.Router();
const getCreatorReputation = require("../../../Controller/Creator/creatorReputation");

router.get("/:pageId", getCreatorReputation);

module.exports = router;