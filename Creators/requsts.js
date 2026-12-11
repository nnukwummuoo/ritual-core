const mongoose = require("mongoose");
const Scheme = mongoose.Schema;

const markertdata = new Scheme(
  {
    creator_portfolio_id: {
      type: String,
      required: true,
    },

    type: {
      type: String,
      required: false,
    },

    time: {
      type: String,
      required: false,
    },

   place: {
      type: String,
      required: false,
    },

    // Snapshot of the creator's preferred location when the request was made,
    // and whether the fan replaced it with their own.
    creatorPlace: {
      type: String,
      required: false,
      default: "",
    },
    placeChanged: {
      type: Boolean,
      required: false,
      default: false,
    },

    locationFixed: {
      type: Boolean,
      required: false,
      default: false,
    },

    userid: {
      type: String,
      required: true,
    },

    status: {
      type: String,
      require: false,
      default: "pending",
    },

    date: {
      type: String,
      required: false,
    },
    price: {
      type: Number,
      required: false,
    },
    expiresAt: {
      type: Date,
      required: false,
    },
    sessionEndAt: {
  type: Date,
  required: false,
},
sessionNotified: {
  type: Boolean,
  default: false,
},
startNotified: {
  type: Boolean,
  default: false,
},
bookingRef: {
  type: String,
  required: false,
  unique: true,
  sparse: true, // lets existing/older bookings without one coexist
},
creatorMarkedComplete: {
  type: Boolean,
  default: false,
},
creatorMarkedCompleteAt: {
  type: Date,
  required: false,
},
  },
  { timestamps: true }
);

module.exports = mongoose.model("Requests", markertdata);
