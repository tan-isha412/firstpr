// The daily AI quota must hold under concurrency: 40 requests at once can't spend more than 30 uses.
const { useDatabase, makeUser } = require('./helpers');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const User = require('../models/User');
const { chargeAi, refundAi, aiLeft, DAILY_AI_LIMIT, today } = require('../services/quotaService');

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
