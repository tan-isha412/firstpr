const { RepoIndex } = require('../models/RepoIndex');    
const { CodeChunk } = require('../models/CodeChunk');    
const { getRepoFiles, fetchFileText ,getProjectDocs} = require('./githubService');
const { chunkFile } = require('../utils/chunker');
const { embedTexts } = require('./embeddingService');
const { rankChunks } = require('./searchService');
const MAX_CHUNKS = 800;

// Does the indexing work for one repo and returns the numbers to save. Throws if it fails.
// The worker decides what a failure means (retry later or give up), so no status changes here.
async function runIndexJob(repo)                                 // FIX: takes the repo name (the worker passes job.repo)
{
    const { commitSha, paths } = await getRepoFiles(repo);
    const chunks = [];
    let fileCount = 0;
    for (const p of paths)
    {
        const fileChunks = chunkFile(p, await fetchFileText(repo, p));
        // Full: skip what doesn't fit instead of failing the whole repo. paths are already in priority
        // order (source, tests, docs), so a big repo keeps its most useful files.
        if (chunks.length + fileChunks.length > MAX_CHUNKS) continue;
        chunks.push(...fileChunks);
        if (fileChunks.length > 0) fileCount += 1;
    }
    const vectors = await embedTexts(chunks.map((c) => c.text), 'RETRIEVAL_DOCUMENT');
    await CodeChunk.deleteMany({ repo });
    await CodeChunk.insertMany(chunks.map((c, i) => ({ ...c, repo, embedding: vectors[i] })));
    return { commitSha, fileCount, chunkCount: chunks.length };   // FIX: return the result; the worker saves 'ready'
}
// Day 20: both searches below share one ranking (services/searchService.js): vector only, or
// vector + keyword (hybrid), computed in Node or by Atlas. They differ only in how they pick from it.
async function rankForQuestion(repo, queryText)
{
    repo = repo.toLowerCase();
    if (!(await CodeChunk.exists({ repo }))) return [];                        // nothing indexed: don't spend an embedding
    const [queryVector] = await embedTexts([queryText], 'CODE_RETRIEVAL_QUERY');   // beat RETRIEVAL_QUERY in our eval: 73% vs 67%
    return rankChunks(repo, queryText, queryVector);
}

// "Where to look first" on the Coach page: the best chunk of each file, best files first.
async function findRelevantFiles(repo, queryText, limit = 5)
{
    const ranked = await rankForQuestion(repo, queryText);
    const files = [];
    const seen = new Set();
    for (const c of ranked)
    {
        if (seen.has(c.path)) continue;                                        // this file already has its best chunk
        seen.add(c.path);
        files.push({ path: c.path, startLine: c.startLine, endLine: c.endLine, score: c.similarity ?? c.score });
        if (files.length === limit) break;
    }
    return files;
}

// Code for the prompt: the best chunks, at most maxPerFile from one file so one big file can't fill it.
async function findRelevantChunks(repo, queryText, { limit = 6, maxPerFile = 2 }={})
{
    const ranked = await rankForQuestion(repo, queryText);
    const perFile = new Map();      // path → how many chunks we already took from it
    const picked = [];
    for (const c of ranked)
    {
        const taken = perFile.get(c.path) || 0;
        if (taken >= maxPerFile) continue;
        perFile.set(c.path, taken + 1);
        picked.push(c);
        if (picked.length === limit) break;
    }
    const texts = await CodeChunk.find({ _id: { $in: picked.map((c) => c.id) } }).select('text').lean();
    const textById = new Map(texts.map((t) => [String(t._id), t.text]));
    return picked.map((c) => ({ path: c.path, startLine: c.startLine, endLine: c.endLine, score: c.score, text: textById.get(String(c.id)) }));
}
async function getRepoDocs(index)
{
    if(index.docs?.commitSha && index.docs.commitSha===index.commitSha) return index.docs;
    const docs=await getProjectDocs(index.repo);
    const d = await RepoIndex.updateOne(
        { repo: index.repo },
        { $set: { docs: { ...docs, commitSha: index.commitSha } } }
    );
    return docs;
}
// A usable index: ready, or still holding the previous version's chunks while it refreshes (Day 15).
function findUsableIndex(repo)
{
    return RepoIndex.findOne({ repo: repo.toLowerCase(), $or: [{ status: 'ready' }, { chunkCount: { $gt: 0 } }] });
}
async function getKnownPaths(repo)
{
    const paths = await CodeChunk.distinct('path', { repo: repo.toLowerCase() });
    return new Set(paths);
}
// Day 23: note that someone used this repo's index (explain, chat, files). The worker only re-reads
// repos used in the last 7 days, so the daily embedding limit isn't spent on repos nobody opens.
async function markUsed(index)
{
    if (!index || (index.lastUsedAt && Date.now() - index.lastUsedAt < 60 * 60 * 1000)) return;   // at most one write an hour
    await RepoIndex.updateOne({ _id: index._id }, { lastUsedAt: new Date() }).catch(() => {});
}
module.exports={runIndexJob, findRelevantFiles,findRelevantChunks,getRepoDocs,getKnownPaths,findUsableIndex,markUsed};
