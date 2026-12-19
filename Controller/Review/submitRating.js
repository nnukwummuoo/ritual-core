const reviewdb = require("../../Creators/review");
const userdb = require("../../Creators/userdb");
const creatorsdb = require("../../Creators/creators");
const admindb = require("../../Creators/admindb");
const { pushmessage } = require("../../utiils/sendPushnot");
const mongoose = require("mongoose");
const requestdb = require("../../Creators/requsts");
const { resolveCreatorUserId } = require("../../utiils/requestActor");
const { getViewer, canViewVipContent } = require("../../utiils/viewerAccess");

// Submit a rating and feedback for a completed request
// Can be fan rating creator OR creator rating fan
exports.submitRating = async (req, res) => {
  const { requestId, creatorId, fanId, rating, feedback, hostType, ratingType } = req.body;

  
  try {
    // Validate required fields
    if (!requestId || !creatorId || !fanId || !rating || !feedback || !ratingType) {
      console.log('❌ [submitRating] Missing required fields:', {
        requestId: !!requestId,
        creatorId: !!creatorId,
        fanId: !!fanId,
        rating: !!rating,
        feedback: !!feedback,
        ratingType: !!ratingType
      });
      return res.status(400).json({
        ok: false,
        message: "Missing required fields: requestId, creatorId, fanId, rating, feedback, ratingType"
      });
    }

    // Validate ratingType
    if (!['fan-to-creator', 'creator-to-fan'].includes(ratingType)) {
      return res.status(400).json({
        ok: false,
        message: "ratingType must be either 'fan-to-creator' or 'creator-to-fan'"
      });
    }

    // Validate rating range
    if (rating < 1 || rating > 5) {
      return res.status(400).json({
        ok: false,
        message: "Rating must be between 1 and 5"
      });
    }

    // ── Server-side rules: only the two people on a COMPLETED booking can review it ──
    const me = String(req.userId || "");
    if (!mongoose.isValidObjectId(requestId)) {
      return res.status(400).json({ ok: false, message: "Invalid request" });
    }
    const bookingRequest = await requestdb.findById(requestId).lean();
    if (!bookingRequest) {
      return res.status(404).json({ ok: false, message: "Booking not found" });
    }
    if (bookingRequest.status !== "completed") {
      return res.status(400).json({
        ok: false,
        message: "You can only leave a review after the booking is completed."
      });
    }

    const bookingFanId = String(bookingRequest.userid);
    const bookingCreatorUserId = await resolveCreatorUserId(bookingRequest.creator_portfolio_id);
    const bodyCreatorUserId = await resolveCreatorUserId(creatorId);

    // The ids sent by the browser must be the real people on this booking
    if (String(fanId) !== bookingFanId || bodyCreatorUserId !== bookingCreatorUserId) {
      return res.status(403).json({ ok: false, message: "This review does not match the booking." });
    }

    // And the logged-in user must be the one actually writing it
    const allowed =
      ratingType === "fan-to-creator" ? me === bookingFanId : me === bookingCreatorUserId;
    if (!allowed) {
      return res.status(403).json({
        ok: false,
        message: "You can only review a booking you took part in."
      });
    }

    // Check if rating already exists for this request and rating type
    const existingRating = await reviewdb.findOne({ requestId, ratingType });
    if (existingRating) {
      return res.status(400).json({
        ok: false,
        message: `Rating already submitted for this request (${ratingType})`
      });
    }

    // Get user details based on rating type
    let raterUser, ratedUser;
    if (ratingType === 'fan-to-creator') {
      // Fan is rating creator
      console.log('🔍 [submitRating] Fan rating creator - looking up users:', { fanId, creatorId });
      raterUser = await userdb.findOne({ _id: fanId });
      // Try creators collection first, then users collection
      const creatorInCreators = await creatorsdb.findOne({ _id: creatorId });
      if (creatorInCreators) {
        console.log('✅ [submitRating] Creator found in creators collection');
        // Get the creator from userdb to get proper name fields
        ratedUser = await userdb.findOne({ _id: creatorId });
        if (ratedUser) {
          console.log('✅ [submitRating] Creator also found in users collection with name fields');
        } else {
          console.log('⚠️ [submitRating] Creator not found in users collection, using creators collection data');
          ratedUser = creatorInCreators;
        }
      } else {
        ratedUser = await userdb.findOne({ _id: creatorId });
        if (ratedUser) {
          console.log('✅ [submitRating] Creator found in users collection only');
        }
      }
      if (!raterUser) {
        console.log('❌ [submitRating] Fan not found:', fanId);
        return res.status(404).json({
          ok: false,
          message: "Fan not found"
        });
      }
      if (!ratedUser) {
        console.log('❌ [submitRating] Creator not found:', creatorId);
        return res.status(404).json({
          ok: false,
          message: "Creator not found"
        });
      }
    } else {
      // Creator is rating fan
      console.log('🔍 [submitRating] Creator rating fan - looking up users:', { creatorId, fanId });
      // Try creators collection first, then users collection
      const creatorInCreators = await creatorsdb.findOne({ _id: creatorId });
      if (creatorInCreators) {
        console.log('✅ [submitRating] Creator found in creators collection');
        // Get the creator from userdb to get proper name fields
        raterUser = await userdb.findOne({ _id: creatorId });
        if (raterUser) {
          console.log('✅ [submitRating] Creator also found in users collection with name fields');
        } else {
          console.log('⚠️ [submitRating] Creator not found in users collection, using creators collection data');
          raterUser = creatorInCreators;
        }
      } else {
        raterUser = await userdb.findOne({ _id: creatorId });
        if (raterUser) {
          console.log('✅ [submitRating] Creator found in users collection only');
        }
      }
      ratedUser = await userdb.findOne({ _id: fanId });
      if (!raterUser) {
        console.log('❌ [submitRating] Creator not found:', creatorId);
        return res.status(404).json({
          ok: false,
          message: "Creator not found"
        });
      }
      if (!ratedUser) {
        console.log('❌ [submitRating] Fan not found:', fanId);
        return res.status(404).json({
          ok: false,
          message: "Fan not found"
        });
      }
    }

    console.log('✅ [submitRating] Users found:', {
      raterUser: raterUser ? { 
        id: raterUser._id, 
        name: `${raterUser.firstname || raterUser.creatorname || raterUser.name || ''} ${raterUser.lastname || ''}`.trim(),
        collection: raterUser.creatorname || raterUser.name ? 'creators' : 'users',
        rawFields: { firstname: raterUser.firstname, creatorname: raterUser.creatorname, name: raterUser.name, lastname: raterUser.lastname }
      } : 'null',
      ratedUser: ratedUser ? { 
        id: ratedUser._id, 
        name: `${ratedUser.firstname || ratedUser.creatorname || ratedUser.name || ''} ${ratedUser.lastname || ''}`.trim(),
        collection: ratedUser.creatorname || ratedUser.name ? 'creators' : 'users',
        rawFields: { firstname: ratedUser.firstname, creatorname: ratedUser.creatorname, name: ratedUser.name, lastname: ratedUser.lastname }
      } : 'null'
    });

    // Create the rating record with dynamic fields based on rating type
    const ratingData = {
      requestId,
      creatorId,
       creatorUserId: ratingType === 'fan-to-creator' ? String(await resolveCreatorUserId(creatorId)) : "",
      fanId,
      ratingType,
      rating,
      feedback,
      hostType: hostType || "Fan Meet",
      createdAt: new Date(),
      updatedAt: new Date()
    };

    // Add user details based on rating type (handle both users and creators collections)
    if (ratingType === 'fan-to-creator') {
      // Fan rating creator
      ratingData.fanName = `${raterUser.firstname || raterUser.creatorname || raterUser.name || ''} ${raterUser.lastname || ''}`.trim();
      ratingData.fanUsername = raterUser.username || raterUser.username || "";
      ratingData.fanPhoto = raterUser.photolink || "";
      ratingData.fanIsVip = raterUser.isVip || false;
      ratingData.fanVipEndDate = raterUser.vipEndDate || null;
      ratingData.creatorName = `${ratedUser.firstname || ratedUser.creatorname || ratedUser.name || ''} ${ratedUser.lastname || ''}`.trim();
      ratingData.creatorUsername = ratedUser.username || ratedUser.username || "";
      ratingData.creatorPhoto = ratedUser.photolink || "";
      ratingData.creatorIsVip = ratedUser.isVip || false;
      ratingData.creatorVipEndDate = ratedUser.vipEndDate || null;
    } else {
      // Creator rating fan
      ratingData.creatorName = `${raterUser.firstname || raterUser.creatorname || raterUser.name || ''} ${raterUser.lastname || ''}`.trim();
      ratingData.creatorUsername = raterUser.username || raterUser.username || "";
      ratingData.creatorPhoto = raterUser.photolink || "";
      ratingData.creatorIsVip = raterUser.isVip || false;
      ratingData.creatorVipEndDate = raterUser.vipEndDate || null;
      ratingData.fanName = `${ratedUser.firstname || ratedUser.creatorname || ratedUser.name || ''} ${ratedUser.lastname || ''}`.trim();
      ratingData.fanUsername = ratedUser.username || ratedUser.username || "";
      ratingData.fanPhoto = ratedUser.photolink || "";
      ratingData.fanIsVip = ratedUser.isVip || false;
      ratingData.fanVipEndDate = ratedUser.vipEndDate || null;
    }

    console.log('💾 [submitRating] Creating rating record with VIP data:', {
      ratingType,
      fanIsVip: ratingData.fanIsVip,
      fanVipEndDate: ratingData.fanVipEndDate,
      creatorIsVip: ratingData.creatorIsVip,
      creatorVipEndDate: ratingData.creatorVipEndDate,
      fanName: ratingData.fanName,
      creatorName: ratingData.creatorName
    });
    const savedRating = await reviewdb.create(ratingData);
    console.log('✅ [submitRating] Rating saved successfully with VIP data:', {
      id: savedRating._id,
      fanIsVip: savedRating.fanIsVip,
      creatorIsVip: savedRating.creatorIsVip
    });

    // Send notifications. Use the real USER ids (the request may hold the portfolio id),
    // and never let a notification problem fail a review that is already saved.
    try {
      const raterName = String(
        raterUser.firstname || raterUser.creatorname || raterUser.name || 'Someone'
      ).trim().split(/\s+/)[0];
      const targetUserId = ratingType === 'fan-to-creator' ? bookingCreatorUserId : bookingFanId;

      // In-app notification first, so a push problem can't skip it
      await admindb.create({
        userid: targetUserId,
        title: "New review",
        message: `⭐ ${raterName} left you a review. View it on your profile or in your completed bookings.`,
        seen: false
      });

      await pushmessage(
        targetUserId,
        `⭐ ${raterName} left you a review! Tap to see what they said.`,
        "/icons/m-logo.png",
        { url: "/notifications" }
      );
    } catch (notifyError) {
      console.error("❌ [submitRating] Notification failed (review was saved):", notifyError.message);
    }

    console.log('🎉 [submitRating] Rating submission completed successfully');
    return res.status(200).json({
      ok: true,
      message: "Rating submitted successfully",
      rating: savedRating
    });

  } catch (error) {
    console.error("❌ [submitRating] Error:", {
      message: error.message,
      stack: error.stack,
      name: error.name,
      code: error.code
    });
    return res.status(500).json({
      ok: false,
      message: "Failed to submit rating",
      error: error.message
    });
  }
};

