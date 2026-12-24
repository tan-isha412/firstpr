// The Day 15 indexing queue: who gets claimed first, leases, retries with backoff, refresh checks.
const { useDatabase, github } = require('./helpers');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { RepoIndex } = require('../models/RepoIndex');
const EmbedUsage = require('../models/EmbedUsage');
const { CodeChunk } = require('../models/CodeChunk');
const { trimStorage } = require('../services/indexService');
const { geminiDay } = require('../services/pauseService');
const { claim, claimNextJob, processJob, checkForUpdates, budgetUsedUp } = require('../worker');

useDatabase();
beforeEach(async () => { await RepoIndex.deleteMany({}); });

const ago = (min) => new Date(Date.now() - min * 60000);
const later = (min) => new Date(Date.now() + min * 60000);

test('claim order: users first (oldest first, abandoned jobs included), then pre-index; never live or future jobs', async () =>
{
    await RepoIndex.create([
        { repo: 'a/user-old', status: 'queued', queuedAt: ago(3), source: 'user' },
        { repo: 'a/preindex', status: 'queued', queuedAt: ago(10), source: 'preindex' },
        { repo: 'a/user-new', status: 'queued', queuedAt: ago(1), source: 'user' },
        { repo: 'a/abandoned', status: 'indexing', queuedAt: ago(5), lockedUntil: ago(1), source: 'user', attempts: 1 },
        { repo: 'a/live', status: 'indexing', queuedAt: ago(20), lockedUntil: later(10), source: 'user' },
        { repo: 'a/retry-later', status: 'queued', queuedAt: later(4), source: 'user' },
        { repo: 'a/done', status: 'ready', queuedAt: ago(30) },
    ]);
    const order = [];
    for (let job = await claimNextJob(); job; job = await claimNextJob()) order.push(job.repo);
    assert.deepEqual(order, ['a/abandoned', 'a/user-old', 'a/user-new', 'a/preindex']);
    const abandoned = await RepoIndex.findOne({ repo: 'a/abandoned' });
    assert.equal(abandoned.attempts, 2);
    assert.ok(abandoned.lockedUntil > later(14));
});

// Rows from before the queue (added Dec 20, 2026) say 'indexing' but have no lease, no queuedAt and no source.
// A comparison with a date never matches a missing one, so they waited for ever.
test("a job left at 'indexing' without a lease is taken, by one worker only", async () =>
{
    await RepoIndex.collection.insertMany([
        { repo: 'a/before-queue', status: 'indexing', chunkCount: 0 },
        { repo: 'a/null-lease', status: 'indexing', lockedUntil: null, source: 'user' },
    ]);
    const jobs = (await Promise.all(Array.from({ length: 6 }, () => claimNextJob()))).filter(Boolean);
    assert.deepEqual(jobs.map((j) => j.repo).sort(), ['a/before-queue', 'a/null-lease']);
    assert.ok(jobs.every((j) => j.lockId && j.lockedUntil > later(14)));
    assert.equal(await claimNextJob(), null);                       // both have a lease now
});

test('ten workers racing for one job: exactly one gets it', async () =>
{
    await RepoIndex.create({ repo: 'a/one', status: 'queued', queuedAt: ago(1) });
    const results = await Promise.all(Array.from({ length: 10 }, () => claim({})));
    assert.equal(results.filter(Boolean).length, 1);
});

test('a finished job is ready, with its counters reset', async () =>
{
    await RepoIndex.create({ repo: 'a/ok', status: 'queued', queuedAt: ago(1) });
    const job = await claimNextJob();
    await processJob(job, async () => ({ commitSha: 'abc', fileCount: 3, chunkCount: 7 }));
    const doc = await RepoIndex.findOne({ repo: 'a/ok' });
    assert.equal(doc.status, 'ready');
    assert.equal(doc.commitSha, 'abc');
    assert.equal(doc.chunkCount, 7);
    assert.equal(doc.attempts, 0);
    assert.equal(doc.lockedUntil, null);
});

