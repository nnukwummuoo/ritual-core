// routes/api/creator/getdocument.js
const express = require("express");
const router = express.Router();
const multer = require("multer");
const verifyJwt = require("../../../Middleware/verify");
const getdocument = require("../../../Controller/Creator/getdocument");
const getFanDocuments = require("../../../Controller/Creator/getFanDocuments");
const getFanDocumentByUserId = require("../../../Controller/Creator/getFanDocumentByUserId");
const updateApplicationDocument = require("../../../Controller/Creator/updateApplicationDocument");
const deleteApplicationDocument = require("../../../Controller/Creator/deleteApplicationDocument");
const adminFillDocument = require("../../../Controller/Creator/adminFillDocument");

const storage = multer.memoryStorage();
const upload = multer({ storage });

const requireAdmin = (req, res, next) =>
  req.isAdmin ? next() : res.status(403).json({ ok: false, message: "Admins only" });

// Admin: all verification documents
router.get("/", verifyJwt, requireAdmin, getdocument);
router.get("/fan", verifyJwt, requireAdmin, getFanDocuments);

// One fan's documents: the fan, an admin, or a creator with an OPEN booking from that fan
router.get("/fan/:userid", verifyJwt, getFanDocumentByUserId);

// Admin: create or fill in a verification record. Must be registered
// before "/:docid" or Express would match "admin" as a docid.
router.put("/admin/:userid", verifyJwt, requireAdmin, upload.any(), adminFillDocument);

// Admin: edit an application's fields and/or replace its photos
router.put("/:docid", verifyJwt, requireAdmin, upload.any(), updateApplicationDocument);
// Admin: permanently delete an application (creator or fan)
router.delete("/:docid", verifyJwt, requireAdmin, deleteApplicationDocument);

module.exports = router;