// Check if a user has already rated a specific request
exports.checkUserRating = async (req, res) => {
  const { requestId, userId, ratingType } = req.params;

  try {
    if (!requestId || !userId || !ratingType) {
      return res.status(400).json({
        ok: false,
        message: "request ID, User ID, and Rating Type are required"
      });
    }

    // Validate ratingType
    if (!['fan-to-creator', 'creator-to-fan'].includes(ratingType)) {
      return res.status(400).json({
        ok: false,
        message: "ratingType must be either 'fan-to-creator' or 'creator-to-fan'"
      });
    }

    // Check if rating exists for this request by this user and rating type
    const existingRating = await reviewdb.findOne({ requestId, ratingType });
    
   if (existingRating) {
      // The person who WROTE the review always sees it. Everyone else needs VIP/admin.
      const me = String(req.userId || "");
      const writerId =
        ratingType === "fan-to-creator"
          ? String(existingRating.fanId)
          : String(await resolveCreatorUserId(existingRating.creatorId));
      const isWriter = !!me && me === writerId;
      const canSee = isWriter || (await canViewVipContent(getViewer(req)));

      res.set("Cache-Control", "private, no-store");

      if (!canSee) {
        // Say that a review exists, but send no real rating or text
        return res.status(200).json({
          ok: true,
          hasRated: true,
          locked: true,
          rating: 1, // placeholder so the card still appears; the UI ignores it while locked
          feedback: "",
          createdAt: existingRating.createdAt
        });
      }

      return res.status(200).json({
        ok: true,
        hasRated: true,
        locked: false,
        rating: existingRating.rating,
        feedback: existingRating.feedback,
        createdAt: existingRating.createdAt
      });
    } else {
      return res.status(200).json({
        ok: true,
        hasRated: false
      });
    }

  } catch (error) {
    return res.status(500).json({
      ok: false,
      message: "Failed to check rating",
      error: error.message
    });
  }
};

