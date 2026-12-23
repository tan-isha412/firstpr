// The HTTP API end to end (supertest), with fake Gemini and fake GitHub.
const { useDatabase, makeUser, cookieFor, gemini, github, parseSse } = require('./helpers');
const { test, before, beforeEach, describe } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../app');
const User = require('../models/User');
const Contribution = require('../models/Contribution');
const { RepoIndex } = require('../models/RepoIndex');
const SiteUsage = require('../models/SiteUsage');
const { today, DAILY_AI_LIMIT } = require('../services/quotaService');

useDatabase();
beforeEach(() => gemini.reset());

const ISSUE_URL = 'https://github.com/acme/widgets/issues/1';
github.addIssue({ repo: 'acme/widgets', number: 1 });
github.addIssue({ repo: 'acme/widgets', number: 2, title: 'Second issue' });
github.addIssue({ repo: 'acme/widgets', number: 3, title: 'Add a dark mode', body: 'The site needs a dark theme.' });
github.addIssue({ repo: 'acme/widgets', number: 9, pullRequest: true });

const used = async (user) => (await User.findById(user._id)).aiUsage?.count ?? 0;

describe('feed', () =>
{
    // 'go' is used only here, so the feed cache (10 min, per language) can't mix with other tests
    github.feed.go = Array.from({ length: 5 }, (_, i) => ({
        id: 7000 + i, number: i + 1, title: `Go issue ${i + 1}`, html_url: `https://github.com/gopher/tools/issues/${i + 1}`,
        repository_url: 'https://api.github.com/repos/gopher/tools', labels: [{ name: 'good first issue' }], comments: 0,
        updated_at: new Date().toISOString(),
    }));

    test('signed out: a 3-issue preview, and no more pages', async () =>
    {
        const res = await request(app).get('/api/issues/feed?language=go').expect(200);
        assert.equal(res.body.issues.length, 3);
        assert.equal(res.body.preview, true);
        assert.equal(res.body.hasMore, false);
        await request(app).get('/api/issues/feed?language=go&page=2').expect(401);
    });

    test('signed in: the whole feed; a broken cookie counts as signed out', async () =>
    {
        const res = await request(app).get('/api/issues/feed?language=go').set('Cookie', cookieFor(await makeUser())).expect(200);
        assert.equal(res.body.issues.length, 5);
        assert.equal(res.body.preview, undefined);
        const broken = await request(app).get('/api/issues/feed?language=go').set('Cookie', 'token=not-a-jwt').expect(200);
        assert.equal(broken.body.issues.length, 3);
    });

    // With a GitHub token the feed uses one GraphQL search: stars and claim flags come with it.
    // 'java' is used only here. 150 issues: every 3rd repo has 5 stars, every 5th has 2000.
    const node = (i, comments = []) => ({
        databaseId: 8000 + i, number: i, title: `Java issue ${i}`, url: `https://github.com/jv/r${i}/issues/${i}`,
        updatedAt: new Date(Date.now() - i * 60e3).toISOString(), labels: { nodes: [{ name: 'good first issue' }] },
        // every 7th repo is quiet (last merge 200 days ago), the rest merged an outside PR 3 days ago
        repository: { nameWithOwner: `jv/r${i}`, stargazerCount: i % 5 === 0 ? 2000 : i % 3 === 0 ? 5 : 50,
            pullRequests: { nodes: [{ mergedAt: new Date(Date.now() - (i % 7 === 0 ? 200 : 3) * 86400e3).toISOString(), authorAssociation: 'CONTRIBUTOR' }] } },
        comments: { totalCount: comments.length, nodes: comments },
    });
    const ask = (days) => [{ body: 'Can I work on this?', createdAt: new Date(Date.now() - days * 86400e3).toISOString(), authorAssociation: 'NONE', author: { login: 'someone' } }];
    github.gqlFeed.java = Array.from({ length: 150 }, (_, i) => node(i + 1, i + 1 === 2 ? ask(1) : i + 1 === 4 ? ask(30) : []));
    async function withToken(fn)
    {
        process.env.GITHUB_API_TOKEN = 'test-token';
        try { return await fn(); }
        finally { process.env.GITHUB_API_TOKEN = ''; }
    }

    test('with a token: stars and claims come with each issue, and tiny repos are left out by default', () => withToken(async () =>
    {
        const cookie = cookieFor(await makeUser());
        const res = await request(app).get('/api/issues/feed?language=java').set('Cookie', cookie).expect(200);
        assert.equal(res.body.issues.length, 20);
        assert.ok(res.body.issues.every((i) => i.stars >= 10), 'no repo under 10 stars');
        assert.equal(res.body.hasMore, true);
        const fresh = res.body.issues.find((i) => i.number === 2);
        const stale = res.body.issues.find((i) => i.number === 4);
        assert.equal(fresh.claim.stale, false);
        assert.equal(stale.claim.stale, true);
        assert.equal(JSON.stringify(res.body).includes('Can I work on this'), false, 'comment text stays on the server');
        // in a page, issues nobody asked for come first, then stale claims, then fresh ones
        assert.equal(res.body.issues.at(-1).number, 2);
        assert.equal(res.body.issues.at(-2).number, 4);
    }));

    test('with a token: 1k+ stars, hiding claimed issues, and one shared GitHub read per language', () => withToken(async () =>
    {
        const cookie = cookieFor(await makeUser());
        const callsBefore = github.gqlCalls;
        const big = await request(app).get('/api/issues/feed?language=java&stars=1000').set('Cookie', cookie).expect(200);
        assert.equal(big.body.issues.length, 20);
        assert.ok(big.body.issues.every((i) => i.stars >= 1000));
        const page2 = await request(app).get('/api/issues/feed?language=java&stars=1000&page=2').set('Cookie', cookie).expect(200);
        assert.equal(page2.body.issues.length, 10);     // 30 of the 150 have 2000 stars
        assert.equal(page2.body.hasMore, false);
        const hidden = await request(app).get('/api/issues/feed?language=java&hideClaimed=1').set('Cookie', cookie).expect(200);
        assert.equal(hidden.body.issues.some((i) => i.number === 2), false, 'a fresh claim is hidden');
        assert.equal(hidden.body.issues.some((i) => i.number === 4), true, 'a stale claim stays');
        assert.ok(github.gqlCalls - callsBefore <= 1, 'the pool from the first test is reused, plus at most one more batch');
        await request(app).get('/api/issues/feed?language=java&stars=7').set('Cookie', cookie).expect(400);
        await request(app).get('/api/issues/feed?language=java&hideClaimed=yes').set('Cookie', cookie).expect(400);
    }));

    test('with a token: each repo says if maintainers are active, and quiet repos can be hidden', () => withToken(async () =>
    {
        const cookie = cookieFor(await makeUser());
        const all = await request(app).get('/api/issues/feed?language=java').set('Cookie', cookie).expect(200);
        const quiet = all.body.issues.find((i) => i.number % 7 === 0);
        const active = all.body.issues.find((i) => i.number === 1);
        assert.equal(quiet.activity.level, 'quiet');
        assert.equal(active.activity.level, 'active');
        assert.equal(active.activity.outsideMerged, 1);
        const hidden = await request(app).get('/api/issues/feed?language=java&hideQuiet=1').set('Cookie', cookie).expect(200);
        assert.equal(hidden.body.issues.length, 20);
        assert.ok(hidden.body.issues.every((i) => i.activity.level !== 'quiet'));
        await request(app).get('/api/issues/feed?language=java&hideQuiet=true').set('Cookie', cookie).expect(400);
    }));

    test('an expired feed is still shown at once while a fresh one loads; one far too old is reloaded first', () => withToken(async () =>
    {
        // 'python' is used only here
        const { feedCache } = require('../services/githubService');
        const titled = (t) => [901, 902, 904].map((n, i) => ({ ...node(n), title: `${t} ${i + 1}` }));   // repos with 50 stars
        const cookie = cookieFor(await makeUser());
        const titles = async () => (await request(app).get('/api/issues/feed?language=python').set('Cookie', cookie).expect(200)).body.issues.map((i) => i.title);

        github.gqlFeed.python = titled('old');
        assert.deepEqual(await titles(), ['old 1', 'old 2', 'old 3']);

        feedCache.get('python').expiresAt = Date.now() - 1000;      // just expired
        github.gqlFeed.python = titled('new');
        assert.deepEqual(await titles(), ['old 1', 'old 2', 'old 3'], 'the old list answers without waiting for GitHub');
        await new Promise((r) => setTimeout(r, 50));                // the background refresh lands
        assert.deepEqual(await titles(), ['new 1', 'new 2', 'new 3']);

        feedCache.get('python').expiresAt = Date.now() - 2 * 60 * 60 * 1000;   // two hours past its time
        github.gqlFeed.python = titled('newest');
        assert.deepEqual(await titles(), ['newest 1', 'newest 2', 'newest 3'], 'too old to show: loaded fresh first');
    }));

    test('a rejected GitHub token falls back to the plain search instead of breaking the feed', async () =>
    {
        process.env.GITHUB_API_TOKEN = 'revoked-token';
        try
        {
            // 'typescript' is used only here
            github.feed.typescript = github.feed.go;
            const res = await request(app).get('/api/issues/feed?language=typescript').set('Cookie', cookieFor(await makeUser())).expect(200);
            assert.equal(res.body.issues.length, 5);
            assert.equal(res.body.issues[0].stars, null);
        }
        finally { process.env.GITHUB_API_TOKEN = ''; }
    });

    test('a saved issue by id needs sign-in', async () =>
    {
        await request(app).get(`/api/issues/${new mongoose.Types.ObjectId()}`).expect(401);
    });
});

