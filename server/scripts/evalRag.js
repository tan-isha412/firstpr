// FirstPR Day 14 eval: does grounding (code + docs in the prompt) make explanations better?
// Run from the server folder:  node scripts/evalRag.js
// Indexes gio-del/library into a separate eval database (real embeddings, ~5 min on the free tier),
// then explains 4 real issues twice: v1 = issue text only, v2 = issue + code chunks + docs.
// About 8 Gemini explain calls. Writes notesfirstpr/eval/day14-rag-ab.{json,md}.
require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { fetchIssue } = require('../services/githubService');
const llm = require('../services/llmService');
const { runIndexJob, findRelevantChunks, getRepoDocs, getKnownPaths } = require('../services/indexService');
const { RepoIndex } = require('../models/RepoIndex');
const { checkCitations } = require('../utils/citations');

const REPO = 'gio-del/library';
const ISSUES = [147, 146, 142, 141];          // the Day 11 recall@5 issues (each closed by a merged PR)
const DB = process.env.EVAL_MONGO_URI || 'mongodb://127.0.0.1:27017/firstpr_eval';
const OUT_DIR = path.join(__dirname, '..', '..', '..', 'notesfirstpr', 'eval');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PATH_LIKE = /[\w./-]+\.(js|jsx|ts|tsx|py|java|go|rb|rs|c|cpp|cs|php|css|html|json|md)\b/g;
const clean = (p) => p.trim().replace(/^\.?\//, '');

// Remember the token counts of the last Gemini answer.
let lastUsage = null;
const client = llm.getClient();
const generate = client.models.generateContent.bind(client.models);
client.models.generateContent = async (req) => { const r = await generate(req); lastUsage = r.usageMetadata; return r; };

async function github(urlPath)
{
    const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'FirstPR-eval' };
    if (process.env.GITHUB_API_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_API_TOKEN}`;
    const res = await fetch(`https://api.github.com${urlPath}`, { headers });
    if (!res.ok) throw new Error(`GitHub ${res.status} for ${urlPath}`);
    return res.json();
}

// The code files changed by the merged PR(s) that closed this issue (README/docs left out, as on Day 11).
async function prCodeFiles(number)
{
    const timeline = await github(`/repos/${REPO}/issues/${number}/timeline?per_page=100`);
    const prs = timeline
        .filter((e) => e.event === 'cross-referenced' && e.source?.issue?.pull_request?.merged_at
            && e.source.issue.repository?.full_name?.toLowerCase() === REPO)
        .map((e) => e.source.issue.number);
    const files = new Set();
    for (const pr of new Set(prs))
        for (const f of await github(`/repos/${REPO}/pulls/${pr}/files?per_page=100`))
            if (!f.filename.endsWith('.md')) files.add(f.filename);
    return { prs: [...new Set(prs)], files: [...files] };
}

// Every file path the user would see in an answer.
function namedPaths(e)
{
    const fromSteps = e.firstSteps.flatMap((s) => s.match(PATH_LIKE) || []);
    return [...new Set([...e.filesToLookAt.map((f) => f.path), ...e.mentionedFiles, ...fromSteps].map(clean))];
}
const matches = (file, named) => named.some((p) => file === p || file.endsWith('/' + p));

async function run(issue, context, knownPaths, prFiles)
{
    lastUsage = null;
    const raw = await llm.explainIssue(issue, context);
    const usage = lastUsage || {};
    // Invented paths are counted against the whole repo, before the check removes them.
    const invented = namedPaths(raw).filter((p) => !knownPaths.has(p) && !`${issue.title}\n${issue.body}`.includes(p));
    // What the app actually shows: v1 is checked against nothing (no code seen), v2 against the repo.
    const { explanation } = checkCitations(raw, context ? knownPaths : new Set(), issue);
    const shown = namedPaths(explanation);
    return {
        found: prFiles.filter((f) => matches(f, shown)),
        shown, invented,
        filesToLookAt: explanation.filesToLookAt,
        firstSteps: explanation.firstSteps,
        promptTokens: usage.promptTokenCount ?? null,
        outputTokens: usage.candidatesTokenCount ?? null,
    };
}