// Get ALL ratings for a specific creator portfolio (both fan-to-creator and creator-to-creator)
exports.getAllCreatorRatings = async (req, res) => {
  const { creatorId } = req.params;

  try {
    
    if (!creatorId) {
      return res.status(400).json({
        ok: false,
        message: "Creator ID is required"
      });
    }

    // Get ALL ratings where this creator is being rated (both fan-to-creator and creator-to-creator)
    // creatorId may be the portfolio _id OR the creator's user id (bookings store either),
    // so match reviews saved under both
    
        // creatorId may be the portfolio _id OR the creator's user id (bookings store either),
    // so match reviews saved under both
    const idList = [String(creatorId)];
    const portfolio = await creatorsdb
      .findOne({
        $or: [
          { userid: String(creatorId) },
          ...(mongoose.isValidObjectId(creatorId) ? [{ _id: creatorId }] : [])
        ]
      })
      .select("_id userid")
      .lean();
   if (portfolio) {
      idList.push(String(portfolio._id));
      if (portfolio.userid) idList.push(String(portfolio.userid));
    }
    // The creator's user id: reviews follow the person, not the portfolio
    const creatorUserId = String(portfolio?.userid || (await resolveCreatorUserId(creatorId)));

    let query = {
      $or: [
        { creatorId: { $in: idList }, ratingType: 'fan-to-creator' }, // Ratings from fans
        { creatorUserId, ratingType: 'fan-to-creator' }, // Ratings tied to the creator's account
        { creatorId: { $in: idList }, ratingType: 'creator-to-creator' } // Ratings from other creators
      ]
    };

    let ratings = await reviewdb.find(query).sort({ createdAt: -1 });

    // Update ratings with VIP data if missing
    const updatedRatings = [];
    for (const rating of ratings) {
      let needsUpdate = false;
      const updateData = {};
      
      // Check if fan VIP data is missing
      if (rating.fanIsVip === undefined || rating.fanIsVip === null) {
        const fanUser = await userdb.findOne({ _id: rating.fanId });
        if (fanUser) {
          updateData.fanIsVip = fanUser.isVip || false;
          updateData.fanVipEndDate = fanUser.vipEndDate || null;
          needsUpdate = true;
        }
      }
      
      // Check if creator VIP data is missing
      if (rating.creatorIsVip === undefined || rating.creatorIsVip === null) {
        let creatorUser = await userdb.findOne({ _id: rating.creatorId });
        if (!creatorUser) {
          creatorUser = await creatorsdb.findOne({ _id: rating.creatorId });
          if (creatorUser) {
            const creatorFromUserdb = await userdb.findOne({ _id: rating.creatorId });
            if (creatorFromUserdb) {
              creatorUser = creatorFromUserdb;
            }
          }
        }
        if (creatorUser) {
          updateData.creatorIsVip = creatorUser.isVip || false;
          updateData.creatorVipEndDate = creatorUser.vipEndDate || null;
          needsUpdate = true;
        }
      }
      
      // Update the rating if needed
      if (needsUpdate) {
        await reviewdb.updateOne({ _id: rating._id }, { $set: updateData });
        
        // Update the local rating object
        const updatedRating = { ...rating.toObject(), ...updateData };
        updatedRatings.push(updatedRating);
      } else {
        updatedRatings.push(rating);
      }
    }
    
    ratings = updatedRatings;


    // Calculate average rating
    const totalRatings = ratings.length;
    const averageRating = totalRatings > 0 
      ? ratings.reduce((sum, rating) => sum + rating.rating, 0) / totalRatings 
      : 0;

    // Count ratings by star
    const ratingCounts = {
      5: ratings.filter(r => r.rating === 5).length,
      4: ratings.filter(r => r.rating === 4).length,
      3: ratings.filter(r => r.rating === 3).length,
      2: ratings.filter(r => r.rating === 2).length,
      1: ratings.filter(r => r.rating === 1).length
    };

   // Reviews and the review count are VIP/admin only.
    // Everyone else still gets the star average, but no list and no number.
    const canView = await canViewVipContent(getViewer(req));
    res.set("Cache-Control", "private, no-store");
    const response = {
      ok: true,
      locked: !canView,
      ratings: canView ? ratings : [],
      totalRatings: canView ? totalRatings : 0,
      averageRating: Math.round(averageRating * 10) / 10, // Round to 1 decimal place
      ratingCounts: canView ? ratingCounts : {}
    };
    
    
    return res.status(200).json(response);

  } catch (error) {
    return res.status(500).json({
      ok: false,
      message: "Failed to fetch ratings",
      error: error.message
    });
  }
}