describe('basics', () =>
{
    test('health check reports the database', async () =>
    {
        const res = await request(app).get('/health').expect(200);
        assert.deepEqual(res.body, { status: 'ok', db: 'up' });
    });

    test('security headers are set, and the request gets an id', async () =>
    {
        const res = await request(app).get('/health');
        assert.equal(res.headers['x-content-type-options'], 'nosniff');
        assert.ok(res.headers['content-security-policy']);
        assert.equal(res.headers['x-powered-by'], undefined);
        assert.match(res.headers['x-request-id'], /^[0-9a-f-]{36}$/);
    });

    test('protected routes need a login', async () =>
    {
        await request(app).get('/api/contributions').expect(401);
        await request(app).get('/api/contributions').set('Cookie', 'token=not-a-real-token').expect(401);
    });

    test('a form-encoded POST is refused before anything else runs (CSRF defence)', async () =>
    {
        await request(app).post('/api/contributions').type('form').send('url=x').expect(415);
    });

    test('an oversized body is refused', async () =>
    {
        const user = await makeUser();
        await request(app).post('/api/contributions').set('Cookie', cookieFor(user)).send({ url: 'x'.repeat(30000) }).expect(413);
    });

    test('unknown API routes are 404 JSON', async () =>
    {
        const res = await request(app).get('/api/nope').expect(404);
        assert.ok(res.body.message);
    });
});

