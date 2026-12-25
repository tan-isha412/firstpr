// The Coach page's check: is this issue still free for me? It asks GitHub each time the page opens.
const { useDatabase, makeUser, cookieFor, github } = require('./helpers');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const app = require('../app');
const Contribution = require('../models/Contribution');
const { ISSUE_CHECKS } = require('../middleware/security');

process.env.GITHUB_API_TOKEN = 'fake-token';
useDatabase();
github.addIssue({ repo: 'acme/check', number: 1 });
beforeEach(() => { process.env.GITHUB_API_TOKEN = 'fake-token'; });

const HOUR = 3600e3;
const ask = (login, body = 'Can I work on this?', hours = 5, authorAssociation = 'NONE') =>
    ({ body, createdAt: new Date(Date.now() - hours * HOUR).toISOString(), authorAssociation, author: { login } });
const pr = (login, state = 'OPEN') => ({ state, author: login ? { login } : null });
const issue = ({ state = 'OPEN', assignees = [], prs = [], comments = [] } = {}) => ({
    state, assignees: { nodes: assignees.map((login) => ({ login })) },
    closedByPullRequestsReferences: { nodes: prs }, comments: { nodes: comments },
});
async function saved()
{
    const user = await makeUser();
    const res = await request(app).post('/api/contributions').set('Cookie', cookieFor(user))
        .send({ url: 'https://github.com/acme/check/issues/1' }).expect(201);
    const check = () => request(app).get(`/api/contributions/${res.body._id}/check`).set('Cookie', cookieFor(user));
    return { user, id: res.body._id, check };
}
const onGithub = (found) => github.checks.set('acme/check#1', found);

test('it says what is true on GitHub now, the most important fact first', async () =>
{
    const { user, check } = await saved();
    const me = user.userName.toUpperCase();                  // GitHub names ignore capital letters
    const cases = [
        ['clear', issue()],
        ['clear', issue({ comments: [ask('someone', 'This also happens on Firefox.')] })],
        ['clear', issue({ prs: [pr('other', 'CLOSED')] })],
        ['claimed', issue({ comments: [ask('other')] })],
        ['claimed', issue({ comments: [ask('other', undefined, 9), ask(me, undefined, 2)] })],      // they asked before me
        ['assigned', issue({ assignees: ['other'], comments: [ask('other')] })],
        ['pull_request', issue({ prs: [pr('other')], assignees: ['other'] })],
        ['pull_request', issue({ prs: [pr(null)] })],                                               // a deleted account
        ['closed', issue({ state: 'CLOSED', prs: [pr('other', 'MERGED')] })],
    ];
    for (const [expected, found] of cases)
    {
        onGithub(found);
        assert.equal((await check().expect(200)).body.result, expected);
    }
});

test("my own comment, assignment and pull request don't warn me", async () =>
{
    const { user, check } = await saved();
    const me = user.userName;
    for (const [expected, found] of [
        ['clear', issue({ comments: [ask(me)] })],
        ['mine', issue({ assignees: [me], comments: [ask('other')] })],
        ['mine', issue({ prs: [pr(me)] })],
        ['mine', issue({ state: 'CLOSED', prs: [pr(me, 'MERGED')] })],
        ['pull_request', issue({ assignees: [me], prs: [pr('other')] })],
    ])
    {
        onGithub(found);
        assert.equal((await check().expect(200)).body.result, expected);
    }
});

test('it counts the comments of other people, also when nobody asked for the issue', async () =>
{
    const { user, check } = await saved();
    const plain = ask('someone', 'This also happens on Firefox.', 3);
    for (const [found, count, lastAt] of [
        [issue(), 0, null],
        [issue({ comments: [plain] }), 1, plain.createdAt],
        [issue({ comments: [plain, ask(user.userName, 'Thanks', 1)] }), 1, plain.createdAt],
        [issue({ comments: [ask(user.userName)] }), 0, null],
        [issue({ comments: [null, plain] }), 1, plain.createdAt],
        [issue({ assignees: ['other'], comments: [plain] }), 1, plain.createdAt],
        [{ ...issue(), comments: { totalCount: 45, nodes: [plain] } }, 45, plain.createdAt],     // only the last 30 are read
    ])
    {
        onGithub(found);
        assert.deepEqual((await check().expect(200)).body.comments, { count, lastAt });
    }
});

test('an issue that is gone from GitHub', async () =>
{
    const { check } = await saved();
    github.checks.delete('acme/check#1');
    assert.equal((await check().expect(200)).body.result, 'missing');
});

test('a failed or partial answer is an error, never "clear"', async () =>
{
    const { check } = await saved();
    for (const [status, found] of [
        [502, { answer: {}, status: 502 }],
        [502, { answer: { message: 'Bad credentials' }, status: 401 }],
        [503, { answer: { message: 'You have exceeded a secondary rate limit' }, status: 403 }],
        [503, { answer: { errors: [{ type: 'RATE_LIMITED' }] } }],
        [502, { answer: { data: { repository: null }, errors: [{ type: 'SOMETHING' }] } }],
        [502, { ...issue(), comments: null }],
    ])
    {
        onGithub(found);
        await check().expect(status);
    }
    process.env.GITHUB_API_TOKEN = '';
    await check().expect(503);
});

test('it sends no names or comment text, and changes nothing that is saved', async () =>
{
    const { id, check } = await saved();
    const before = await Contribution.findById(id).lean();
    onGithub(issue({ comments: [ask('private-person', 'Can I work on this? My secret plan')] }));
    const res = await check().expect(200);
    assert.deepEqual(Object.keys(res.body).sort(), ['checkedAt', 'claim', 'comments', 'result']);
    assert.doesNotMatch(res.text, /private-person|secret plan/);
    assert.deepEqual(await Contribution.findById(id).lean(), before);
});

test("only the owner can check a card, and one user can't use up the GitHub limit", async () =>
{
    const { id, check } = await saved();
    onGithub(issue());
    const other = await makeUser();
    await request(app).get(`/api/contributions/${id}/check`).set('Cookie', cookieFor(other)).expect(404);
    await request(app).get(`/api/contributions/${id}/check`).expect(401);
    for (let i = 0; i < ISSUE_CHECKS; i += 1) await check().expect(200);
    await check().expect(429);
});
