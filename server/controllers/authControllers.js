const { getGithubLoginUrl, exchangeCodeForToken, getGithubUser,signToken } = require('../services/authService');
const httpError = require('../utils/httpError');
const crypto=require('crypto');
const User=require('../models/User');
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
function getMe(req,res)
{
    res.status(200).json({user:req.user});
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

module.exports={githubLogin,githubCallback,getMe,logout};