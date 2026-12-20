// Day 20: ranking a repository's code chunks for a question.
//
// Two retrievers, merged with Reciprocal Rank Fusion (RRF):
//   - vector: cosine similarity between Gemini embeddings (finds code with the same MEANING)
//   - BM25:   classic keyword scoring (finds code that uses the same WORDS, e.g. a function name)
// RRF only looks at each chunk's rank in each list, so the two very different scores never have
// to be put on the same scale.
//
// Where the ranking runs:
//   - local (default): load the repo's chunks from MongoDB and score them in Node. Fine up to the
//     800-chunk cap, and works with the plain MongoDB used in development and CI.
//   - Atlas (ATLAS_SEARCH=on): MongoDB Atlas does it with $vectorSearch and $search, so the API no
//     longer loads ~5 MB of vectors per question. Needs the two indexes from
//     scripts/createSearchIndexes.js. If an Atlas query fails, we fall back to local and say so.
//
// SEARCH_MODE=vector (default) keeps the Day 11 behaviour; SEARCH_MODE=hybrid adds BM25.
// Switch to hybrid only after scripts/evalSearch.js shows it finds more of the right files.
const { CodeChunk } = require('../models/CodeChunk');
const { cosine } = require('./embeddingService');

const VECTOR_INDEX = 'chunk_vector';
const TEXT_INDEX = 'chunk_text';
const RRF_K = 60;                        // the usual constant: dampens the gap between rank 1 and rank 2

const STOP_WORDS = new Set(('a an and are as at be but by can could do does for from has have how i if in into is it '
    + 'its me my not of on or our should so than that the their then there these this to was we were what when where '
    + 'which while who why will with would you your also just like get set new use used using make made need needs '
    + 'want please issue bug fix add file files').split(' '));

// "fetchUserProfile(id)" → ["fetch", "user", "profile", "id"]
function tokenize(text)
{
    return String(text)
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')           // camelCase → camel Case
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length > 1 && !STOP_WORDS.has(t));
}

// BM25 scores for docs = [{ id, text }]. Returns [{ id, score }], best first, score > 0 only.
// k1: how quickly repeating a word stops helping. b: how much long chunks are penalised.
function bm25(docs, query, { k1 = 1.2, b = 0.75 } = {})
{
    const terms = [...new Set(tokenize(query))];
    if (terms.length === 0 || docs.length === 0) return [];
    const tokenized = docs.map((d) => tokenize(d.text));
    const avgLen = tokenized.reduce((sum, t) => sum + t.length, 0) / docs.length || 1;
    const df = new Map(terms.map((t) => [t, 0]));         // in how many docs each query word appears
    const tf = tokenized.map((tokens) =>
    {
        const counts = new Map();
        for (const t of tokens) if (df.has(t)) counts.set(t, (counts.get(t) || 0) + 1);
        for (const t of counts.keys()) df.set(t, df.get(t) + 1);
        return counts;
    });
    const n = docs.length;
    const scored = [];
    tf.forEach((counts, i) =>
    {
        let score = 0;
        for (const [t, f] of counts)
        {
            const idf = Math.log(1 + (n - df.get(t) + 0.5) / (df.get(t) + 0.5));   // rare words count more
            score += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * tokenized[i].length / avgLen));
        }
        if (score > 0) scored.push({ id: docs[i].id, score });
    });
    return scored.sort((x, y) => y.score - x.score);
}

// Reciprocal Rank Fusion: lists = [[id, id, ...], ...], each best first.
// A chunk's fused score = sum over lists of 1 / (RRF_K + its rank). Returns [{ id, score }], best first.
function rrf(lists, k = RRF_K)
{
    const scores = new Map();
    for (const list of lists)
        list.forEach((id, rank) => scores.set(String(id), (scores.get(String(id)) || 0) + 1 / (k + rank + 1)));
    return [...scores].map(([id, score]) => ({ id, score })).sort((x, y) => y.score - x.score);
}

const searchMode = () => (process.env.SEARCH_MODE === 'hybrid' ? 'hybrid' : 'vector');
const useAtlas = () => process.env.ATLAS_SEARCH === 'on';

// Local: score every chunk of the repo in Node.
async function rankLocal(repo, queryText, queryVector, { mode, candidates })
{
    const fields = mode === 'hybrid' ? 'path startLine endLine embedding text' : 'path startLine endLine embedding';
    const chunks = await CodeChunk.find({ repo }).select(fields).lean();
    const byId = new Map(chunks.map((c) => [String(c._id), c]));
    const vector = chunks
        .map((c) => ({ id: String(c._id), similarity: cosine(queryVector, c.embedding) }))
        .sort((x, y) => y.similarity - x.similarity);
    const similarity = new Map(vector.map((v) => [v.id, v.similarity]));
    const describe = (id, score) => { const c = byId.get(id); return { id, path: c.path, startLine: c.startLine, endLine: c.endLine, score, similarity: similarity.get(id) }; };

    if (mode === 'vector') return vector.map((v) => describe(v.id, v.similarity));
    const keyword = bm25(chunks.map((c) => ({ id: String(c._id), text: `${c.path} ${c.text}` })), queryText);
    return rrf([vector.slice(0, candidates).map((v) => v.id), keyword.slice(0, candidates).map((k) => k.id)])
        .map((r) => describe(r.id, r.score));
}

// Atlas: let the database find the candidates. vectorSearchScore for cosine is (1 + cos) / 2.
async function rankAtlas(repo, queryText, queryVector, { mode, candidates })
{
    const vectorHits = await CodeChunk.aggregate([
        { $vectorSearch: { index: VECTOR_INDEX, path: 'embedding', queryVector, numCandidates: candidates * 10, limit: candidates, filter: { repo } } },
        { $project: { path: 1, startLine: 1, endLine: 1, score: { $meta: 'vectorSearchScore' } } },
    ]);
    const describe = (c, score) => ({ id: String(c._id), path: c.path, startLine: c.startLine, endLine: c.endLine, score, similarity: c.similarity });
    for (const v of vectorHits) v.similarity = 2 * v.score - 1;
    if (mode === 'vector') return vectorHits.map((v) => describe(v, v.similarity));

    const textHits = await CodeChunk.aggregate([
        { $search: { index: TEXT_INDEX, compound: {
            must: [{ text: { query: queryText.slice(0, 1000), path: ['text', 'path'] } }],
            filter: [{ equals: { path: 'repo', value: repo } }],
        } } },
        { $limit: candidates },
        { $project: { path: 1, startLine: 1, endLine: 1 } },
    ]);
    const byId = new Map([...textHits, ...vectorHits].map((c) => [String(c._id), c]));
    return rrf([vectorHits.map((v) => v._id), textHits.map((t) => t._id)])
        .map((r) => describe(byId.get(r.id), r.score));
}

let warnedAtlas = false;
// Returns the repo's chunks for this question, best first: [{ id, path, startLine, endLine, score, similarity }].
async function rankChunks(repo, queryText, queryVector, { mode = searchMode(), candidates = 40 } = {})
{
    repo = repo.toLowerCase();
    if (useAtlas())
    {
        try
        {
            return await rankAtlas(repo, queryText, queryVector, { mode, candidates });
        }
        catch (err)
        {
            if (!warnedAtlas) console.warn('Atlas search failed, ranking in Node instead:', err.message);
            warnedAtlas = true;
        }
    }
    return rankLocal(repo, queryText, queryVector, { mode, candidates });
}

module.exports = { tokenize, bm25, rrf, rankChunks, searchMode, VECTOR_INDEX, TEXT_INDEX };
