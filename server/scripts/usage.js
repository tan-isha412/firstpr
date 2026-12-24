// Admin: how much AI FirstPR used, per day (Day 23). Counts only, no user data.
//
//   node scripts/usage.js          the last 7 days
//   node scripts/usage.js 30       the last 30 days
//
// In production: sudo docker exec firstpr-api node scripts/usage.js
// "uses" is what the site-wide cap (AI_SITE_DAILY_LIMIT) counts. The calls are what Gemini received:
// compare the busiest day's text calls with Flash-Lite's free requests per day in AI Studio.
// The second table counts embeddings by Gemini's day (midnight in California): compare read-code + search
// calls with gemini-embedding-001's free requests per day (the worker stops at EMBED_INDEX_DAILY_LIMIT).
// "paid ₹" is what the paid tier would have cost; on the free tier the real cost is ₹0.
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const SiteUsage = require('../models/SiteUsage');
const EmbedUsage = require('../models/EmbedUsage');
const { siteDailyLimit } = require('../services/quotaService');

async function main()
{
    const days = Math.min(Math.max(Number(process.argv[2]) || 7, 1), 90);
    await mongoose.connect(process.env.MONGO_URI);
    const rows = await SiteUsage.find().sort({ day: -1 }).limit(days).lean();
    if (rows.length === 0)
    {
        console.log('No AI usage recorded yet.');
        return;
    }
    const kind = (r, k) => r.kinds?.[k] ?? 0;
    const table = rows.map((r) => ({
        day: r.day,
        uses: `${r.uses}/${siteDailyLimit()}`,
        explain: kind(r, 'explain'),
        hint: kind(r, 'hint'),
        chat: kind(r, 'chat'),
        'text calls': kind(r, 'explain') + kind(r, 'hint') + kind(r, 'chat'),
        'read-code calls': kind(r, 'index'),
        'search calls': kind(r, 'search'),
        'tokens in': r.inputTokens,
        'tokens out': r.outputTokens,
        'paid ₹': Number((r.paidInr ?? 0).toFixed(2)),
    }));
    console.table(table);
    const embeds = await EmbedUsage.find().sort({ day: -1 }).limit(days).lean();
    console.log("Embeddings by Gemini's day:");
    console.table(embeds.map((r) => ({ 'Gemini day': r.day, 'read-code calls': r.index, 'search calls': r.search })));
    const total = rows.reduce((sum, r) => sum + (r.paidInr ?? 0), 0);
    const busiest = Math.max(...table.map((r) => r['text calls']));
    console.log(`Model now: ${process.env.GEMINI_MODEL}. Busiest day: ${busiest} text calls.`);
    console.log(`Paid-tier estimate for these ${rows.length} days: ₹${total.toFixed(2)} (about ₹${(total / rows.length * 30).toFixed(0)} a month at this rate).`);
}

main()
    .catch((err) => { console.error('usage report failed:', err.message); process.exitCode = 1; })
    .finally(() => mongoose.disconnect());
