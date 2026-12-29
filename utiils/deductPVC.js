const creatordb = require("../Creators/creators");
let requestdb = require("../Creators/requsts");
let userdb = require("../Creators/userdb");
historydb = require("../Creators/mainbalance");
const pay = async (userid, toid, balance, amount) => {
  let creator_page_id = await creatordb.findOne({ userid: toid }).exec();

  if (creator_page_id) {
    // getting creator for knowing it request price
    //let creator = await creatordb.findOne({_id:uscreator_portfolio_id}).exec()

    //console.log("creator price "+price)
    let user_paying = await userdb.findOne({ _id: userid }).exec();

    let clienthistory = {
      userid: userid,
      details: `private call payment from ${creator_page_id.name}`,
      spent: `${amount}`,
      income: "0",
      date: `${Date.now().toString()}`,
    };
    creator_page_id.earnings = (creator_page_id?.earnings ?? 0) + Number(amount);
    await creator_page_id.save();

    user_paying.balance = `${balance}`;

    await user_paying.save();

    await historydb.create(clienthistory);
  }
};

module.exports = pay;
