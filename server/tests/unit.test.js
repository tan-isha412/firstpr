// Pure functions: no database, no network.
require('./helpers');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chunkFile } = require('../utils/chunker');
const { checkCitations, findUnverifiedPaths } = require('../utils/citations');
const { findProblems, unknownCommands, dropUnknownCommands } = require('../utils/plainLanguage');
const { buildChatContents } = require('../prompts/chat');
const { schemas } = require('../middleware/validate');
const { makeBatches } = require('../services/embeddingService');
const { getRepoFiles } = require('../services/githubService');
const { withRetry } = require('../services/llmService');

test('chunker: 60-line chunks that overlap by 10 lines', () =>
{
    const text = Array.from({ length: 130 }, (_, i) => `line ${i + 1}`).join('\n');
    const chunks = chunkFile('src/a.js', text);
    assert.deepEqual(chunks.map((c) => [c.startLine, c.endLine]), [[1, 60], [51, 110], [101, 130]]);
    assert.ok(chunks[0].text.startsWith('// File: src/a.js\nline 1'));
    assert.deepEqual(chunkFile('empty.js', '   \n  '), []);
});

test('citations: unknown paths are dropped, duplicates removed, ./ trimmed', () =>
{
    const explanation = {
        filesToLookAt: [{ path: './src/a.js', reason: 'x' }, { path: 'src/a.js', reason: 'again' }, { path: 'src/made-up.js', reason: 'y' }],
        mentionedFiles: ['docs/setup.md', 'nowhere.js'],
        firstSteps: [],
    };
    const { explanation: out, report } = checkCitations(explanation, new Set(['src/a.js']), { title: 'Fix docs/setup.md', body: '' });
    assert.deepEqual(out.filesToLookAt.map((f) => f.path), ['src/a.js']);
    assert.deepEqual(out.mentionedFiles, ['docs/setup.md']);
    assert.deepEqual(report.dropped, ['src/made-up.js']);
});

test('chat: paths in an answer that are not in the repo or the issue are reported', () =>
{
    const answer = 'Open `src/a.js` and then `lib/ghost.ts`. The issue mentions `docs/setup.md`.';
    assert.deepEqual(findUnverifiedPaths(answer, new Set(['src/a.js']), 'see docs/setup.md'), ['lib/ghost.ts']);
});

test('chat: README and CONTRIBUTING are never reported, even when no code was read', () =>
{
    const answer = 'Read `README.md`, then `.github/CONTRIBUTING.md` and `docs/Readme.rst`. Then open `src/app.js`.';
    assert.deepEqual(findUnverifiedPaths(answer, new Set(), ''), ['src/app.js']);
});

test('plain language: a good answer passes; long sentences, formal words and invented commands do not', () =>
{
    const words = (n) => `${Array(n).fill('word').join(' ')}.`;
    assert.equal(findProblems({ hint: `${words(15)} ${words(16)}`, steps: [] }, '').note, null);      // one sentence a little too long is fine
    assert.match(findProblems({ hint: words(19) }, '').note, /too long:\n- word/);
    assert.match(findProblems({ whatHappens: `${words(16)} ${words(16)} ${words(16)}` }, '').note, /too long/);
    assert.match(findProblems({ firstSteps: ['Utilize it.', 'Verify it.', 'Examine it.', 'Modify it.'] }, '').note, /too formal: utilize, verify, examine, modify/);
    assert.equal(findProblems({ hint: 'Look at `verify`, `implement`, `ensure` and `modify`.' }, '').note, null);      // names from the code
    assert.match(findProblems({ hint: 'Run `pnpm dev`.' }, 'Run pnpm test.').note, /not shown these commands: pnpm dev/);
});

