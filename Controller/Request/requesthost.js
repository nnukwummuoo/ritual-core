const requestdb = require("../../Creators/requsts")
const userdb = require("../../Creators/userdb")
const creatordb = require("../../Creators/creators")
const historydb = require("../../Creators/mainbalance")
const admindb = require("../../Creators/admindb")
const blockdb = require("../../Creators/BlockedDB")
let sendEmail = require("../../utiils/sendEmailnot")
let { pushActivityNotification } = require("../../utiils/sendPushnot")
const crypto = require("crypto")

// Generates a short, human-friendly unique booking reference (e.g. MMK-7F3K9QZ2)
// and retries on the astronomically unlikely chance of a collision.
async function generateBookingRef() {
  const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I to avoid confusion
  for (let attempt = 0; attempt < 5; attempt++) {
    let code = "";
    const bytes = crypto.randomBytes(8);
    for (let i = 0; i < 8; i++) code += ALPHABET[bytes[i] % ALPHABET.length];
    const ref = `MMK-${code}`;
    const existing = await requestdb.findOne({ bookingRef: ref }).exec();
    if (!existing) return ref;
  }
  // Fallback: astronomically unlikely to be reached, but guarantees uniqueness
  return `MMK-${Date.now().toString(36).toUpperCase()}`;
}

