// Shared setup for the backend tests (Day 18). Require this FIRST in every test file.
//
// - A real MongoDB (the local service, or the mongo container in CI) with a throwaway database per
//   test file, dropped at the end. Set MONGO_URI_TEST to point somewhere else.
// - A test-only JWT secret, so tests can sign their own login cookie (no GitHub login needed,
//   and no "test login" back door in the app).
// - Fake Gemini and fake GitHub: no network calls, no quota, no cost, same result every run.
const crypto = require('node:crypto');
const { before, after } = require('node:test');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-only-secret-that-is-at-least-32-characters';
process.env.GEMINI_API_KEY = 'fake-key-for-tests';
process.env.GEMINI_MODEL = 'fake-model';
process.env.GITHUB_API_TOKEN = '';
process.env.CLIENT_URL = 'http://localhost:5173';
process.env.GITHUB_CLIENT_ID ??= 'test-client-id';
process.env.AI_RATE_LIMIT ??= '1000';           // the 15-minute AI limiter has its own test
process.env.SEARCH_MODE ??= 'vector';
const BASE = (process.env.MONGO_URI_TEST || 'mongodb://127.0.0.1:27017').replace(/\/$/, '');
process.env.MONGO_URI = `${BASE}/firstpr_test_${process.pid}_${crypto.randomBytes(3).toString('hex')}`;

const mongoose = require('mongoose');
const llm = require('../services/llmService');
const User = require('../models/User');
const { signToken } = require('../services/authService');
const { DIMENSIONS } = require('../services/embeddingService');
const { tokenize } = require('../services/searchService');

// ---------- database ----------
function useDatabase()
{
    before(async () =>
    {
        await mongoose.connect(process.env.MONGO_URI);
        // Wait for the unique indexes: a test that saves twice could be faster than a new database builds them
        await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
    });
    after(async () =>
    {
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
    });
}

// ---------- users ----------
let userCount = 0;
async function makeUser(fields = {})
{
    userCount += 1;
    return User.create({
        githubID: `gh-${process.pid}-${userCount}`,
        userName: `tester${userCount}`,
        onBoarded: true,
        languages: ['javascript'],
        ...fields,
    });
}
const cookieFor = (user) => `token=${signToken(user)}`;

// ---------- fake Gemini ----------
// A toy embedding: words hashed into 768 slots. Texts that share words get similar vectors,
// so vector search behaves sensibly in tests without calling Gemini.
function fakeVector(text)
{
    const v = new Array(DIMENSIONS).fill(0);
    for (const t of tokenize(text))
    {
        const h = crypto.createHash('md5').update(t).digest().readUInt32LE(0);
        v[h % DIMENSIONS] += 1;
    }
    if (v.every((x) => x === 0)) v[0] = 1;
    return v;
}

