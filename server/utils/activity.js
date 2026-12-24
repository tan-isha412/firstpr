// How likely is a PR to get looked at in this repo? Plain signals, no made-up percentage:
// when the last PR was merged, and how many of the recent merges came from outside contributors.
// Comes from the same GitHub GraphQL query as the feed (no extra calls), cached with it.
const DAY = 24 * 60 * 60 * 1000;
const ACTIVE_DAYS = 30;     // a merge in the last month: maintainers are around
const SLOW_DAYS = 120;      // a merge in the last 4 months: reviews may take a while
const INSIDERS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);

// prs = the repo's most recently merged PRs ({ mergedAt, authorAssociation, author }), or undefined if not fetched
function repoActivity(prs, now = Date.now())
{
    // Unknown, so show nothing: the plain search has no PRs, and GitHub can leave some out of a big answer (null)
    if (!Array.isArray(prs) || prs.includes(null)) return null;
    const merged = prs.filter((p) => p.mergedAt);
    // Bots (Dependabot) aren't members, but they aren't outside contributors either. They still count for the level:
    // someone looks after the repo, and its last 10 merges can all be a bot's in a busy project.
    const byPeople = merged.filter((p) => p.author?.__typename !== 'Bot');
    const lastMergedAt = merged.reduce((t, p) => Math.max(t, Date.parse(p.mergedAt) || 0), 0);
    const level = !lastMergedAt || now - lastMergedAt > SLOW_DAYS * DAY ? 'quiet'
        : now - lastMergedAt > ACTIVE_DAYS * DAY ? 'slow' : 'active';
    return {
        level,
        lastMergedAt: lastMergedAt ? new Date(lastMergedAt).toISOString() : null,
        outsideMerged: byPeople.filter((p) => !INSIDERS.has(p.authorAssociation)).length,   // merges by non-maintainers
        recentMerged: byPeople.length,
    };
}

module.exports = { repoActivity, ACTIVE_DAYS, SLOW_DAYS };
