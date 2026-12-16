const { RepoIndex } = require('../models/RepoIndex');    
const { CodeChunk } = require('../models/CodeChunk');    
const { getRepoFiles, fetchFileText } = require('./githubService');
const { chunkFile } = require('../utils/chunker');
const { embedTexts, cosine } = require('./embeddingService');
const MAX_CHUNKS = 800;

async function indexRepo(repo)
{
    repo=repo.toLowerCase();
    const existing = await RepoIndex.findOne({ repo });
    const index = await RepoIndex.findOneAndUpdate(
    { repo },
    { status: 'indexing', error: null },
    { upsert: true, returnDocument: 'after' }    // upsert = create if missing; after = return the updated doc
    );
    const chunks=[];
    try
    {
        const { commitSha, paths } = await getRepoFiles(repo);   // inside try: a missing repo ends as "failed"
        if(existing?.status === 'ready' && existing.commitSha === commitSha)
        {
            index.status = 'ready';
            await index.save();
            return index;
        }
        for(const p of paths)
        {
            const text=await fetchFileText(repo,p);
            chunks.push(...chunkFile(p,text));
            if(chunks.length > MAX_CHUNKS)
                throw new Error('Repository is too large to index');
        }
        const vectors = await embedTexts(chunks.map((c) => c.text), 'RETRIEVAL_DOCUMENT');
        await CodeChunk.deleteMany({ repo });
        await CodeChunk.insertMany(chunks.map((c, i) => ({ ...c, repo, embedding: vectors[i] })));
        index.status = 'ready'; 
        index.commitSha = commitSha;   // saved only on success
        index.fileCount = paths.length; 
        index.chunkCount = chunks.length; 
        await index.save();
    }
    catch(err)
    {
        index.status = 'failed'; 
        index.error = err.message; 
        await index.save();
        console.error(err.message);
    }
    return index;
}
async function findRelevantFiles(repo, queryText, limit = 5)
{
    repo = repo.toLowerCase();
    const chunks = await CodeChunk.find({ repo }).select('path startLine endLine embedding').lean();
    if (chunks.length === 0) return [];
    const [queryVector] = await embedTexts([queryText], 'CODE_RETRIEVAL_QUERY');   // beat RETRIEVAL_QUERY in our eval: 73% vs 67%
    const bestByFile = new Map();
    for (const c of chunks)
    {
        const score = cosine(queryVector, c.embedding);
        const best = bestByFile.get(c.path);
        if (!best || score > best.score)
            bestByFile.set(c.path, { path: c.path, startLine: c.startLine, endLine: c.endLine, score });
    }
    return [...bestByFile.values()]
        .sort((a, b) => b.score - a.score)   
        .slice(0, limit);
}
module.exports={indexRepo, findRelevantFiles};
