const express = require("express");
const verifyJwt = require("../../../Middleware/verify");
const { getCreatorSeo, getMyVisibility, setMyVisibility } = require("../../../Controller/Creator/searchVisibility");

const seoRouter = express.Router();
seoRouter.get("/:username", getCreatorSeo);

const visibilityRouter = express.Router();
visibilityRouter.get("/", verifyJwt, getMyVisibility);
visibilityRouter.patch("/", verifyJwt, setMyVisibility);

module.exports = { seoRouter, visibilityRouter };