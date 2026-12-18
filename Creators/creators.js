const mongoose = require("mongoose");
const Schema = mongoose.Schema;

const creatorfileschema = Schema({
  creatorfilelink: {
    type: String,
    required: false,
  },

  creatorfilepublicid: {
    type: String,
    required: false,
  },
});

const markertdata = new Schema(
  {
    userid: {
      type: String,
      required: true,
    },

 

    verify: {
      type: String,
      required: false,
    },

    name: {
      type: String,
      required: false,
    },

    age: {
      type: String,
      required: false,
    },

    location: {
      type: String,
      required: false,
    },

    state: {
  type: String,
  required: false,
},
tours: {
  type: [
    {
      city: { type: String, required: false },
      stateCode: { type: String, required: false },
     state: { type: String, required: false },
      countryCode: { type: String, required: true },
      startDate: { type: Date, required: true },
      endDate: { type: Date, required: true },
    }
  ],
  default: [],
},
city: {
  type: String,
  required: false,
},

locationChangedAt: {
  type: Date,
  default: null,
},

    price: {
      type: String,
      required: false,
    },

    duration: {
      type: String,
      required: false,
    },

   description: {
      type: String,
      required: false,
    },

   preferredLocation: {
      type: String,
      required: false,
      default: "",
    },

    // true = fans cannot change the preferred location when booking
    locationFixed: {
      type: Boolean,
      required: false,
      default: false,
    },

    gender: {
      type: String,
      required: false,
    },

    timeava: {
      type: [String],
      required: false,
    },

    daysava: {
      type: [String],
      required: false,
    },

    hosttype: {
      type: String,
      required: false,
    },
    views: {
      type: [String],
      default: [],
    },
    // Anonymous/guest profile visits — can't be deduped by identity, so this
    // is a simple running counter. Purely informational: never contributes
    // to ranking, unlike `views` above (unique logged-in visitors).
    nonUserViews: {
      type: Number,
      default: 0,
    },
    lastNotificationView: {
      type: Number,
      default: 0,
    },
    // Per-month visit tracking, keyed "YYYY-MM". Informational only (never ranking).
    // monthlyViewers: { "2026-11": ["userId", ...] }  (unique logged-in visitors that month)
    monthlyViewers: {
      type: Schema.Types.Mixed,
      default: {},
    },
    // monthlyNonUserViews: { "2026-11": 12 }  (guest visits that month)
    monthlyNonUserViews: {
      type: Schema.Types.Mixed,
      default: {},
    },
    // Ranking (written nightly by jobs/creatorRankingJob.js)
    rankScore: { type: Number, default: 0, index: true },
    rankBoost: { type: Number, default: 0 },
    rankStats: { type: Schema.Types.Mixed, default: {} },
    rankUpdatedAt: { type: Date },
    
    followers: {
      type: [String],
      default: [],
    },
     earnings: {
      type: Number,
      default: 0,
    },

    exclusiveContentEnabled: {
      type: Boolean,
      default: true,
    },

    creatorfiles: [creatorfileschema],
  },
  { timestamps: true }
);

module.exports = mongoose.model("Creator", markertdata);
