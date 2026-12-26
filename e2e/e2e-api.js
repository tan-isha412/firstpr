// The real FirstPR API for browser tests, with Gemini and GitHub replaced by fakes.
// Started by playwright.config.js. Never point it at a real database: /__e2e/reset deletes everything.
const path = require('path');
const SERVER = path.join(__dirname, '..', 'server');
const fromServer = (name) => require(path.join(SERVER, 'node_modules', name));

Object.assign(process.env, {
    NODE_ENV: 'test',
    JWT_SECRET: 'e2e-only-secret-that-is-at-least-32-characters-long',
    GEMINI_API_KEY: 'fake', GEMINI_MODEL: 'fake', GITHUB_API_TOKEN: 'e2e-fake-token',
    CLIENT_URL: 'http://localhost:5174', AI_RATE_LIMIT: '1000', API_RATE_LIMIT: '100000', SEARCH_MODE: 'vector',
    MONGO_URI: process.env.E2E_MONGO_URI || 'mongodb://127.0.0.1:27017/firstpr_e2e',
});
const PORT = Number(process.env.E2E_API_PORT || 5099);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// ---- fake GitHub ----
const FEED = {
    javascript: [
        ['acme/storefront', 88, 'Cart badge says "1 items" instead of "1 item"', ['bug', 'good first issue'], 2],
        ['acme/storefront', 91, 'Add a loading state to the checkout button', ['enhancement', 'good first issue'], 0],
        ['docs-co/handbook', 12, 'Typo in the contributing guide: "recieve"', ['documentation', 'good first issue'], 1],
        ['acme/storefront', 97, 'Sort order resets after a page refresh', ['bug', 'good first issue'], 0],
        ['someone/tiny-test-repo', 1, 'Fix the README of a brand-new repo', ['good first issue'], 0],
    ],
    python: [
        ['pyfolk/clihelper', 204, 'Help text for a hidden option still shows in usage', ['bug', 'good first issue'], 4],
        ['pyfolk/clihelper', 210, 'Document the --quiet flag in the README', ['docs', 'good first issue'], 0],
    ],
    go: [
        ['big-co/toolbox', 300, 'Someone wants this one', ['good first issue'], 1],
        ...Array.from({ length: 14 }, (_, i) => ['big-co/toolbox', 301 + i, `Toolbox task ${i + 1}`, ['good first issue'], 0]),
        ['small-co/parser', 7, 'Parser fails on an empty file', ['bug', 'good first issue'], 0],
    ],
};
const ALL = Object.values(FEED).flat();
const STARS = { 'acme/storefront': 1240, 'docs-co/handbook': 45, 'pyfolk/clihelper': 310, 'someone/tiny-test-repo': 2, 'big-co/toolbox': 5200, 'small-co/parser': 60 };
// Comments that make FirstPR flag an issue as asked for: #91 fresh, #12 three weeks old
const CLAIMS = { 'acme/storefront#91': 1, 'docs-co/handbook#12': 21, 'big-co/toolbox#300': 1 };
// What an author writes on GitHub: steps, a picture, a file link, a table, and HTML that must never run
const ISSUE_BODY = `### What to change
1. Open \`src/cart.js\`
2. Fix the word

<img width="300" alt="The badge" src="https://github.com/user-attachments/assets/badge" />
![Tracker](https://pictures.example.com/x.png)

Read [the guide](docs/guide.md). [Bad link](javascript:alert(1)) <img src=x onerror="document.title='broken'">

| Now | Expected |
|---|---|
| 1 items | 1 item |

${'More detail from the author. '.repeat(120)}

The last line of the issue.`;
const claimComment = (days) => ({ body: 'Hi, can I work on this?', createdAt: new Date(Date.now() - days * 86400e3).toISOString(), authorAssociation: 'NONE', author: { login: 'eager-dev' } });
// Days since each repo last merged a pull request: storefront is active, handbook is quiet
const LAST_MERGE = { 'acme/storefront': 2, 'docs-co/handbook': 300, 'pyfolk/clihelper': 50, 'someone/tiny-test-repo': 2, 'big-co/toolbox': 1, 'small-co/parser': 3 };
const issueId = (repo, number) => 900000 + ALL.findIndex(([r, n]) => r === repo && n === number);
globalThis.fetch = async (input, init) =>
{
    const url = new URL(typeof input === 'string' ? input : input.url);
    let m;
    if (url.hostname === 'api.github.com' && url.pathname === '/graphql')
    {
        const { variables } = JSON.parse(init?.body ?? '{}');
        if (variables.number)                                        // the Coach page's issue check
        {
            const days = CLAIMS[`${variables.owner}/${variables.name}#${variables.number}`];
            return json({ data: { repository: { issue: { state: 'OPEN', assignees: { nodes: [] }, closedByPullRequestsReferences: { nodes: [] }, comments: { nodes: days ? [claimComment(days)] : [] } } } } });
        }
        const language = (variables.q.match(/language:(\w+)/) || [])[1];
        const nodes = (FEED[language] ?? []).map(([repo, number, title, labels, comments], i) =>
        {
            const days = CLAIMS[`${repo}#${number}`];
            const nodesC = days ? [claimComment(days)] : [];
            return { databaseId: issueId(repo, number), number, title, url: `https://github.com/${repo}/issues/${number}`,
                updatedAt: new Date(Date.now() - (i + 1) * 3 * 3600e3).toISOString(), labels: { nodes: labels.map((name) => ({ name })) },
                repository: { nameWithOwner: repo, stargazerCount: STARS[repo], pullRequests: { nodes: [{ mergedAt: new Date(Date.now() - LAST_MERGE[repo] * 86400e3).toISOString(), authorAssociation: 'CONTRIBUTOR' }] } }, comments: { totalCount: comments, nodes: nodesC } };
        });
        return json({ data: { search: { pageInfo: { hasNextPage: false, endCursor: null }, nodes } } });
    }
    if (url.hostname === 'api.github.com' && url.pathname === '/search/issues')
    {
        const language = (url.searchParams.get('q').match(/language:(\w+)/) || [])[1];
        const items = (FEED[language] ?? []).map(([repo, number, title, labels, comments], i) => ({
            id: issueId(repo, number), number, title, html_url: `https://github.com/${repo}/issues/${number}`,
            repository_url: `https://api.github.com/repos/${repo}`, labels: labels.map((name) => ({ name })), comments,
            updated_at: new Date(Date.now() - (i + 1) * 3 * 3600e3).toISOString(),
        }));
        return json({ total_count: items.length, items });
    }
    if (url.hostname === 'api.github.com' && /\/issues\/\d+\/timeline$/.test(url.pathname)) return json([]);
    if (url.hostname === 'api.github.com' && (m = url.pathname.match(/^\/repos\/([^/]+\/[^/]+)\/issues\/(\d+)$/)))
    {
        const found = ALL.find(([r, n]) => r === m[1] && n === Number(m[2]));
        if (!found) return json({ message: 'Not Found' }, 404);
        const [repo, number, title, labels] = found;
        return json({ id: issueId(repo, number), number, title, body: ISSUE_BODY, state: 'open',
            labels: labels.map((name) => ({ name })), assignees: [], html_url: `https://github.com/${repo}/issues/${number}` });
    }
    return json({ message: `fake GitHub has no route for ${url.pathname}` }, 404);
};