// Get ALL ratings for a specific user (for user profile page)
exports.getAllUserRatings = async (req, res) => {
  const { userId } = req.params;

  try {
    if (!userId) {
      return res.status(400).json({
        ok: false,
        message: "User ID is required"
      });
    }

    // Get ALL ratings where this user is involved (as creator or fan)
    let query = {
      $or: [
        { creatorId: userId }, // User is the creator being rated
        { fanId: userId }      // User is the fan being rated
      ]
    };

    let ratings = await reviewdb.find(query).sort({ createdAt: -1 });

    // Update ratings with VIP data if missing
    const updatedRatings = [];
    for (const rating of ratings) {
      let needsUpdate = false;
      const updateData = {};
      
      if (rating.fanIsVip === undefined || rating.fanIsVip === null) {
        const fanUser = await userdb.findOne({ _id: rating.fanId });
        if (fanUser) {
          updateData.fanIsVip = fanUser.isVip || false;
          updateData.fanVipEndDate = fanUser.vipEndDate || null;
          needsUpdate = true;
        }
      }
      
      if (rating.creatorIsVip === undefined || rating.creatorIsVip === null) {
        let creatorUser = await userdb.findOne({ _id: rating.creatorId });
        if (!creatorUser) {
          creatorUser = await creatorsdb.findOne({ _id: rating.creatorId });
          if (creatorUser) {
            const creatorFromUserdb = await userdb.findOne({ _id: rating.creatorId });
            if (creatorFromUserdb) {
              creatorUser = creatorFromUserdb;
            }
          }
        }
        if (creatorUser) {
          updateData.creatorIsVip = creatorUser.isVip || false;
          updateData.creatorVipEndDate = creatorUser.vipEndDate || null;
          needsUpdate = true;
        }
      }
      
      if (needsUpdate) {
        await reviewdb.updateOne({ _id: rating._id }, { $set: updateData });
       const updatedRating = { ...rating.toObject(), ...updateData };
        updatedRatings.push(updatedRating);
      } else {
        updatedRatings.push(rating);
      }
    }
    
    ratings = updatedRatings;

   

    // Calculate average rating
    const totalRatings = ratings.length;
    const averageRating = totalRatings > 0 
      ? ratings.reduce((sum, rating) => sum + rating.rating, 0) / totalRatings 
      : 0;

    // Count ratings by star
    const ratingCounts = {
      5: ratings.filter(r => r.rating === 5).length,
      4: ratings.filter(r => r.rating === 4).length,
      3: ratings.filter(r => r.rating === 3).length,
      2: ratings.filter(r => r.rating === 2).length,
      1: ratings.filter(r => r.rating === 1).length
    };

  // Reviews and the review count are VIP/admin only.
    // Everyone else still gets the star average, but no list and no number.
    const canView = await canViewVipContent(getViewer(req));
    res.set("Cache-Control", "private, no-store");
    const response = {
      ok: true,
      locked: !canView,
      ratings: canView ? ratings : [],
      totalRatings: canView ? totalRatings : 0,
      averageRating: Math.round(averageRating * 10) / 10, // Round to 1 decimal place
      ratingCounts: canView ? ratingCounts : {}
    };
    
    return res.status(200).json(response);

  } catch (error) {
    return res.status(500).json({
      ok: false,
      message: "Failed to fetch ratings",
      error: error.message
    });
  }
}

