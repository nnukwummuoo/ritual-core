const express = require('express')
const router = express.Router();
const Editprofile = require('../../../Controller/profile/get_history_month');
const verifyJwtBody = require('../../../Middleware/verifyBody');
const requireCreatorVerified = require('../../../Middleware/requireCreatorVerified');

router.route('/')
.post(verifyJwtBody, requireCreatorVerified, Editprofile)


module.exports = router;