describe('saving issues', () =>
{
    let user, cookie;
    before(async () => { user = await makeUser(); cookie = cookieFor(user); });

    test('bad input is a 400 with a readable message', async () =>
    {
        const res = await request(app).post('/api/contributions').set('Cookie', cookie).send({ url: 'https://example.com/x' }).expect(400);
        assert.match(res.body.message, /GitHub issue link/);
        await request(app).post('/api/contributions').set('Cookie', cookie).send({}).expect(400);
        await request(app).get('/api/contributions?status=done').set('Cookie', cookie).expect(400);
        await request(app).post('/api/contributions').set('Cookie', cookie).send({ url: 'https://github.com/../etc/issues/1' }).expect(400);
        await request(app).get('/api/contributions/not-an-id').set('Cookie', cookie).expect(400);
    });

    test('save, then saving again is a 409', async () =>
    {
        const res = await request(app).post('/api/contributions').set('Cookie', cookie).send({ url: ISSUE_URL }).expect(201);
        assert.equal(res.body.status, 'saved');
        await request(app).post('/api/contributions').set('Cookie', cookie).send({ url: ISSUE_URL }).expect(409);
    });

    test('a pull request link is refused', async () =>
    {
        await request(app).post('/api/contributions').set('Cookie', cookie).send({ url: 'https://github.com/acme/widgets/issues/9' }).expect(400);
    });

    test('another user can\'t read or change my issue', async () =>
    {
        const mine = await Contribution.findOne({ user: user._id });
        const other = cookieFor(await makeUser());
        await request(app).get(`/api/contributions/${mine._id}`).set('Cookie', other).expect(404);
        await request(app).patch(`/api/contributions/${mine._id}`).set('Cookie', other).send({ status: 'working' }).expect(404);
        await request(app).delete(`/api/contributions/${mine._id}`).set('Cookie', other).expect(404);
        await request(app).post(`/api/contributions/${mine._id}/chat`).set('Cookie', other).send({ message: 'hi' }).expect(404);
    });

    test('status changes are validated', async () =>
    {
        const mine = await Contribution.findOne({ user: user._id });
        await request(app).patch(`/api/contributions/${mine._id}`).set('Cookie', cookie).send({ status: 'done' }).expect(400);
        const res = await request(app).patch(`/api/contributions/${mine._id}`).set('Cookie', cookie).send({ status: 'working' }).expect(200);
        assert.equal(res.body.status, 'working');
    });

    test('at most 50 saved issues', async () =>
    {
        const busy = await makeUser();
        await Contribution.insertMany(Array.from({ length: 50 }, () => ({ user: busy._id, issue: new mongoose.Types.ObjectId() })));
        const res = await request(app).post('/api/contributions').set('Cookie', cookieFor(busy)).send({ url: ISSUE_URL }).expect(400);
        assert.match(res.body.message, /50 saved issues/);
    });
});

