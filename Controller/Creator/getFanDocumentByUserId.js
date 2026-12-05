let documentdb = require("../../Creators/document");
let userdb = require("../../Creators/userdb");
const Creator = require("../../Creators/creators");
const Requests = require("../../Creators/requsts");
const { withStablePhotoLinks } = require("../../utiils/verificationPhotoUrls");

// A creator may see a fan's ID only while a booking from that fan is still open.
const OPEN_STATUSES = ["pending", "accepted"];

const canViewFanDocument = async (viewerId, fanId, isAdmin) => {
  if (isAdmin) return "admin";
  if (String(viewerId) === String(fanId)) return "self";

  const portfolios = await Creator.find({ userid: String(viewerId) }).select("_id").lean();
  if (!portfolios.length) return null;

  const portfolioIds = portfolios.map((p) => String(p._id));
  const open = await Requests.exists({
    userid: String(fanId),
    creator_portfolio_id: { $in: portfolioIds },
    status: { $in: OPEN_STATUSES },
  });
  return open ? "creator" : null;
};

const getFanDocumentByUserId = async (req, res) => {
  try {
    const { userid } = req.params;

    const access = await canViewFanDocument(req.userId, userid, req.isAdmin);
    if (!access) {
      return res.status(403).json({ ok: false, message: "You do not have access to this document." });
    }

    const doc = await documentdb.findOne({
      userid: userid,
      fan_submission: true,
    }).exec();

    if (!doc) {
      return res.status(404).json({ ok: false, message: "No verification document found" });
    }

    const linked = withStablePhotoLinks(doc, req);

    // Creators only get the two photos, nothing else from the application
    if (access === "creator") {
      return res.status(200).json({
        ok: true,
        document: {
          idPhotofile: { idPhotofilelink: linked.idPhotofile?.idPhotofilelink },
          holdingIdPhotofile: { holdingIdPhotofilelink: linked.holdingIdPhotofile?.holdingIdPhotofilelink },
        },
      });
    }

    const user = await userdb.findById(doc.userid).exec();
    return res.status(200).json({
      ok: true,
      document: {
        ...linked,
        firstname: doc.firstname || user?.firstname || "",
        lastname: doc.lastname || user?.lastname || "",
        username: user?.username || "",
        photolink: user?.photolink || "",
      },
    });
  } catch (err) {
    return res.status(500).json({ ok: false, message: `${err.message}!` });
  }
};

module.exports = getFanDocumentByUserId;