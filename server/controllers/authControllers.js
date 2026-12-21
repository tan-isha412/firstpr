const { getGithubLoginUrl, exchangeCodeForToken, getGithubUser,signToken } = require('../services/authService');
const httpError = require('../utils/httpError');
const crypto=require('crypto');
const { z } = require('zod');
const User=require('../models/User');
const Contribution=require('../models/Contribution');
const UsageHold=require('../models/UsageHold');
const { FEED_LANGUAGES } = require('../services/githubService');
const { aiLeft, DAILY_AI_LIMIT, today } = require('../services/quotaService');
// What a user may change about themselves. .strict() rejects any other field (e.g. githubID).
const PreferencesSchema = z.object({
    languages: z.array(z.enum(FEED_LANGUAGES)).max(5).optional(),
    skillLevel: z.enum(['Beginner', 'Intermediate', 'Advanced']).optional(),
}).strict();
function githubLogin(req,res)
{
    const state=crypto.randomBytes(16).toString('hex');
    res.cookie('oauth_state',state,{
        httpOnly:true,sameSite:'lax',maxAge:10*60*1000
    });
    res.redirect(getGithubLoginUrl(state));
}

async function githubCallback(req,res,next)
{
    const cookieState=req.cookies.oauth_state;
    const queryState=req.query.state;
    if (!queryState || !cookieState || queryState !== cookieState)
        throw httpError(400, "state mismatched!!");
    res.clearCookie('oauth_state')
    const accessToken=await exchangeCodeForToken(req.query.code);
    const data=await getGithubUser(accessToken);
    const { githubID, userName, avatarUrl } = data;
    // $unset email: versions before Day 22 saved it. strict:false lets the update touch a field
    // that is no longer in the schema.
    let user=await User.findOneAndUpdate({ githubID }, { $set: { userName, avatarUrl }, $unset: { email: 1 } },
         { upsert: true, returnDocument: 'after', runValidators: true, strict: false });
    // Deleted the account earlier today? Bring back today's AI-use count, so the limit still holds.
    const hold = await UsageHold.findOne({ githubID, day: today() });
    if (hold && (user.aiUsage?.day !== hold.day || user.aiUsage.count < hold.count))
    {
        user = await User.findByIdAndUpdate(user._id, { aiUsage: { day: hold.day, count: hold.count } }, { returnDocument: 'after' });
        await UsageHold.deleteOne({ _id: hold._id });
    }
    const jwtToken = signToken(user);
    res.cookie('token',jwtToken,{
        httpOnly:true,sameSite:'lax',secure: process.env.NODE_ENV === 'production',
            maxAge: 7*24 * 60 * 60 * 1000});
    res.redirect(process.env.CLIENT_URL);
}
function getMe(req, res)
{
    res.status(200).json({ user: req.user, ai: { limit: DAILY_AI_LIMIT, left: aiLeft(req.user) } });
}
// PATCH /api/auth/me   body: { "languages": ["python"], "skillLevel": "Intermediate" }
async function updateMe(req,res,next)
{
    try
    {
        const parsed = PreferencesSchema.safeParse(req.body ?? {});
        if (!parsed.success)
            return res.status(400).json({ message: parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join(', ') });

        const { languages, skillLevel } = parsed.data;
        const changes = {};
        if (languages) changes.languages = [...new Set(languages)];   // drop duplicates
        if (skillLevel) changes.skillLevel = skillLevel;
        changes.onBoarded=true;
        const user = await User.findByIdAndUpdate(req.user._id, { $set: changes }, { returnDocument: 'after', runValidators: true });
        res.status(200).json({ user });
    }
    catch(error)
    {
        next(error);
    }
}
function logout(req,res)
{
    res.clearCookie('token', {
    httpOnly: true,
    sameSite: 'lax', // Must match the options used in res.cookie()
    secure: process.env.NODE_ENV === 'production'
  });

  res.status(200).json({ message: 'Logged out successfully' });
}

// DELETE /api/auth/me: removes the account and everything saved for it (saved issues, hints, chats).
// Explanations and code indexes are about public issues and repos, shared by everyone, so they stay.
async function deleteMe(req, res)
{
    const user = req.user;
    if (user.aiUsage?.day === today() && user.aiUsage.count > 0)
        await UsageHold.updateOne({ githubID: user.githubID },
            { day: user.aiUsage.day, count: user.aiUsage.count, expiresAt: new Date(Date.now() + 36 * 60 * 60 * 1000) },
            { upsert: true });
    await Contribution.deleteMany({ user: user._id });
    await User.deleteOne({ _id: user._id });
    res.clearCookie('token', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' });
    res.status(204).end();
}

module.exports={githubLogin,githubCallback,getMe,updateMe,logout,deleteMe};