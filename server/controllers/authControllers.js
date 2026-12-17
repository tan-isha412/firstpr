const { getGithubLoginUrl, exchangeCodeForToken, getGithubUser,signToken } = require('../services/authService');
const httpError = require('../utils/httpError');
const crypto=require('crypto');
const { z } = require('zod');
const User=require('../models/User');
const { FEED_LANGUAGES } = require('../services/githubService');
const { aiLeft, DAILY_AI_LIMIT } = require('../services/quotaService');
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
    const { githubID, userName, email, avatarUrl } = data;
    const user=await User.findOneAndUpdate({ githubID: data.githubID }, { userName, email, avatarUrl },
         { upsert: true, returnDocument: 'after', runValidators: true });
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

module.exports={githubLogin,githubCallback,getMe,updateMe,logout};