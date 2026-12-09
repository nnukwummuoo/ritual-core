const express = require("express");
const router = express.Router();
const publicCreators = require("../../../Controller/Creator/publicCreators");

router.get("/", publicCreators);

module.exports = router;