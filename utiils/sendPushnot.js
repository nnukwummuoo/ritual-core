let userdb = require("../Creators/userdb");
let webpush = require("web-push");
let vapikey = require("./webpushKeys");
let pushdb = require("../Creators/pushnotifydb");

const pushmessage = async (userid, message, icon, options = {}) => {
  let online = await userdb.findOne({ _id: userid }).exec();
  let subinfo = await pushdb.findOne({ userid: userid }).exec();


  if (online) {
   // W3C Declarative Web Push payload (Safari 18.4+ / Firefox render this natively,
    // Chrome and older browsers pass it to the service worker, which unwraps it)
    const SITE_ORIGIN = (process.env.SITE_URL || "https://mmeko.com").replace(/\/$/, "");
    const abs = (p) => (/^https?:\/\//i.test(p || "") ? p : `${SITE_ORIGIN}${(p || "/").startsWith("/") ? "" : "/"}${p || "/"}`);
    const pushType = options.type || "notification";
    let datasend = JSON.stringify({
      web_push: 8030,
      notification: {
        title: options.title || "Mmeko",
        navigate: abs(options.url || "/"),
        body: message,
        icon: abs(options.icon || icon || "/icons/m-logo.png"),
        badge: abs("/icons/m-logo.png"),
        tag: `mmeko-${pushType}-${Date.now()}`,
        silent: false,
        data: { type: pushType, userid: String(userid) },
      },
    });
    

   let pushOptions = {
  TTL: 604800, // 7 days instead of 172800 (2 days)
  urgency: "high",
};

    webpush.setVapidDetails(
      "mailto:noreply.mmeko@gmail.com",
      vapikey.PublicKey,
      vapikey.PrivateKey
    );

    if (subinfo && subinfo.subinfo) {
      try {
        let subscription;
        
        // Handle both string and object formats
        if (typeof subinfo.subinfo === 'string') {
          subscription = JSON.parse(subinfo.subinfo);
        } else if (typeof subinfo.subinfo === 'object') {
          subscription = subinfo.subinfo;
        } else {
          console.error("Invalid subscription data type for user:", userid);
          await pushdb.deleteOne({ userid: userid }).exec();
          return;
        }
        
        // Validate subscription data
        if (!subscription || !subscription.endpoint) {
          console.error("Invalid subscription data for user:", userid);
          await pushdb.deleteOne({ userid: userid }).exec();
          return;
        }
        
        
        await webpush.sendNotification(subscription, datasend, pushOptions);
      } catch (err) {
        console.error("Error sending push notification:", {
          userid: userid,
          statusCode: err.statusCode,
          body: err.body,
          message: err.message,
          name: err.name
        });

        if (err.statusCode === 410 || err.statusCode === 404) {
          await pushdb.deleteOne({ userid: userid }).exec();
        }
      }
    }
  }
};

// Enhanced push notification functions for different types
const pushActivityNotification = async (userid, message, activityType = "activity") => {
  await pushmessage(userid, message, "/icons/m-logo.png", {
    title: "New Activity",
    type: "activity",
    url: "/notifications",
    icon: "/icons/m-logo.png"
  });
};

const pushMessageNotification = async (userid, message, senderName = "Someone") => {
  await pushmessage(userid, message, "/icons/m-logo.png", {
    title: `Message from ${senderName}`,
    type: "message",
    url: "/message",
    icon: "/icons/m-logo.png"
  });
};

const pushSupportNotification = async (userid, message) => {
  await pushmessage(userid, message, "/icons/m-logo.png", {
    title: "Chat Support",
    type: "support",
    url: "/message/supportchat",
    icon: "/icons/m-logo.png"
  });
};

// `adminType` is kept as the 3rd param for backward compatibility with every
// existing call site (support chat replies, verification approvals/rejections,
// report handling, etc.) — none of those pass `options`, so they keep getting
// exactly the current "MMEKO SUPPORT" / support-chat push, unchanged.
// Admin broadcast notifications (sent from the Notifications tab) pass
// `options.title`/`options.url` so the push bar shows the real notification
// title and opens the right page instead of the support chat.
const pushAdminNotification = async (userid, message, adminType = "admin", options = {}) => {
  await pushmessage(userid, message, "/icons/m-logo.png", {
    title: options.title || "MMEKO SUPPORT",
    type: options.type || "support",
    url: options.url || "/message/supportchat",
    icon: "/icons/m-logo.png"
  });
};

module.exports = {
  pushmessage,
  pushActivityNotification,
  pushMessageNotification,
  pushSupportNotification,
  pushAdminNotification
};