// The case a Reddit commenter raised: worker A pauses past its lease, worker B takes over and
// finishes. When A wakes up it must not overwrite B's result, touch the chunks, or retry the job.
test('a worker that paused past its lease and lost the job writes nothing when it wakes up', async () =>
{
    await RepoIndex.create({ repo: 'a/paused', status: 'queued', queuedAt: ago(1) });
    const jobA = await claimNextJob();
    await RepoIndex.updateOne({ _id: jobA._id }, { lockedUntil: ago(1) });         // A froze, its lease ran out
    const jobB = await claimNextJob();
    assert.equal(jobB.repo, 'a/paused');
    assert.notEqual(jobB.lockId, jobA.lockId);
    await processJob(jobB, async () => ({ commitSha: 'from-b', fileCount: 2, chunkCount: 5 }));

    // A wakes up mid-index: its check before writing chunks stops it
    let wroteChunks = false;
    await processJob(jobA, async (repo, stillOwns) => { await stillOwns(); wroteChunks = true; return { commitSha: 'from-a', fileCount: 9, chunkCount: 99 }; });
    assert.equal(wroteChunks, false);
    // A wakes up right before saving: its final write matches nothing
    await processJob(jobA, async () => ({ commitSha: 'from-a', fileCount: 9, chunkCount: 99 }));
    // A wakes up and fails: it doesn't put B's finished job back in the queue
    await processJob(jobA, async () => { throw new Error('network blip'); });

    const doc = await RepoIndex.findOne({ repo: 'a/paused' });
    assert.equal(doc.status, 'ready');
    assert.equal(doc.commitSha, 'from-b');
    assert.equal(doc.chunkCount, 5);
    assert.equal(doc.error, null);
});

test('a temporary failure goes back in the queue with backoff; the 3rd failure gives up', async () =>
{
    await RepoIndex.create({ repo: 'a/flaky', status: 'queued', queuedAt: ago(1) });
    const fail = async () => { throw new Error('GitHub hiccup'); };

    await processJob(await claimNextJob(), fail);                       // attempt 1 → retry in 2 min
    let doc = await RepoIndex.findOne({ repo: 'a/flaky' });
    assert.equal(doc.status, 'queued');
    const waitMin = (doc.queuedAt - Date.now()) / 60000;
    assert.ok(waitMin > 1.9 && waitMin <= 2, `waited ${waitMin} min`);
    assert.equal(await claimNextJob(), null);                            // not due yet

    await RepoIndex.updateOne({ repo: 'a/flaky' }, { queuedAt: ago(0.1) });
    await processJob(await claimNextJob(), fail);                       // attempt 2 → retry in 4 min
    doc = await RepoIndex.findOne({ repo: 'a/flaky' });
    assert.ok((doc.queuedAt - Date.now()) / 60000 > 3.9);

    await RepoIndex.updateOne({ repo: 'a/flaky' }, { queuedAt: ago(0.1) });
    await processJob(await claimNextJob(), fail);                       // attempt 3 → failed
    doc = await RepoIndex.findOne({ repo: 'a/flaky' });
    assert.equal(doc.status, 'failed');
    assert.equal(doc.error, 'GitHub hiccup');
});

test('a job that can never succeed fails on the first try', async () =>
{
    await RepoIndex.create({ repo: 'a/huge', status: 'queued', queuedAt: ago(1) });
    await processJob(await claimNextJob(), async () => { throw Object.assign(new Error('Repository is too large to index'), { retryable: false }); });
    const doc = await RepoIndex.findOne({ repo: 'a/huge' });
    assert.equal(doc.status, 'failed');
    assert.equal(doc.attempts, 1);
});