// ---- fake Gemini ----
const llm = require(path.join(SERVER, 'services/llmService'));
const models = llm.getClient().models;
const EXPLANATION = {
    hardWords: [{ word: 'Badge', meaning: 'the small number on the cart' }],
    whatHappens: 'The cart badge shows "1 items" when the cart has one product.', whatIsWanted: 'The badge must use the right word.',
    parts: ['One product: show "1 item".', 'Two or more products: show "items".'],
    difficulty: 'easy', difficultyReason: 'You change one small part.',
    skills: [{ name: 'JavaScript', meaning: 'the language of this project' }], firstSteps: ['Run `npm install` and `npm test`.', 'Find where the badge label is built.', 'Add a test for a cart with one product.'],
    mentionedFiles: [], questionsToAskMaintainer: ['Should an empty cart hide the badge?'], warnings: [], filesToLookAt: [],
};
models.generateContent = async ({ config, contents }) =>
{
    await sleep(300);
    if (config.systemInstruction.includes('hint ladder'))
    {
        const plan = contents.includes('<rung>3</rung>');
        return { text: JSON.stringify({ hint: plan ? 'Here is a plan.' : 'Look at where the label is built from the count. What happens when the count is exactly one?',
            steps: plan ? ['Write a test for one product.', 'Run it and see it fail.', 'Change the word and run it again.'] : [], encouragement: 'You learn how a label gets its text.' }) };
    }
    return { text: JSON.stringify(EXPLANATION) };
};
models.generateContentStream = async () =>
{
    const pieces = 'Start with the badge.\n\n1. Find where the label is built from `count`.\n2. Run the tests first, then **add one for a single product.**'.match(/.{1,10}/gs);
    return (async function* () { for (const p of pieces) { await sleep(40); yield { text: p }; } })();
};
models.embedContent = async ({ contents }) => ({ embeddings: contents.map(() => ({ values: Array.from({ length: 768 }, (_, i) => Math.sin(i)) })) });

