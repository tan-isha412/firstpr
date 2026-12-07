const httpError = require('../utils/httpError');
const jwt = require('jsonwebtoken'); 

function getGithubLoginUrl(state)
{
    if(!state)
        throw httpError(500, 'state is required for GitHub login');

    const id=process.env.GITHUB_CLIENT_ID;
    const uri=process.env.GITHUB_CALLBACK_URL; 
    const params=new URLSearchParams({client_id:id,redirect_uri:uri,scope:'read:user user:email',state:state});
    const url=`https://github.com/login/oauth/authorize?${params}`; 
    return url;
}

async function exchangeCodeForToken(code)
{
    const id=process.env.GITHUB_CLIENT_ID;
    const uri=process.env.GITHUB_CALLBACK_URL; 
    const secret=process.env.GITHUB_CLIENT_SECRET;

    const response=await fetch('https://github.com/login/oauth/access_token',{
        method:'POST',
        headers:{
            Accept:'application/json',           
            'Content-Type':'application/json',    
        },
        body:JSON.stringify({client_id:id,client_secret:secret,code:code,redirect_uri:uri}),
    });

    const data=await response.json(); 

    if(!response.ok || data.error)
        throw httpError(401, 'GitHub login failed');

    return data.access_token; 
}

async function getGithubUser(accessToken)
{
    const response=await fetch('https://api.github.com/user',{
        headers:{
            Authorization:`Bearer ${accessToken}`,  
            Accept:'application/vnd.github+json',
            'X-GitHub-Api-Version':'2022-11-28',
            'User-Agent':'FirstPR',
        },
    });

    if(!response.ok)
        throw httpError(401, 'Invalid GitHub token');
    const data=await response.json(); 
    return {
        githubID:String(data.id),
        userName:data.login,
        avatarUrl:data.avatar_url,
        email:data.email,            // null if the user keeps their email private
    };
}

function signToken(user)
{
    return jwt.sign({ sub: String(user._id) }, process.env.JWT_SECRET, { expiresIn: '7d' });
}
module.exports = { getGithubLoginUrl, exchangeCodeForToken, getGithubUser, signToken };
