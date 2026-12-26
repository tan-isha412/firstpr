const SiteUsage = require('../models/SiteUsage');
const EmbedUsage = require('../models/EmbedUsage');
const { today } = require('./quotaService');
const { geminiDay } = require('./pauseService');

// What one Gemini call used, logged as a JSON line (CloudWatch) and added to today's SiteUsage row.
// On the free tier this costs ₹0. paidInr shows what the paid tier would charge, so you can see the
// bill coming before turning billing on. Prices: USD per 1M tokens, thinking billed as output.
const PRICES = {
    'gemini-3.1-flash-lite': { input: 0.25, output: 1.5 },
    'gemini-3.5-flash-lite': { input: 0.3, output: 2.5 },
};
const usdToInr = () => Number(process.env.USD_INR) || 85;

function paidInrFor(model, inputTokens, outputTokens)
{
    const price = PRICES[model];
    if (!price) return 0;                                    // unknown model: no estimate
    return ((inputTokens * price.input + outputTokens * price.output) / 1e6) * usdToInr();
}

// kind: 'explain' | 'hint' | 'chat' | 'index' | 'search' (the last two are embeddings). usage: the response's usageMetadata (may be missing).
// Never throws: a failed write must not break the answer the user is waiting for.
async function recordUsage(kind, usage, { log = true } = {})
{
    const model = process.env.GEMINI_MODEL;
    const inputTokens = usage?.promptTokenCount ?? 0;
    const outputTokens = (usage?.candidatesTokenCount ?? 0) + (usage?.thoughtsTokenCount ?? 0);
    const paidInr = kind === 'index' || kind === 'search' ? 0 : paidInrFor(model, inputTokens, outputTokens);
    if (log)
        console.log(JSON.stringify({ t: new Date().toISOString(), ai: kind, model, inputTokens, outputTokens, paidInr: Number(paidInr.toFixed(4)) }));
    try
    {
        await SiteUsage.updateOne(
            { day: today() },
            { $inc: { calls: 1, inputTokens, outputTokens, paidInr, [`kinds.${kind}`]: 1 } },
            { upsert: true },
        );
        if (kind === 'index' || kind === 'search')           // embeddings: also per Gemini day, for the worker's budget
            await EmbedUsage.updateOne({ day: geminiDay() }, { $inc: { [kind]: 1 } }, { upsert: true });
    }
    catch (err)
    {
        console.warn('usage not recorded:', err.message);
    }
}

module.exports = { recordUsage, paidInrFor, PRICES };
