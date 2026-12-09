const express = require("express");
const router = express.Router();
const verifyJwt = require("../../../Middleware/verify");
const requireCreatorVerified = require("../../../Middleware/requireCreatorVerified");
const {
  savePaymentAccount,
  checkIfPaymentAccountExists,
  deletePaymentAccount,
  verifyWalletSignature,
  saveVerifiedBuyerWallet,
  getVerifiedBuyerWallet,
  deleteVerifiedBuyerWallet,
} = require("../../../Controller/accountPayment/payment.conroller");

router.post("/", verifyJwt, requireCreatorVerified, savePaymentAccount);
router.get("/check-account/:userId", verifyJwt, requireCreatorVerified, checkIfPaymentAccountExists);
router.delete("/:userId", verifyJwt, requireCreatorVerified, deletePaymentAccount);
router.post("/verify-wallet", verifyJwt, requireCreatorVerified, verifyWalletSignature);
router.post("/verify-buyer-wallet", verifyJwt, saveVerifiedBuyerWallet);
router.get("/buyer-wallet", verifyJwt, getVerifiedBuyerWallet);
router.delete("/buyer-wallet", verifyJwt, deleteVerifiedBuyerWallet);

module.exports = router;