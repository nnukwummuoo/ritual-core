const express = require('express');
const router = express.Router();
const checkPage = require('../../../Controller/Creator/checkpage');

router.route('/:userid')
    .get(checkPage)
    .post(checkPage);

module.exports = router;
