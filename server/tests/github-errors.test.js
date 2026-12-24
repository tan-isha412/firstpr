// When GitHub refuses or fails, FirstPR must say why, log GitHub's status, and try again at the right time.
const { useDatabase, github, gemini } = require('./helpers');
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { RepoIndex } = require('../models/RepoIndex');
const { CodeChunk } = require('../models/CodeChunk');
const { getRepoFiles } = require('../services/githubService');
const { runIndexJob } = require('../services/indexService');
const { claimNextJob, processJob } = require('../worker');

useDatabase();
const fakeGithub = globalThis.fetch;
const realWarn = console.warn;
let warnings = [];
beforeEach(async () =>
{
    gemini.reset();
    await Promise.all([RepoIndex.deleteMany({}), CodeChunk.deleteMany({})]);
    warnings = [];
    console.warn = (...a) => warnings.push(a.join(' '));
});
afterEach(() => { globalThis.fetch = fakeGithub; console.warn = realWarn; });

const FILES = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`src/f${i}.js`, `function f${i}() {\n  return ${i};\n}\n`]));
github.trees.set('acme/errors', { sha: 'v1', files: FILES });

// Answers matching URLs with this status; everything else goes to the normal fake GitHub
function failWith(match, status, { body = { message: 'Something from GitHub' }, headers = {} } = {})
{
    globalThis.fetch = async (input, init) => (match.test(String(input))
        ? new Response(JSON.stringify(body), { status, headers: { 'x-github-request-id': 'REQ:1', ...headers } })
        : fakeGithub(input, init));
}
const seconds = (n) => Math.floor(Date.now() / 1000) + n;
async function runJob()
{
    await RepoIndex.deleteMany({});
    await RepoIndex.create({ repo: 'acme/errors', status: 'queued', queuedAt: new Date(Date.now() - 1000) });
    await processJob(await claimNextJob());
    return RepoIndex.findOne({ repo: 'acme/errors' });
}

test("GitHub's status is in the saved error and, with its message and request id, in the log", async () =>
{
    failWith(/git\/trees/, 503);
    const doc = await runJob();
    assert.equal(doc.status, 'queued');                                   // a temporary problem: it tries again
    assert.match(doc.error, /503/);
    const line = warnings.find((w) => w.includes('/repos/acme/errors/git/trees/HEAD'));
    assert.match(line, /503/);
    assert.match(line, /Something from GitHub/);
    assert.match(line, /REQ:1/);
});

test('GitHub request limit: the next try waits until the limit resets', async () =>
{
    const reset = seconds(40 * 60);
    failWith(/git\/trees/, 403, { body: { message: 'API rate limit exceeded' }, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) } });
    let doc = await runJob();
    assert.equal(doc.status, 'queued');
    assert.match(doc.error, /limit/);
    assert.ok(doc.queuedAt.getTime() >= reset * 1000, `next try at ${doc.queuedAt}`);
    assert.ok(doc.queuedAt.getTime() < (reset + 60) * 1000);

    // the "secondary" limit sends retry-after instead
    failWith(/git\/trees/, 429, { headers: { 'retry-after': '600' } });
    doc = await runJob();
    assert.ok(doc.queuedAt - Date.now() > 590e3 && doc.queuedAt - Date.now() < 660e3);
});

test('a strange reset time cannot park a job for ever', async () =>
{
    failWith(/git\/trees/, 403, { headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(seconds(90 * 24 * 3600)) } });
    const doc = await runJob();
    assert.ok(doc.queuedAt - Date.now() < 62 * 60e3);
});

test('what will not get better is not tried again: gone, empty, or blocked repos', async () =>
{
    for (const [status, text] of [[404, /not found/i], [409, /empty/i], [451, /blocked/i]])
    {
        failWith(/git\/trees/, status);
        const doc = await runJob();
        assert.equal(doc.status, 'failed', `status ${status}`);
        assert.match(doc.error, text);
    }
});

test('a rejected token says so', async () =>
{
    failWith(/git\/trees/, 401, { body: { message: 'Bad credentials' } });
    await assert.rejects(getRepoFiles('acme/errors'), /token.*401|401.*token/i);
});

test('files that do not download: a few are skipped and logged, many fail the read before any Gemini call', async () =>
{
    failWith(/\/src\/f1\.js$/, 500);
    const { fileCount } = await runIndexJob('acme/errors');
    assert.equal(fileCount, 19);
    assert.ok(warnings.some((w) => /1 of 20 files/.test(w)));

    await CodeChunk.deleteMany({});
    gemini.reset();
    failWith(/raw\.githubusercontent\.com/, 500);
    await assert.rejects(runIndexJob('acme/errors'), /500/);
    assert.equal(gemini.calls.embed, 0);
});

test('a limit while downloading files stops the read and waits', async () =>
{
    failWith(/raw\.githubusercontent\.com/, 429, { headers: { 'retry-after': '900' } });
    const doc = await runJob();
    assert.equal(doc.status, 'queued');
    assert.ok(doc.queuedAt - Date.now() > 890e3);
});

test('a refresh keeps the old code of a file that does not download now', async () =>
{
    await runIndexJob('acme/errors');
    github.trees.set('acme/errors', { sha: 'v2', files: { ...FILES, 'src/f1.js': 'function changed() {}\n' } });
    failWith(/\/src\/f1\.js$/, 500);
    await runIndexJob('acme/errors');
    assert.match((await CodeChunk.findOne({ path: 'src/f1.js' })).text, /return 1/);
    globalThis.fetch = fakeGithub;                                        // next refresh: GitHub works again
    await runIndexJob('acme/errors');
    const now = await CodeChunk.find({ path: 'src/f1.js' });
    assert.equal(now.length, 1);
    assert.match(now[0].text, /changed/);
    github.trees.set('acme/errors', { sha: 'v1', files: FILES });
});

test('a file that is really gone (404) is just skipped', async () =>
{
    failWith(/\/src\/f1\.js$/, 404);
    assert.equal((await runIndexJob('acme/errors')).fileCount, 19);
    assert.deepEqual(warnings, []);
});
