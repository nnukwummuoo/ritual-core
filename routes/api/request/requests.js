const express = require('express')
const router = express.Router();
const requested = require('../../../Controller/Request/requesthost');
const verifyJwt = require('../../../Middleware/verify');

router.route('/')
.put(verifyJwt, requested)

module.exports = router;