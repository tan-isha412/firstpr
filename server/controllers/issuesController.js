const mongoose = require('mongoose');
const { RepoIndex } = require('../models/RepoIndex');
const { findRelevantChunks, getRepoDocs, getKnownPaths, markUsed } = require('../services/indexService');
const { checkCitations } = require('../utils/citations');
const { PROMPT_VERSION } = require('../prompts/explainIssue');
const Issue=require('../models/Issue');
const { chargeAi, refundAi } = require('../services/quotaService');
const { explainIssue: generateExplanation }=require('../services/llmService');
const { fetchIssue,searchGoodFirstIssue,FEED_LANGUAGES,MAX_FEED_PAGE }=require('../services/githubService');
// POST /api/issues/explain   body: { "url": "https://github.com/owner/repo/issues/123" }
async function explainIssue(req,res,next)
{
    try
    {
        const { url, regenerate = false } = req.body;
        if(!url)
            return res.status(400).json({ message: 'url is required' });

        // 1. Get the issue from GitHub (cheap, and gives us the up-to-date state).
        const issue=await fetchIssue(url);

        // 2. Cache check: if we already explained this issue, don't call the LLM again.
        const cached=await Issue.findOne({ githubIssueID: issue.githubIssueID });
        const index = await RepoIndex.findOne({ repo: issue.repo.toLowerCase(), $or: [{ status: 'ready' }, { chunkCount: { $gt: 0 } }] });   // FIX: usable index = ready, or old chunks still there during a refresh
        if (cached?.explanation && !regenerate)
            return res.status(200).json(cached);                    // normal case: free
        if (regenerate)
        {
            if (!index)
                return res.status(409).json({ message: "This repository isn't indexed yet" });
            const meta = cached?.explanationMeta;
            if (meta?.grounded && meta.commitSha === index.commitSha && meta.promptVersion === PROMPT_VERSION)
                return res.status(200).json(cached);                // already the best answer: free
        }
        await chargeAi(req.user._id,1);
        let context=null;
        await markUsed(index);
        if (index)
        {
            try
            {
                const queryText = `${issue.title}\n${(issue.body || '').slice(0, 1000)}`;
                const [chunks, docs] = await Promise.all([
                    findRelevantChunks(index.repo, queryText),
                    getRepoDocs(index),
                ]);
                context = { chunks, docs };
            }
            catch (err)
            {
                console.warn('retrieval failed, explaining without code:', err.message);
                context = null;
            }
        }
        // 3. Not cached: ask the LLM.
        let raw;
        try { raw=await generateExplanation(issue,context); }
        catch (err) { await refundAi(req.user._id, 1); throw err; }      // Day 21: the AI failed, so this use is given back
        const knownPaths = context ? await getKnownPaths(index.repo) : new Set()
        const { explanation, report } = checkCitations(raw, knownPaths, issue)
        const grounded = context !== null && context.chunks.length > 0;
        console.log(`explain ${issue.repo}#${issue.number} grounded=${grounded} dropped=${report.dropped.length} suspicious=${report.suspicious.length}`);
        // 4. Save it. upsert = create the document if it doesn't exist yet.
        //    isAssigned isn't in the Issue model, so we leave it out.
        const { isAssigned, ...issueFields }=issue;
        const saved=await Issue.findOneAndUpdate(
            { githubIssueID: issue.githubIssueID },
            { ...issueFields, difficulty: explanation.difficulty, explanation ,explanationMeta:{  grounded, commitSha: grounded ? index.commitSha : null,
                             promptVersion: PROMPT_VERSION, explainedAt: new Date() }},
            { upsert: true, returnDocument: 'after', runValidators: true }
        );

        res.status(200).json(saved);
    }
    catch(err)
    {
        next(err);
    }
}

// GET /api/issues/:id   (the MongoDB _id of an issue)
// Public: an explanation that somebody already asked for costs nothing to show and has nothing about that person.
// An issue without one is only on someone's list, so it stays "not found".
async function getIssue(req,res,next)
{
    try
    {
        const c=await Issue.findOne({ _id: req.params.id, explanation: { $ne: null } })
            .select('githubIssueID repo number title labels url body state explanation explanationMeta');
        if(!c)
            return res.status(404).json({ message: 'There is no explanation here' });
        res.status(200).json(c);
    }
    catch(error)
    {
        next(error);
    }
}

// Adds explanationId to each issue that has a saved explanation, so the list can link to it. The issues come from a
// shared cache: copy them. The list must also work without the database, so a problem here only leaves out the links.
async function withExplanations(issues)
{
    if (mongoose.connection.readyState !== 1) return issues;
    try
    {
        const found = await Issue.find({ githubIssueID: { $in: issues.map((i) => i.githubIssueID) }, explanation: { $ne: null } }).select('githubIssueID').lean();
        const ids = new Map(found.map((i) => [i.githubIssueID, i._id]));
        return issues.map((i) => (ids.has(String(i.githubIssueID)) ? { ...i, explanationId: ids.get(String(i.githubIssueID)) } : i));
    }
    catch (err)
    {
        console.warn('feed without explanation links:', err.message);
        return issues;
    }
}

const PREVIEW_SIZE = 3;                     // issues for the landing page (?preview=1)
// The best issue of each project first, so one project can't fill the preview
function preview(issues)
{
    const seen = new Set();
    const best = issues.filter((i) => !seen.has(i.repo) && seen.add(i.repo));
    return [...best, ...issues.filter((i) => !best.includes(i))].slice(0, PREVIEW_SIZE);
}
async function getFeed(req,res,next)
{
    try
    {
        const { language = 'javascript', page = '1' } = req.query;        const pageNum=Number(page);
        if (!Number.isInteger(pageNum) || pageNum < 1 || pageNum > MAX_FEED_PAGE)
            return res.status(400).json({message:"Invalid Page Number"});
        if(!FEED_LANGUAGES.includes(language))
            return res.status(400).json({message:"Language doesnt exist in this system"});
        // stars: 10 (default, drops empty/spam repos), 100 or 1000. hideClaimed: leave out issues someone asked for.
        const minStars = Number(req.query.stars ?? 10);
        const hideClaimed = req.query.hideClaimed === '1';
        const hideQuiet = req.query.hideQuiet === '1';        // leave out repos with no merged PR in 4 months
        const { issues, hasMore } = await searchGoodFirstIssue({ language, page: pageNum, minStars, hideClaimed, hideQuiet });
        if (req.query.preview === '1')
            return res.status(200).json({ issues: preview(issues), page: 1, hasMore: false, preview: true });
        return res.status(200).json({ issues: await withExplanations(issues), page: pageNum, hasMore });
    }
    catch(error)
    {
        next(error);
    }
}
module.exports={explainIssue,getIssue,getFeed};
