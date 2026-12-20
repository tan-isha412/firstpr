const User = require('../models/User');
const httpError = require('../utils/httpError');

const DAILY_AI_LIMIT = Number(process.env.AI_DAILY_LIMIT) || 30;
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });   // IST "YYYY-MM-DD"

async function chargeAi(userId, cost = 1)
{
    const day = today();
    // Step 1: new day? Reset. Only matches if the stored day is NOT today,
    //         so running it twice is harmless.
    await User.updateOne(
        { _id: userId, 'aiUsage.day': { $ne: day } },
        { $set: { aiUsage: { day, count: 0 } } }
    );
    // Step 2: check + add in ONE atomic step.
    //         The filter only matches if there's room for `cost` more uses.
    const user = await User.findOneAndUpdate(
        { _id: userId, 'aiUsage.day': day, 'aiUsage.count': { $lte: DAILY_AI_LIMIT - cost } },
        { $inc: { 'aiUsage.count': cost } },
        { returnDocument: 'after' }
    );
    // No match = no room left (or no such user)
    if (!user) throw httpError(429, 'Daily AI limit reached. It resets at midnight IST.');
    return DAILY_AI_LIMIT - user.aiUsage.count;   // uses left
}
// Give uses back when the AI failed before producing anything (Day 17 chat).
// Only touches today's counter and never goes below 0.
async function refundAi(userId, cost = 1)
{
    await User.updateOne(
        { _id: userId, 'aiUsage.day': today(), 'aiUsage.count': { $gte: cost } },
        { $inc: { 'aiUsage.count': -cost } }
    );
}
function aiLeft(user)
{
    if (user.aiUsage?.day !== today()) return DAILY_AI_LIMIT;
    return Math.max(0, DAILY_AI_LIMIT - user.aiUsage.count);
}
module.exports = { chargeAi, refundAi, aiLeft, DAILY_AI_LIMIT, today };