const gemini = {
    calls: { generate: 0, embed: 0, stream: 0 },
    explanation: {
        hardWords: [{ word: 'Query', meaning: 'the words that somebody types in the search box' }],
        whatHappens: 'The search box ignores capital letters. Users do not expect that.',
        whatIsWanted: 'Search must see the difference between big and small letters.',
        parts: [],
        difficulty: 'easy',
        difficultyReason: 'One small change in one place.',
        skills: [{ name: 'JavaScript', meaning: 'the language of this project' }],
        firstSteps: ['Read the issue thread.', 'Run the tests with npm test.', 'Look at src/search.js to see how the query is compared.'],
        mentionedFiles: [],
        questionsToAskMaintainer: ['Should the search keep accents?'],
        warnings: [],
        filesToLookAt: [{ path: 'src/search.js', reason: 'The query is compared here.' }, { path: 'src/invented.js', reason: 'Made up.' }],
    },
    hint: { hint: 'Look at where the query and the titles are compared.', steps: [], encouragement: 'You will learn how search works.' },
    chatPieces: ['Start by reading ', '`src/search.js`', ', where the query is compared.'],
    answers: [],                          // answers to give first, one for each call: an object, or an Error to throw
    requests: [],                         // what each generateContent call sent
    failNext: null,                       // an Error to throw on the next call of any kind
    reset()
    {
        this.calls = { generate: 0, embed: 0, stream: 0 };
        this.chatPieces = ['Start by reading ', '`src/search.js`', ', where the query is compared.'];
        this.failNext = null;
        this.answers = [];
        this.requests = [];
    },
};
function takeFailure()
{
    const err = gemini.failNext;
    gemini.failNext = null;
    if (err) throw err;
}
const models = llm.getClient().models;
models.generateContent = async ({ config, contents }) =>
{
    gemini.calls.generate += 1;
    gemini.requests.push(contents);
    takeFailure();
    const next = gemini.answers.shift();
    if (next instanceof Error) throw next;
    const isHint = config.systemInstruction.includes('hint ladder');
    return { text: JSON.stringify(next ?? (isHint ? gemini.hint : gemini.explanation)), usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 200, thoughtsTokenCount: 50 } };
};
models.embedContent = async ({ contents }) =>
{
    gemini.calls.embed += 1;
    takeFailure();
    return { embeddings: contents.map((t) => ({ values: fakeVector(t) })) };
};
models.generateContentStream = async ({ config }) =>
{
    gemini.calls.stream += 1;
    takeFailure();
    const pieces = [...gemini.chatPieces];
    return (async function* stream()
    {
        for (const [i, text] of pieces.entries())
        {
            if (config.abortSignal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
            await new Promise((r) => setTimeout(r, 5));
            yield i === pieces.length - 1 ? { text, usageMetadata: { promptTokenCount: 800, candidatesTokenCount: 60 } } : { text };
        }
    })();
};

// ---------- fake GitHub (replaces global fetch) ----------
const github = {
    issues: new Map(),       // 'owner/repo#1' → issue JSON as GitHub sends it
    timelines: new Map(),    // 'owner/repo#1' → timeline events
    trees: new Map(),        // 'owner/repo'   → { sha, files: { path: text } }
    feed: {},                // language → search results (issues as GitHub sends them)
    gqlFeed: {},             // language → GraphQL search nodes (issues with stars and comments)
    checks: new Map(),       // 'owner/repo#1' → the issue as GraphQL sends it, or a whole answer in { answer, status }
    gqlCalls: 0,
    gqlQueries: [],          // the variables of each GraphQL search
    gqlFailures: 0,          // the next n GraphQL searches fail
    gqlDelay: 0, gqlNow: 0, gqlMost: 0,      // how long a search takes (ms), and how many ran at the same time
    profile: { id: 4242, login: 'octo-tester', avatar_url: 'https://avatars.githubusercontent.com/u/4242', email: 'octo@example.com' },
    calls: 0,
    addIssue({ repo = 'acme/widgets', number = 1, title = 'Search ignores capital letters', body = 'Searching "Apple" does not find "apple".', id, pullRequest = false } = {})
    {
        const data = {
            id: id ?? Number(`${number}${repo.length}${this.issues.size + 1}`),
            number, title, body, state: 'open',
            labels: [{ name: 'good first issue' }], assignees: [],
            html_url: `https://github.com/${repo}/issues/${number}`,
            ...(pullRequest ? { pull_request: {} } : {}),
        };
        this.issues.set(`${repo.toLowerCase()}#${number}`, data);
        return data;
    },
};
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (input, init) =>
{
    const url = new URL(typeof input === 'string' ? input : input.url);
    github.calls += 1;
    let m;
    if (url.hostname === 'github.com' && url.pathname === '/login/oauth/access_token')
        return json({ access_token: 'fake-oauth-token' });
    if (url.hostname === 'api.github.com' && url.pathname === '/user')
        return json(github.profile);
    if (url.hostname === 'api.github.com' && url.pathname === '/graphql')
    {
        github.gqlCalls += 1;
        if (init?.headers?.Authorization === 'Bearer revoked-token') return json({ message: 'Bad credentials' }, 401);
        const { variables } = JSON.parse(init?.body ?? "{}");
        if (variables.number)                                        // the Coach page's issue check
        {
            const found = github.checks.get(`${variables.owner}/${variables.name}#${variables.number}`.toLowerCase());
            if (found?.answer) return json(found.answer, found.status);
            return json(found ? { data: { repository: { issue: found } } }
                : { data: { repository: { issue: null } }, errors: [{ type: 'NOT_FOUND', message: 'Could not resolve to an Issue' }] });
        }
        const language = (variables.q.match(/language:(\w+)/) || [])[1];
        // Like GitHub: created:A..B finds only the issues from those days. A fake issue without createdAt is new.
        const range = variables.q.match(/ created:(\S+)\.\.(\S+)/);
        const day = (n) => (n?.createdAt ?? new Date().toISOString()).slice(0, 10);
        const all = (github.gqlFeed[language] ?? []).filter((n) => !range || (day(n) >= range[1] && day(n) <= range[2]));
        const start = variables.after ? Number(variables.after) : 0;
        const end = start + variables.size;
        github.gqlQueries.push(variables);
        github.gqlMost = Math.max(github.gqlMost, ++github.gqlNow);
        if (github.gqlDelay) await new Promise((r) => setTimeout(r, github.gqlDelay));
        github.gqlNow -= 1;
        if (github.gqlFailures > 0) { github.gqlFailures -= 1; return json({}, 502); }
        return json({ data: { search: { pageInfo: { hasNextPage: end < all.length, endCursor: String(end) }, nodes: all.slice(start, end) } } });
    }
    if (url.hostname === 'api.github.com')
    {
        if ((m = url.pathname.match(/^\/repos\/([^/]+\/[^/]+)\/issues\/(\d+)\/timeline$/)))
            return json(github.timelines.get(`${m[1].toLowerCase()}#${m[2]}`) ?? []);
        if ((m = url.pathname.match(/^\/repos\/([^/]+\/[^/]+)\/issues\/(\d+)$/)))
        {
            const issue = github.issues.get(`${m[1].toLowerCase()}#${m[2]}`);
            return issue ? json(issue) : json({ message: 'Not Found' }, 404);
        }
        if ((m = url.pathname.match(/^\/repos\/([^/]+\/[^/]+)\/git\/trees\/HEAD$/)))
        {
            const tree = github.trees.get(m[1].toLowerCase());
            if (!tree) return json({ message: 'Not Found' }, 404);
            return json({ sha: tree.sha, tree: Object.entries(tree.files).map(([path, text]) => ({ path, type: 'blob', size: text.length, sha: require('crypto').createHash('sha1').update(text).digest('hex') })) });
        }
        if ((m = url.pathname.match(/^\/repos\/([^/]+\/[^/]+)\/commits$/)))
        {
            const tree = github.trees.get(m[1].toLowerCase());
            return tree ? json([{ sha: tree.sha }]) : json({ message: 'Not Found' }, 404);
        }
        if (url.pathname === '/search/issues')
        {
            const language = (url.searchParams.get('q').match(/language:(\w+)/) || [])[1];
            const items = github.feed[language] ?? [];
            return json({ total_count: items.length, items });
        }
    }
    if (url.hostname === 'raw.githubusercontent.com' && (m = url.pathname.match(/^\/([^/]+\/[^/]+)\/HEAD\/(.+)$/)))
    {
        const text = github.trees.get(m[1].toLowerCase())?.files[decodeURIComponent(m[2])];
        return text === undefined ? new Response('404', { status: 404 }) : new Response(text);
    }
    return json({ message: `fake GitHub has no route for ${url.pathname}` }, 404);
};

// Reads a text/event-stream body into a list of events.
function parseSse(text)
{
    return text.split('\n\n')
        .map((frame) => frame.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join(''))
        .filter(Boolean)
        .map((data) => JSON.parse(data));
}

module.exports = { useDatabase, makeUser, cookieFor, gemini, github, fakeVector, parseSse };
