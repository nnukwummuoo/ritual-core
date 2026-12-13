const express = require('express');
const router = express.Router();
const { upgradeToVip, checkVipStatus, cancelVip } = require('../../../Controller/VIP/upgradeToVip');
const addCoinsToUser = require('../../../Controller/VIP/addCoins');
const getUserBalance = require('../../../Controller/VIP/getUserBalance');
const continueVip = require('../../../Controller/VIP/continueVip');
const triggerAutoRenewal = require('../../../Controller/VIP/triggerAutoRenewal');
const celebrationRoutes = require('./celebration');
const verifyJwt = require('../../../Middleware/verify');
const isAdmin = require('../../../Middleware/isAdmin');

const jwt = require('jsonwebtoken');

// Make sure the action always applies to the logged-in user, never to an id sent in the body
const forceSelf = (req, res, next) => {
  req.body = req.body || {};
  req.body.userid = req.userId;
  next();
};

// Token optional: lets badges for other users keep working for logged-out viewers
const optionalAuth = (req, res, next) => {
  req.userId = null;
  req.isAdmin = false;
  const h = req.headers.authorization || req.headers.Authorization;
  if (h && h.startsWith('Bearer ')) {
    try {
      const d = jwt.verify(h.split(' ')[1], process.env.ACCESS_TOKEN_SECRET);
      req.userId = d.UserInfo.userId;
      req.isAdmin = !!d.UserInfo.isAdmin;
    } catch (e) { /* treat as logged out */ }
  }
  next();
};

// Upgrade user to VIP
router.post('/upgrade', verifyJwt, forceSelf, upgradeToVip);

// Check VIP status
router.post('/status', optionalAuth, checkVipStatus);

// Cancel VIP subscription
router.post('/cancel', verifyJwt, forceSelf, cancelVip);

// Continue VIP (re-enable auto-renewal)
router.post('/continue', verifyJwt, forceSelf, continueVip);

// Add coins to user
router.post('/add-coins', verifyJwt, isAdmin, addCoinsToUser);

// Get user balance
router.post('/balance', verifyJwt, forceSelf, getUserBalance);

// Trigger auto-renewal process
router.post('/trigger-renewal', verifyJwt, isAdmin, triggerAutoRenewal);

// VIP celebration routes
router.use('/celebration', celebrationRoutes);

module.exports = router;
