// Maintainer activity from a repo's recently merged PRs (utils/activity.js)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { repoActivity } = require('../utils/activity');

const now = Date.parse('2026-12-22T12:00:00Z');
const merged = (days, who = 'CONTRIBUTOR') => ({ mergedAt: new Date(now - days * 86400e3).toISOString(), authorAssociation: who });

test('a merge in the last 30 days is active, and counts outside contributors', () =>
{
    const a = repoActivity([merged(2), merged(10, 'MEMBER'), merged(40, 'FIRST_TIME_CONTRIBUTOR')], now);
    assert.equal(a.level, 'active');
    assert.equal(a.outsideMerged, 2);
    assert.equal(a.recentMerged, 3);
});

test("a bot's merges show that someone looks after the repo, but a bot is not an outside contributor", () =>
{
    const bot = { ...merged(1), author: { __typename: 'Bot' } };
    const a = repoActivity([bot, bot, merged(200)], now);
    assert.deepEqual([a.level, a.outsideMerged, a.recentMerged], ['active', 1, 1]);
});

test('the last merge 1 to 4 months ago is slow, older or never is quiet', () =>
{
    assert.equal(repoActivity([merged(60)], now).level, 'slow');
    assert.equal(repoActivity([merged(200)], now).level, 'quiet');
    assert.equal(repoActivity([], now).level, 'quiet');
    assert.equal(repoActivity([], now).lastMergedAt, null);
});

test('unknown (plain search fallback) shows nothing', () =>
{
    assert.equal(repoActivity(undefined, now), null);
    assert.equal(repoActivity([merged(200), null], now), null, 'GitHub left out a merge, so "quiet" could be wrong');
});
