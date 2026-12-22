// The "someone already asked to work on this" check behind the feed's badge.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { findClaim } = require('../utils/claims');

const NOW = Date.parse('2026-12-22T12:00:00Z');
const daysAgo = (d) => new Date(NOW - d * 86400e3).toISOString();
const c = (body, { login = 'newbie', assoc = 'NONE', days = 1 } = {}) => ({ body, createdAt: daysAgo(days), authorAssociation: assoc, author: { login } });

describe('findClaim', () =>
{
    test('common ways people ask count as a claim', () =>
    {
        for (const body of ['Can I work on this?', "Hi! I'd like to work on this issue.", 'Please assign this to me', '/assign',
            "I'll take this one", "I'm working on it", 'Could I please take this?', 'assign me please', 'Let me try this'])
            assert.ok(findClaim([c(body)], NOW), body);
    });

    test('ordinary comments, maintainers and bots are not claims', () =>
    {
        assert.equal(findClaim([c('This also happens on Firefox.'), c('Any update on this?')], NOW), null);
        assert.equal(findClaim([c('Can I work on this? PRs welcome!', { assoc: 'OWNER' })], NOW), null);
        assert.equal(findClaim([c('I will work on this', { assoc: 'MEMBER' })], NOW), null);
        assert.equal(findClaim([c('/assign', { login: 'helper-bot' })], NOW), null);
        assert.equal(findClaim([], NOW), null);
        assert.equal(findClaim(undefined, NOW), null);
    });

    test('a recent claim is fresh, one older than 14 days with no PR is stale', () =>
    {
        assert.deepEqual(findClaim([c('Can I take this?', { days: 2 })], NOW), { at: daysAgo(2), stale: false });
        assert.deepEqual(findClaim([c('Can I take this?', { days: 20 })], NOW), { at: daysAgo(20), stale: true });
    });

    test('the claim is the latest one, and giving it back clears it', () =>
    {
        const asked = [c('Can I work on this?', { login: 'a', days: 10 }), c('Can I take it?', { login: 'b', days: 3 })];
        assert.equal(findClaim(asked, NOW).at, daysAgo(3));
        assert.equal(findClaim([c('Can I work on this?', { days: 5 }), c("Sorry, I'm no longer working on this.", { days: 1 })], NOW), null);
        // someone else saying "feel free to take" does not release another person's claim
        assert.ok(findClaim([c('Can I work on this?', { login: 'a', days: 5 }), c('feel free to take it', { login: 'b', days: 1 })], NOW));
    });

    test('the result never includes who asked or what they wrote', () =>
    {
        assert.deepEqual(Object.keys(findClaim([c('Can I work on this?')], NOW)).sort(), ['at', 'stale']);
    });
});