// Get ratings for a specific creator or fan (original function)
exports.getCreatorRatings = async (req, res) => {
  const { userId, ratingType } = req.params;

  try {
    if (!userId || !ratingType) {
      return res.status(400).json({
        ok: false,
        message: "User ID and Rating Type are required"
      });
    }

    // Validate ratingType
    if (!['fan-to-creator', 'creator-to-fan'].includes(ratingType)) {
      return res.status(400).json({
        ok: false,
        message: "ratingType must be either 'fan-to-creator' or 'creator-to-fan'"
      });
    }

    // Get all ratings for this user based on rating type
    let query = { ratingType };
    if (ratingType === 'fan-to-creator') {
      // Get ratings where this user is the creator (being rated)
      query.creatorId = userId;
    } else {
      // Get ratings where this user is the fan (being rated)
      query.fanId = userId;
    }

    let ratings = await reviewdb.find(query).sort({ createdAt: -1 });

    // Update ratings with VIP data if missing
    const updatedRatings = [];
    for (const rating of ratings) {
      let needsUpdate = false;
      const updateData = {};
      
      if (rating.fanIsVip === undefined || rating.fanIsVip === null) {
        const fanUser = await userdb.findOne({ _id: rating.fanId });
        if (fanUser) {
          updateData.fanIsVip = fanUser.isVip || false;
          updateData.fanVipEndDate = fanUser.vipEndDate || null;
          needsUpdate = true;
        }
      }
      
      if (rating.creatorIsVip === undefined || rating.creatorIsVip === null) {
        let creatorUser = await userdb.findOne({ _id: rating.creatorId });
        if (!creatorUser) {
          creatorUser = await creatorsdb.findOne({ _id: rating.creatorId });
          if (creatorUser) {
            const creatorFromUserdb = await userdb.findOne({ _id: rating.creatorId });
            if (creatorFromUserdb) {
              creatorUser = creatorFromUserdb;
            }
          }
        }
        if (creatorUser) {
          updateData.creatorIsVip = creatorUser.isVip || false;
          updateData.creatorVipEndDate = creatorUser.vipEndDate || null;
          needsUpdate = true;
        }
      }
      
      if (needsUpdate) {
        await reviewdb.updateOne({ _id: rating._id }, { $set: updateData });
        const updatedRating = { ...rating.toObject(), ...updateData };
        updatedRatings.push(updatedRating);
      } else {
        updatedRatings.push(rating);
      }
    }
    
    ratings = updatedRatings;


    // Calculate average rating
    const totalRatings = ratings.length;
    const averageRating = totalRatings > 0 
      ? ratings.reduce((sum, rating) => sum + rating.rating, 0) / totalRatings 
      : 0;

    // Count ratings by star
    const ratingCounts = {
      5: ratings.filter(r => r.rating === 5).length,
      4: ratings.filter(r => r.rating === 4).length,
      3: ratings.filter(r => r.rating === 3).length,
      2: ratings.filter(r => r.rating === 2).length,
      1: ratings.filter(r => r.rating === 1).length
    };

   // Reviews and the review count are VIP/admin only.
    // Everyone else still gets the star average, but no list and no number.
    const canView = await canViewVipContent(getViewer(req));
    res.set("Cache-Control", "private, no-store");
    const response = {
      ok: true,
      locked: !canView,
      ratings: canView ? ratings : [],
      totalRatings: canView ? totalRatings : 0,
      averageRating: Math.round(averageRating * 10) / 10, // Round to 1 decimal place
      ratingCounts: canView ? ratingCounts : {}
    };
    
    return res.status(200).json(response);

  } catch (error) {
    return res.status(500).json({
      ok: false,
      message: "Failed to fetch ratings",
      error: error.message
    });
  }
};