test('refresh check: a new commit re-queues the repo, the same commit only updates the check time', async () =>
{
    github.trees.set('a/changed', { sha: 'new-sha', files: {} });
    github.trees.set('a/same', { sha: 'same-sha', files: {} });
    github.trees.set('a/unused', { sha: 'new-sha', files: {} });
    await RepoIndex.create([
        { repo: 'a/changed', status: 'ready', commitSha: 'old-sha', chunkCount: 5, lastCheckedAt: ago(60 * 25), lastUsedAt: ago(60) },
        { repo: 'a/same', status: 'ready', commitSha: 'same-sha', chunkCount: 5, lastUsedAt: ago(60 * 24 * 6) },
        { repo: 'a/recent', status: 'ready', commitSha: 'x', lastCheckedAt: ago(5), lastUsedAt: ago(1) },
        { repo: 'a/unused', status: 'ready', commitSha: 'old-sha', chunkCount: 5, lastCheckedAt: ago(60 * 25), lastUsedAt: ago(60 * 24 * 8) },
    ]);
    await checkForUpdates();
    const changed = await RepoIndex.findOne({ repo: 'a/changed' });
    assert.equal(changed.status, 'queued');
    assert.equal(changed.source, 'refresh');
    assert.equal(changed.chunkCount, 5);                                  // old chunks keep serving meanwhile
    const same = await RepoIndex.findOne({ repo: 'a/same' });
    assert.equal(same.status, 'ready');
    assert.ok(same.lastCheckedAt > ago(1));
    const recent = await RepoIndex.findOne({ repo: 'a/recent' });
    assert.ok(recent.lastCheckedAt < ago(4));                             // not checked again so soon
    const unused = await RepoIndex.findOne({ repo: 'a/unused' });
    assert.equal(unused.status, 'ready');                                 // nobody opened it in 7 days: not re-read
    assert.ok(unused.lastCheckedAt < ago(60 * 24));
});

test("Gemini's daily limit used up: the job waits for the reset without losing an attempt", async () =>
{
    await RepoIndex.create({ repo: 'a/later', status: 'queued', queuedAt: ago(1), chunkCount: 1 });
    const resetAt = later(60 * 23);
    await processJob(await claimNextJob(), async () => { throw Object.assign(new Error("Gemini's daily limit for reading code is used up"), { quotaResetAt: resetAt }); });
    const doc = await RepoIndex.findOne({ repo: 'a/later' });
    assert.equal(doc.status, 'queued');
    assert.equal(doc.attempts, 0);
    assert.equal(doc.queuedAt.getTime(), resetAt.getTime());
    assert.equal(doc.chunkCount, 1);                                      // the old index keeps working
    assert.equal(await claimNextJob(), null);                             // not before the reset
});

test("the worker stops reading repos once it has spent today's embedding budget", async () =>
{
    await EmbedUsage.deleteMany({});
    assert.equal(await budgetUsedUp(), false);
    await EmbedUsage.create({ day: geminiDay(), index: 600, search: 40 });
    assert.equal(await budgetUsedUp(), true);
});

test('storage guard: over the limit, the code of the least-used repos goes first', async () =>
{
    process.env.MAX_STORED_CHUNKS = '12';
    await CodeChunk.deleteMany({});
    await RepoIndex.create([
        { repo: 's/old', status: 'ready', chunkCount: 5, lastUsedAt: ago(60 * 24 * 10) },
        { repo: 's/never', status: 'ready', chunkCount: 5 },                          // pre-indexed, never opened
        { repo: 's/recent', status: 'ready', chunkCount: 5, lastUsedAt: ago(60) },
        { repo: 's/just-read', status: 'ready', chunkCount: 5 },                      // the job that just finished
        { repo: 's/queued', status: 'queued', chunkCount: 5, queuedAt: ago(1) },      // someone is waiting on it
    ]);
    const vector = new Array(768).fill(0);
    for (const repo of ['s/old', 's/never', 's/recent', 's/just-read'])
        await CodeChunk.insertMany(Array.from({ length: 5 }, (_, i) => ({ repo, path: `f${i}.js`, startLine: 1, endLine: 2, text: `${repo} ${i}`, embedding: vector })));
    try
    {
        assert.deepEqual(await trimStorage('s/just-read'), ['s/never', 's/old']);    // 20 chunks → 10 (target 90% of 12)
        assert.equal(await CodeChunk.countDocuments(), 10);
        assert.deepEqual((await RepoIndex.find().sort({ repo: 1 })).map((r) => r.repo), ['s/just-read', 's/queued', 's/recent']);
        assert.deepEqual(await trimStorage('s/just-read'), []);                       // under the limit: nothing to do
    }
    finally { delete process.env.MAX_STORED_CHUNKS; }
});
