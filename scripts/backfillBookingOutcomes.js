const mongoose = require("mongoose");
require("dotenv").config();

const requestdb = require("../Creators/requsts");
const outcomedb = require("../Creators/bookingOutcome");
const { resolveCreatorUserId } = require("../utiils/requestActor");

const DAY = 24 * 60 * 60 * 1000;

// Pending requests expire ~24h after creation. Accepted ones expire 10/20 days
// after ACCEPTANCE, so expiresAt - createdAt is far larger. That tells them apart.
const wasAcceptedBeforeExpiring = (r) => {
  if (!r.expiresAt || !r.createdAt) return false;
  return new Date(r.expiresAt) - new Date(r.createdAt) > 2 * DAY;
};

const run = async () => {
  await mongoose.connect(process.env.DB || process.env.MONGODB_URI);
  console.log("Connected");

  const rows = await requestdb
    .find({
      status: { $in: ["completed", "expired"] },
      type: { $not: /fan call/i },
    })
    .lean();

  let done = 0, skipped = 0;

  for (const r of rows) {
    let outcome = null;
    let at = r.updatedAt || r.createdAt;

    if (r.status === "completed") {
      outcome = "completed";
    } else if (r.status === "expired" && wasAcceptedBeforeExpiring(r)) {
      outcome = "expired_no_show";
      at = r.expiresAt;
    }
    if (!outcome) { skipped++; continue; }

    const creatorUserId = await resolveCreatorUserId(r.creator_portfolio_id);
    if (!creatorUserId) { skipped++; continue; }

    await outcomedb.updateOne(
      { requestId: String(r._id) },
      {
        $setOnInsert: {
          requestId: String(r._id),
          creatorUserId: String(creatorUserId),
          fanUserId: String(r.userid || ""),
          type: r.type || "",
          outcome,
          source: "backfill",
          at: new Date(at),
        },
      },
      { upsert: true }
    );
    done++;
  }

  console.log(`Backfill done. Recorded: ${done}, skipped: ${skipped}`);
  await mongoose.disconnect();
};

run().catch((e) => { console.error(e); process.exit(1); });