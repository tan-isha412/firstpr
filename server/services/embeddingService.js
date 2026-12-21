const { getClient, withRetry } = require('./llmService');
const httpError = require('../utils/httpError');
const { recordUsage } = require('./usageService');
const EMBED_MODEL = 'gemini-embedding-001';
const DIMENSIONS = 768;
const BATCH_SIZE = 50;            // at most 50 texts per request
const BATCH_TOKENS = 20000;       // and at most ~20k tokens per request
const MAX_TEXT_CHARS = 8000;      // the model reads ~2048 tokens per text; cut anything longer
// Gemini's embedding limit is per MINUTE, counted in tokens (free tier: 30,000).
// With billing on, raise it with EMBED_TOKENS_PER_MINUTE in .env.
const TOKENS_PER_MINUTE = Number(process.env.EMBED_TOKENS_PER_MINUTE) || 30000;
// RETRIEVAL_DOCUMENT = code chunks being stored. CODE_RETRIEVAL_QUERY = an English (or any language)
// question searching for code: it scored better than RETRIEVAL_QUERY in our recall@5 eval (73% vs 67%).
const TASK_TYPES = ['RETRIEVAL_DOCUMENT', 'RETRIEVAL_QUERY', 'CODE_RETRIEVAL_QUERY'];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Rough token count: about 4 characters per token for code and English.
const estimateTokens = (t) => Math.ceil(t.length / 4);

// Split texts into batches that respect BOTH limits (count and tokens), keeping the order.
function makeBatches(texts)
{
    const batches = [];
    let current = [], tokens = 0;
    for (const t of texts)
    {
        const n = estimateTokens(t);
        if (current.length > 0 && (current.length === BATCH_SIZE || tokens + n > BATCH_TOKENS))
        {
            batches.push(current);
            current = []; tokens = 0;
        }
        current.push(t);
        tokens += n;
    }
    if (current.length > 0) batches.push(current);
    return batches;
}

async function embedTexts(text,taskType)
{
    if(!TASK_TYPES.includes(taskType))
        throw new Error(`Unknown taskType: ${taskType}`);
    const background = taskType === 'RETRIEVAL_DOCUMENT';   // indexing runs in the background; a search is a user waiting
    const batches = makeBatches(text.map((t) => t.slice(0, MAX_TEXT_CHARS)));
    const vectors=[];
    for(let b=0;b<batches.length;b++)
    {
        const batch=batches[b];
        const res = await withRetry((signal) => getClient().models.embedContent({
            model: EMBED_MODEL,
            contents: batch,
            config: { taskType, outputDimensionality: DIMENSIONS, abortSignal: signal },
        }), { waitForQuota: background });
        vectors.push(...res.embeddings.map((e) => e.values));
        await recordUsage(background ? 'index' : 'search', null, { log: false });   // per request; no log line per batch

        // Pacing: spread the tokens over time so we stay under the per-minute limit.
        // A 20k-token batch on a 30k/minute limit → wait 40 s before the next one.
        if (b < batches.length - 1)
        {
            const used = batch.reduce((sum, t) => sum + estimateTokens(t), 0);
            await sleep(Math.ceil((used / TOKENS_PER_MINUTE) * 60000));
        }
    }
    if (vectors.length !== text.length) throw httpError(502, 'Embedding count mismatch');
    return vectors;
}
function cosine(a,b)
{
    let dot=0,lena=0,lenb=0;
    for(let i=0;i<a.length;i++)
    {
        dot+=a[i]*b[i];
        lena+=a[i]*a[i];
        lenb+=b[i]*b[i];
    }
    return dot/(Math.sqrt(lena*lenb));
}
module.exports = { embedTexts, cosine, DIMENSIONS, makeBatches };