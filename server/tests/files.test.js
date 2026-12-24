// "Code that matches this issue" on the Coach page: it runs by itself when the page opens, so it's free.
// One search per issue per repo version; opening the page again reuses the saved answer.
const { useDatabase, makeUser, cookieFor, gemini, github } = require('./helpers');
const { test, before, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const app = require('../app');
const User = require('../models/User');
const Contribution = require('../models/Contribution');
const SiteUsage = require('../models/SiteUsage');
const { CodeChunk } = require('../models/CodeChunk');
const { RepoIndex } = require('../models/RepoIndex');
const { runIndexJob } = require('../services/indexService');
const { FILE_SEARCHES_PER_DAY } = require('../middleware/security');

const REPO = 'acme/files';
useDatabase();
github.addIssue({ repo: REPO, number: 1, title: 'Coupon is not applied to the cart total' });
github.addIssue({ repo: 'acme/nofiles', number: 1, title: 'Nothing to find' });
before(async () =>
{
    github.trees.set(REPO, { sha: 'v1', files: {
        'src/cart.js': 'function cartTotal(items, coupon) {\n  // apply the coupon to the cart total\n}\n',
        'src/login.js': 'function login(user, password) {\n  // check the password\n}\n',
    } });
    const { embedded, ...result } = await runIndexJob(REPO);
    await RepoIndex.create({ repo: REPO, status: 'ready', ...result });
});
beforeEach(() => gemini.reset());
afterEach(() => RepoIndex.updateOne({ repo: REPO }, { status: 'ready', commitSha: 'v1' }));

async function save(user, repo = REPO)
{
    const res = await request(app).post('/api/contributions').set('Cookie', cookieFor(user))
        .send({ url: `https://github.com/${repo}/issues/1` }).expect(201);
    return res.body._id;
}
const open = (user, id) => request(app).get(`/api/contributions/${id}/files`).set('Cookie', cookieFor(user));
const setIndex = (fields) => RepoIndex.updateOne({ repo: REPO }, fields);
const used = async (user) => (await User.findById(user._id)).aiUsage?.count ?? 0;
const siteUsed = async () => (await SiteUsage.find()).reduce((sum, row) => sum + row.uses, 0);

test('opening the page finds the files and uses no AI uses; opening it again does not search again', async () =>
{
    const user = await makeUser();
    const id = await save(user);
    const siteBefore = await siteUsed();
    const first = await open(user, id).expect(200);
    assert.equal(first.body.files[0].path, 'src/cart.js');
    const second = await open(user, id).expect(200);
    assert.deepEqual(second.body.files.map((f) => f.path), first.body.files.map((f) => f.path));
    assert.equal(gemini.calls.embed, 1);
    assert.equal(await used(user), 0);
    assert.equal(await siteUsed(), siteBefore);
});

test('the same issue opened in several tabs at once works in all of them', async () =>
{
    const user = await makeUser();
    const id = await save(user);
    const all = await Promise.all([1, 2, 3, 4].map(() => open(user, id)));
    assert.deepEqual(all.map((r) => r.status), [200, 200, 200, 200]);
});

test('it still works when the user has no AI uses left', async () =>
{
    const { today, DAILY_AI_LIMIT } = require('../services/quotaService');
    const user = await makeUser({ aiUsage: { day: today(), count: DAILY_AI_LIMIT } });
    await open(user, await save(user)).expect(200);
});

test('an empty result is saved too', async () =>
{
    await RepoIndex.create({ repo: 'acme/nofiles', status: 'ready', commitSha: 'v1', chunkCount: 0 });
    const user = await makeUser();
    const id = await save(user, 'acme/nofiles');
    assert.deepEqual((await open(user, id).expect(200)).body.files, []);
    // If it searched again, it would find this chunk
    const { _id, ...chunk } = await CodeChunk.findOne({ repo: REPO }).lean();
    await CodeChunk.create({ ...chunk, repo: 'acme/nofiles' });
    assert.deepEqual((await open(user, id).expect(200)).body.files, []);
    assert.equal(gemini.calls.embed, 0);
});

test('while the repo is read again: one search from the old code, then one more when the read is done', async () =>
{
    const user = await makeUser();
    const id = await save(user);
    await setIndex({ status: 'queued' });
    await open(user, id).expect(200);
    await open(user, id).expect(200);
    await setIndex({ status: 'indexing' });
    await open(user, id).expect(200);
    assert.equal(gemini.calls.embed, 1);
    await setIndex({ status: 'ready' });              // same commit on purpose: scripts/reindex.js does this
    await open(user, id).expect(200);
    await open(user, id).expect(200);
    assert.equal(gemini.calls.embed, 2);
});

test('a failed update does not search again on every open', async () =>
{
    const user = await makeUser();
    const id = await save(user);
    await setIndex({ status: 'failed' });
    await open(user, id).expect(200);
    await open(user, id).expect(200);
    assert.equal(gemini.calls.embed, 1);
});

test('a new version of the repo is searched once', async () =>
{
    const user = await makeUser();
    const id = await save(user);
    await open(user, id).expect(200);
    await setIndex({ commitSha: 'v2' });
    await open(user, id).expect(200);
    await open(user, id).expect(200);
    assert.equal(gemini.calls.embed, 2);
});

test('new searches have a daily limit per user; saved answers and failed searches do not count', async () =>
{
    const user = await makeUser();
    const id = await save(user);
    gemini.failNext = Object.assign(new Error('bad request'), { status: 400 });
    assert.ok((await open(user, id)).status >= 500);
    for (let i = 0; i < FILE_SEARCHES_PER_DAY; i++)
    {
        await Contribution.updateOne({ _id: id }, { $unset: { filesCommitSha: '' } });      // forget the answer: search again
        await open(user, id).expect(200);
        await open(user, id).expect(200);                                                    // saved: free of the limit
    }
    await Contribution.updateOne({ _id: id }, { $unset: { filesCommitSha: '' } });
    const res = await open(user, id).expect(429);
    assert.match(res.body.message, /tomorrow/);
    const other = await makeUser();
    await open(other, await save(other)).expect(200);                                        // another user is not affected
});
