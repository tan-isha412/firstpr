const User = require('../models/User');
const SiteUsage = require('../models/SiteUsage');
const httpError = require('../utils/httpError');

const DAILY_AI_LIMIT = Number(process.env.AI_DAILY_LIMIT) || 20;   // Day 23: 20, so one heavy user can't eat the site's free 400
// Day 23: a cap for everyone together, below Gemini's free daily request limit, so the site says
// "used up for today" instead of failing with "The AI is busy". Read on each call so tests can change it.
const siteDailyLimit = () => Number(process.env.AI_SITE_DAILY_LIMIT) || 400;   // free Flash-Lite: 500 requests/day; keep 20% spare
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });   // IST "YYYY-MM-DD"

// The site-wide check + add, in one atomic step like the per-user one below.
async function chargeSite(cost)
{
    const day = today();
    try { await SiteUsage.updateOne({ day }, { $setOnInsert: { uses: 0 } }, { upsert: true }); }   // today's row exists
    catch (err) { if (err.code !== 11000) throw err; }                                               // another request made it first
    const row = await SiteUsage.findOneAndUpdate(
        { day, uses: { $lte: siteDailyLimit() - cost } },
        { $inc: { uses: cost } },
        { returnDocument: 'after' },
    );
    if (!row) throw httpError(429, "FirstPR has used all of today's AI for everyone. It resets at midnight IST.");
}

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
    // Step 3: the site-wide cap. Full? Give this user's uses back, so they aren't charged for nothing.
    try { await chargeSite(cost); }
    catch (err) { await refundUser(userId, cost); throw err; }
    return DAILY_AI_LIMIT - user.aiUsage.count;   // uses left
}
// Give uses back when the AI failed before producing anything (Day 17 chat).
// Only touches today's counter and never goes below 0.
async function refundUser(userId, cost)
{
    await User.updateOne(
        { _id: userId, 'aiUsage.day': today(), 'aiUsage.count': { $gte: cost } },
        { $inc: { 'aiUsage.count': -cost } }
    );
}
async function refundAi(userId, cost = 1)
{
    await refundUser(userId, cost);
    await SiteUsage.updateOne({ day: today(), uses: { $gte: cost } }, { $inc: { uses: -cost } });   // and the site's count
}
// Give back what a failed read cost (payment = { user, cost, day } from RepoIndex). A read can wait for
// hours, so it may fail on a later day than the charge. The user's old count is gone by then: they get the
// uses on top of the new day's (the count goes below 0). The site's count is corrected on the day of the charge.
async function refundRead({ user, cost, day })
{
    const now = today();
    await User.updateOne({ _id: user, 'aiUsage.day': { $ne: now } }, { $set: { aiUsage: { day: now, count: 0 } } });
    await User.updateOne({ _id: user, 'aiUsage.day': now }, { $inc: { 'aiUsage.count': -cost } });
    await SiteUsage.updateOne({ day, uses: { $gte: cost } }, { $inc: { uses: -cost } });
}
function aiLeft(user)
{
    if (user.aiUsage?.day !== today()) return DAILY_AI_LIMIT;
    return Math.max(0, DAILY_AI_LIMIT - user.aiUsage.count);
}
module.exports = { chargeAi, refundAi, refundRead, aiLeft, DAILY_AI_LIMIT, siteDailyLimit, today };