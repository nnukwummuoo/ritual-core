const express = require("express");
const router = express.Router();
const sitemapCreators = require("../../../Controller/Creator/sitemapCreators");

router.get("/", sitemapCreators);

module.exports = router;