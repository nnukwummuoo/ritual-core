const express = require("express");
const router = express.Router();
const {
  listPublicPosts, getPublicPost, listUserPosts,
  listPublicRituals, listUserRituals, getPublicRitual,
} = require("../../../Controller/Post/publicFeed");

router.get("/", listPublicPosts);
router.get("/user/:username", listUserPosts);
router.get("/rituals", listPublicRituals);
router.get("/rituals/user/:username", listUserRituals);
router.get("/ritual/:id", getPublicRitual);
router.get("/:id", getPublicPost);

module.exports = router;