const express = require('express')
const router = express.Router();
const createCreator = require('../../../Controller/Creator/newcreator');
const getmycreator = require('../../../Controller/Creator/getmycreator')
const multer = require('multer')
const handleRefresh = require('../../../Middleware/refresh')
const verifyJwt = require('../../../Middleware/verify')

const storage = multer.memoryStorage();
const upload = multer({ storage });

/**
 * The handleRefresh middleware is used to intersect the result of file manipulation
 * by multer which exposes the token for it
 * Without this, authorization fails!
 */
router.route('/')
.put(verifyJwt, upload.any(), createCreator)
.post(getmycreator)


module.exports = router;
