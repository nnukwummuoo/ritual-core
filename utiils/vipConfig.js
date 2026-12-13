// The one place the VIP price and length live.
module.exports = {
  VIP_PRICE_GOLD: 150,
  VIP_DAYS: 30,
  RENEWAL_GRACE_DAYS: 7, // lapsed longer than this: don't surprise-charge, just stop auto-renewal
};