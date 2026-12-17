const { explainIssue: generateExplanation }=require('../services/llmService');
const { fetchIssue,searchGoodFirstIssue,FEED_LANGUAGES }=require('../services/githubService');
const Issue=require('../models/Issue');
const { chargeAi } = require('../services/quotaService');
// POST /api/issues/explain   body: { "url": "https://github.com/owner/repo/issues/123" }
async function explainIssue(req,res,next)
{
    try
    {
        const {url}=req.body;
        if(!url)
            return res.status(400).json({ message: 'url is required' });

        // 1. Get the issue from GitHub (cheap, and gives us the up-to-date state).
        const issue=await fetchIssue(url);

        // 2. Cache check: if we already explained this issue, don't call the LLM again.
        const cached=await Issue.findOne({ githubIssueID: issue.githubIssueID });
        if(cached && cached.explanation)
            return res.status(200).json(cached);
        await chargeAi(req.user._id,1);
        // 3. Not cached: ask the LLM.
        const explanation=await generateExplanation(issue);

        // 4. Save it. upsert = create the document if it doesn't exist yet.
        //    isAssigned isn't in the Issue model, so we leave it out.
        const { isAssigned, ...issueFields }=issue;
        const saved=await Issue.findOneAndUpdate(
            { githubIssueID: issue.githubIssueID },
            { ...issueFields, difficulty: explanation.difficulty, explanation },
            { upsert: true, returnDocument: 'after', runValidators: true }
        );

        res.status(200).json(saved);
    }
    catch(err)
    {
        next(err);
    }
}

// GET /api/issues/:id   (the MongoDB _id of a saved issue)
async function getIssue(req,res,next)
{
    try
    {
        const c=await Issue.findById(req.params.id);
        if(!c)
            return res.status(404).json({ message: 'Issue not found' });
        res.status(200).json(c);
    }
    catch(error)
    {
        next(error);
    }
}

async function getFeed(req,res,next)
{
    try
    {
        const { language = 'javascript', page = '1' } = req.query;        const pageNum=Number(page);
        if (!Number.isInteger(pageNum) || pageNum < 1 || pageNum > 10)
            return res.status(400).json({message:"Invalid Page Number"});
        if(!FEED_LANGUAGES.includes(language))
            return res.status(400).json({message:"Language doesnt exist in this system"});
        const { issues, totalCount } = await searchGoodFirstIssue({ language, page: pageNum });
        const hasMore = pageNum * 20 < totalCount && pageNum < 10;
        return res.status(200).json({ issues, page: pageNum, hasMore });
    }
    catch(error)
    {
        next(error);
    }
}
module.exports={explainIssue,getIssue,getFeed};
