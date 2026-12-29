const express = require('express')
const router = express.Router();

const getcreatorbypageid = require('../../../Controller/Creator/getcreatorbypageid')

router.route('/')
.patch(getcreatorbypageid)

module.exports = router;
