const userdb = require("../../Creators/userdb");
const historydb = require("../../Creators/mainbalance");
const admindb = require("../../Creators/admindb");
const { VIP_PRICE_GOLD, VIP_DAYS, RENEWAL_GRACE_DAYS } = require("../../utiils/vipConfig");
const { pushAdminNotification } = require("../../utiils/sendPushnot");

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const REMINDER_DAYS = 3;          // send the reminder this many days before renewal
const EARLY_RENEWAL_HOURS = 1;    // renew this long before the end date

// balance is stored as a string, so convert it inside Mongo
const balanceNum = { $convert: { input: "$balance", to: "double", onError: 0, onNull: 0 } };

const notify = async (userid, title, message) => {
  try {
    await admindb.create({ userid, title, message, seen: false });
  } catch (e) {
    console.error("VIP notification failed:", e.message);
  }
  // Push to the phone too (never lets a push failure break renewal)
  try {
    await pushAdminNotification(String(userid), message, "vip", {
      title: String(title).replace(/^👑\s*/, ""),
      type: "vip",
      url: "/vip",
    });
  } catch (e) {
    console.error("VIP push failed:", e.message);
  }
};

// Atomic: only succeeds if still due AND the balance covers the price
const chargeAndExtend = (userId, now, horizon, staleCutoff) =>
  userdb.findOneAndUpdate(
    {
      _id: userId,
      vipAutoRenewal: true,
      vipEndDate: { $lte: horizon, $gte: staleCutoff },
      $expr: { $gte: [balanceNum, VIP_PRICE_GOLD] },
    },
    [
      {
        $set: {
          balance: { $toString: { $subtract: [balanceNum, VIP_PRICE_GOLD] } },
          // extend from the OLD end date when it is still in the future (early renewal),
          // otherwise from now (already lapsed)
          vipEndDate: {
            $add: [
              { $cond: [{ $gt: ["$vipEndDate", now] }, "$vipEndDate", now] },
              VIP_DAYS * DAY,
            ],
          },
          isVip: true,
        },
      },
    ],
    { new: true }
  );

const processAutoRenewal = async () => {
  const now = new Date();
  const horizon = new Date(now.getTime() + EARLY_RENEWAL_HOURS * HOUR);
  const staleCutoff = new Date(now.getTime() - RENEWAL_GRACE_DAYS * DAY);
  const stats = { processed: 0, renewed: 0, ended: 0, reminded: 0 };

  try {
    // ---------- 1) Renew (early or just lapsed) ----------
    const due = await userdb
      .find({ vipAutoRenewal: true, vipEndDate: { $lte: horizon } })
      .select("_id vipEndDate")
      .lean();

    stats.processed = due.length;

    for (const u of due) {
      // Very old expiry: don't surprise-charge, just stop auto-renew
      if (u.vipEndDate < staleCutoff) {
        await userdb.updateOne(
          { _id: u._id, vipAutoRenewal: true, vipEndDate: u.vipEndDate },
          { $set: { vipAutoRenewal: false, isVip: false } }
        );
        continue;
      }

      const lapsed = u.vipEndDate <= now;
      const updated = await chargeAndExtend(u._id, now, horizon, staleCutoff);

      if (updated) {
        stats.renewed++;
        try {
          await historydb.create({
            userid: String(u._id),
            details: "VIP upgrade purchase - 30 days subscription (auto-renewed)",
            spent: String(VIP_PRICE_GOLD),
            income: "",
            date: Date.now().toString(),
          });
        } catch (e) {
          console.error("VIP history write failed:", e.message);
        }
        await notify(
          u._id,
          "👑 VIP renewed",
          `Your VIP was renewed for ${VIP_DAYS} days (${VIP_PRICE_GOLD} Gold). Your balance is ${updated.balance} Gold.`
        );
        console.log(`Auto-renewed VIP for user ${u._id}. New end date: ${updated.vipEndDate}`);
      } else if (lapsed) {
        // Expired and can't pay: end it (guarded so a top-up in the meantime isn't undone)
        const res = await userdb.updateOne(
          { _id: u._id, vipAutoRenewal: true, vipEndDate: { $lte: now } },
          { $set: { vipAutoRenewal: false, isVip: false } }
        );
        if (res.modifiedCount) {
          stats.ended++;
          await notify(
            u._id,
            "VIP ended",
            `Your VIP ended because your Gold balance was lower than ${VIP_PRICE_GOLD}. You can upgrade again anytime.`
          );
        }
      }
      // else: not expired yet and balance too low -> retry next hour until the end date
    }

    // ---------- 2) Renewal reminder (once per cycle) ----------
    const remindUntil = new Date(now.getTime() + REMINDER_DAYS * DAY);
    const toRemind = await userdb
      .find({
        isVip: true,
        vipAutoRenewal: true,
        vipEndDate: { $gt: horizon, $lte: remindUntil },
        $expr: { $ne: ["$vipRenewalReminderFor", "$vipEndDate"] },
      })
      .select("_id vipEndDate balance")
      .lean();

    for (const u of toRemind) {
      // Claim it first so a second server instance can't send it twice
      const claim = await userdb.updateOne(
        { _id: u._id, vipRenewalReminderFor: { $ne: u.vipEndDate } },
        { $set: { vipRenewalReminderFor: u.vipEndDate } }
      );
      if (!claim.modifiedCount) continue;

      const days = Math.max(1, Math.ceil((u.vipEndDate - now) / DAY));
      const when = days === 1 ? "tomorrow" : `in ${days} days`;
      const bal = Number(u.balance) || 0;
      const text =
        bal >= VIP_PRICE_GOLD
          ? `Your VIP renews ${when} for ${VIP_PRICE_GOLD} Gold. Your balance is ${bal} Gold.`
          : `Your VIP renews ${when} for ${VIP_PRICE_GOLD} Gold. Your balance is ${bal} Gold, so add ${VIP_PRICE_GOLD - bal} more Gold before then to keep your VIP.`;

      await notify(u._id, "👑 VIP renewal reminder", text);
      stats.reminded++;
    }

    console.log(
      `VIP job: ${stats.renewed} renewed, ${stats.ended} ended, ${stats.reminded} reminded`
    );

    return { ...stats, message: "Auto-renewal process completed" };
  } catch (error) {
    console.error("Error in auto-renewal process:", error);
    throw error;
  }
};

// Function to add coins to a user (for testing)
const addCoins = async (userid, amount = 20) => {
  try {
    console.log("Adding coins to user:", userid, "amount:", amount);
    
    const user = await userdb.findOne({ _id: userid }).exec();
    
    if (!user) {
      console.log("User not found:", userid);
      return {
        ok: false,
        message: "User not found"
      };
    }

    console.log("User found, current balance:", user.coinBalance);
    
    user.coinBalance = (user.coinBalance || 0) + amount;
    await user.save();

    console.log("New balance after adding coins:", user.coinBalance);

    return {
      ok: true,
      message: `Added ${amount} coins to user`,
      newBalance: user.coinBalance
    };

  } catch (error) {
    console.error("Error adding coins:", error);
    return {
      ok: false,
      message: "Failed to add coins",
      error: error.message
    };
  }
};

module.exports = {
  processAutoRenewal,
  addCoins
};
