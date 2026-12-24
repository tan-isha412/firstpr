// Reading a repo costs 5 AI uses. A read that fails for good gives them back, once, to whoever paid.
const { useDatabase, makeUser, cookieFor, github } = require('./helpers');
const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const app = require('../app');
const User = require('../models/User');
const SiteUsage = require('../models/SiteUsage');
const PaidRead = require('../models/PaidRead');
const { RepoIndex } = require('../models/RepoIndex');
const { CodeChunk } = require('../models/CodeChunk');
const { aiLeft, today, DAILY_AI_LIMIT } = require('../services/quotaService');
const { claimNextJob, processJob } = require('../worker');

useDatabase();
beforeEach(() => Promise.all([RepoIndex, CodeChunk, SiteUsage, PaidRead].map((m) => m.deleteMany({}))));

const REPO = 'acme/widgets';
const ask = (user, repo = REPO) => request(app).post('/api/repos/index').set('Cookie', cookieFor(user)).send({ repo });
const left = async (user) => aiLeft(await User.findById(user._id));
const siteUses = async (day = today()) => (await SiteUsage.findOne({ day }))?.uses ?? 0;
const error = (message, extra) => Object.assign(new Error(message), extra);
const fail = (err) => async () => { throw err; };
const gone = () => error('Repository not found', { retryable: false });
const succeed = async () => ({ commitSha: 'abc', fileCount: 1, chunkCount: 2 });
const makeDue = () => RepoIndex.updateMany({}, { queuedAt: new Date(0) });


describe('a failed read', () =>
{
    test('gives the 5 uses back to the user and the site, only after the last try', async () =>
    {
        const user = await makeUser();
        await ask(user).expect(202);
        assert.equal(await left(user), DAILY_AI_LIMIT - 5);
        assert.equal(await siteUses(), 5);
        for (const expected of [DAILY_AI_LIMIT - 5, DAILY_AI_LIMIT - 5, DAILY_AI_LIMIT])
        {
            await makeDue();
            await processJob(await claimNextJob(), fail(error('GitHub could not send the repository (503)')));
            assert.equal(await left(user), expected);
        }
        assert.equal((await RepoIndex.findOne({ repo: REPO })).status, 'failed');
        assert.equal(await siteUses(), 0);
    });

    test('trying again charges again, and gives back again', async () =>
    {
        const user = await makeUser();
        for (let i = 0; i < 2; i++)
        {
            await ask(user).expect(202);
            assert.equal(await left(user), DAILY_AI_LIMIT - 5);
            await processJob(await claimNextJob(), fail(gone()));
            assert.equal(await left(user), DAILY_AI_LIMIT);
        }
    });

    test('after midnight: the uses come back on the new day, and the site count of the day they were charged goes down', async () =>
    {
        const user = await makeUser();
        await ask(user).expect(202);
        await User.updateOne({ _id: user._id }, { 'aiUsage.day': '2026-01-01' });          // the charge was on another day
        await RepoIndex.updateOne({ repo: REPO }, { 'payment.day': '2026-01-01' });
        await SiteUsage.create({ day: '2026-01-01', uses: 9 });
        await processJob(await claimNextJob(), fail(gone()));
        assert.equal(await left(user), DAILY_AI_LIMIT + 5);
        assert.equal(await siteUses('2026-01-01'), 4);
        assert.equal(await siteUses(), 5);                                                   // today's count belongs to others
    });

    test('a daily limit is only a wait: nothing is given back yet', async () =>
    {
        const user = await makeUser();
        await ask(user).expect(202);
        await processJob(await claimNextJob(), fail(error('limit', { quotaResetAt: new Date(Date.now() + 60000) })));
        assert.equal(await left(user), DAILY_AI_LIMIT - 5);
    });

    test('a worker that lost the job gives nothing back; the one that has it does, once', async () =>
    {
        const user = await makeUser();
        await ask(user).expect(202);
        const slow = await claimNextJob();
        await RepoIndex.updateOne({ repo: REPO }, { lockedUntil: new Date(0) });
        const current = await claimNextJob();
        await processJob(slow, fail(gone()));
        assert.equal(await left(user), DAILY_AI_LIMIT - 5);
        await processJob(current, fail(gone()));
        await processJob(current, fail(gone()));
        assert.equal(await left(user), DAILY_AI_LIMIT);
    });

    test('a background read that a user moved forward for free gives nothing back', async () =>
    {
        await RepoIndex.create({ repo: REPO, status: 'queued', source: 'preindex', queuedAt: new Date(0) });
        const user = await makeUser({ aiUsage: { day: today(), count: 7 } });
        await ask(user).expect(202);
        await processJob(await claimNextJob(), fail(gone()));
        assert.equal(await left(user), DAILY_AI_LIMIT - 7);
    });

    test('a repository without readable code fails, and gives the uses back', async () =>
    {
        github.trees.set('acme/pictures', { sha: 's1', files: { 'logo.png': 'x' } });
        const user = await makeUser();
        await ask(user, 'acme/pictures').expect(202);
        await processJob(await claimNextJob());
        const doc = await RepoIndex.findOne({ repo: 'acme/pictures' });
        assert.equal(doc.status, 'failed');
        assert.match(doc.error, /no code/);
        assert.equal(await left(user), DAILY_AI_LIMIT);
    });
});

