// Day 20 search: BM25, rank fusion, and finding the right file in an indexed (fake) repository.
const { useDatabase, github, gemini } = require('./helpers');
const { CodeChunk } = require('../models/CodeChunk');
const { test, before, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { tokenize, bm25, rrf } = require('../services/searchService');
const { runIndexJob, findRelevantFiles, findRelevantChunks } = require('../services/indexService');

useDatabase();
afterEach(() => { process.env.SEARCH_MODE = 'vector'; delete process.env.ATLAS_SEARCH; });

test('tokenize splits camelCase and drops filler words', () =>
{
    assert.deepEqual(tokenize('The calculateTotal() should apply the couponCode'), ['calculate', 'total', 'apply', 'coupon', 'code']);
});

test('BM25 ranks the chunk with the rare matching word first', () =>
{
    const docs = [
        { id: 'a', text: 'render render render the page header' },
        { id: 'b', text: 'apply the coupon discount to the cart total' },
        { id: 'c', text: 'render the cart' },
    ];
    const ranked = bm25(docs, 'coupon not applied to cart');
    assert.equal(ranked[0].id, 'b');
    assert.ok(!ranked.some((r) => r.id === 'a'));
});

test('RRF rewards chunks that both lists agree on', () =>
{
    const fused = rrf([['x', 'y', 'z'], ['y', 'w', 'x']]);
    assert.equal(fused[0].id, 'y');
    assert.deepEqual(fused.map((f) => f.id).sort(), ['w', 'x', 'y', 'z']);
});

const lines = (n, word) => Array.from({ length: n }, (_, i) => `// ${word} helper line ${i}`).join('\n');
before(async () =>
{
    github.trees.set('acme/shop', {
        sha: 'c0ffee',
        files: {
            'src/cart/calculateTotal.js': 'function calculateTotal(items, coupon) {\n  // apply the coupon discount to the cart total\n  return items.reduce((s, i) => s + i.price, 0);\n}\n',
            'src/auth/login.js': 'function login(user, password) {\n  // check the password and start a session\n}\n',
            'src/ui/header.js': 'function renderHeader() {\n  // render the page header and the logo\n}\n',
            'src/big/utils.js': lines(200, 'misc'),
        },
    });
    const result = await runIndexJob('acme/shop');
    assert.equal(result.commitSha, 'c0ffee');
    assert.ok(result.chunkCount >= 7);
});

for (const mode of ['vector', 'hybrid'])
    test(`${mode} search finds the cart file for a coupon bug`, async () =>
    {
        process.env.SEARCH_MODE = mode;
        const files = await findRelevantFiles('acme/shop', 'Coupon discount is not applied to the cart total in calculateTotal');
        assert.equal(files[0].path, 'src/cart/calculateTotal.js');
        assert.equal(new Set(files.map((f) => f.path)).size, files.length);    // one entry per file
    });

test('prompt chunks: at most 2 from one file, with their text', async () =>
{
    const chunks = await findRelevantChunks('acme/shop', 'misc helper line', { limit: 6, maxPerFile: 2 });
    assert.ok(chunks.filter((c) => c.path === 'src/big/utils.js').length <= 2);
    assert.ok(chunks.every((c) => typeof c.text === 'string' && c.text.length > 0));
});

test('ATLAS_SEARCH=on on a database without Atlas falls back to local ranking', async () =>
{
    process.env.ATLAS_SEARCH = 'on';
    process.env.SEARCH_MODE = 'hybrid';
    const files = await findRelevantFiles('acme/shop', 'login password session');
    assert.equal(files[0].path, 'src/auth/login.js');
});

test('a repository that was never indexed returns nothing and costs no embedding', async () =>
{
    assert.deepEqual(await findRelevantFiles('acme/unknown', 'anything'), []);
});

test('a refresh reads and embeds only the files that changed', async () =>
{
    const files = {
        'src/a.js': lines(70, 'alpha'),                 // 2 chunks
        'src/b.js': lines(30, 'bravo'),                 // 1 chunk
        'src/c.js': lines(30, 'charlie'),               // 1 chunk
    };
    github.trees.set('acme/grow', { sha: 'v1', files: { ...files } });
    const first = await runIndexJob('acme/grow');
    assert.equal(first.chunkCount, 4);
    assert.equal(first.embedded, 4);
    const keptIds = (await CodeChunk.find({ repo: 'acme/grow', path: 'src/a.js' })).map((c) => String(c._id)).sort();

    // v2: b.js changed, c.js deleted, d.js added, a.js untouched
    github.trees.set('acme/grow', { sha: 'v2', files: { 'src/a.js': files['src/a.js'], 'src/b.js': lines(30, 'bravo-two'), 'src/d.js': lines(10, 'delta') } });
    const before = gemini.calls.embed;
    const second = await runIndexJob('acme/grow');
    assert.equal(second.commitSha, 'v2');
    assert.equal(second.embedded, 2);                   // b.js and d.js only
    assert.equal(gemini.calls.embed - before, 1);       // in one request
    assert.equal(second.chunkCount, 4);
    const paths = (await CodeChunk.distinct('path', { repo: 'acme/grow' })).sort();
    assert.deepEqual(paths, ['src/a.js', 'src/b.js', 'src/d.js']);
    assert.deepEqual((await CodeChunk.find({ repo: 'acme/grow', path: 'src/a.js' })).map((c) => String(c._id)).sort(), keptIds);
    assert.equal(await CodeChunk.countDocuments({ repo: 'acme/grow' }), 4);
});

test('an index from before blob shas is upgraded without new embeddings', async () =>
{
    await CodeChunk.updateMany({ repo: 'acme/grow' }, { $unset: { blobSha: 1 } });
    const before = gemini.calls.embed;
    const result = await runIndexJob('acme/grow');
    assert.equal(result.embedded, 0);                   // same texts: embeddings reused
    assert.equal(gemini.calls.embed, before);
    assert.equal(await CodeChunk.countDocuments({ repo: 'acme/grow', blobSha: { $exists: true } }), 4);
});
