const outcomedb = require("../Creators/bookingOutcome");
const { resolveCreatorUserId } = require("./requestActor");

// Never throws: a stats failure must never break a refund or a payment.
// $setOnInsert + unique requestId = safe to call twice, first outcome wins.
const recordBookingOutcome = async (request, outcome, extra = {}) => {
  try {
    if (!request) return;
    if ((request.type || "").toLowerCase().includes("fan call")) return; // fan calls excluded

    const creatorUserId = await resolveCreatorUserId(request.creator_portfolio_id);
    if (!creatorUserId) return;

    await outcomedb.updateOne(
      { requestId: String(request._id) },
      {
        $setOnInsert: {
          requestId: String(request._id),
          creatorUserId: String(creatorUserId),
          fanUserId: String(request.userid || ""),
          type: request.type || "",
          outcome,
          completedBy: extra.completedBy || undefined,
          source: extra.source || "live",
          at: extra.at || new Date(),
        },
      },
      { upsert: true }
    );
  } catch (err) {
    console.error("recordBookingOutcome failed:", err.message);
  }
};

module.exports = recordBookingOutcome;