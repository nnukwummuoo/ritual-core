// Builds permanent-looking, but time-limited and signed, URLs for verification photos.
//
// Stored links are either raw Storj URLs (private) or signed URLs that expire. The files
// never expire, and /api/image/view streams them with the server's own credentials,
// so the frontend is handed that proxy URL. For the verification bucket the proxy URL
// is signed (HMAC) and expires, so a link cannot be guessed, shared for long, or built by hand.

const crypto = require("crypto");

const BUCKET = process.env.STORJ_BUCKET_CREATOR_APPLICATION || "creator-application";
const TTL_SECONDS = 30 * 60;

const secret = () => process.env.ACCESS_TOKEN_SECRET || "";

const sign = (publicId, bucket, exp) =>
  crypto.createHmac("sha256", secret()).update(`${bucket}|${publicId}|${exp}`).digest("hex");

const isProtectedBucket = (bucket) =>
  !!bucket && (String(bucket) === BUCKET || String(bucket) === "creator-application");

const hasValidSignature = (publicId, bucket, exp, sig) => {
  const e = Number(exp);
  if (!publicId || !sig || !secret() || !Number.isFinite(e)) return false;
  if (e < Math.floor(Date.now() / 1000)) return false;
  try {
    const expected = Buffer.from(sign(String(publicId), String(bucket), e), "hex");
    const given = Buffer.from(String(sig), "hex");
    return given.length === expected.length && crypto.timingSafeEqual(given, expected);
  } catch {
    return false;
  }
};

const proxyUrl = (req, publicId) => {
  const base = `${req.protocol}://${req.get("host")}`;
  const exp = Math.floor(Date.now() / 1000) + TTL_SECONDS;
  const sig = sign(publicId, BUCKET, exp);
  return `${base}/api/image/view?publicId=${encodeURIComponent(publicId)}&bucket=${encodeURIComponent(BUCKET)}&exp=${exp}&sig=${sig}`;
};

// Accepts a mongoose document or a plain object; never mutates it, never saves.
const withStablePhotoLinks = (doc, req) => {
  if (!doc) return doc;
  const obj = typeof doc.toObject === "function" ? doc.toObject() : { ...doc };

  const idKey = obj.idPhotofile?.idPhotofilepublicid;
  if (idKey) {
    obj.idPhotofile = { ...obj.idPhotofile, idPhotofilelink: proxyUrl(req, idKey) };
  }

  const holdingKey = obj.holdingIdPhotofile?.holdingIdPhotofilepublicid;
  if (holdingKey) {
    obj.holdingIdPhotofile = { ...obj.holdingIdPhotofile, holdingIdPhotofilelink: proxyUrl(req, holdingKey) };
  }

  return obj;
};

module.exports = { withStablePhotoLinks, isProtectedBucket, hasValidSignature };