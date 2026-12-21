// The daily AI quota must hold under concurrency: 40 requests at once can't spend more than the daily limit.
const { useDatabase, makeUser } = require('./helpers');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const User = require('../models/User');
const SiteUsage = require('../models/SiteUsage');
const { chargeAi, refundAi, aiLeft, DAILY_AI_LIMIT, today } = require('../services/quotaService');
const { recordUsage } = require('../services/usageService');

useDatabase();

test(`40 parallel charges: exactly ${DAILY_AI_LIMIT} succeed, the rest get 429`, async () =>
{
    const user = await makeUser();
    const results = await Promise.allSettled(Array.from({ length: 40 }, () => chargeAi(user._id, 1)));
    const ok = results.filter((r) => r.status === 'fulfilled').length;
    const refused = results.filter((r) => r.status === 'rejected');
    assert.equal(ok, DAILY_AI_LIMIT);
    assert.ok(refused.every((r) => r.reason.statusCode === 429));
    const fresh = await User.findById(user._id);
    assert.equal(fresh.aiUsage.count, DAILY_AI_LIMIT);
    assert.equal(aiLeft(fresh), 0);
});

test('a 5-use charge is refused when only 4 are left, and nothing is spent', async () =>
{
    const user = await makeUser({ aiUsage: { day: today(), count: DAILY_AI_LIMIT - 4 } });
    await assert.rejects(chargeAi(user._id, 5), (e) => e.statusCode === 429);
    assert.equal((await User.findById(user._id)).aiUsage.count, DAILY_AI_LIMIT - 4);
});

test('yesterday\'s usage resets on the first charge of a new day', async () =>
{
    const user = await makeUser({ aiUsage: { day: '2000-01-01', count: DAILY_AI_LIMIT } });
    assert.equal(await chargeAi(user._id, 1), DAILY_AI_LIMIT - 1);
});

test('refund gives a use back, never below zero, never for another day', async () =>
{
    const user = await makeUser({ aiUsage: { day: today(), count: 2 } });
    await refundAi(user._id, 1);
    assert.equal((await User.findById(user._id)).aiUsage.count, 1);
    await refundAi(user._id, 5);
    assert.equal((await User.findById(user._id)).aiUsage.count, 1);
    const old = await makeUser({ aiUsage: { day: '2000-01-01', count: 3 } });
    await refundAi(old._id, 1);
    assert.equal((await User.findById(old._id)).aiUsage.count, 3);
});

test('site-wide cap: once everyone together reaches it, the next use is refused and not charged', async () =>
{
    process.env.AI_SITE_DAILY_LIMIT = '3';
    try
    {
        await SiteUsage.deleteMany({});
        const a = await makeUser();
        const b = await makeUser();
        await chargeAi(a._id, 2);
        await chargeAi(b._id, 1);
        await assert.rejects(chargeAi(b._id, 1), (err) => err.statusCode === 429 && /for everyone/.test(err.message));
        assert.equal((await User.findById(b._id)).aiUsage.count, 1);                 // the refused use was given back
        assert.equal((await SiteUsage.findOne({ day: today() })).uses, 3);
        await refundAi(a._id, 1);                                                     // a failed AI call frees a site use too
        assert.equal((await SiteUsage.findOne({ day: today() })).uses, 2);
        await chargeAi(b._id, 1);
    }
    finally { delete process.env.AI_SITE_DAILY_LIMIT; }
});

test('site-wide cap holds under 20 parallel charges from different users', async () =>
{
    process.env.AI_SITE_DAILY_LIMIT = '7';
    try
    {
        await SiteUsage.deleteMany({});
        const users = await Promise.all(Array.from({ length: 20 }, () => makeUser()));
        const results = await Promise.allSettled(users.map((u) => chargeAi(u._id, 1)));
        assert.equal(results.filter((r) => r.status === 'fulfilled').length, 7);
        assert.equal((await SiteUsage.findOne({ day: today() })).uses, 7);
        const charged = await User.countDocuments({ _id: { $in: users.map((u) => u._id) }, 'aiUsage.count': 1 });
        assert.equal(charged, 7);                                                     // the 13 refused were not charged
    }
    finally { delete process.env.AI_SITE_DAILY_LIMIT; }
});

test('usage log: token counts and the paid-tier estimate add up per day', async () =>
{
    const model = process.env.GEMINI_MODEL;
    process.env.GEMINI_MODEL = 'gemini-3.1-flash-lite';
    try
    {
        await SiteUsage.deleteMany({});
        await recordUsage('explain', { promptTokenCount: 1_000_000, candidatesTokenCount: 0 }, { log: false });
        await recordUsage('chat', { promptTokenCount: 0, candidatesTokenCount: 600_000, thoughtsTokenCount: 400_000 }, { log: false });
        await recordUsage('embed', null, { log: false });
        const row = await SiteUsage.findOne({ day: today() });
        assert.equal(row.calls, 3);
        assert.equal(row.inputTokens, 1_000_000);
        assert.equal(row.outputTokens, 1_000_000);                                    // thinking counts as output
        assert.equal(row.kinds.get('chat'), 1);
        assert.ok(Math.abs(row.paidInr - (0.25 + 1.5) * 85) < 1e-6);                  // $0.25 in + $1.50 out, at ₹85
    }
    finally
    {
        if (model === undefined) delete process.env.GEMINI_MODEL;
        else process.env.GEMINI_MODEL = model;
    }
});
