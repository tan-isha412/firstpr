// Day 20 eval: does hybrid search (vector + keyword) find more of the right files than vector alone?
//
//   node scripts/evalSearch.js
//
// Uses the same repo and issues as the Day 11 recall@5 eval. "Right files" = the code files changed by
// the merged PR that closed each issue. Indexes the repo into a separate eval database first if needed
// (real Gemini embeddings, ~5 min on the free tier), then makes ONE embedding call per issue and ranks
// the chunks both ways with that same vector, so the only difference is the ranking.
// Writes notesfirstpr/eval/day20-hybrid.{json,md}.
require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { fetchIssue } = require('../services/githubService');
const { embedTexts } = require('../services/embeddingService');
const { runIndexJob } = require('../services/indexService');
const { rankChunks } = require('../services/searchService');
const { RepoIndex } = require('../models/RepoIndex');

const REPO = 'gio-del/library';
const ISSUES = [147, 146, 142, 141];
const K = 5;
const DB = process.env.EVAL_MONGO_URI || 'mongodb://127.0.0.1:27017/firstpr_eval';
const OUT_DIR = path.join(__dirname, '..', '..', '..', 'notesfirstpr', 'eval');

async function github(urlPath)
{
    const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'FirstPR-eval' };
    if (process.env.GITHUB_API_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_API_TOKEN}`;
    const res = await fetch(`https://api.github.com${urlPath}`, { headers });
    if (!res.ok) throw new Error(`GitHub ${res.status} for ${urlPath}`);
    return res.json();
}

// The code files changed by the merged PR(s) that closed this issue (docs left out, as on Day 11).
async function prCodeFiles(number)
{
    const timeline = await github(`/repos/${REPO}/issues/${number}/timeline?per_page=100`);
    const prs = new Set(timeline
        .filter((e) => e.event === 'cross-referenced' && e.source?.issue?.pull_request?.merged_at
            && e.source.issue.repository?.full_name?.toLowerCase() === REPO)
        .map((e) => e.source.issue.number));
    const files = new Set();
    for (const pr of prs)
        for (const f of await github(`/repos/${REPO}/pulls/${pr}/files?per_page=100`))
            if (!f.filename.endsWith('.md')) files.add(f.filename);
    return [...files];
}

function topFiles(ranked, k)
{
    const files = [];
    for (const c of ranked)
    {
        if (!files.includes(c.path)) files.push(c.path);
        if (files.length === k) break;
    }
    return files;
}

async function main()
{
    await mongoose.connect(DB);
    if (!(await RepoIndex.exists({ repo: REPO, status: 'ready' })))
    {
        console.log(`indexing ${REPO} into ${DB} (real embeddings, a few minutes)...`);
        const result = await runIndexJob(REPO);
        await RepoIndex.findOneAndUpdate({ repo: REPO }, { status: 'ready', ...result }, { upsert: true });
    }

    const rows = [];
    for (const number of ISSUES)
    {
        const issue = await fetchIssue(`https://github.com/${REPO}/issues/${number}`);
        const truth = await prCodeFiles(number);
        const queryText = `${issue.title}\n\n${issue.body ?? ''}`.slice(0, 4000);   // what the app sends
        const [vector] = await embedTexts([queryText], 'CODE_RETRIEVAL_QUERY');
        const row = { number, title: issue.title, truth };
        for (const mode of ['vector', 'hybrid'])
        {
            const top = topFiles(await rankChunks(REPO, queryText, vector, { mode }), K);
            const found = truth.filter((f) => top.includes(f));
            row[mode] = { top, found: found.length, hit: found.length > 0 };
        }
        rows.push(row);
        console.log(`#${number}: vector ${row.vector.found}/${truth.length}, hybrid ${row.hybrid.found}/${truth.length}`);
    }

    const total = rows.reduce((s, r) => s + r.truth.length, 0);
    const sum = (mode, key) => rows.reduce((s, r) => s + Number(r[mode][key]), 0);
    const line = (mode) => `| ${mode} | ${sum(mode, 'hit')}/${rows.length} | ${sum(mode, 'found')}/${total} (${Math.round(100 * sum(mode, 'found') / total)}%) |`;
    const md = [
        `# Day 20: vector vs hybrid search (recall@${K}, ${REPO})`, '',
        `Run ${new Date().toISOString().slice(0, 10)}. Same query vector for both; only the ranking differs.`, '',
        `| mode | hit@${K} | recall@${K} |`, '|---|---|---|', line('vector'), line('hybrid'), '',
        ...rows.map((r) => `- #${r.number} ${r.title}: PR files ${r.truth.join(', ')}. vector top: ${r.vector.top.join(', ')}. hybrid top: ${r.hybrid.top.join(', ')}.`),
    ].join('\n');
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.writeFileSync(path.join(OUT_DIR, 'day20-hybrid.json'), JSON.stringify(rows, null, 2));
    fs.writeFileSync(path.join(OUT_DIR, 'day20-hybrid.md'), md + '\n');
    console.log(`\n${md}`);
    await mongoose.disconnect();
}

main().catch(async (err) => { console.error('eval failed:', err.message); await mongoose.disconnect(); process.exit(1); });
