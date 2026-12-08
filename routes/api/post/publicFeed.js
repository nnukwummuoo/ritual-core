const express = require("express");
const router = express.Router();
const { listPublicPosts, getPublicPost, listUserPosts } = require("../../../Controller/Post/publicFeed");

router.get("/", listPublicPosts);
router.get("/user/:username", listUserPosts);
router.get("/:id", getPublicPost);

module.exports = router;