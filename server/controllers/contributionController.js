const Contribution=require('../models/Contribution');
async function getContributions(req,res,next)
{
    try
    {
        const filter = req.query.status ? { status: req.query.status } : {};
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
    const { user, issue } = req.body;
    const contribution = await Contribution.create({ user, issue });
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
        const c=await Contribution.findByIdAndUpdate(id,{status},{returnDocument:'after',runValidators:true});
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
        const c=await Contribution.findByIdAndDelete(id);
        if(!c)
            return res.status(404).json({ message: 'Contribution not found' });
        res.status(204).end();
    }
    catch(error)
    {
        next(error);
    }
}
module.exports={getContributions,updateContribution,createContribution,deleteContribution}