const createLike = async (req, res) => {

    // The booking fan is always the logged-in user, never whatever the body claims
    const userid = String(req.userId || "");
    let creator_portfolio_id = req.body.creator_portfolio_id;
    const time = req.body.time
    const place = req.body.place
    const date = req.body.date

    if (!userid || !creator_portfolio_id) {
        return res.status(400).json({ "ok": false, 'message': 'user Id invalid!!' })
    }

    try {
        const user = await userdb.findOne({ _id: userid }).exec()

        if (!user) {
            return res.status(404).json({ "ok": false, 'message': 'User not found' })
        }

if (user.banned === true) {
            return res.status(403).json({ "ok": false, 'message': 'Your account can\'t do this' })
        }

        // Server-side fan verification — the popup on the site is only a courtesy
        if (user.fan_verified !== true) {
            return res.status(403).json({
                "ok": false,
                "code": "FAN_NOT_VERIFIED",
                'message': 'Please verify your account before sending a request.'
            })
        }

        let creatoremail = await creatordb.findOne({ _id: creator_portfolio_id }).exec()

        if (!creatoremail) {
            return res.status(404).json({ "ok": false, 'message': 'Creator not found' })
        }

       if (String(creatoremail.userid) === userid) {
            return res.status(400).json({ "ok": false, 'message': 'You cannot book yourself' })
        }

        // Creator side: banned account, or either of you blocked the other
        const creatorUser = await userdb.findById(creatoremail.userid).select("banned").lean()
        if (!creatorUser || creatorUser.banned === true) {
            return res.status(400).json({ "ok": false, 'message': 'This creator is not accepting requests right now' })
        }

        const isBlocked = await blockdb.findOne({
            $or: [
                { userid: userid, blocked_userid: String(creatoremail.userid) },
                { userid: String(creatoremail.userid), blocked_userid: userid },
            ],
        }).lean()
        if (isBlocked) {
            return res.status(403).json({ "ok": false, 'message': 'You can\'t send a request to this creator' })
        }

        // Price and service type always come from the creator's own record
        const type = creatoremail.hosttype
        const creatorprice = parseFloat(creatoremail.price)

        if (!type || !Number.isFinite(creatorprice) || creatorprice < 0) {
            return res.status(400).json({ "ok": false, 'message': 'This creator is not accepting requests right now' })
        }

        const normalizedType = (type || "").toLowerCase().trim();

        // Date and time must be real, and the date must be upcoming (a day of slack for time zones)
        const parsedDate = new Date(date)
        const dayMs = 24 * 60 * 60 * 1000
        if (
            !date || Number.isNaN(parsedDate.getTime()) ||
            parsedDate.getTime() < Date.now() - dayMs ||
            parsedDate.getTime() > Date.now() + 60 * dayMs ||
            !String(time || "").trim()
        ) {
            return res.status(400).json({ "ok": false, 'message': 'Please choose a valid upcoming date and time' })
        }

        // Gold is held for Fan meet and Fan date only (calls are billed per minute)
        if (normalizedType !== "private show" && !normalizedType.includes("fan call")) {

            // One atomic step: only succeeds if the balance covers the price right now
            const bal = { $convert: { input: "$balance", to: "double", onError: 0, onNull: 0 } }
            const pen = { $convert: { input: "$pending", to: "double", onError: 0, onNull: 0 } }

            const held = await userdb.findOneAndUpdate(
                { _id: userid, $expr: { $gte: [bal, creatorprice] } },
                [{
                    $set: {
                        balance: { $toString: { $subtract: [bal, creatorprice] } },
                        pending: { $toString: { $add: [pen, creatorprice] } }
                    }
                }],
                { new: true }
            ).exec()

            if (!held) {
                return res.status(400).json({ "ok": false, 'message': 'insuffciate balance!!' })
            }

            await historydb.create({
                userid,
                details: "Creator request pending",
                spent: `${creatorprice}`,
               income: "0",
                date: `${Date.now().toString()}`
            })
        } else if (normalizedType.includes("fan call")) {
            // Nothing is held for calls (they're billed per minute), but the fan
            // must be able to afford at least the first minute
            const currentBalance = parseFloat(user.balance) || 0
            if (currentBalance < creatorprice) {
                return res.status(400).json({ "ok": false, 'message': 'insuffciate balance!!' })
            }
        }


        //console.log("user balance "+userbalance)

        await sendEmail(creatoremail.userid, "Accept appointment")
        await pushActivityNotification(creatoremail.userid, "New request received", "request")

        // IMPORTANT: Pending requests expire in 23 hours 14 minutes
        // After acceptance, they get extended based on type (10 days for Fan Call, 20 days for others)
        const bookingRef = await generateBookingRef();

      const creatorPlace = String(creatoremail.preferredLocation || "").trim()
        const isLocationFixed =
            creatoremail.locationFixed === true && !!creatorPlace && !normalizedType.includes("fan call")
        // If the creator fixed the location, always use it, whatever the client sent.
        const finalPlace = isLocationFixed ? creatorPlace : String(place || "").trim()
        const placeChanged =
            !!creatorPlace && !!finalPlace &&
            finalPlace.toLowerCase() !== creatorPlace.toLowerCase()

        let requests = {
            userid,
            creator_portfolio_id,
            type,
            place: finalPlace,
            creatorPlace,
            placeChanged,
            locationFixed: isLocationFixed,
            time,
            status: "request",
            date,
            price: creatorprice,
            bookingRef,
            expiresAt: new Date(Date.now() + (23 * 60 * 60 * 1000) + (14 * 60 * 1000)) // 23h 14m for pending requests
        }

        const request = await requestdb.create(requests)

        // Get user details for notification (user already fetched above)
        const creator = await creatordb.findOne({ _id: creator_portfolio_id }).exec()

        // Create database notification for creator
        if (user && creator) {
            const hostType = type || "Fan meet"
            const userName = user.firstname && user.lastname
                ? `${user.firstname} ${user.lastname}`
                : user.firstname || user.username || 'Unknown User'

            await admindb.create({
                userid: creator.userid,
                message: `New ${hostType.toLowerCase()} request from ${userName}`,
                seen: false
            })

            // Create database notification for fan
            const creatorName = creator.firstname && creator.lastname
                ? `${creator.firstname} ${creator.lastname}`
                : creator.firstname || creator.name || 'Unknown Creator'

            await admindb.create({
                userid: userid,
                message: `${hostType} request sent to ${creatorName}`,
                seen: false
            })
        }

        return res.status(200).json({ "ok": true, "message": ` Success` })


    } catch (err) {
        return res.status(500).json({ "ok": false, 'message': `${err.message}!` });
    }
}

module.exports = createLike