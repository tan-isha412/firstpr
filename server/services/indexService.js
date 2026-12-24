const { RepoIndex } = require('../models/RepoIndex');    
const { CodeChunk } = require('../models/CodeChunk');    
const { getRepoFiles, downloadFile ,getProjectDocs} = require('./githubService');
const { chunkFile } = require('../utils/chunker');
const { embedTexts } = require('./embeddingService');
const { rankChunks } = require('./searchService');
const httpError = require('../utils/httpError');
const MAX_CHUNKS = 800;
const MAX_FAILED_SHARE = 0.1;      // more files than this don't download: the read fails and is tried again

// Does the indexing work for one repo and returns the numbers to save. Throws if it fails.
// The worker decides what a failure means (retry later or give up), so no status changes here.
// Day 23: a refresh reads and embeds only what changed. A file whose blob sha is the same as last
// time keeps its chunks without being downloaded, and a chunk whose exact text is already stored
// reuses its embedding. A new commit that touches 2 files costs about 1 embedding request, not 30.
// stillOwns: from the worker. Throws if this worker lost the job to another one (fencing), so a
// worker that paused past its lease stops before it spends Gemini calls or touches the chunks.
async function runIndexJob(repo, stillOwns = async () => {})      // FIX: takes the repo name (the worker passes job.repo)
{
    const { commitSha, paths, shas = {} } = await getRepoFiles(repo);
    const stored = new Map();                                    // path → { blobSha, count } of what is stored now
    for (const c of await CodeChunk.find({ repo }).select('path blobSha').lean())
    {
        const s = stored.get(c.path) ?? { blobSha: c.blobSha, count: 0 };
        s.count += 1;
        stored.set(c.path, s);
    }
    const keep = new Set();                                      // unchanged files: their chunks stay as they are
    const fresh = [];                                            // chunks of new or changed files
    let chunkCount = 0, fileCount = 0, failed = 0;
    for (const p of paths)
    {
        // Full: skip what doesn't fit instead of failing the whole repo. paths are already in priority
        // order (source, tests, docs), so a big repo keeps its most useful files.
        const old = stored.get(p);
        let text = null;                                         // null = keep what is stored
        if (!(old && shas[p] && old.blobSha === shas[p]))
        {
            try { text = await downloadFile(repo, p); }
            catch (err)
            {
                failed += 1;
                // Limit used up: the other files won't come either. Too many missing: a read that looks
                // finished but has no code is worse than one that says what went wrong.
                if (err.retryAt || failed > paths.length * MAX_FAILED_SHARE) throw err;
                if (!old) continue;                              // a new file: the next refresh gets it
            }
        }
        if (text === null)                                       // unchanged, or not downloadable now: the old chunks stay
        {
            if (chunkCount + old.count > MAX_CHUNKS) continue;
            keep.add(p);
            chunkCount += old.count;
            fileCount += 1;
            continue;
        }
        const fileChunks = chunkFile(p, text).map((c) => ({ ...c, blobSha: shas[p] }));
        if (chunkCount + fileChunks.length > MAX_CHUNKS) continue;
        fresh.push(...fileChunks);
        chunkCount += fileChunks.length;
        if (fileChunks.length > 0) fileCount += 1;
    }
    if (failed) console.warn(`${repo}: ${failed} of ${paths.length} files did not download and were skipped`);
    // Pictures or documents only. 'ready' with nothing in it would never find a file, and would still cost 5 uses.
    if (chunkCount === 0) throw Object.assign(httpError(422, 'FirstPR found no code that it can read in this repository'), { retryable: false });
    // Same text already stored (an index from before blob shas, or the untouched part of a changed file)?
    // Reuse that embedding instead of asking Gemini again.
    const vectorOf = new Map();
    const changedPaths = [...new Set(fresh.map((c) => c.path))];
    for (const c of await CodeChunk.find({ repo, path: { $in: changedPaths } }).select('text embedding').lean())
        vectorOf.set(c.text, c.embedding);
    const toEmbed = [...new Set(fresh.map((c) => c.text).filter((t) => !vectorOf.has(t)))];
    await stillOwns();
    const vectors = await embedTexts(toEmbed, 'RETRIEVAL_DOCUMENT');
    toEmbed.forEach((t, i) => vectorOf.set(t, vectors[i]));

    await stillOwns();                                           // the embedding may have taken minutes
    // Swap: add the new chunks first, then remove the replaced ones, so search never sees an empty repo
    const replaced = await CodeChunk.find({ repo, path: { $nin: [...keep] } }).select('_id').lean();
    if (fresh.length) await CodeChunk.insertMany(fresh.map((c) => ({ ...c, repo, embedding: vectorOf.get(c.text) })));
    await CodeChunk.deleteMany({ _id: { $in: replaced.map((r) => r._id) } });
    return { commitSha, fileCount, chunkCount, embedded: toEmbed.length };   // the worker saves all but embedded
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
// Day 23: Atlas's free tier holds 512 MB, and code chunks are most of it (about 10 KB each with
// the embedding; 17.5 MB for 1,432 chunks in production). When there are more than MAX_STORED_CHUNKS, drop the code of the repos nobody
// opened for the longest time (never opened first). If someone opens one again, it is read again.
const maxStoredChunks = () => Number(process.env.MAX_STORED_CHUNKS) || 20000;   // ≈ 245 MB of data, ≈ 340 MB on disk
async function trimStorage(keepRepo)
{
    const limit = maxStoredChunks();
    let total = await CodeChunk.estimatedDocumentCount();
    if (total <= limit) return [];
    const target = Math.floor(limit * 0.9);                  // free a little extra, so it doesn't trim after every job
    const oldestFirst = await RepoIndex.find({ status: { $in: ['ready', 'failed'] }, chunkCount: { $gt: 0 }, repo: { $ne: keepRepo } })
        .sort({ lastUsedAt: 1, updatedAt: 1 }).select('repo').lean();     // no lastUsedAt (never opened) sorts first
    const dropped = [];
    for (const r of oldestFirst)
    {
        if (total <= target) break;
        const { deletedCount } = await CodeChunk.deleteMany({ repo: r.repo });
        await RepoIndex.deleteOne({ _id: r._id });
        total -= deletedCount;
        dropped.push(r.repo);
    }
    if (dropped.length)
        console.warn(`storage: removed the code of ${dropped.length} least-used repos (${dropped.join(', ')}); ${total} of ${limit} chunks stored`);
    return dropped;
}
module.exports={runIndexJob, trimStorage, findRelevantFiles,findRelevantChunks,getRepoDocs,getKnownPaths,findUsableIndex,markUsed};
