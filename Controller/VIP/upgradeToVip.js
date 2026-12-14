const userdb = require("../../Creators/userdb");
const historydb = require("../../Creators/mainbalance");
const { VIP_PRICE_GOLD, VIP_DAYS } = require("../../utiils/vipConfig");

const upgradeToVip = async (req, res) => {
  const { userid, duration = 2 } = req.body; // duration in minutes for testing, default 2 minutes

  if (!userid) {
    return res.status(400).json({
      ok: false,
      message: "User ID is required"
    });
  }

  try {
    // Find the user
    const user = await userdb.findOne({ _id: userid }).exec();

    if (!user) {
      return res.status(404).json({
        ok: false,
        message: "User not found"
      });
    }

    // Already an active VIP: don't charge again or reset their end date
    if (user.isVip && user.vipEndDate && user.vipEndDate > new Date()) {
      return res.status(400).json({
        ok: false,
        message: "You are already a VIP member."
      });
    }

    // Check if user has enough gold (price lives in utiils/vipConfig.js)
    const requiredGold = VIP_PRICE_GOLD;
    const userGold = user.balance || 0;

    if (userGold < requiredGold) {
      return res.status(400).json({
        ok: false,
        message: `Insufficient gold. You need ${requiredGold} gold to upgrade to VIP. You have ${userGold} gold.`
      });
    }

    // Deduct gold from user's balance
    user.balance = userGold - requiredGold;

    // Calculate VIP dates (30 days)
    const startDate = new Date();
    const endDate = new Date();
    endDate.setDate(endDate.getDate() + VIP_DAYS);

    // Update user with VIP status
    user.isVip = true;
    user.vipStartDate = startDate;
    user.vipEndDate = endDate;
    user.vipAutoRenewal = true; // Enable auto-renewal by default

    await user.save();

    // Create transaction record for VIP purchase
    const transactionRecord = new historydb({
      userid: userid,
      details: `VIP upgrade purchase - 30 days subscription`,
      spent: requiredGold.toString(),
      income: "",
      date: Date.now().toString()
    });

    await transactionRecord.save();

    return res.status(200).json({
      ok: true,
      message: "Successfully upgraded to VIP",
      vipStatus: {
        isVip: user.isVip,
        vipStartDate: user.vipStartDate,
        vipEndDate: user.vipEndDate,
        daysRemaining: Math.ceil((user.vipEndDate - new Date()) / (1000 * 60 * 60 * 24)),
        autoRenewal: user.vipAutoRenewal,
        goldBalance: user.balance
      }
    });

  } catch (error) {
    return res.status(500).json({
      ok: false,
      message: "Failed to upgrade to VIP",
      error: error.message
    });
  }
};

const checkVipStatus = async (req, res) => {
  const { userid } = req.body;

  if (!userid) {
    return res.status(400).json({
      ok: false,
      message: "User ID is required"
    });
  }

  try {
    const user = await userdb.findOne({ _id: userid }).exec();

    if (!user) {
      return res.status(404).json({
        ok: false,
        message: "User not found"
      });
    }

    // Check if VIP is still active
    const now = new Date();
    const isVipActive = user.isVip && user.vipEndDate && user.vipEndDate > now;

    // If VIP has expired, update the status
   // Only switch VIP off here when there is no auto-renewal waiting to run.
    // (Otherwise the renewal job can't find the user.) The date check above already hides the badge.
    if (user.isVip && user.vipEndDate && user.vipEndDate <= now && !user.vipAutoRenewal) {
      user.isVip = false;
      await user.save();
    }

    const daysRemaining = isVipActive ? Math.ceil((user.vipEndDate - now) / (1000 * 60 * 60 * 24)) : 0;

    const isSelf = req.userId && String(req.userId) === String(user._id);
    const canSeeDetails = isSelf || req.isAdmin;

    const vipStatus = canSeeDetails
      ? {
          isVip: isVipActive,
          vipStartDate: user.vipStartDate,
          vipEndDate: user.vipEndDate,
          daysRemaining,
         autoRenewal: user.vipAutoRenewal || false,
          goldBalance: user.balance || 0,
          canViewVipContent: isVipActive || !!req.isAdmin
        }
      : {
          // Everyone else only gets what a badge needs
          isVip: isVipActive,
          vipEndDate: user.vipEndDate,
          daysRemaining: 0
        };
    return res.status(200).json({
      ok: true,
      vipStatus
    });

  } catch (error) {
    return res.status(500).json({
      ok: false,
      message: "Failed to check VIP status",
      error: error.message
    });
  }
};

const cancelVip = async (req, res) => {
  const { userid } = req.body;

  if (!userid) {
    return res.status(400).json({
      ok: false,
      message: "User ID is required"
    });
  }

  try {
    const user = await userdb.findOne({ _id: userid }).exec();

    if (!user) {
      return res.status(404).json({
        ok: false,
        message: "User not found"
      });
    }

    // Disable auto-renewal instead of removing VIP status
    user.vipAutoRenewal = false;

    await user.save();

    return res.status(200).json({
      ok: true,
      message: "VIP auto-renewal cancelled successfully. Your VIP will remain active until it expires.",
      vipStatus: {
        isVip: user.isVip,
        vipStartDate: user.vipStartDate,
        vipEndDate: user.vipEndDate,
        autoRenewal: user.vipAutoRenewal,
        daysRemaining: Math.ceil((user.vipEndDate - new Date()) / (1000 * 60 * 60 * 24))
      }
    });

  } catch (error) {
    return res.status(500).json({
      ok: false,
      message: "Failed to cancel VIP subscription",
      error: error.message
    });
  }
};

module.exports = {
  upgradeToVip,
  checkVipStatus,
  cancelVip
};
