const reviewdb = require("../../Creators/review")
const userdb = require("../../Creators/userdb")
const userphotodb = require("../../Creators/usercomplete")
const { getViewer, canViewVipContent } = require("../../utiils/viewerAccess");
const { resolveCreatorUserId } = require("../../utiils/requestActor");

const createLike = async (req,res)=>{

    const creator_portfolio_id = req.body.creator_portfolio_id

    if( !creator_portfolio_id){
        return res.status(400).json({"ok":false,'message': 'please provide user and creator ID!!'})
    }
   
    try{
        if (!(await canViewVipContent(getViewer(req)))) {
              return res.status(200).json({"ok":true, locked:true, reviews:[]})
         }
       
         // Fetch 5-star ratings from request cards for this creator
         const creatorUserId = String(await resolveCreatorUserId(creator_portfolio_id))
         let ratings = await reviewdb.find({
             $or: [{creatorId: creator_portfolio_id}, {creatorUserId: creatorUserId, ratingType: 'fan-to-creator'}]
         }).sort({createdAt: -1}).exec()
         
         if(!ratings[0]){
              return res.status(200).json({"ok":true,"message":` Success`, reviews:[]})

         }

        let reviews = []

        for(let i = 0; i < ratings.length; i++){
            // Get fan details (fallback if not stored in rating)
            let fan = await userdb.findOne({_id: ratings[i].fanId}).exec()
            let image = await userphotodb.findOne({useraccountId: ratings[i].fanId}).exec()

            reviews.push({
                content : ratings[i].feedback,
                posttime : ratings[i].createdAt.getTime().toString(),
                userid : ratings[i].fanId,
                id : ratings[i]._id,
                name : ratings[i].fanName || (fan ? fan.firstname : "Unknown"),
                photolink : ratings[i].fanPhoto || (image ? image.photoLink : ""),
                rating : ratings[i].rating,
                hostType : ratings[i].hostType,
                requestId : ratings[i].requestId
            })
        }

            return res.status(200).json({"ok":true,"message":` Success`, reviews:reviews})


       }catch(err){
           return res.status(500).json({"ok":false,'message': `${err.message}!`});
       }
}

module.exports = createLike
