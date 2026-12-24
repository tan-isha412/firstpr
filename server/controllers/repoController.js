const {RepoIndex}=require('../models/RepoIndex');
const httpError=require('../utils/httpError');
const PaidRead = require('../models/PaidRead');
const { chargeAi, refundRead, today } = require('../services/quotaService');
const { markUsed } = require('../services/indexService');
const { currentPause } = require('../services/pauseService');
const READ_COST = 5;

// Puts the repo in the users' line, in one atomic step. null = another request was faster.
async function takeTicket(repo, payment)
{
    try
    {
        return await RepoIndex.findOneAndUpdate(
            { repo, status: { $nin: ['queued', 'indexing', 'ready'] } },
            { status: 'queued', queuedAt: new Date(), attempts: 0, error: null, lockedUntil: null, source: 'user', lastUsedAt: new Date(), payment },
            { upsert: true, returnDocument: 'after' }
        );
    }
    catch (err)
    {
        if (err.code === 11000) return null;       // the row exists and is in line (or ready) already
        throw err;
    }
}
async function startIndex(req,res,next)
{
    const {repo}=req.body;
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo ?? '')) 
        throw httpError(400, 'repo must look like owner/name');
    const existing = await RepoIndex.findOne({ repo: repo.toLowerCase() });
    if (existing?.status === 'ready' || existing?.chunkCount > 0)   // FIX: already has a usable index (even while it refreshes) → free
    {
        await markUsed(existing);
        return res.status(200).json(existing);
    }
    if (existing?.status === 'queued' && existing.source !== 'user')      // NEW: a user wants a pre-index ticket now → move it into the users' line, free
    {
        const moved = await RepoIndex.findOneAndUpdate(
            { _id: existing._id, status: 'queued' },                       // only if the worker hasn't started it meanwhile
            { source: 'user', queuedAt: new Date(), lastUsedAt: new Date() },   // joins the back of the users' line
            { returnDocument: 'after' }
        );
        return res.status(202).json(moved ?? existing);
    }
    if (existing?.status === 'queued' || existing?.status === 'indexing')
        return res.status(202).json(existing);
    // Paid for this repo before, and its code was removed to save space? Reading it again is free.
    const free = await PaidRead.exists({ user: req.user._id, repo: repo.toLowerCase() });
    const payment = free ? null : { user: req.user._id, cost: READ_COST, day: today() };
    if (payment) await chargeAi(req.user._id, READ_COST);
    let ticket;
    try { ticket = await takeTicket(repo.toLowerCase(), payment); }
    catch (err) { if (payment) await refundRead(payment); throw err; }
    if (ticket)
    {
        ticket.payment = undefined;                                    // who paid is nobody else's business
        return res.status(202).json(ticket);
    }
    if (payment) await refundRead(payment);                            // someone else's request was first and paid for it
    return res.status(202).json(await RepoIndex.findOne({ repo: repo.toLowerCase() }));
}
async function getIndexStatus(req,res,next)
{
    const {repo}=req.query;
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo ?? '')) 
        throw httpError(400, 'repo must look like owner/name');
    const existing = await RepoIndex.findOne({ repo: repo.toLowerCase() });
    if (existing?.chunkCount > 0 && existing.status !== 'ready')     // NEW: a refresh is running, but the old index still works
        return res.json({ ...existing.toObject(), status: 'ready', updating: true });
    const pause = await currentPause();                              // the worker reads nothing until then; shown before paying too
    if (existing?.status === 'queued')
    {
        const ahead = await RepoIndex.countDocuments({
            status: 'queued',
            source: 'user',
            queuedAt: { $lt: existing.queuedAt },
        });
        return res.json({ ...existing.toObject(), position: ahead + 1, pause });
    }
    return res.json({ ...(existing?.toObject() ?? { status: 'not_indexed' }), pause });
}
module.exports={startIndex,getIndexStatus};