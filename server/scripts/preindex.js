// Queues the repos that appear most in the feed, so they're indexed before anyone asks.
// The worker indexes them in the background, after any users' jobs.
// Run: node scripts/preindex.js             (add --dry-run to only print the list)
// Production: sudo docker exec firstpr-worker node scripts/preindex.js --dry-run
require('dotenv').config();
const mongoose = require('mongoose');
const databaseConnect = require('../configs/db');
const { RepoIndex } = require('../models/RepoIndex');
const { searchGoodFirstIssue, FEED_LANGUAGES } = require('../services/githubService');

const HOW_MANY = 20;
const PAGES = 2;                                    // the first 2 feed pages of each language
const SEARCH_GAP_MS = Number(process.env.PREINDEX_SEARCH_GAP_MS ?? 7000);   // GitHub allows 10 searches a minute without a token
const RATE_WAIT_MS = Number(process.env.PREINDEX_RATE_WAIT_MS ?? 60000);  // GitHub's search limit resets every minute
const DRY_RUN = process.argv.includes('--dry-run');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The search limit is shared with everything else on this IP (the feed, other apps), so a "limit reached"
// can happen even with the gap above. Wait for the next minute and try again, up to 3 times.
async function search(language, page)
{
    for (let attempt = 1; ; attempt++)
    {
        try
        {
            return await searchGoodFirstIssue({ language, page });
        }
        catch (err)
        {
            if (err.statusCode !== 503 || attempt === 3) throw err;
            console.log(`GitHub search limit reached, waiting ${RATE_WAIT_MS / 1000} s (try ${attempt} of 3)`);
            await sleep(RATE_WAIT_MS);
        }
    }
}

async function main()
{
    // 1. Count how many feed issues each repo has (a repo with more good first issues is more likely to be opened)
    const count = new Map();
    for (const language of FEED_LANGUAGES)
        for (let page = 1; page <= PAGES; page++)
        {
            const { issues } = await search(language, page);
            for (const i of issues)
            {
                const repo = i.repo.toLowerCase();
                count.set(repo, (count.get(repo) || 0) + 1);
            }
            await sleep(SEARCH_GAP_MS);
        }

    // 2. The repos with the most issues first
    const top = [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, HOW_MANY);

    // 3. Queue only repos we've never seen (ready, refreshing, queued and failed repos are left alone)
    await databaseConnect();
    let queued = 0;
    for (const [repo, n] of top)
    {
        if (DRY_RUN)
        {
            const known = await RepoIndex.exists({ repo });
            console.log(`${known ? 'skip       ' : 'would queue'} ${repo} (${n} feed issues)`);
            continue;
        }
        // $setOnInsert + upsert: create the ticket only if the repo has no document yet, in one atomic step
        const r = await RepoIndex.updateOne(
            { repo },
            { $setOnInsert: { status: 'queued', queuedAt: new Date(), source: 'preindex', attempts: 0 } },
            { upsert: true }
        );
        if (r.upsertedCount) { queued++; console.log(`queued ${repo} (${n} feed issues)`); }
        else console.log(`skip   ${repo}: already known`);
    }
    console.log(DRY_RUN ? 'dry run: nothing written' : `done: ${queued} queued, ${top.length - queued} skipped`);
    await mongoose.disconnect();
}

main().catch(async (err) =>
{
    console.error('preindex failed:', err.message);
    await mongoose.disconnect();
    process.exit(1);
});
