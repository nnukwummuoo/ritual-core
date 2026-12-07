const express = require("express");
const router = express.Router();
const { listPublicPosts, getPublicPost } = require("../../../Controller/Post/publicFeed");

router.get("/", listPublicPosts);
router.get("/:id", getPublicPost);

module.exports = router;