describe('never charged twice', () =>
{
    test('ten requests at once, from two users: one charge in all', async () =>
    {
        const [a, b] = [await makeUser(), await makeUser()];
        const answers = await Promise.all(Array.from({ length: 10 }, (_, i) => ask(i % 2 ? a : b)));
        // One user's fifth charge in the same instant can meet the daily limit, before the extra ones are given back
        assert.ok(answers.every((r) => r.status === 202 || r.status === 429));
        assert.equal(await RepoIndex.countDocuments({ status: 'queued' }), 1);
        assert.equal((await left(a)) + (await left(b)), 2 * DAILY_AI_LIMIT - 5);
        assert.equal(await siteUses(), 5);
    });

    test('two requests at once with exactly 5 uses left: one read in line, paid once', async () =>
    {
        const user = await makeUser({ aiUsage: { day: today(), count: DAILY_AI_LIMIT - 5 } });
        const answers = await Promise.all([ask(user), ask(user)]);
        assert.ok(answers.some((r) => r.status === 202));                                     // the other may get 429
        assert.equal(await RepoIndex.countDocuments({ status: 'queued' }), 1);
        assert.equal(await left(user), 0);
    });

    test('code that was removed to save space is read again for free, but only for the user who paid', async () =>
    {
        const [payer, other] = [await makeUser(), await makeUser()];
        await ask(payer).expect(202);
        await processJob(await claimNextJob(), succeed);
        assert.equal(await left(payer), DAILY_AI_LIMIT - 5);
        await RepoIndex.deleteMany({});                                                      // what trimStorage does
        await ask(payer).expect(202);
        assert.equal(await left(payer), DAILY_AI_LIMIT - 5);
        await processJob(await claimNextJob(), fail(gone()));                                // free, so nothing to give back
        assert.equal(await left(payer), DAILY_AI_LIMIT - 5);
        await ask(other).expect(202);
        assert.equal(await left(other), DAILY_AI_LIMIT - 5);
    });
});

test('nobody can see who paid', async () =>
{
    const user = await makeUser();
    const asked = await ask(user).expect(202);
    const again = await ask(await makeUser()).expect(202);
    const status = await request(app).get(`/api/repos/status?repo=${REPO}`).set('Cookie', cookieFor(user)).expect(200);
    for (const r of [asked, again, status])
        assert.ok(!('payment' in r.body) && !JSON.stringify(r.body).includes(String(user._id)));
    assert.equal(String((await RepoIndex.findOne({ repo: REPO }).select('+payment')).payment.user), String(user._id));
});