describe('AI: explain and hints', () =>
{
    let user, cookie, contributionId;
    before(async () =>
    {
        user = await makeUser();
        cookie = cookieFor(user);
        const res = await request(app).post('/api/contributions').set('Cookie', cookie).send({ url: 'https://github.com/acme/widgets/issues/2' }).expect(201);
        contributionId = res.body._id;
    });

    test('a hint before the explanation is refused, for free', async () =>
    {
        await request(app).post(`/api/contributions/${contributionId}/hint`).set('Cookie', cookie).send({}).expect(400);
        assert.equal(await used(user), 0);
    });

    test('explain costs 1 use; the second time comes from the cache for free', async () =>
    {
        const first = await request(app).post('/api/issues/explain').set('Cookie', cookie).send({ url: 'https://github.com/acme/widgets/issues/2' }).expect(200);
        assert.equal(first.body.explanation.difficulty, 'easy');
        assert.deepEqual(first.body.explanation.filesToLookAt, []);          // no code read yet → invented paths dropped
        assert.equal(first.body.explanationMeta.grounded, false);
        await request(app).post('/api/issues/explain').set('Cookie', cookie).send({ url: 'https://github.com/acme/widgets/issues/2' }).expect(200);
        assert.equal(gemini.calls.generate, 1);
        assert.equal(await used(user), 1);
    });

    test('when the AI fails, the use is given back', async () =>
    {
        gemini.failNext = new Error('network down');
        await request(app).post('/api/issues/explain').set('Cookie', cookie).send({ url: 'https://github.com/acme/widgets/issues/3' }).expect(502);
        assert.equal(await used(user), 1);
    });

    test('three hints, then no more', async () =>
    {
        for (const level of [1, 2, 3])
        {
            const res = await request(app).post(`/api/contributions/${contributionId}/hint`).set('Cookie', cookie).send({}).expect(200);
            assert.equal(res.body.level, level);
        }
        await request(app).post(`/api/contributions/${contributionId}/hint`).set('Cookie', cookie).send({}).expect(400);
        assert.equal(await used(user), 4);
    });

    test('no uses left → 429, and Gemini is not called', async () =>
    {
        const broke = await makeUser({ aiUsage: { day: today(), count: DAILY_AI_LIMIT } });
        await request(app).post('/api/issues/explain').set('Cookie', cookieFor(broke)).send({ url: 'https://github.com/acme/widgets/issues/3' }).expect(429);
        assert.equal(gemini.calls.generate, 0);
    });
});