test('plain language: a command must be in what the AI was shown', () =>
{
    const shown = 'Run `npm test`.\n"scripts": { "lint": "eslint ." }\nUse cargo   test --locked and ./gradlew build.';
    assert.deepEqual(unknownCommands('`npm test`, `npm run test`, `npm run lint`, `cargo test --locked`, `./gradlew build`', shown), []);
    assert.deepEqual(unknownCommands('`git checkout -b fix`, `node`, `src/make.js` and `goToPage`', ''), []);      // git, a tool's name, not commands
    assert.deepEqual(unknownCommands('`npm start`, `pytest`, `npm start`', shown), ['npm start', 'pytest']);
    assert.deepEqual(dropUnknownCommands(['Read the issue.', 'Run `npm start`.'], shown), ['Read the issue.']);
    assert.deepEqual(dropUnknownCommands(['Run `npm start`.'], shown), ['Run the command from the project guide.']);
});

test('chat prompt: history is trimmed, starts with the user, and carries the code', () =>
{
    const history = Array.from({ length: 13 }, (_, i) => ({ role: i % 2 ? 'model' : 'user', text: `m${i}` }));
    const contents = buildChatContents({
        issue: { repo: 'a/b', number: 1, title: 'T', body: 'B', explanation: { summary: 'S', firstSteps: ['one'] } },
        history,
        question: 'Where do I start?',
        context: { chunks: [{ path: 'src/a.js', startLine: 1, endLine: 9, text: 'code' }], docs: { readme: 'R' } },
    });
    assert.equal(contents[0].role, 'user');
    assert.ok(contents.length <= 11);
    const last = contents.at(-1).parts[0].text;
    assert.match(last, /<chunk path="src\/a.js" lines="1-9">/);
    assert.match(last, /<readme>\nR\n<\/readme>/);
    assert.match(last, /<question>\nWhere do I start\?\n<\/question>/);
});

test('validation: only GitHub issue links, trimmed questions, no extra fields', () =>
{
    assert.equal(schemas.saveIssue.safeParse({ url: 'https://github.com/a/b/issues/3' }).success, true);
    assert.equal(schemas.saveIssue.safeParse({ url: 'https://evil.com/a/b/issues/3' }).success, false);
    assert.equal(schemas.saveIssue.safeParse({ url: 'https://github.com/a/b/pull/3' }).success, false);
    assert.equal(schemas.saveIssue.safeParse({ url: 'https://github.com/a/b/issues/3', user: 'x' }).success, false);
    assert.equal(schemas.chat.parse({ message: '  hi  ' }).message, 'hi');
    assert.equal(schemas.chat.safeParse({ message: '   ' }).success, false);
    assert.equal(schemas.chat.safeParse({ message: 'x'.repeat(1001) }).success, false);
    assert.equal(schemas.listContributions.safeParse({ status: { $ne: 'saved' } }).success, false);   // no operator injection
    assert.equal(schemas.repoBody.safeParse({ repo: '../../etc' }).success, false);
    assert.equal(schemas.repoBody.safeParse({ repo: 'acme/..' }).success, false);
    assert.equal(schemas.repoBody.safeParse({ repo: '../etc' }).success, false);
    assert.equal(schemas.repoBody.safeParse({ repo: 'gio-del/library.js' }).success, true);
    assert.equal(schemas.repoBody.safeParse({ repo: 'facebook/.github' }).success, true);
});

test('embedding batches respect both the count and the token budget', () =>
{
    const small = Array.from({ length: 120 }, () => 'x'.repeat(40));
    assert.deepEqual(makeBatches(small).map((b) => b.length), [50, 50, 20]);
    const big = Array.from({ length: 6 }, () => 'x'.repeat(32000));     // ~8000 tokens each
    assert.deepEqual(makeBatches(big).map((b) => b.length), [2, 2, 2]);
});

// A fake GitHub for getRepoFiles only: trees by sha, and a flag to cut the recursive list short.
async function withTrees(trees, fn)
{
    const real = globalThis.fetch;
    globalThis.fetch = async (input) =>
    {
        const url = new URL(typeof input === 'string' ? input : input.url);
        const sha = url.pathname.split('/').pop();
        const body = trees[`${sha}${url.search}`] ?? trees[sha];
        if (body === 'slow') return new Response(new ReadableStream({ start(c) { c.error(Object.assign(new Error('aborted'), { name: 'TimeoutError' })); } }));
        return body ? new Response(JSON.stringify(body)) : new Response('{}', { status: 404 });
    };
    try { return await fn(); }
    finally { globalThis.fetch = real; }
}
const blob = (path, size = 100) => ({ path, type: 'blob', size });

