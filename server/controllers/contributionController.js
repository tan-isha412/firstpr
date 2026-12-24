const Contribution=require('../models/Contribution');
const Issue=require('../models/Issue');
const {generateHint}=require('../services/llmService');
const {checkIssue,findLinkedPR,fetchIssue}=require('../services/githubService');
const httpError=require('../utils/httpError');
const {RepoIndex}=require('../models/RepoIndex');
const {findRelevantFiles, markUsed}=require('../services/indexService');
const { chargeAi, refundAi } = require('../services/quotaService');
const MAX_SAVED=50;
async function fetchContribution(req,res,next)
{
    try
    {
        const c=await Contribution.findOne({ _id: req.params.id, user: req.user._id }).populate('issue');    
        if (!c) return res.status(404).json({ message: 'Contribution not found' });    res.status(200).json(c);
    }
    catch(error)
    {
        next(error);
    }
}
async function getContributions(req,res,next)
{
    try
    {
        const filter = { user: req.user._id };
        if (req.query.status)
            filter.status = req.query.status;
        const c=await Contribution.find(filter).populate('issue').sort({ updatedAt: -1 });
        res.status(200).json(c);
    }
    catch(error)
    {
        next(error);
    }
}
// POST /api/contributions   body: { "url": "https://github.com/owner/repo/issues/123" }
async function createContribution(req, res, next) {
  try {
    const { url } = req.body ?? {};
    const allC=await Contribution.countDocuments({user:req.user._id,status: 'saved' });
    if(allC>=MAX_SAVED)
        throw httpError(400, `You have ${MAX_SAVED} saved issues. Start one or remove some first.`);
    if (!url)
      return res.status(400).json({ message: 'url is required' });

    // 1. Ask GitHub for the issue: checks it exists and is an issue (not a PR), with fresh data.
    //    We never trust issue details sent by the browser.
    const gh = await fetchIssue(url);

    // 2. Store the issue once (shared by every user who saves it).
    //    $set only these fields, so an existing AI explanation is kept.
    const issue = await Issue.findOneAndUpdate(
      { githubIssueID: gh.githubIssueID },
      { $set: { repo: gh.repo, number: gh.number, title: gh.title, labels: gh.labels, url: gh.url, state: gh.state,body: gh.body } },
      { upsert: true, returnDocument: 'after', runValidators: true }
    );
    
    // 3. Link it to this user. Saving the same issue twice hits the unique index → 409 in the error handler.
    const contribution = await Contribution.create({ user: req.user._id, issue: issue._id });
    await contribution.populate('issue');
    res.status(201).json(contribution);
  } catch (error) {
    next(error); // send to error middleware
  }
}
async function updateContribution(req,res,next)
{
    try
    {
        const {id}=req.params; 
        const {status}=req.body;
        const c=await Contribution.findOneAndUpdate({ _id: id, user: req.user._id },{status},{returnDocument:'after',runValidators:true}).populate('issue');
        if(!c)
            return res.status(404).json({ message: 'Contribution not found' });
        res.status(200).json(c);
    }
    catch(error)    
    {
        next(error)
    }
}
async function deleteContribution(req,res,next)
{
    try
    {
        const {id}=req.params; 
        const c=await Contribution.findOneAndDelete({ _id: id, user: req.user._id });
        if(!c)
            return res.status(404).json({ message: 'Contribution not found' });
        res.status(204).end();
    }
    catch(error)
    {
        next(error);
    }
}
async function getHint(req,res,next)
{
    const {id}=req.params;
    const contri = await Contribution.findOne({ _id: id, user: req.user._id }).populate('issue');  
    if(!contri)
        throw httpError(404,"contri not found");
    if(!contri.issue?.explanation)
        throw httpError(400,"explain the issue first");  
    if (contri.hintLevel >= 3) 
        throw httpError(400, 'No more hints. Time to ask the maintainer!')
    const level = contri.hintLevel + 1;
    await chargeAi(req.user._id);
    let result;
    try
    {
        result = await generateHint({
            issue: contri.issue,
            level,
            previousHints: contri.hints,
            skillLevel: req.user.skillLevel,
        });
    }
    catch (err) { await refundAi(req.user._id); throw err; }          // Day 21: the AI failed, so this use is given back

    contri.hints.push({ level, text: result.hint, createdAt: new Date() });
    contri.hintLevel = level;
    await contri.save();

    res.status(200).json({ level, hint: result.hint, encouragement: result.encouragement, hintsLeft: 3 - level });
}
const ORDER = ['saved', 'working', 'pr_opened', 'merged'];
async function syncContribution(req,res,next)
{
    const c=await Contribution.findOne({ _id: req.params.id, user: req.user._id }).populate('issue');
    if(c==null)
        throw httpError(404, 'Contribution not found');
    if(c.lastSyncedAt!=null && Date.now()-c.lastSyncedAt<60*1000)
        throw httpError(429, 'Checked GitHub less than a minute ago');
    const pr = await findLinkedPR({ repo: c.issue.repo, number: c.issue.number, username: req.user.userName });
    if (pr != null) {
        c.pr = pr;
        const target = pr.state === 'merged' ? 'merged' : 'pr_opened';
        if (ORDER.indexOf(target) > ORDER.indexOf(c.status))
            c.status = target;
    }
    c.lastSyncedAt = new Date();

    await c.save();
    res.json(c);
}
// Is the issue still free? Only an answer for the page: nothing is saved, and the card doesn't change.
async function checkContribution(req,res)
{
    const c=await Contribution.findOne({ _id: req.params.id, user: req.user._id }).populate('issue');
    if(!c) throw httpError(404,'Contribution not found');
    const found=await checkIssue({ repo: c.issue.repo, number: c.issue.number, username: req.user.userName });
    res.json({ ...found, checkedAt: new Date() });
}
async function syncContributions(req,res,next)
{
    const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000);
    const cards = await Contribution.find({ user: req.user._id, status: { $ne: 'merged' },
    $or: [{ lastSyncedAt: null }, { lastSyncedAt: { $lt: tenMinAgo } }],}).populate('issue').limit(10);
    let updated=0,failed=0;
    for(const c of cards)
    {
        c.lastSyncedAt = new Date();
        try
        {
            const pr = await findLinkedPR({ repo: c.issue.repo, number: c.issue.number, username: req.user.userName });
            if (pr != null) {
                c.pr = pr;
                const target = pr.state === 'merged' ? 'merged' : 'pr_opened';
                if (ORDER.indexOf(target) > ORDER.indexOf(c.status))
                    c.status = target;
            }
            await c.save();
            updated++;
        }
        catch(error)
        {
            failed++;
            console.error(`sync failed for ${c._id}:`, error.message);
            await c.save().catch(() => {});
        }
    }
    res.json({ checked: cards.length, updated, failed });
}
// "Code that matches this issue". The Coach page asks for it by itself, so it never costs an AI use.
// Two steps, so the search limit in routes/contributions.js counts new searches only:
// 1. getSavedFiles answers from the saved result, 2. searchFiles asks Gemini (one embedding).
async function getSavedFiles(req,res,next)
{
    const c=await Contribution.findOne({ _id: req.params.id, user: req.user._id }).populate('issue');
    if(!c) throw httpError(404,'Contribution not found');

    const index=await RepoIndex.findOne({ repo: c.issue.repo.toLowerCase() });
    if(!(index?.status === 'ready' || index?.chunkCount > 0))   // FIX: usable index = ready, or old chunks still there during a refresh
        throw httpError(409,'This repository has not been read yet');   
    await markUsed(index);

    // Which code would a search see now? During a refresh that's the old chunks, and the new read can
    // have the same commit (scripts/reindex.js), so an answer from then gets its own name: it is reused
    // while the refresh runs, and searched once more when the refresh is done.
    const refreshing=index.status === 'queued' || index.status === 'indexing';
    const version=refreshing ? `${index.commitSha}:refreshing` : index.commitSha;
    if(version && c.filesCommitSha===version)                    // an empty list is an answer too
        return res.json({ repo: index.repo, files: c.relevantFiles });
    req.fileSearch={ c, repo: index.repo, version };
    next();
}
async function searchFiles(req,res)
{
    const { c, repo, version }=req.fileSearch;
    const query=`${c.issue.title}\n\n${c.issue.body ?? ''}`.slice(0, 4000);   
    const files=await findRelevantFiles(repo, query);
    // updateOne, not c.save(): the same issue open in two tabs would make the second save fail
    await Contribution.updateOne({ _id: c._id }, { relevantFiles: files, filesCommitSha: version });
    res.json({ repo, files });
}
module.exports={getSavedFiles,searchFiles,getContributions,updateContribution,createContribution,deleteContribution,getHint,fetchContribution,syncContribution,syncContributions,checkContribution}