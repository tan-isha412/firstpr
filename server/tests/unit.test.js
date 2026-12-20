// Pure functions: no database, no network.
require('./helpers');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chunkFile } = require('../utils/chunker');
const { checkCitations, findUnverifiedPaths } = require('../utils/citations');
const { buildChatContents } = require('../prompts/chat');
const { schemas } = require('../middleware/validate');
const { makeBatches } = require('../services/embeddingService');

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
