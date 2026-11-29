const Contribution=require('../models/Contribution');
async function getContributions()
{
    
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
        const id=req.params;
        const c=await Contribution.findByIdAndDelete(id);
        res.status(204).end();
    }
    catch(error)
    {
        next(error);
    }
}
module.exports={getContributions,updateContribution,createContribution,deleteContribution}