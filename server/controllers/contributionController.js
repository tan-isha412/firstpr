const Contribution=require('../models/Contribution');
const Issue=require('../models/Issue');
const {generateHint}=require('../services/llmService');
const {fetchIssue}=require('../services/githubService');
const httpError=require('../utils/httpError');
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

    const result = await generateHint({
        issue: contri.issue,
        level,
        previousHints: contri.hints,
        skillLevel: req.user.skillLevel,
    });

    contri.hints.push({ level, text: result.hint, createdAt: new Date() });
    contri.hintLevel = level;
    await contri.save();

    res.status(200).json({ level, hint: result.hint, encouragement: result.encouragement, hintsLeft: 3 - level });
}
module.exports={getContributions,updateContribution,createContribution,deleteContribution,getHint,fetchContribution}