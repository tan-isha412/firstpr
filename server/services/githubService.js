const httpError = require('../utils/httpError');   // already there
const { findClaim } = require('../utils/claims');
const { repoActivity } = require('../utils/activity');
const feedCache = new Map();
const FEED_TTL_MS = 20 * 60 * 1000;
const FEED_RETRY_MS = 2 * 60 * 1000;        // after a failed refresh, leave GitHub alone for a while
const FEED_STALE_MAX_MS = 60 * 60 * 1000;   // an expired pool is shown while it refreshes, up to an hour past its time
const FEED_LANGUAGES = ['javascript', 'typescript', 'python', 'java', 'go'];
const ISSUE_URL_REGEX =
  /^https?:\/\/(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+)\/issues\/(\d+)\/?(?:[?#].*)?$/;

const CODE_EXTENSIONS = ['.js', '.jsx', '.ts', '.tsx', '.py', '.java', '.go', '.rb', '.php',
  '.cs', '.c', '.cpp', '.h', '.rs', '.kt', '.swift', '.vue', '.svelte', '.md'];
// Never read: dependencies, build output, package caches, minified code, lockfiles, and issue/PR
// templates (they talk about issues in general, so they'd match every question). Matched in lowercase.
const SKIP = ['node_modules/', 'dist/', 'build/', 'vendor/', '.min.', 'package-lock', '.lock',
  '.pnpm-store/', '.yarn/', '.next/', '.nuxt/', 'coverage/', '__pycache__/', 'venv/',
  'issue_template', 'pull_request_template'];
const MAX_FILE_BYTES = 40000;
const MAX_FILES = 150;
const MAX_DIRS = 20;          // when GitHub cuts the file list short: top-level folders we list one by one
const isSkipped = (path) => { const p = path.toLowerCase(); return SKIP.some((s) => p.includes(s)); };

const README_PATHS = ['README.md', 'Readme.md', 'readme.md', 'README.rst', 'README'];
const CONTRIBUTING_PATHS = ['CONTRIBUTING.md', 'Contributing.md', 'contributing.md', '.github/CONTRIBUTING.md', 'docs/CONTRIBUTING.md', 'CONTRIBUTING.rst'];
const MAX_DOC_CHARS = 6000;

function parseIssueUrl(url) {
  const match = ISSUE_URL_REGEX.exec(url?.trim() ?? '');
  if (!match) return null;

  const [, owner, repo, number] = match;   // skip match[0], the full string
  return { owner, repo, number: Number(number) };
}

// Headers for every GitHub API call. The server's own token (optional) raises the rate limit.
function githubHeaders()
{
  const headers = {
    Accept: 'application/vnd.github+json',   // GitHub's recommended format
    'X-GitHub-Api-Version': '2022-11-28',     // lock the API version
    'User-Agent': 'FirstPR',                  // GitHub requires a User-Agent
  };
  if (process.env.GITHUB_API_TOKEN)
    headers.Authorization = `Bearer ${process.env.GITHUB_API_TOKEN}`;
  return headers;
}

// GitHub's own explanation, from the JSON body of an error answer ('' if there is none)
const githubMessage = async (res) => String((await res.clone().json().catch(() => null))?.message ?? '').slice(0, 200);

// One log line per refused or failed call, so the cause can be found later. The path only, never the
// query or headers. A 404 is a normal answer (a deleted issue), so it isn't logged.
async function logGithubError(res, path)
{
  if (res.ok || res.status === 404) return;
  const left = res.headers.get('x-ratelimit-remaining');
  console.warn(`GitHub answered ${res.status} for ${path}: ${await githubMessage(res) || 'no message'}`
    + ` (requests left: ${left ?? '?'}, request id: ${res.headers.get('x-github-request-id') ?? '?'})`);
}

// Why couldn't a repository be read? The message is shown to the user and saved with the job.
// retryable: false = trying again won't help. retryAt = when GitHub accepts requests again.
const MAX_LIMIT_WAIT_MS = 60 * 60 * 1000;      // GitHub's limits last an hour at most
async function readError(res)
{
  const { status } = res;
  const permanent = { 404: 'Repository not found (deleted, renamed or private)', 409: 'This repository is empty', 451: 'GitHub blocked this repository for legal reasons' };
  if (permanent[status])
    return Object.assign(httpError(status === 404 ? 404 : 502, permanent[status]), { retryable: false });
  if (status === 401)
    return httpError(502, "GitHub did not accept FirstPR's access token (401)");
  const retryAfter = Number(res.headers.get('retry-after'));
  const spent = res.headers.get('x-ratelimit-remaining') === '0';
  if (status === 429 || (status === 403 && (spent || retryAfter > 0 || /rate limit/i.test(await githubMessage(res)))))
  {
    const asked = retryAfter > 0 ? retryAfter * 1000
      : spent ? Number(res.headers.get('x-ratelimit-reset')) * 1000 - Date.now() : 0;
    const wait = Math.min(Math.max(asked || 0, 60 * 1000), MAX_LIMIT_WAIT_MS);       // no time given: a minute, as GitHub's docs ask
    return Object.assign(httpError(503, `GitHub's request limit is used up for now (${status})`), { retryAt: new Date(Date.now() + wait + 5000) });
  }
  return httpError(502, `GitHub could not send the repository (${status})`);
}

// fetch with an 8 s timeout; no response at all becomes 504 or 502
async function githubFetch(url)
{
  try
  {
    const res = await fetch(url, { headers: githubHeaders(), signal: AbortSignal.timeout(8000) });
    await logGithubError(res, new URL(url).pathname);
    return res;
  }
  catch (err)
  {
    if (err.name === 'TimeoutError')
      throw httpError(504, 'GitHub took too long to respond');
    throw httpError(502, 'Could not reach GitHub');
  }
}

async function fetchIssue(url)                   //creates a request to github API
{
  const parsed = parseIssueUrl(url);
  if (!parsed) {
    throw httpError(400,'Not a valid GitHub issue URL');
  }

  const { owner, repo, number } = parsed;
  const apiUrl = `https://api.github.com/repos/${owner}/${repo}/issues/${number}`;

  const res = await githubFetch(apiUrl);
  // Specific checks first, the general !res.ok last (it would catch everything).
  if(res.status === 404)
        throw httpError(404, 'Issue not found (or the repo is private)');
  else if((res.status === 403 || res.status === 429) && res.headers.get('x-ratelimit-remaining') === '0')
        throw httpError(503, 'GitHub rate limit reached, try again later');
  else if(!res.ok)
        throw httpError(502, 'GitHub API error');

  const data = await res.json();

  // GitHub's API treats every PR as an issue too, so reject PRs explicitly.
  if(data.pull_request)
        throw httpError(400, "That's a pull request, not an issue");

  // Return only what the app needs (GitHub sends ~30 fields).
  return {
    githubIssueID: String(data.id),
    repo: `${owner}/${repo}`,
    number: data.number,
    title: data.title,
    body: data.body ?? '',                 // empty issues have body: null
    labels: data.labels.map((l) => (typeof l === 'string' ? l : l.name)),
    url: data.html_url,
    state: data.state,                     // 'open' or 'closed'
    isAssigned: data.assignees.length > 0, // someone may already be working on it
  };
}

const PAGE_SIZE = 20;                  // the plain search: issues per page
const PROJECTS_PER_PAGE = 10;
const MAX_FEED_PAGE = 50;              // more than enough: a language has about 60 to 130 projects
const STAR_LEVELS = [10, 100, 1000];   // the feed's star filters; 10+ is the default and drops empty/spam repos
// What a language's feed reads from GitHub, in this order: at most 300 older issues, then at most 500 from the plain
// search. The plain search returns almost only issues from the last few days, so well-known projects are often missing.
// The older ones are 15 days to a year old. The most recently updated come first: without that order, few are in
// projects with stars. 50 a call: with 100, GitHub sometimes leaves out comments and merges.
const SOURCES = [
  { size: 50, batches: 6, query: () => ` created:${daysAgo(365)}..${daysAgo(15)} sort:updated-desc` },
  { size: 100, batches: 5, query: () => '' },
];
const rejected = { token: null, until: 0 };   // after GitHub rejects a token, use the plain search for a while

const daysAgo = (n) => new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
function feedQuery(language)
{
  return `is:issue is:open label:"good first issue" language:${language} no:assignee -linked:pr archived:false updated:>=${daysAgo(30)}`;
}

// Without a token (local dev, tests): GitHub's REST search. No stars and no claim check there.
async function searchRest({ language, page })
{
  const key = `rest:${language}:${page}`;
  const hit = feedCache.get(key);
  if (hit && hit.expiresAt > Date.now())
    return hit.data;
  const params = new URLSearchParams({ q: feedQuery(language), sort: 'updated', order: 'desc', per_page: String(PAGE_SIZE), page: String(page) });
  const res = await githubFetch(`https://api.github.com/search/issues?${params}`);
  if ((res.status === 403 || res.status === 429) && res.headers.get('x-ratelimit-remaining') === '0')
    throw httpError(503, 'GitHub rate limit reached, try again shortly');
  else if (!res.ok)
    throw httpError(502, 'GitHub API error');
  const data = await res.json();
  const issues = data.items.map((item) => ({
    githubIssueID: String(item.id),
    repo: item.repository_url.split('/').slice(-2).join('/'),
    number: item.number,
    title: item.title,
    labels: item.labels.map((l) => l.name),
    url: item.html_url,
    comments: item.comments,
    updatedAt: item.updated_at,
    stars: null,
    claim: null,
    activity: null,
  }));
  const result = { issues, hasMore: page * PAGE_SIZE < data.total_count && page < 10 };
  feedCache.set(key, { data: result, expiresAt: Date.now() + FEED_TTL_MS });
  return result;
}

// With a token: one GraphQL search returns each issue with its repo's stars and latest comments.
// The issue search has no stars filter, so FirstPR reads up to 800 issues (SOURCES) and filters them itself.
const SEARCH_GQL = `query($q: String!, $size: Int!, $after: String) {
  search(type: ISSUE, query: $q, first: $size, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes { ... on Issue {
      databaseId number title url updatedAt
      labels(first: 10) { nodes { name } }
      repository { nameWithOwner stargazerCount
        pullRequests(first: 10, states: MERGED, orderBy: { field: UPDATED_AT, direction: DESC }) { nodes { mergedAt authorAssociation author { __typename } } } }
      comments(last: 8) { totalCount nodes { body createdAt authorAssociation author { login } } }
    } }
  }
}`;

// One GraphQL call. what: a word for the log. GitHub can answer 200 with errors, so the caller checks the data it needs.
async function githubGraphql(query, variables, what)
{
  let res;
  try
  {
    res = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { ...githubHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(10000),
    });
  }
  catch (err)
  {
    throw httpError(err.name === 'TimeoutError' ? 504 : 502, err.name === 'TimeoutError' ? 'GitHub took too long to respond' : 'Could not reach GitHub');
  }
  await logGithubError(res, `/graphql (${what})`);
  if (res.status === 401)
    throw Object.assign(httpError(502, 'GitHub token rejected'), { badToken: true });
  const data = res.ok ? await res.json().catch(() => null) : null;
  if (res.status === 403 || res.status === 429 || data?.errors?.some((e) => e.type === 'RATE_LIMITED'))
    throw httpError(503, 'GitHub rate limit reached, try again shortly');
  if (!res.ok || !data)
    throw httpError(502, 'GitHub API error');
  return data;
}

async function graphqlBatch(language, source, after)
{
  const data = await githubGraphql(SEARCH_GQL, { q: feedQuery(language) + source.query(), size: source.size, after }, 'feed');
  if (!data.data?.search)
    throw httpError(502, 'GitHub API error');
  const { nodes, pageInfo } = data.data.search;
  const issues = nodes.filter((n) => n?.databaseId && n.repository).map((n) => ({
    githubIssueID: String(n.databaseId),
    repo: n.repository.nameWithOwner,
    number: n.number,
    title: n.title,
    labels: n.labels.nodes.map((l) => l.name),
    url: n.url,
    comments: n.comments?.totalCount ?? 0,
    updatedAt: n.updatedAt,
    stars: n.repository.stargazerCount,
    claim: findClaim(n.comments?.nodes),    // comment text stays on the server
    activity: repoActivity(n.repository.pullRequests?.nodes),
  }));
  return { issues, cursor: pageInfo.endCursor, done: !pageInfo.hasNextPage };
}

// One pool per language, read 50 or 100 issues at a time; every filter reads the same pool. A project's issue count
// is only right when the whole pool is read, so a refresh reads all of it (every source) in the background and
// then swaps it in. An expired pool is still served meanwhile, so nobody waits for GitHub (~5 s per batch).
// Only a pool older than FEED_STALE_MAX_MS is too old to show.
const newPool = () => ({ items: [], source: 0, batches: 0, cursor: null, expiresAt: Date.now() + FEED_TTL_MS, pending: null, shown: new Map() });
const poolComplete = (pool) => pool.source >= SOURCES.length;
function addBatch(pool, b)
{
  const seen = new Set(pool.items.map((i) => i.githubIssueID));
  pool.items.push(...b.issues.filter((i) => !seen.has(i.githubIssueID)));
  pool.cursor = b.cursor;
  pool.batches += 1;
  if (b.done || pool.batches >= SOURCES[pool.source].batches)      // on to the next source, from its start
    Object.assign(pool, { source: pool.source + 1, batches: 0, cursor: null });
}
// Reads the next batch. Two requests at once share one GitHub call. One bad answer from GitHub shouldn't cost the
// whole refresh, so it is asked twice, but not after a rate limit (503) or a rejected token.
function readMore(pool, language)
{
  const read = () => graphqlBatch(language, SOURCES[pool.source], pool.cursor);
  const readAgain = (err) => { if (err.badToken || err.statusCode === 503) throw err; return read(); };
  pool.pending ??= read().catch(readAgain).then((b) => addBatch(pool, b)).finally(() => { pool.pending = null; });
  return pool.pending;
}
// Background reads take turns, one GitHub call at a time for all languages together. Five languages at once hit
// GitHub's secondary rate limit (measured), which also blocks the token's other calls. A visitor who needs the next
// batch doesn't wait for a turn.
let turn = Promise.resolve();
function inTurn(fn)
{
  const result = turn.then(fn);
  turn = result.catch(() => {});
  return result;
}
async function readAll(pool, language)
{
  while (!poolComplete(pool))
    await inTurn(() => (poolComplete(pool) ? null : readMore(pool, language)));      // a visitor may have read the rest meanwhile
}
const usablePool = (language) =>
{
  const pool = feedCache.get(language);
  return pool && Date.now() - pool.expiresAt < FEED_STALE_MAX_MS ? pool : null;
};

// Loads a fresh pool. One refresh per language at a time. With nothing to show yet, the first batch is
// used at once and the rest follow; otherwise the old pool stays until the new one is complete.
const refreshing = new Map();
function refreshPool(language)
{
  if (!refreshing.has(language))
  {
    const fresh = newPool();
    const load = async () =>
    {
      if (!usablePool(language))
      {
        await readMore(fresh, language);
        feedCache.set(language, fresh);
        readAll(fresh, language).catch((err) =>
        {
          console.error(`feed for ${language} is incomplete: ${err.message}`);
          Object.assign(fresh, { expiresAt: Date.now(), retryAt: Date.now() + FEED_RETRY_MS });      // load it again soon
        });
        return;
      }
      await readAll(fresh, language);
      feedCache.set(language, fresh);
    };
    const failed = (err) =>
    {
      const old = feedCache.get(language);
      if (old) old.retryAt = Date.now() + FEED_RETRY_MS;
      throw err;
    };
    refreshing.set(language, load().catch(failed).finally(() => refreshing.delete(language)));
  }
  return refreshing.get(language);
}

async function getPool(language)
{
  const pool = usablePool(language);
  if (!pool) await refreshPool(language);                  // nothing yet, or far too old: load fresh before answering
  else if (pool.expiresAt <= Date.now() && !(pool.retryAt > Date.now()))
    refreshPool(language).catch((err) => console.error(`feed refresh for ${language} failed: ${err.message}`));
  return feedCache.get(language);
}

// Keeps every feed language loaded while the API runs, so the feed never waits on GitHub.
// At most 55 GitHub calls (135 of the token's 5,000 points an hour, about 4 minutes) every FEED_TTL_MS. Only with a token (the plain search has no pool).
function keepFeedWarm()
{
  if (!process.env.GITHUB_API_TOKEN) return;
  const warm = () => FEED_LANGUAGES.forEach((l) =>
    refreshPool(l).catch((err) => console.error(`feed warm-up for ${l} failed: ${err.message}`)));
  warm();
  setInterval(warm, FEED_TTL_MS - 60 * 1000).unref();      // a minute before the old pool runs out
}

// The feed's order. Lower comes first.
const claimRank = (i) => (!i.claim ? 0 : i.claim.stale ? 1 : 2);
const newestFirst = (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
// A free issue where maintainers merge often, then where reviews are slow (or nothing is known), then projects
// where someone asked for every issue, and quiet projects last. The same order as the landing page (pickPreview.js).
const ACTIVITY_RANK = { active: 0, slow: 1, quiet: 4 };
const projectRank = ({ issues: [best] }) => (ACTIVITY_RANK[best.activity?.level] ?? 1) + (best.claim ? 2 : 0);
const mergesOutsiders = ({ issues: [i] }) => (i.activity?.outsideMerged > 0 ? 1 : 0);
const starTier = ({ issues: [i] }) => STAR_LEVELS.filter((n) => i.stars >= n).length;

// Projects already shown on a page keep their place for as long as this pool is used. Reading more issues from
// GitHub for a later page can move a project up or down, and it would then show on two pages (or on none).
// New projects go after the ones already shown. One order per set of filters; a fresh pool starts over.
function keepShownOrder(pool, view, projects, end)
{
  pool.shown ??= new Map();
  const shown = pool.shown.get(view) ?? [];
  const byRepo = new Map(projects.map((p) => [p.repo, p]));
  const fixed = new Set(shown);
  const ordered = [...shown.filter((r) => byRepo.has(r)).map((r) => byRepo.get(r)), ...projects.filter((p) => !fixed.has(p.repo))];
  pool.shown.set(view, ordered.slice(0, Math.max(end, shown.length)).map((p) => p.repo));
  return ordered;
}

// Groups issues by project. In a project: issues nobody asked for first, then the most recently updated.
function groupByProject(issues)
{
  const projects = new Map();
  for (const i of issues)
  {
    if (!projects.has(i.repo)) projects.set(i.repo, { repo: i.repo, issues: [] });
    projects.get(i.repo).issues.push(i);
  }
  for (const p of projects.values()) p.issues.sort((a, b) => claimRank(a) - claimRank(b) || newestFirst(a, b));
  return [...projects.values()].sort((a, b) => projectRank(a) - projectRank(b)
    || mergesOutsiders(b) - mergesOutsiders(a)
    || starTier(b) - starTier(a)
    || newestFirst(a.issues[0], b.issues[0]));
}

// minStars: one of STAR_LEVELS. hideClaimed: leave out issues someone recently asked for.
// A page is PROJECTS_PER_PAGE projects with ALL their matching issues, one project after the other. So no project
// can fill the feed, and the page can say how many more issues a project has, and show them.
async function searchGoodFirstIssue({ language, page, minStars = STAR_LEVELS[0], hideClaimed = false, hideQuiet = false })
{
  if (!process.env.GITHUB_API_TOKEN || (rejected.token === process.env.GITHUB_API_TOKEN && rejected.until > Date.now()))
    return searchRest({ language, page });
  const keep = (i) => i.stars >= minStars && !(hideClaimed && i.claim && !i.claim.stale) && !(hideQuiet && i.activity?.level === 'quiet');
  const end = page * PROJECTS_PER_PAGE;
  let pool;
  let projects;
  try
  {
    pool = await getPool(language);
    projects = groupByProject(pool.items.filter(keep));
    while (projects.length <= end && !poolComplete(pool))
    {
      await readMore(pool, language);
      projects = groupByProject(pool.items.filter(keep));
    }
  }
  catch (err)
  {
    if (!err.badToken) throw err;
    // An expired or revoked token: keep the feed working with the plain search for an hour, and say so in the logs
    console.error('GitHub rejected GITHUB_API_TOKEN for the feed; using the plain search (no stars or claim flags) for 1 hour');
    Object.assign(rejected, { token: process.env.GITHUB_API_TOKEN, until: Date.now() + 60 * 60 * 1000 });
    return searchRest({ language, page });
  }
  projects = keepShownOrder(pool, `${minStars}|${hideClaimed}|${hideQuiet}`, projects, end);
  return {
    issues: projects.slice(end - PROJECTS_PER_PAGE, end).flatMap((p) => p.issues),
    hasMore: projects.length > end,
  };
}

// Is this issue still free for this person? The Coach page asks each time it opens, because the feed's facts can be
// 20 minutes old and a saved issue's much older. One small call (1 point). Needs the token, like all of GraphQL.
const CHECK_GQL = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) { issue(number: $number) {
    state
    assignees(first: 10) { nodes { login } }
    closedByPullRequestsReferences(first: 20, includeClosedPrs: true) { nodes { state author { login } } }
    comments(last: 30) { totalCount nodes { body createdAt authorAssociation author { login } } }
  } }
}`;
// result: missing | mine | closed | pull_request | assigned | claimed | clear. The most important one wins.
// 'mine': this person's own pull request or assignment. Never who else, or what they wrote.
// comments: how many other comments there are and when the last one came, so the page can say "read them first".
async function checkIssue({ repo, number, username })
{
  if (!process.env.GITHUB_API_TOKEN) throw httpError(503, 'Checking an issue needs GITHUB_API_TOKEN');
  const [owner, name] = repo.split('/');
  const data = await githubGraphql(CHECK_GQL, { owner, name, number }, 'issue check');
  const issue = data.data?.repository?.issue;
  if (!issue)
  {
    if (data.errors?.some((e) => e.type === 'NOT_FOUND')) return { result: 'missing' };
    throw httpError(502, 'GitHub API error');
  }
  const { assignees, closedByPullRequestsReferences: prs, comments } = issue;
  if (!assignees?.nodes || !prs?.nodes || !comments?.nodes)          // part of the answer is missing: not "clear"
    throw httpError(502, 'GitHub API error');
  const isMe = (person) => person?.login?.toLowerCase() === username.toLowerCase();
  const linked = prs.nodes.filter(Boolean);
  const read = comments.nodes.filter(Boolean);
  const others = read.filter((c) => !isMe(c.author));
  const about = { comments: { count: (comments.totalCount ?? read.length) - (read.length - others.length), lastAt: others.at(-1)?.createdAt ?? null } };
  if (linked.some((pr) => pr.state !== 'CLOSED' && isMe(pr.author))) return { result: 'mine', ...about };
  if (issue.state === 'CLOSED') return { result: 'closed', ...about };
  if (linked.some((pr) => pr.state === 'OPEN')) return { result: 'pull_request', ...about };
  if (assignees.nodes.some(isMe)) return { result: 'mine', ...about };
  if (assignees.nodes.length) return { result: 'assigned', ...about };
  const claim = findClaim(others);
  return claim ? { result: 'claimed', claim, ...about } : { result: 'clear', ...about };
}

async function findLinkedPR({ repo, number, username })
{

    // githubFetch = 8 s timeout + the API token (5000 requests/hour instead of 60)
    const res=await githubFetch(`https://api.github.com/repos/${repo}/issues/${number}/timeline?per_page=100`);
    if(res.status === 404)
          throw httpError(404, 'Issue not found (or the repo is private)');
    else if((res.status === 403 || res.status === 429) && res.headers.get('x-ratelimit-remaining') === '0')
          throw httpError(503, 'GitHub rate limit reached, try again later');
    else if(!res.ok)
          throw httpError(502, 'GitHub API error');

    const events=await res.json();

    // keep only events where ALL three are true: a cross-reference, from a PR, by this user
    const matches=events.filter((e)=>
      e.event==='cross-referenced' &&
      e.source?.issue?.pull_request &&
      e.source.issue.user.login.toLowerCase() === username.toLowerCase()
    );
    if(matches.length===0) return null;

    // events are oldest first, so the last match is the user's latest PR
    const pr=matches.at(-1).source.issue;
    return {                                   // "{" on the same line, or JS returns undefined
      url:pr.html_url,
      number:pr.number,
      repo:pr.repository.full_name,
      state:pr.pull_request.merged_at ? 'merged' : pr.state,   // 'merged' | 'open' | 'closed'
    };
}
async function listTree(repo, treeSha, recursive)
{
    const response = await githubFetch(`https://api.github.com/repos/${repo}/git/trees/${treeSha}${recursive ? '?recursive=1' : ''}`);
    if (!response.ok) throw await readError(response);
    try { return await response.json(); }
    catch { throw httpError(504, 'GitHub took too long to respond'); }   // the 8 s limit can hit while a big list is still arriving
}
const isWanted = (item) =>
    item.type === 'blob' &&
    item.size <= MAX_FILE_BYTES &&
    CODE_EXTENSIONS.some((ext) => item.path.endsWith(ext)) &&
    !isSkipped(item.path);
