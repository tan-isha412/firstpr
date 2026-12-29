// The HTTP API end to end (supertest), with fake Gemini and fake GitHub.
const { useDatabase, makeUser, cookieFor, gemini, github, parseSse } = require('./helpers');
const { test, before, beforeEach, describe } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../app');
const User = require('../models/User');
const Contribution = require('../models/Contribution');
const Issue = require('../models/Issue');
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
    // 'go' is used only here, so the feed cache (one per language) can't mix with other tests
    github.feed.go = Array.from({ length: 5 }, (_, i) => ({
        id: 7000 + i, number: i + 1, title: `Go issue ${i + 1}`, html_url: `https://github.com/gopher/tools/issues/${i + 1}`,
        repository_url: 'https://api.github.com/repos/gopher/tools', labels: [{ name: 'good first issue' }], comments: 0,
        updated_at: new Date().toISOString(),
    }));

    test('the landing page asks for the best 3 issues', async () =>
    {
        const res = await request(app).get('/api/issues/feed?language=go&preview=1').expect(200);
        assert.equal(res.body.issues.length, 3);
        assert.equal(res.body.preview, true);
        assert.equal(res.body.hasMore, false);
    });

    test('the whole feed is open: signed in, signed out, or with a broken cookie', async () =>
    {
        for (const cookie of [cookieFor(await makeUser()), '', 'token=not-a-jwt'])
        {
            const res = await request(app).get('/api/issues/feed?language=go').set('Cookie', cookie).expect(200);
            assert.equal(res.body.issues.length, 5);
            assert.equal(res.body.preview, undefined);
        }
        await request(app).get('/api/issues/feed?language=go&page=2&stars=100&hideQuiet=1').expect(200);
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
    async function wholeFeed(language, cookie, filters = '')
    {
        const all = [];
        for (let page = 1, more = true; more && page <= 20; page++)
        {
            const { body } = await request(app).get(`/api/issues/feed?language=${language}&page=${page}${filters}`).set('Cookie', cookie).expect(200);
            all.push(...body.issues);
            more = body.hasMore;
        }
        return all;
    }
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
        assert.equal(res.body.issues.length, 10);          // 10 projects a page, and here each has one issue
        assert.ok(res.body.issues.every((i) => i.stars >= 10), 'no repo under 10 stars');
        assert.equal(res.body.hasMore, true);
        assert.ok(res.body.issues.every((i) => i.stars === 2000 && !i.claim && i.activity.level === 'active'), 'the best projects first');
        const all = await wholeFeed('java', cookie);
        assert.equal(all.length, 110);                      // 150 without the 40 repos with 5 stars
        assert.equal(new Set(all.map((i) => i.githubIssueID)).size, 110, 'every issue once');
        const at = (number) => all.findIndex((i) => i.number === number);
        assert.equal(all[at(2)].claim.stale, false);
        assert.equal(all[at(4)].claim.stale, true);
        assert.equal(JSON.stringify(all).includes('Can I work on this'), false, 'comment text stays on the server');
        // projects where every issue was asked for come after all free ones, and quiet projects are last
        const firstQuiet = all.findIndex((i) => i.activity.level === 'quiet');
        assert.ok(all.slice(firstQuiet).every((i) => i.activity.level === 'quiet'));
        assert.deepEqual([at(2), at(4)].sort((a, b) => a - b), [firstQuiet - 2, firstQuiet - 1]);
    }));

    test('with a token: 1k+ stars, hiding claimed issues, and one shared GitHub read per language', () => withToken(async () =>
    {
        const cookie = cookieFor(await makeUser());
        const callsBefore = github.gqlCalls;
        const big = await request(app).get('/api/issues/feed?language=java&stars=1000').set('Cookie', cookie).expect(200);
        assert.equal(big.body.issues.length, 10);
        assert.ok(big.body.issues.every((i) => i.stars >= 1000));
        const page2 = await request(app).get('/api/issues/feed?language=java&stars=1000&page=3').set('Cookie', cookie).expect(200);
        assert.equal(page2.body.issues.length, 10);     // 30 of the 150 have 2000 stars
        assert.equal(page2.body.hasMore, false);
        const hidden = await wholeFeed('java', cookie, '&hideClaimed=1');
        assert.equal(hidden.some((i) => i.number === 2), false, 'a fresh claim is hidden');
        assert.equal(hidden.some((i) => i.number === 4), true, 'a stale claim stays');
        assert.ok(github.gqlCalls - callsBefore <= 1, 'the pool from the first test is reused, plus at most one more batch');
        await request(app).get('/api/issues/feed?language=java&stars=7').set('Cookie', cookie).expect(400);
        await request(app).get('/api/issues/feed?language=java&hideClaimed=yes').set('Cookie', cookie).expect(400);
    }));

    test('with a token: each repo says if maintainers are active, and quiet repos can be hidden', () => withToken(async () =>
    {
        const cookie = cookieFor(await makeUser());
        const all = await wholeFeed('java', cookie);
        const quiet = all.find((i) => i.number % 7 === 0);
        const active = all.find((i) => i.number === 1);
        assert.equal(quiet.activity.level, 'quiet');
        assert.equal(active.activity.level, 'active');
        assert.equal(active.activity.outsideMerged, 1);
        const hidden = await request(app).get('/api/issues/feed?language=java&hideQuiet=1').set('Cookie', cookie).expect(200);
        assert.equal(hidden.body.issues.length, 10);
        assert.ok((await wholeFeed('java', cookie, '&hideQuiet=1')).every((i) => i.activity.level !== 'quiet'));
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

    test('a project with many issues comes as one project, complete, and cannot fill the preview', () => withToken(async () =>
    {
        // 'javascript' is used only here. 130 issues of one repo come first, so its count needs the second batch too.
        const big = { ...node(1).repository, nameWithOwner: 'big/project' };
        const many = Array.from({ length: 130 }, (_, i) => ({ ...node(i + 1, i === 0 ? ask(1) : []), databaseId: 20000 + i, repository: big }));
        github.gqlFeed.javascript = [...many, ...[502, 503].map((n) => ({ ...node(n), repository: { ...big, nameWithOwner: `small/r${n}` } }))];
        const cookie = cookieFor(await makeUser());
        const { body } = await request(app).get('/api/issues/feed?language=javascript').set('Cookie', cookie).expect(200);
        const repos = body.issues.map((i) => i.repo);
        assert.equal(repos.filter((r) => r === 'big/project').length, 130, 'nothing is left out');
        assert.equal(new Set(repos).size, 3);
        assert.equal(repos.lastIndexOf('big/project') - repos.indexOf('big/project'), 129, 'one project after the other');
        const numbers = body.issues.filter((i) => i.repo === 'big/project').map((i) => i.number);
        assert.equal(numbers[0], 2, 'free, and the newest of those');
        assert.equal(numbers.at(-1), 1, 'the one someone asked for is last');
        const preview = await request(app).get('/api/issues/feed?language=javascript&preview=1').expect(200);
        assert.equal(new Set(preview.body.issues.map((i) => i.repo)).size, 3);
    }));

    test('background reads never overlap, and after a failed refresh the old list stays and GitHub gets a rest', () => withToken(async () =>
    {
        const { feedCache } = require('../services/githubService');
        const cookie = cookieFor(await makeUser());
        const feed = async (language) => (await request(app).get(`/api/issues/feed?language=${language}`).set('Cookie', cookie).expect(200)).body.issues.length;
        const settle = () => new Promise((r) => setTimeout(r, 150));
        const languages = ['java', 'python', 'javascript'];
        const shown = {};
        for (const l of languages) shown[l] = await feed(l);
        await settle();

        for (const l of languages) feedCache.get(l).expiresAt = Date.now() - 1000;
        Object.assign(github, { gqlDelay: 5, gqlMost: 0 });
        const pools = languages.map((l) => feedCache.get(l));
        for (const l of languages) assert.equal(await feed(l), shown[l]);
        await settle();
        assert.ok(languages.every((l, i) => feedCache.get(l) !== pools[i]), 'every language was refreshed');
        assert.equal(github.gqlMost, 1, 'one GitHub call at a time');
        github.gqlDelay = 0;

        feedCache.get('java').expiresAt = Date.now() - 1000;
        github.gqlFailures = 2;                          // the read and its second try
        assert.equal(await feed('java'), shown.java);
        await settle();
        assert.equal(github.gqlFailures, 0);
        const calls = github.gqlCalls;
        assert.equal(await feed('java'), shown.java, 'the old list is still there');
        await settle();
        assert.equal(github.gqlCalls, calls, 'no new try right away');
    }));

    test('older issues that are still active are read first; GitHub failing once or leaving parts out does not break the feed', () => withToken(async () =>
    {
        // the language's own pool is replaced, so this test can't mix with the one that uses 'go'
        const { feedCache } = require('../services/githubService');
        const old = (n, days) => ({ ...node(n), createdAt: new Date(Date.now() - days * 86400e3).toISOString() });
        const before = github.gqlFeed.go;
        const cookie = cookieFor(await makeUser());
        const complete = async () => { for (let i = 0; i < 100 && feedCache.get('go').source < 2; i++) await new Promise((r) => setTimeout(r, 10)); };
        try
        {
            // 1000 new issues first, then 60 older ones: the plain search stops at 500 and never gets to those
            github.gqlFeed.go = [...Array.from({ length: 1000 }, (_, i) => ({ ...node(1), databaseId: 30000 + i, number: 5000 + i })),
                ...Array.from({ length: 60 }, (_, i) => ({ ...old(601, 40), databaseId: 40000 + i, number: 7000 + i })), old(611, 5), old(613, 500),
                { ...old(617, 90), comments: { totalCount: 2, nodes: [null, null] }, repository: { ...node(617).repository, pullRequests: { nodes: [null] } } }];
            github.gqlQueries.length = 0;
            github.gqlFailures = 1;                      // the first read fails: it is tried again
            await request(app).get('/api/issues/feed?language=go').set('Cookie', cookie).expect(200);
            await complete();
            const all = await wholeFeed('go', cookie);
            assert.equal(github.gqlFailures, 0);
            assert.equal(all.filter((i) => i.repo === 'jv/r601').length, 60, 'all the older ones, from two batches');
            assert.equal(all.filter((i) => i.repo === 'jv/r1').length, 500, 'and as many new ones as before');
            assert.equal(all.some((i) => i.repo === 'jv/r613'), false, 'nothing older than a year');
            assert.equal(all.find((i) => i.repo === 'jv/r617').activity, null, 'left out by GitHub: unknown, not quiet');
            assert.match(github.gqlQueries[0].q, / created:\S+ sort:updated-desc$/);
            assert.equal(github.gqlQueries[0].size, 50);
        }
        finally
        {
            github.gqlFeed.go = before;
            github.gqlFailures = 0;
            feedCache.delete('go');
        }
    }));

    test('reading more issues for a later page never moves a project that was already shown', () => withToken(async () =>
    {
        const { feedCache, searchGoodFirstIssue } = require('../services/githubService');
        const issue = (repo, n, outsideMerged) => ({ githubIssueID: `${repo}-${n}`, repo, number: n, title: `${repo} ${n}`, labels: [], url: '',
            comments: 0, updatedAt: new Date(Date.now() - n * 1000).toISOString(), stars: 50, claim: null,
            activity: { level: 'active', outsideMerged } });
        const items = Array.from({ length: 25 }, (_, i) => issue(`own/p${i}`, i + 1, 0));
        feedCache.set('java', { items, source: 2, batches: 0, cursor: null, expiresAt: Date.now() + 60000, pending: null, shown: new Map() });
        try
        {
            const page1 = await searchGoodFirstIssue({ language: 'java', page: 1 });
            const first = new Set(page1.issues.map((i) => i.repo));
            assert.equal(first.size, 10);
            // A new batch brings a project that ranks above everything, and more issues for a project on page 1
            items.push(issue('own/best', 99, 5), issue('own/p0', 98, 5));
            const page2 = await searchGoodFirstIssue({ language: 'java', page: 2 });
            const again = page2.issues.filter((i) => first.has(i.repo));
            assert.deepEqual(again, [], 'no project from page 1 shows again on page 2');
            assert.ok(page2.issues.some((i) => i.repo === 'own/best'), 'the new project comes after the ones already shown');
            const page1again = await searchGoodFirstIssue({ language: 'java', page: 1 });
            assert.deepEqual([...new Set(page1again.issues.map((i) => i.repo))], [...first], 'page 1 keeps its order');
        }
        finally { feedCache.delete('java'); }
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

    test('a saved explanation is open to everyone, and the feed links to it; an issue without one is not found', async () =>
    {
        const issue = (n, extra) => ({ githubIssueID: String(7000 + n), repo: 'gopher/tools', number: n + 1, title: `Go issue ${n + 1}`, url: `https://github.com/gopher/tools/issues/${n + 1}`, ...extra });
        const [explained, saved] = await Issue.create([issue(0, { explanation: { summary: 'What it asks.' }, explanationMeta: { grounded: false } }), issue(1)]);

        const { body } = await request(app).get(`/api/issues/${explained._id}`).expect(200);
        assert.equal(body.explanation.summary, 'What it asks.');
        await request(app).get(`/api/issues/${saved._id}`).expect(404);              // only on someone's list: nobody else's business
        await request(app).get(`/api/issues/${new mongoose.Types.ObjectId()}`).expect(404);
        await request(app).get('/api/issues/not-an-id').expect(400);

        const feed = await request(app).get('/api/issues/feed?language=go').expect(200);
        const link = (n) => feed.body.issues.find((i) => i.githubIssueID === String(7000 + n)).explanationId;
        assert.equal(link(0), String(explained._id));
        assert.equal(link(1), undefined);
        await Issue.deleteMany({ repo: 'gopher/tools' });
    });

    test('new AI work and a list of your own still need sign-in', async () =>
    {
        const id = new mongoose.Types.ObjectId();
        for (const [method, path] of [['post', '/issues/explain'], ['get', '/contributions'], ['post', '/contributions'], ['post', `/contributions/${id}/hint`],
            ['post', `/contributions/${id}/chat`], ['post', `/contributions/${id}/sync`], ['post', '/repos/index']])
            await request(app)[method](`/api${path}`).send(method === 'post' ? {} : undefined).expect(401);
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
        assert.equal(first.body.explanation.hardWords[0].word, 'Query');
        assert.match(first.body.explanation.summary, /^The search box .* small letters\.$/);      // the old fields, for old pages and the other prompts
        assert.deepEqual(first.body.explanation.skillsNeeded, ['JavaScript']);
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
        const plan = { hint: 'Here is a plan.', steps: ['Read the test.', 'Write a new test.'], encouragement: 'Go on.' };
        gemini.answers = [gemini.hint, gemini.hint, plan];
        for (const level of [1, 2, 3])
        {
            const res = await request(app).post(`/api/contributions/${contributionId}/hint`).set('Cookie', cookie).send({}).expect(200);
            assert.equal(res.body.level, level);
            if (level === 3) assert.equal(res.body.hint, 'Here is a plan.\n\n1. Read the test.\n2. Write a new test.');
        }
        await request(app).post(`/api/contributions/${contributionId}/hint`).set('Cookie', cookie).send({}).expect(400);
        assert.equal(await used(user), 4);
    });

    test('hard language goes back to Gemini once, for the same AI use; a failed second try keeps the first answer', async () =>
    {
        const hard = { ...gemini.explanation, firstSteps: ['Run `npm run magic`.', 'Read the issue.'] };
        const explain = async (number, answers) =>
        {
            const reader = await makeUser();
            github.addIssue({ repo: 'acme/widgets', number });
            gemini.reset();
            gemini.answers = answers;
            const res = await request(app).post('/api/issues/explain').set('Cookie', cookieFor(reader)).send({ url: `https://github.com/acme/widgets/issues/${number}` }).expect(200);
            assert.equal(gemini.calls.generate, 2);
            assert.match(gemini.requests[1].at(-1).parts[0].text, /npm run magic/);
            assert.equal(await used(reader), 1);
            return res.body.explanation.firstSteps;
        };
        assert.deepEqual(await explain(41, [hard]), gemini.explanation.firstSteps);
        assert.deepEqual(await explain(42, [hard, Object.assign(new Error('busy'), { status: 503 })]), ['Read the issue.']);      // without the invented command
        assert.deepEqual(await explain(43, [hard, hard]), ['Read the issue.']);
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
