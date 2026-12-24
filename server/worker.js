const { randomUUID } = require('crypto');
// FirstPR indexing worker: takes jobs from the queue (RepoIndex docs with status 'queued') one at a time.
// Run with: npm run worker   (in production: its own container, same image as the API)
require('dotenv').config();                                  //load .env before anything reads process.env
const mongoose = require('mongoose');
const databaseConnect = require('./configs/db');             //reuse the API's connect function instead of a copy
const { RepoIndex } = require('./models/RepoIndex');         //path from server/ (the Docker image only contains server/)
const { runIndexJob, trimStorage } = require('./services/indexService');  //was used below but never imported

const minutesFromNow = (m) => new Date(Date.now() + m * 60 * 1000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); //to wait when the queue is empty
let stopping = false;                                        //set on SIGTERM so the loop ends
let currentJob = null;                                       //the job in progress, so SIGTERM can give it back
const { getHeadSha } = require('./services/githubService');
const CHECK_EVERY_HOURS = 24;
const REFRESH_IF_USED_WITHIN_DAYS = 7;                       // Day 23: re-read only repos people actually open
let lastUpdateCheck = 0;
const EmbedUsage = require('./models/EmbedUsage');
const PaidRead = require('./models/PaidRead');
const { refundRead } = require('./services/quotaService');
const { geminiDay, nextGeminiReset, savePause, clearPause } = require('./services/pauseService');
// Day 23: embedding requests per day the worker may spend reading repos. The rest of Gemini's free
// daily limit stays for users' searches (explain, chat, files), which need it to see the code.
const indexDailyLimit = () => Number(process.env.EMBED_INDEX_DAILY_LIMIT) || 500;   // free embeddings: 1,000/day, half for searches
let pausedUntil = 0;                                         // set when the daily limit or budget is used up

async function checkForUpdates()
{
    const dueBefore = new Date(Date.now() - CHECK_EVERY_HOURS * 60 * 60 * 1000);
    const usedSince = new Date(Date.now() - REFRESH_IF_USED_WITHIN_DAYS * 24 * 60 * 60 * 1000);
    const repos = await RepoIndex.find({
        status: 'ready',
        lastUsedAt: { $gte: usedSince },                         // nobody opened it lately: don't spend embeddings on it
        $or: [{ lastCheckedAt: null }, { lastCheckedAt: { $lt: dueBefore } }],   // null also matches "field missing" (old repos)
    }).sort({ lastCheckedAt: 1 }).limit(10);

    for (const r of repos)
    {
        const sha = await getHeadSha(r.repo);
        if (!sha) continue;                                      // GitHub didn't answer: next round
        if (sha === r.commitSha)
            await RepoIndex.updateOne({ _id: r._id }, { lastCheckedAt: new Date() });     // nothing new
        else
        {
            await RepoIndex.updateOne({ _id: r._id, status: 'ready' }, {
                status: 'queued', queuedAt: new Date(), source: 'refresh',
                attempts: 0, error: null, lastCheckedAt: new Date(),
            });
            console.log(`refresh: ${r.repo} changed ${r.commitSha?.slice(0, 7)} → ${sha.slice(0, 7)}, queued`);
        }
    }
}
// Takes ONE job atomically. extra = { source: 'user' } to look at users' jobs only.
function claim(extra)
{
    const now = new Date();
    return RepoIndex.findOneAndUpdate(
        { ...extra, $or: [
            { status: 'queued',   queuedAt:    { $lte: now } },        // waiting and due
            { status: 'indexing', lockedUntil: { $lt: now } },         // a dead worker's job
            { status: 'indexing', lockedUntil: null },                 // no lease at all (null also matches "field missing"): nobody is on it
        ] },
        // lockId = a fencing token. A worker that paused past its lease (and lost the job to another one)
        // still has the old lockId, so its later writes match nothing and change nothing.
        { $set: { status: 'indexing', lockedUntil: minutesFromNow(15), lockId: randomUUID() }, $inc: { attempts: 1 } },
        { sort: { queuedAt: 1 }, returnDocument: 'after' }             // oldest first
    );
    //removed res.save(): findOneAndUpdate already saved, and res is null when the queue is empty (crash)
}

async function claimNextJob()
{
    return (await claim({ source: 'user' })) ?? (await claim({}));   // users' jobs go before preindex/refresh
}

// Ends a job and returns who paid for it: { payment } (empty for a free read), or null if another worker has
// the job now. Reading and removing the payment is ONE atomic step, so it can't be given back twice.
async function endJob(mine, changes)
{
    const before = await RepoIndex.findOneAndUpdate(mine, { $set: { ...changes, lockedUntil: null, lockId: null }, $unset: { payment: 1 } },
        { returnDocument: 'before' }).select('+payment').lean();
    return before && { payment: before.payment };
}