describe('reading a repository', () =>
{
    test('the first request queues it and costs 5; asking again is free; position is shown', async () =>
    {
        const user = await makeUser();
        const cookie = cookieFor(user);
        const res = await request(app).post('/api/repos/index').set('Cookie', cookie).send({ repo: 'Acme/Widgets' }).expect(202);
        assert.equal(res.body.status, 'queued');
        assert.equal(res.body.repo, 'acme/widgets');
        await request(app).post('/api/repos/index').set('Cookie', cookie).send({ repo: 'acme/widgets' }).expect(202);
        assert.equal(await used(user), 5);
        const status = await request(app).get('/api/repos/status?repo=acme/widgets').set('Cookie', cookie).expect(200);
        assert.equal(status.body.position, 1);
        await request(app).get('/api/repos/status?repo=..%2Fetc').set('Cookie', cookie).expect(400);
    });

    test('a repo that is refreshing still counts as ready, and asking for it is free', async () =>
    {
        await RepoIndex.create({ repo: 'acme/old', status: 'queued', source: 'refresh', chunkCount: 12, commitSha: 'a1' });
        const user = await makeUser();
        await request(app).post('/api/repos/index').set('Cookie', cookieFor(user)).send({ repo: 'acme/old' }).expect(200);
        const status = await request(app).get('/api/repos/status?repo=acme/old').set('Cookie', cookieFor(user)).expect(200);
        assert.equal(status.body.status, 'ready');
        assert.equal(status.body.updating, true);
        assert.equal(await used(user), 0);
    });
});

describe('chat (Day 17)', () =>
{
    let user, cookie, id;
    before(async () =>
    {
        user = await makeUser();
        cookie = cookieFor(user);
        const res = await request(app).post('/api/contributions').set('Cookie', cookie).send({ url: ISSUE_URL }).expect(201);
        id = res.body._id;
    });
    const ask = (message) => request(app).post(`/api/contributions/${id}/chat`).set('Cookie', cookie).send({ message });

    test('the answer streams as events and is saved', async () =>
    {
        const res = await ask('Where should I start?').expect(200).expect('content-type', /text\/event-stream/);
        const events = parseSse(res.text);
        assert.equal(events[0].type, 'start');
        assert.equal(events.filter((e) => e.type === 'token').map((e) => e.text).join(''), gemini.chatPieces.join(''));
        const done = events.at(-1);
        assert.equal(done.type, 'done');
        assert.deepEqual(done.unverified, ['src/search.js']);                // not in the repo (never read) or the issue
        const saved = await Contribution.findById(id);
        assert.deepEqual(saved.chat.map((m) => m.role), ['user', 'model']);
        assert.equal(saved.chat[1].text, gemini.chatPieces.join(''));
        assert.equal(await used(user), 1);
        const site = await SiteUsage.findOne({ day: today() });                    // recorded before "done" was sent
        assert.ok(site.kinds.get('chat') >= 1);
        assert.ok(site.inputTokens >= 800);
    });

    test('an answer that starts a code block is cut there', async () =>
    {
        gemini.chatPieces = ['Change the compare step:\n', '```js\nconst a = b', '.toLowerCase();\n```'];
        const events = parseSse((await ask('Just write the code').expect(200)).text);
        assert.ok(events.some((e) => e.type === 'stopped' && e.reason === 'code'));
        const streamed = events.filter((e) => e.type === 'token').map((e) => e.text).join('');
        assert.ok(!streamed.includes('```'));
        const saved = await Contribution.findById(id);
        assert.equal(saved.chat.at(-1).text, 'Change the compare step:');
        assert.equal(saved.chat.at(-1).stopped, 'code');
    });

    test('if the AI fails before saying anything, the use is refunded and nothing is saved', async () =>
    {
        const before = await used(user);
        const chatBefore = (await Contribution.findById(id)).chat.length;
        gemini.failNext = new Error('network down');
        const events = parseSse((await ask('Hello?').expect(200)).text);
        assert.equal(events.at(-1).type, 'error');
        assert.equal(await used(user), before);
        assert.equal((await Contribution.findById(id)).chat.length, chatBefore);
    });

    test('questions are validated', async () =>
    {
        await ask('   ').expect(400);
        await ask('x'.repeat(1001)).expect(400);
    });

    test('clearing the chat is free', async () =>
    {
        await request(app).delete(`/api/contributions/${id}/chat`).set('Cookie', cookie).expect(204);
        assert.equal((await Contribution.findById(id)).chat.length, 0);
    });
});
