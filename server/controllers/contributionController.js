const Contribution=require('../models/Contribution');
const {generateHint}=require('../services/llmService');
const httpError=require('../utils/httpError');
async function getContributions(req,res,next)
{
    try
    {
        const filter = { user: req.user._id };
        if (req.query.status)
            filter.status = req.query.status;
        const c=await Contribution.find(filter).populate('issue')
    res.status(200).json(c);
    }
    catch(error)
    {
        next(error);
    }
}
async function createContribution(req, res, next) {
  try {
    const { issue } = req.body;
    const contribution = await Contribution.create({ user: req.user._id, issue  });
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
        const c=await Contribution.findOneAndUpdate({ _id: id, user: req.user._id },{status},{returnDocument:'after',runValidators:true});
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
module.exports={getContributions,updateContribution,createContribution,deleteContribution,getHint}