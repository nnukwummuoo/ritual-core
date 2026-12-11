// const {connectdatabase, client} = require('../../config/connectDB');
// const sdk = require("node-appwrite");
const messagedb = require("../../Creators/message");
const userdb = require("../../Creators/userdb");
const completedb = require("../../Creators/usercomplete");
const creators = require("../../Creators/creators");

const getcurrentChat = async (req, res) => {
  const userid = req.body.creator_portfolio_id; // This is the target user ID (the person we're chatting with)
  const clientid = req.body.clientid; // This is the current user ID (the person logged in)

  const mychat = req.body.mychat;


  if (!userid) {
    return res.status(400).json({ ok: false, message: "user Id invalid!!" });
  }

  if (!clientid) {
    return res.status(400).json({ ok: false, message: "client Id invalid!!" });
  }

  try {
    let chatInfo = {};

    let clientinfo = await userdb.findOne({ _id: userid }).exec();

    if (clientinfo) {
      let photos = await completedb
        .findOne({ useraccountId: clientinfo._id })
        .exec();

      let image = "";
      if (photos?.photoLink) {
        image = photos?.photoLink || "";
      }

      let username = "";
      if (clientinfo.username) {
        username = clientinfo.username;
      } else {
        username = `${clientinfo.firstname} ${clientinfo.lastname}`;
      }

      chatInfo.name = username;
      chatInfo.photolink = image;
      chatInfo.value = "client";
      chatInfo.id = clientinfo._id;
      chatInfo.firstname = clientinfo.firstname;

    } else {
      return res.status(404).json({ ok: false, message: "Target user not found" });
    }

    // console.log("this is chatinfo "+chatInfo)
    //    let Chats = await data.databar.listDocuments(data.dataid,data.msgCol,[sdk.Query.limit(200), sdk.Query.and([
    //     sdk.Query.or([sdk.Query.equal("toid",[userid]), sdk.Query.equal("toid",[clientid])]),
    //     sdk.Query.or([sdk.Query.equal("fromid",[userid]), sdk.Query.equal("fromid",[clientid])])
    //    ])])


    // Calculate date for 60 days ago
    // Note: dates are stored as string timestamps
    const sixtyDaysAgo = Date.now() - (60 * 24 * 60 * 60 * 1000);
    const dateLimit = sixtyDaysAgo.toString();

    // OPTIMIZED: Use MongoDB query to directly fetch messages between users
    // Fetch messages from the last 60 days
    let Chats = await messagedb.find({
      $or: [
        { toid: userid, fromid: clientid },
        { fromid: userid, toid: clientid }
      ],
      date: { $gte: dateLimit }
    })
      .sort({ date: -1 }) // Sort by date descending (newest first)
      .exec();


    if (!Chats[0]) {
      return res
        .status(200)
        .json({ ok: true, message: `user host empty`, chats: [], chatInfo });
    }

    // Mark unread messages as read (batch update for better performance)
    let unviewing = Chats.filter((value) => {
      return value.notify === true && String(value.toid) === String(clientid);
    });

    // Mark everything the other person sent me as SEEN (persisted)
    const seenResult = await messagedb.updateMany(
      { fromid: userid, toid: clientid, seen: { $ne: true } },
      { $set: { seen: true, seenAt: Date.now().toString(), notify: false } }
    );

    // Tell the sender in real time that I opened the chat
    if (seenResult.modifiedCount > 0) {
      const io = req.app.get("io");
      if (io) {
        io.to(`user_${userid}`).emit("messages_seen", { readerId: String(clientid) });
      }
    }

    if (unviewing.length > 0) {
      // OPTIMIZED: Batch update instead of individual saves
      await messagedb.updateMany(
        {
          _id: { $in: unviewing.map(msg => msg._id) },
          notify: true,
          toid: clientid
        },
        { $set: { notify: false } }
      );
    }

    // OPTIMIZED: Get all unique sender IDs to fetch user info in batch
    let senderIds = [...new Set(Chats.map(msg => msg.fromid))];

    // OPTIMIZED: Batch fetch all user info and photos
    let [allUsers, allPhotos] = await Promise.all([
      userdb.find({ _id: { $in: senderIds } }).exec(),
      completedb.find({ useraccountId: { $in: senderIds } }).exec()
    ]);

    // Create lookup maps for O(1) access
    let userMap = {};
    let photoMap = {};

    allUsers.forEach(user => {
      userMap[user._id] = user;
    });

    allPhotos.forEach(photo => {
      photoMap[photo.useraccountId] = photo;
    });


    // OPTIMIZED: Process messages with cached data
    let Listchat = Chats.map((message) => {
      let senderInfo = userMap[message.fromid];
      let senderPhoto = photoMap[message.fromid];

      if (senderInfo) {
        const isVip = senderInfo.isVip || false;
        const vipEndDate = senderInfo.vipEndDate;
        const isVipActive = isVip && vipEndDate && new Date(vipEndDate) > new Date();



        // SECURITY: Check if message is PPV and locked
        let messageContent = message.content;
        let messageFiles = message.files || [];
        let isLocked = false;

        if (message.isPPV) {
          // Check if user is sender or has unlocked
          // clientid is the current user requesting the chat
          const isSender = String(message.fromid) === String(clientid);
          const isUnlocked = message.unlockedBy && message.unlockedBy.includes(clientid);

          if (!isSender && !isUnlocked) {
            isLocked = true;
            messageContent = "LOCKED_MESSAGE"; // Placeholder
            messageFiles = []; // Hide files
          }
        }

        return {
          id: message.fromid,
          content: messageContent,
          date: message.date,
          name: senderInfo.firstname,
          photolink: senderPhoto?.photoLink || "",
          client: message.client,
          coin: message.coin || false,
          files: messageFiles,
          fileCount: message.fileCount || 0,
          isVip: senderInfo.isVip || false,
          vipStartDate: senderInfo.vipStartDate,
          vipEndDate: senderInfo.vipEndDate,
          // PPV Fields
          isPPV: message.isPPV || false,
          ppvPrice: message.ppvPrice || 0,
         isLocked: isLocked,
          // single check stays until this is true (legacy read messages count as seen)
          seen: message.seen === true || message.notify === false,
          // creator side: did the receiver buy this PPV?
          ppvPurchased: !!(
            message.isPPV &&
            (message.unlockedBy || []).map(String).includes(String(message.toid))
          ),
          _id: message._id
        };
      }
      return null;
    }).filter(Boolean); // Remove null entries

    // Sort messages chronologically (oldest first for display)
    let allchat = Listchat.sort((a, b) => {
      return Number(a.date) - Number(b.date);
    });


    return res.status(200).json({
      ok: true,
      message: `Chat fetched successfully`,
      chats: allchat,
      chatInfo,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, message: `${err.message}!` });
  }
};

module.exports = getcurrentChat;
