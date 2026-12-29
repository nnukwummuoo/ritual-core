const crushdb = require("../../Creators/crushdb")

const createCreator = async (req,res)=>{

    const creator_page_id = req.body.creator_page_id;
    const userid = req.body.userid;
   
   
    if(!creator_page_id && !userid){
        return res.status(400).json({"ok":false,'message': 'user Id Or Creator Id invalid!!'})
    }
     
    //let data = await connectdatabase()

    try{
      

           //let userdb = await data.databar.listDocuments(data.dataid,data.creatorCol)
          
          //  let currentuser = userdb.documents.find(value=>{
          //   return value.$id === hostid
          //  })

           // Check if this specific user has this creator in their crush list
           let currentuser = await crushdb.findOne({
             creator_page_id: creator_page_id,
             userid: userid
           }).exec()

           if(!currentuser){
            return res.status(409).json({"ok":false,"message":`creator crush not found`})
           }

           // Delete the crush record
           await crushdb.deleteOne({_id:currentuser._id}).exec()
           return res.status(200).json({"ok":true,"message":`creator crush delete successfully`})
      
          
          }catch(err){
           return res.status(500).json({"ok":false,'message': `${err.message}!`});
       }
}

module.exports = createCreator