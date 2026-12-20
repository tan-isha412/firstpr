// FirstPR indexing worker: takes jobs from the queue (RepoIndex docs with status 'queued') one at a time.
// Run with: npm run worker   (in production: its own container, same image as the API)
require('dotenv').config();                                  //load .env before anything reads process.env
const mongoose = require('mongoose');
const databaseConnect = require('./configs/db');             //reuse the API's connect function instead of a copy
const { RepoIndex } = require('./models/RepoIndex');         //path from server/ (the Docker image only contains server/)
const { runIndexJob } = require('./services/indexService');  //was used below but never imported

const minutesFromNow = (m) => new Date(Date.now() + m * 60 * 1000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); //to wait when the queue is empty
let stopping = false;                                        //set on SIGTERM so the loop ends
let currentJob = null;                                       //the job in progress, so SIGTERM can give it back
const { getHeadSha } = require('./services/githubService');
const CHECK_EVERY_HOURS = 24;
let lastUpdateCheck = 0;

async function checkForUpdates()
{
    const dueBefore = new Date(Date.now() - CHECK_EVERY_HOURS * 60 * 60 * 1000);
    const repos = await RepoIndex.find({
        status: 'ready',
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
        ] },
        { $set: { status: 'indexing', lockedUntil: minutesFromNow(15) }, $inc: { attempts: 1 } },  // FIX: in15min() didn't exist
        { sort: { queuedAt: 1 }, returnDocument: 'after' }             // oldest first
    );
    //removed res.save(): findOneAndUpdate already saved, and res is null when the queue is empty (crash)
}

async function claimNextJob()
{
    return (await claim({ source: 'user' })) ?? (await claim({}));   // users' jobs go before preindex/refresh
}

// run = the indexing function. Tests pass a fake one (Day 18); the worker uses the real runIndexJob.
async function processJob(job, run = runIndexJob)        // job = the doc claimNextJob returned
{
    const heartbeat = setInterval(() =>                 // extend the lease every 2 min while working
        RepoIndex.updateOne({ _id: job._id }, { lockedUntil: minutesFromNow(15) }).catch(() => {}),
        2 * 60 * 1000);
    const started = Date.now();
    try
    {
        const result = await run(job.repo);
        await RepoIndex.updateOne({ _id: job._id }, {
            status: 'ready', ...result, attempts: 0, error: null, lockedUntil: null, lastCheckedAt: new Date(),
        });
        console.log(`indexed ${job.repo} in ${Math.round((Date.now() - started) / 1000)} s, ${result.chunkCount} chunks (source=${job.source})`);
    }
    catch (err)
    {
        const retry = err.retryable !== false && job.attempts < 3;
        await RepoIndex.updateOne({ _id: job._id }, retry
            ? { status: 'queued', queuedAt: minutesFromNow(2 ** job.attempts), lockedUntil: null, error: err.message }
            : { status: 'failed', lockedUntil: null, error: err.message });
        console.error(`index failed ${job.repo} (attempt ${job.attempts}): ${err.message}${retry ? ', will retry' : ''}`);
    }
    finally
    {
        clearInterval(heartbeat);                       // always stop the heartbeat
    }
}

async function main()
{
    await databaseConnect();
    console.log('worker started, waiting for jobs');
    while (!stopping)                                   //loop forever, not just until the first job
    {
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
        await RepoIndex.updateOne({ _id: currentJob._id, status: 'indexing' },
            { status: 'queued', queuedAt: new Date(), lockedUntil: null, $inc: { attempts: -1 } });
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
module.exports = { claim, claimNextJob, processJob, checkForUpdates };
