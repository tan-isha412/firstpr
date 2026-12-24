// Reading repos pauses when a daily limit is used up. The pause is saved, so the page can say when it ends.
const { useDatabase, makeUser, cookieFor } = require('./helpers');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const app = require('../app');
const { RepoIndex } = require('../models/RepoIndex');
const EmbedUsage = require('../models/EmbedUsage');
const WorkerState = require('../models/WorkerState');
const { recordUsage } = require('../services/usageService');
const { geminiDay, nextGeminiReset, savePause, clearPause } = require('../services/pauseService');
const { claimNextJob, processJob, budgetUsedUp } = require('../worker');

useDatabase();
beforeEach(() => Promise.all([RepoIndex.deleteMany({}), EmbedUsage.deleteMany({}), WorkerState.deleteMany({})]));

const ago = (min) => new Date(Date.now() - min * 60000);
const later = (min) => new Date(Date.now() + min * 60000);
const status = async (repo) => (await request(app).get(`/api/repos/status?repo=${repo}`)
    .set('Cookie', cookieFor(await makeUser())).expect(200)).body;

test("Gemini's day starts at midnight in California, in winter and in summer", () =>
{
    assert.equal(geminiDay(new Date('2026-12-24T07:59:00Z')), '2026-12-23');
    assert.equal(geminiDay(new Date('2026-12-24T08:00:00Z')), '2026-12-24');
    assert.equal(nextGeminiReset(new Date('2026-12-23T13:45:00Z')).toISOString(), '2026-12-24T08:00:00.000Z');
    assert.equal(nextGeminiReset(new Date('2026-12-24T08:00:00Z')).toISOString(), '2026-12-25T08:00:00.000Z');
    assert.equal(nextGeminiReset(new Date('2026-07-01T12:00:00Z')).toISOString(), '2026-07-02T07:00:00.000Z');
    // the two days the clocks change (23 and 25 hours long), and the end of a year
    assert.equal(nextGeminiReset(new Date('2026-03-08T09:00:00Z')).toISOString(), '2026-03-09T07:00:00.000Z');
    assert.equal(nextGeminiReset(new Date('2026-11-01T08:00:00Z')).toISOString(), '2026-11-02T08:00:00.000Z');
    assert.equal(nextGeminiReset(new Date('2026-12-31T20:00:00Z')).toISOString(), '2027-01-01T08:00:00.000Z');
});

test("the worker's budget is counted by Gemini's day, and the pause is saved until that day ends", async () =>
{
    await recordUsage('index', null, { log: false });
    await recordUsage('search', null, { log: false });
    await recordUsage('hint', null, { log: false });
    const row = await EmbedUsage.findOne({ day: geminiDay() }).lean();
    assert.equal(row.index, 1);
    assert.equal(row.search, 1);
    assert.equal(await budgetUsedUp(), false);

    await EmbedUsage.updateOne({ day: geminiDay() }, { index: 500 });
    assert.equal(await budgetUsedUp(), true);
    const saved = await WorkerState.findOne().lean();
    assert.equal(saved.reason, 'budget');
    assert.equal(saved.pausedUntil.getTime(), nextGeminiReset().getTime());
});

test("Gemini's own limit: the pause is saved, and every repo that waits shows it", async () =>
{
    await RepoIndex.create([
        { repo: 'a/first', status: 'queued', queuedAt: ago(5) },
        { repo: 'a/second', status: 'queued', queuedAt: ago(1) },
    ]);
    const resetAt = later(60 * 10);
    await processJob(await claimNextJob(), async () => { throw Object.assign(new Error('limit'), { quotaResetAt: resetAt }); });
    for (const repo of ['a/first', 'a/second'])
    {
        const s = await status(repo);
        assert.equal(s.status, 'queued');
        assert.deepEqual(s.pause, { until: resetAt.toISOString(), reason: 'gemini' });
    }
});

test('the pause is visible before someone pays to read a repo', async () =>
{
    const until = later(60);
    await savePause(until, 'gemini');
    await RepoIndex.create({ repo: 'a/broken', status: 'failed', error: 'x' });
    assert.deepEqual((await status('a/new')).pause, { until: until.toISOString(), reason: 'gemini' });
    assert.equal((await status('a/new')).status, 'not_indexed');
    assert.equal((await status('a/broken')).pause.reason, 'gemini');
});

test('a pause that is over, or cleared by a worker restart, is not shown', async () =>
{
    await savePause(ago(1), 'budget');
    assert.equal((await status('a/new')).pause, undefined);
    await savePause(later(60), 'gemini');
    await clearPause();
    assert.equal((await status('a/new')).pause, undefined);
});

test('a normal retry is not a pause: the answer has the time of the next try and the last error', async () =>
{
    await RepoIndex.create({ repo: 'a/flaky', status: 'queued', queuedAt: ago(1) });
    await processJob(await claimNextJob(), async () => { throw new Error('GitHub hiccup'); });
    const s = await status('a/flaky');
    assert.equal(s.pause, undefined);
    assert.equal(s.error, 'GitHub hiccup');
    assert.ok(new Date(s.queuedAt) > new Date());
});