// run = the indexing function. Tests pass a fake one (Day 18); the worker uses the real runIndexJob.
async function processJob(job, run = runIndexJob)        // job = the doc claimNextJob returned
{
    const mine = { _id: job._id, lockId: job.lockId };      // every write below matches only while this claim owns the job
    let lost = false;
    const lostJob = () => { lost = true; console.warn(`lost the lease on ${job.repo}, another worker has it now: stopping without writing`); };
    // Before the indexer writes chunks: does this claim still own the job? Throws if not, so a stale
    // worker never inserts or deletes chunks (or spends more Gemini calls) after someone else took over.
    const stillOwns = async () =>
    {
        if (lost || !(await RepoIndex.exists({ ...mine, status: 'indexing' })))
        {
            lost = true;
            throw Object.assign(new Error('lease lost'), { leaseLost: true });
        }
    };
    const heartbeat = setInterval(async () =>           // extend the lease every 2 min while working
    {
        try
        {
            const r = await RepoIndex.updateOne({ ...mine, status: 'indexing' }, { lockedUntil: minutesFromNow(15) });
            if (r.matchedCount === 0 && !lost) lostJob();
        }
        catch { /* try again next time */ }
    }, 2 * 60 * 1000);
    const started = Date.now();
    try
    {
        const { embedded, ...result } = await run(job.repo, stillOwns);
        const done = await endJob(mine, { status: 'ready', ...result, attempts: 0, error: null, lastCheckedAt: new Date() });
        if (!done) return lostJob();
        if (done.payment)                               // remembered, so this user never pays for this repo again
        {
            const paid = { user: done.payment.user, repo: job.repo };
            await PaidRead.updateOne(paid, paid, { upsert: true }).catch((err) => console.error(`paid read of ${job.repo} not saved: ${err.message}`));
        }
        console.log(`indexed ${job.repo} in ${Math.round((Date.now() - started) / 1000)} s, ${result.chunkCount} chunks, ${embedded ?? '?'} newly embedded (source=${job.source})`);
        await trimStorage(job.repo);
    }
    catch (err)
    {
        if (err.leaseLost || lost) return lostJob();
        if (err.quotaResetAt)                           // Day 23: Gemini's daily limit is used up: wait for the reset,
        {                                               // without using up one of the job's 3 attempts
            await RepoIndex.updateOne(mine, {
                status: 'queued', queuedAt: err.quotaResetAt, lockedUntil: null, lockId: null, error: err.message, $inc: { attempts: -1 },
            });
            pausedUntil = err.quotaResetAt.getTime();
            await savePause(err.quotaResetAt, 'gemini');
            console.warn(`index paused until ${err.quotaResetAt.toISOString()}: ${err.message}. ${job.repo} waits in the queue`);
            return;
        }
        const retry = err.retryable !== false && job.attempts < 3;
        // GitHub said when it accepts requests again: trying before that would only use up the 3 attempts
        const nextTry = new Date(Math.max(minutesFromNow(2 ** job.attempts), err.retryAt ?? 0));
        let refunded = false;
        if (retry)
            await RepoIndex.updateOne(mine, { status: 'queued', queuedAt: nextTry, lockedUntil: null, lockId: null, error: err.message });
        else
        {
            const ended = await endJob(mine, { status: 'failed', error: err.message });
            if (!ended) return lostJob();
            if (ended.payment)                          // no more tries: whoever paid gets it back
                refunded = await refundRead(ended.payment).then(() => true, (e) => { console.error(`refund for ${job.repo} failed: ${e.message}`); return false; });
        }
        console.error(`index failed ${job.repo} (attempt ${job.attempts}): ${err.message}${retry ? ', will retry' : ''}${refunded ? ', AI uses given back' : ''}`);
    }
    finally
    {
        clearInterval(heartbeat);                       // always stop the heartbeat
    }
}

// Has the worker spent today's embedding budget? Then pause until Gemini's next day (midnight in California),
// because that is when Gemini's own free limit starts again.
async function budgetUsedUp()
{
    const row = await EmbedUsage.findOne({ day: geminiDay() }).lean();
    const used = row?.index ?? 0;
    if (used < indexDailyLimit()) return false;
    const until = nextGeminiReset();
    pausedUntil = until.getTime();
    await savePause(until, 'budget');
    console.warn(`index paused until ${new Date(pausedUntil).toISOString()}: used ${used} of ${indexDailyLimit()} read-code calls today`);
    return true;
}

async function main()
{
    await databaseConnect();
    await clearPause();                                 // a restart tries again at once (the limit may be raised); it pauses again if needed
    console.log('worker started, waiting for jobs');
    while (!stopping)                                   //loop forever, not just until the first job
    {
        if (Date.now() < pausedUntil || await budgetUsedUp())
        {
            await sleep(60000);
            continue;
        }
        const job = await claimNextJob();
        if (!job)
        {
            if (Date.now() - lastUpdateCheck > 60 * 60 * 1000)          // at most once an hour
            {
                lastUpdateCheck = Date.now();
                await checkForUpdates().catch((err) => console.error('update check failed:', err.message));
            }
            await sleep(10000);
            continue;
        }
        currentJob = job;
        await processJob(job);
        currentJob = null;
    }
}

//docker stop / a deploy sends SIGTERM. Give the current job back so it restarts at once
// (not after the 15-min lease), without using up one of its 3 attempts, then exit.
async function shutdown()
{
    stopping = true;
    if (currentJob)
    {
        await RepoIndex.updateOne({ _id: currentJob._id, lockId: currentJob.lockId, status: 'indexing' },
            { status: 'queued', queuedAt: new Date(), lockedUntil: null, lockId: null, $inc: { attempts: -1 } });
        console.log(`worker stopping: put ${currentJob.repo} back in the queue`);
    }
    await mongoose.disconnect();
    process.exit(0);
}

// Day 18: only start the loop when run as a program (node worker.js), so tests can import the functions.
if (require.main === module)
{
    process.on('SIGTERM', shutdown);
    main().catch((err) => { console.error('worker crashed:', err.message); process.exit(1); });   // FIX: main was never called
}
module.exports = { claim, claimNextJob, processJob, checkForUpdates, budgetUsedUp };