// ---- the app, plus one test-only route to reset the data ----
const express = fromServer('express');
const mongoose = fromServer('mongoose');
const jwt = fromServer('jsonwebtoken');
const app = require(path.join(SERVER, 'app.js'));
const User = require(path.join(SERVER, 'models/User'));

const wrapper = express();
wrapper.post('/__e2e/reset', async (req, res) =>
{
    const name = mongoose.connection.name;
    if (!/e2e|test/.test(name)) return res.status(500).json({ message: `refusing to wipe database "${name}"` });
    await mongoose.connection.dropDatabase();
    await Promise.all(mongoose.connection.modelNames().map((n) => mongoose.model(n).syncIndexes()));
    const student = await User.create({ githubID: 'e2e-1', userName: 'e2e-student', onBoarded: true, languages: ['javascript', 'python'] });
    const newbie = await User.create({ githubID: 'e2e-2', userName: 'e2e-newbie', onBoarded: false });
    const sign = (u) => jwt.sign({ sub: String(u._id) }, process.env.JWT_SECRET, { expiresIn: '1h' });
    res.json({ student: sign(student), newbie: sign(newbie) });
});
// Richer data for the README screenshots (npm run screenshots): a board in every column and one
// issue with a code-grounded explanation, a hint, a chat and found files.
wrapper.post('/__e2e/demo', async (req, res) =>
{
    const name = mongoose.connection.name;
    if (!/e2e|test/.test(name)) return res.status(500).json({ message: `refusing to wipe database "${name}"` });
    await mongoose.connection.dropDatabase();
    const db = mongoose.connection.db;
    const now = new Date(); const ago = (h) => new Date(Date.now() - h * 3600e3);
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const u = await db.collection('users').insertOne({ githubID: 'e2e-demo', userName: 'ananya-dev', avatarUrl: '', languages: ['javascript', 'python'], skillLevel: 'Beginner', onBoarded: true, aiUsage: { day: today, count: 6 }, createdAt: now, updatedAt: now });
    const grounded = {
        hardWords: [{ word: 'Case-sensitive', meaning: 'big and small letters are not the same' }, { word: 'Query', meaning: 'the words that somebody types in the search box' }],
        whatHappens: 'The shop has a search box. If you type "Apple", it finds nothing. The product is saved as "apple", with a small letter.',
        whatIsWanted: 'Search must find the product with big or small letters.', parts: [],
        summary: 'The search finds nothing for "Apple", because the product is saved as "apple". Search must find it with big or small letters.',
        difficulty: 'easy', difficultyReason: 'You change only one function. But you must also write a new test.',
        skills: [{ name: 'JavaScript', meaning: 'the language of this project' }, { name: 'Jest', meaning: 'the tool that runs the tests' }], skillsNeeded: ['JavaScript', 'Jest'],
        firstSteps: ['Run `npm install` and `npm test` to see the current tests pass.', 'Read `matchesQuery` in `src/lib/search.js`. It decides if a product matches.', 'Write a test in `tests/search.test.js` that searches for "Apple".'],
        mentionedFiles: [], questionsToAskMaintainer: ['Should accents be ignored too, so "cafe" finds "Café"?'],
        warnings: ['Someone asked about this issue 3 weeks ago but has not opened a pull request. Comment on the issue before you start.'],
        filesToLookAt: [{ path: 'src/lib/search.js', reason: 'matchesQuery compares the query and the product name here.' }, { path: 'tests/search.test.js', reason: 'Where the new test goes.' }] };
    const mk = (n, repo, title, extra = {}) => ({ _id: new mongoose.Types.ObjectId(), githubIssueID: String(70000 + n), repo, number: n, title, body: 'Steps are in the thread.', url: `https://github.com/${repo}/issues/${n}`, labels: ['good first issue'], state: 'open', createdAt: now, updatedAt: now, ...extra });
    const issues = [
        mk(214, 'acme/storefront', 'Product search is case-sensitive, so "Apple" finds nothing', { explanation: grounded, difficulty: 'easy', explanationMeta: { grounded: true, commitSha: 'c0ffee1a2b3c', promptVersion: 3, explainedAt: ago(20) } }),
        mk(88, 'acme/storefront', 'Cart badge says "1 items" instead of "1 item"', { body: 'The badge on the cart says "1 items" when the cart has one product.\n\n**Expected:** "1 item" for one product, and "items" for two or more.\n\nThe text is made in `src/cart.js`.', explanation: EXPLANATION, difficulty: 'easy', explanationMeta: { grounded: true, commitSha: 'c0ffee1a2b3c', promptVersion: 3, explainedAt: ago(4) } }),
        mk(1203, 'pyfolk/clihelper', 'Help text for a hidden option still appears in the usage line'),
        mk(57, 'docs-co/handbook', 'Add a page for the `jq` command'),
        mk(342, 'timekit/timekit', 'formatDistance returns "less than a minute" for negative durations'),
    ];
    await db.collection('issues').insertMany(issues);
    const c = (i, status, extra = {}) => ({ _id: new mongoose.Types.ObjectId(), user: u.insertedId, issue: issues[i]._id, status, hintLevel: 0, hints: [], chat: [], relevantFiles: [], createdAt: ago(30 + i * 20), updatedAt: ago(i), ...extra });
    const cards = [
        c(0, 'working', { hintLevel: 1, hints: [{ level: 1, text: 'Look at `src/lib/search.js`. This is where the search compares two words.', createdAt: ago(5) }],
            relevantFiles: [{ path: 'src/lib/search.js', startLine: 1, endLine: 60, score: 0.81 }, { path: 'tests/search.test.js', startLine: 41, endLine: 100, score: 0.74 }, { path: 'src/components/SearchBox.jsx', startLine: 1, endLine: 48, score: 0.66 }], filesCommitSha: 'c0ffee1a2b3c',
            chat: [{ role: 'user', text: 'How do I run only the search tests?', at: ago(3) }, { role: 'model', text: 'You can run one test file by its name.\n\n1. Open the project folder in your terminal.\n2. Run `npm test -- search`. Jest then runs only `tests/search.test.js`.', grounded: true, at: ago(3) }] }),
        c(1, 'saved'),
        c(2, 'pr_opened', { pr: { url: 'https://github.com/pyfolk/clihelper/pull/2790', number: 2790, repo: 'pyfolk/clihelper', state: 'open' }, lastSyncedAt: ago(1) }),
        c(3, 'merged', { pr: { url: 'https://github.com/docs-co/handbook/pull/150', number: 150, repo: 'docs-co/handbook', state: 'merged' } }),
        c(4, 'saved'),
    ];
    await db.collection('contributions').insertMany(cards);
    await db.collection('repoindexes').insertOne({ repo: 'acme/storefront', status: 'ready', commitSha: 'c0ffee1a2b3c', fileCount: 24, chunkCount: 61, source: 'user', attempts: 0, lastCheckedAt: now, docs: { readme: '# Storefront', contributing: '', commitSha: 'c0ffee1a2b3c' }, createdAt: now, updatedAt: now });
    await db.collection('codechunks').insertOne({ repo: 'acme/storefront', path: 'src/lib/search.js', startLine: 1, endLine: 60, text: '// File: src/lib/search.js', embedding: Array.from({ length: 768 }, (_, i) => Math.sin(i)) });
    res.json({ token: jwt.sign({ sub: String(u.insertedId) }, process.env.JWT_SECRET, { expiresIn: '1h' }), coachId: String(cards[0]._id), newId: String(cards[1]._id) });
});
wrapper.use(app);

mongoose.connect(process.env.MONGO_URI).then(() =>
    wrapper.listen(PORT, () => console.log(`e2e API on ${PORT}, database ${mongoose.connection.name}`)));
