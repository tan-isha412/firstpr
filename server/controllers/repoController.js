const {indexRepo}=require('../services/indexService');
const {RepoIndex}=require('../models/RepoIndex');
const httpError=require('../utils/httpError');
const { chargeAi } = require('../services/quotaService');
async function startIndex(req,res,next)
{
    const {repo}=req.body;
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo ?? '')) 
        throw httpError(400, 'repo must look like owner/name');
    const existing = await RepoIndex.findOne({ repo: repo.toLowerCase() });
    if(existing?.status === 'indexing')
        return res.status(202).json(existing);
    if (existing?.status === 'ready')               // already done → free
        return res.status(200).json(existing);
    await chargeAi(req.user._id,5);
    indexRepo(repo).catch((err) => console.error('index failed', err.message));
    return res.status(202).json({ repo: repo.toLowerCase(), status: 'indexing' });
}
async function getIndexStatus(req,res,next)
{
    const {repo}=req.query;
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo ?? '')) 
        throw httpError(400, 'repo must look like owner/name');
    const existing = await RepoIndex.findOne({ repo: repo.toLowerCase() });
    return res.json(existing ?? { status: 'not_indexed' });
}
module.exports={startIndex,getIndexStatus};