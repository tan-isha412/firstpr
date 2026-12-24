// Has someone already asked to work on an issue? Many maintainers never press "assign", so the
// claim only lives in a comment like "can I work on this?" or "/assign". FirstPR flags those issues
// instead of hiding them, because a phrase check is sometimes wrong.

const CLAIM_PATTERNS = [
    /\b(can|could|may) i (please )?(work on|take|pick|grab|handle|tackle|solve|fix|try|attempt|do|contribute)\b/i,
    /\bi('d| would) (like|love|want) to (work on|take|pick|handle|tackle|solve|fix|try|attempt|do|contribute)\b/i,
    /\bi want to (work on|take|pick up|handle|tackle|solve|fix|try)\b/i,
    /\blet me (work on|take|pick|handle|tackle|try)\b/i,
    /\bassign (this|it|the issue|this issue)? ?to me\b/i,
    /\b(please )?assign me\b/i,
    /\bi('ll| will|'m| am) (be )?(working on|work on|take|taking|tackle|tackling|pick(ing)? (this|it) up|on it)\b/i,
    /\b(i'm|i am) (currently )?working on (this|it)\b/i,
    /^\s*\/(assign|take|claim)\b/im,
];
// The person who asked gave it back
const RELEASE_PATTERNS = [
    /\b(no longer|not) (working on|able to (work on|finish|continue))\b/i,
    /\b(unassign|un-assign) me\b/i,
    /\b(feel free|anyone can|someone else can) (to )?(take|pick|work on)\b/i,
    /\b(stepping|backing) (away|back|off)\b/i,
];
// Maintainers inviting work are not claims
const MAINTAINER = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);
const STALE_DAYS = 14;      // after this long without a PR, asking "are you still on it?" is normal

const isBot = (login = '') => login.endsWith('[bot]') || login.endsWith('-bot');

// comments: [{ body, createdAt, authorAssociation, author: { login } }], oldest first.
// Returns null, or { at, stale } for the latest claim nobody gave back. Never the comment text or who.
function findClaim(comments, now = Date.now())
{
    let claim = null;
    for (const c of comments ?? [])
    {
        const login = c?.author?.login ?? '';
        if (!c?.body || isBot(login) || MAINTAINER.has(c.authorAssociation)) continue;
        if (claim && claim.login === login && RELEASE_PATTERNS.some((p) => p.test(c.body)))
        {
            claim = null;
            continue;
        }
        if (CLAIM_PATTERNS.some((p) => p.test(c.body)))
            claim = { login, at: c.createdAt };
    }
    if (!claim) return null;
    const ageDays = (now - new Date(claim.at).getTime()) / 86400e3;
    return { at: claim.at, stale: ageDays > STALE_DAYS };
}

module.exports = { findClaim, STALE_DAYS };