const isDoc = (path) => path.endsWith('.md');
const isTest = (path) => /(^|\/)(tests?|__tests__|spec)\//i.test(path) || /\.(test|spec)\.\w+$/i.test(path);

// Which files get read when a repo has more than MAX_FILES: source first, then tests, then docs, and
// within each kind one file per top-level folder in turn, so one big folder can't use up the whole
// budget and leave the rest of a monorepo unread (e.g. server/ never reached after contract/ and mcp/).
function pickFiles(files)
{
    const out = [];
    for (const kind of [(p) => !isDoc(p) && !isTest(p), (p) => !isDoc(p) && isTest(p), isDoc])
    {
        const byFolder = new Map();
        for (const p of files.filter(kind))
        {
            const folder = p.includes('/') ? p.split('/')[0] : '';
            if (!byFolder.has(folder)) byFolder.set(folder, []);
            byFolder.get(folder).push(p);
        }
        const queues = [...byFolder.values()];
        while (out.length < MAX_FILES && queues.some((q) => q.length))
            for (const q of queues)
                if (q.length && out.length < MAX_FILES) out.push(q.shift());
    }
    return out;
}

async function getRepoFiles(repo)
{
    let data = null;
    try { data = await listTree(repo, 'HEAD', true); }
    catch (err) { if (err.statusCode !== 504) throw err; }            // too slow: a huge list, walk the folders below
    let items = data?.tree;
    let commitSha = data?.sha;
    if (!data || data.truncated)
    {
        // GitHub cut the list short or took too long (a huge repo, or a committed package cache like
        // .pnpm-store), and the part it kept may hold no code at all. So: list the top level, then each
        // folder we'd read on its own, skipping caches without ever listing them.
        const root = await listTree(repo, 'HEAD', false);
        commitSha = root.sha;
        items = root.tree.filter((i) => i.type === 'blob');
        const dirs = root.tree.filter((i) => i.type === 'tree' && !isSkipped(`${i.path}/`)).slice(0, MAX_DIRS);
        for (const dir of dirs)
        {
            const sub = await listTree(repo, dir.sha, true);
            items.push(...sub.tree.map((i) => ({ ...i, path: `${dir.path}/${i.path}` })));
        }
    }
    const wanted = items.filter(isWanted);
    const paths = pickFiles(wanted.map((i) => i.path));
    // Day 23: each file's blob sha changes only when its content changes, so a refresh can skip the rest
    const shas = Object.fromEntries(wanted.map((i) => [i.path, i.sha]));
    return { commitSha, paths, shas };
}
// One file's text. '' = the file doesn't exist. Throws when GitHub refused or failed, so the
// indexer can tell "no such file" from "couldn't get it now".
async function downloadFile(repo,path)
{
  let response;
  try
  {
    response=await fetch(`https://raw.githubusercontent.com/${repo}/HEAD/${path}`,
      {signal:AbortSignal.timeout(8000)});
    if(response.ok) return await response.text();
  }
  catch(err)
  {
    throw httpError(err.name==='TimeoutError' ? 504 : 502, err.name==='TimeoutError' ? 'GitHub took too long to respond' : 'Could not reach GitHub');
  }
  if(response.status===404) return '';
  throw await readError(response);
}
// The same for optional files (README, CONTRIBUTING): a problem counts as "not there"
const fetchFileText = (repo,path) => downloadFile(repo,path).catch(() => '');
async function firstFound(repo, paths)
{
  for(const p of paths)
  {
      const text=await fetchFileText(repo, p);
      if(text!=="")
      {
        const clean=text.replace(/<!--[\s\S]*?-->/g, '');
        if(clean.length>MAX_DOC_CHARS)
          return clean.slice(0,MAX_DOC_CHARS) + '\n[cut off here]';
        return clean;
      }
  }
  return '';
}
async function getProjectDocs(repo)
{
  const [readme, contributing] = await Promise.all([firstFound(repo, README_PATHS), firstFound(repo, CONTRIBUTING_PATHS)]);
  return {readme,contributing};
}
// Latest commit SHA on the default branch, or null if GitHub didn't answer.
async function getHeadSha(repo)
{
    const res = await githubFetch(`https://api.github.com/repos/${repo}/commits?per_page=1`);
    if (!res.ok) return null;                 // deleted, renamed, or rate-limited: try again next time
    const [latest] = await res.json();
    return latest?.sha ?? null;
}
module.exports = { keepFeedWarm, groupByProject, parseIssueUrl, checkIssue, findLinkedPR, fetchIssue, searchGoodFirstIssue, FEED_LANGUAGES, MAX_FEED_PAGE, STAR_LEVELS, feedCache,getRepoFiles,downloadFile,fetchFileText,firstFound,getProjectDocs,getHeadSha};