test('repo files: skips package caches and PR templates, and puts code before markdown', async () =>
{
    const { paths } = await withTrees({ HEAD: { sha: 'c1', tree: [
        blob('.github/pull_request_template.md'), blob('.github/ISSUE_TEMPLATE/bug.md'),
        blob('.pnpm-store/v3/files/00/index.js'), blob('docs/guide.md'), blob('src/app.ts'), blob('src/big.ts', 50000),
    ] } }, () => getRepoFiles('acme/widgets'));
    assert.deepEqual(paths, ['src/app.ts', 'docs/guide.md']);
});

test('repo files: when GitHub cuts the list short, each top-level folder is listed on its own', async () =>
{
    const trees = {
        'HEAD?recursive=1': { sha: 'c1', truncated: true, tree: [blob('.github/pull_request_template.md'), blob('.pnpm-store/a.js')] },
        HEAD: { sha: 'c1', tree: [
            blob('README.md'), { path: '.pnpm-store', type: 'tree', sha: 'store' },
            { path: 'src', type: 'tree', sha: 'srcsha' }, { path: 'docs', type: 'tree', sha: 'docsha' },
        ] },
        'srcsha?recursive=1': { sha: 'srcsha', tree: [blob('index.ts'), blob('lib/search.ts')] },
        'docsha?recursive=1': { sha: 'docsha', tree: [blob('setup.md')] },
    };
    const { commitSha, paths } = await withTrees(trees, () => getRepoFiles('mind/vault'));
    assert.equal(commitSha, 'c1');
    assert.deepEqual(paths, ['src/index.ts', 'src/lib/search.ts', 'README.md', 'docs/setup.md']);   // .pnpm-store never listed
});

test('repo files: a file list too slow to arrive is walked folder by folder too', async () =>
{
    const { commitSha, paths } = await withTrees({
        'HEAD?recursive=1': 'slow',
        HEAD: { sha: 'c2', tree: [{ path: 'lib', type: 'tree', sha: 'libsha' }] },
        'libsha?recursive=1': { sha: 'libsha', tree: [blob('main.py')] },
    }, () => getRepoFiles('big/repo'));
    assert.equal(commitSha, 'c2');
    assert.deepEqual(paths, ['lib/main.py']);
});

test('repo files: a big repo is shared across folders, source before tests before docs', async () =>
{
    const many = (dir, n, ext = 'ts') => Array.from({ length: n }, (_, i) => blob(`${dir}/f${String(i).padStart(3, '0')}.${ext}`));
    const { paths } = await withTrees({ HEAD: { sha: 'c3', tree: [
        ...many('contract/src', 120, 'rs'), ...many('contract/src/test', 60, 'rs'), ...many('mcp', 120),
        blob('server/src/middleware/apiKeyAuth.ts'), blob('server/tests/auth.test.ts'), blob('docs/a.md'),
    ] } }, () => getRepoFiles('mind/vault'));
    assert.equal(paths.length, 150);
    assert.ok(paths.includes('server/src/middleware/apiKeyAuth.ts'), 'a small folder after two big ones still gets read');
    assert.ok(!paths.some((p) => p.includes('/test')), 'tests only once the source is in');
    assert.ok(!paths.includes('docs/a.md'));
});

test("a used-up DAILY limit is reported at once with its reset time, not retried", async () =>
{
    let calls = 0;
    const err = await withRetry(async () =>
    {
        calls += 1;
        throw Object.assign(new Error('{"error":{"code":429,"details":[{"retryDelay":"84258s"}]}}'), { status: 429 });
    }, { waitForQuota: true }).catch((e) => e);
    assert.equal(calls, 1);
    assert.equal(err.statusCode, 503);
    const hours = (err.quotaResetAt - Date.now()) / 3600e3;
    assert.ok(hours > 23.3 && hours < 23.5, `reset in ${hours} h`);
});