(async () =>
{
    await mongoose.connect(DB);
    console.log(`Indexing ${REPO} (real embeddings, a few minutes on the free tier)…`);
    const result = await runIndexJob(REPO);                 // throws if indexing fails
    const index = await RepoIndex.findOneAndUpdate({ repo: REPO }, { status: 'ready', ...result }, { upsert: true, returnDocument: 'after' });
    console.log(`Indexed: ${index.fileCount} files, ${index.chunkCount} chunks @ ${index.commitSha.slice(0, 7)}`);
    const knownPaths = await getKnownPaths(REPO);
    const docs = await getRepoDocs(index);

    const results = [];
    for (const number of ISSUES)
    {
        const issue = await fetchIssue(`https://github.com/${REPO}/issues/${number}`);
        const pr = await prCodeFiles(number);
        const queryText = `${issue.title}\n${(issue.body || '').slice(0, 1000)}`;
        const chunks = await findRelevantChunks(REPO, queryText);
        const row = { number, title: issue.title, prs: pr.prs, prFiles: pr.files, chunkPaths: [...new Set(chunks.map((c) => c.path))] };
        for (const [name, context] of [['v1', null], ['v2', { chunks, docs }]])
        {
            try { row[name] = await run(issue, context, knownPaths, pr.files); }
            catch (err) { row[name] = { error: err.message }; }
            console.log(`#${number} ${name}: ${row[name].error ? 'ERROR ' + row[name].error : `found ${row[name].found.length}/${pr.files.length}, invented ${row[name].invented.length}, prompt ${row[name].promptTokens} tokens`}`);
            await sleep(8000);                                    // stay under the free-tier requests per minute
        }
        results.push(row);
    }

    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.writeFileSync(path.join(OUT_DIR, 'day14-rag-ab.json'), JSON.stringify({ repo: REPO, commitSha: index.commitSha, model: process.env.GEMINI_MODEL, results }, null, 2));

    const sum = (v, k) => results.reduce((a, r) => a + (r[v]?.[k]?.length ?? 0), 0);
    const tok = (v) => Math.round(results.reduce((a, r) => a + (r[v]?.promptTokens ?? 0), 0) / results.length);
    const total = results.reduce((a, r) => a + r.prFiles.length, 0);
    const hit = (v) => results.filter((r) => r[v]?.found?.length > 0).length;
    const lines = [
        `# Day 14 RAG A/B: ${REPO} @ ${index.commitSha.slice(0, 7)} (${process.env.GEMINI_MODEL})`, '',
        'v1 = issue text only. v2 = issue + top 6 code chunks + README/CONTRIBUTING.',
        '"found" = code files changed by the merged PR that the answer names (after the citation check).',
        '"invented" = paths named that do not exist in the repo (before the check removes them).', '',
        '| Issue | PR files | v1 found | v2 found | v1 invented | v2 invented | v1 prompt tokens | v2 prompt tokens |',
        '|---|---|---|---|---|---|---|---|',
        ...results.map((r) => `| #${r.number} ${r.title.slice(0, 40)} | ${r.prFiles.length} | ${r.v1.found?.length ?? 'err'} | ${r.v2.found?.length ?? 'err'} | ${r.v1.invented?.length ?? 'err'} | ${r.v2.invented?.length ?? 'err'} | ${r.v1.promptTokens ?? '-'} | ${r.v2.promptTokens ?? '-'} |`),
        '', `**Totals:** hit (≥1 right file) v1 ${hit('v1')}/${results.length}, v2 ${hit('v2')}/${results.length}; ` +
        `files found v1 ${sum('v1', 'found')}/${total}, v2 ${sum('v2', 'found')}/${total}; ` +
        `invented v1 ${sum('v1', 'invented')}, v2 ${sum('v2', 'invented')}; avg prompt tokens v1 ${tok('v1')}, v2 ${tok('v2')}.`, '',
        '## Files each answer pointed to',
        ...results.flatMap((r) => [`### #${r.number} ${r.title}`, `PR files: ${r.prFiles.join(', ')}`,
            `v1 shows: ${r.v1.shown?.join(', ') || '(none)'}`, `v2 shows: ${r.v2.shown?.join(', ') || '(none)'}`,
            `v2 invented (removed): ${r.v2.invented?.join(', ') || '(none)'}`, '']),
    ];
    fs.writeFileSync(path.join(OUT_DIR, 'day14-rag-ab.md'), lines.join('\n'));
    console.log(lines.slice(5, 7 + results.length + 2).join('\n'));
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
})().catch(async (err) =>
{
    console.error('Eval failed:', err.message);
    try { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); } catch { /* ignore */ }
    process.exit(1);
});
