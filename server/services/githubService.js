const httpError = require('../utils/httpError');   // already there
const feedCache = new Map();
const FEED_TTL_MS = 10 * 60 * 1000;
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

// fetch with an 8 s timeout; no response at all becomes 504 or 502
async function githubFetch(url)
{
  try
  {
    return await fetch(url, { headers: githubHeaders(), signal: AbortSignal.timeout(8000) });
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

async function searchGoodFirstIssue({ language, page })
{
  const key = `${language}:${page}`;
  const hit = feedCache.get(key);
  if (hit && hit.expiresAt > Date.now())
    return hit.data;
  // 2. Build the search
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const q = `is:issue is:open label:"good first issue" language:${language} no:assignee -linked:pr archived:false updated:>=${since}`;
  const params = new URLSearchParams({ q, sort: 'updated', order: 'desc', per_page: '20', page: String(page) });
  const url = `https://api.github.com/search/issues?${params}`;

  // 3-4. Call GitHub (shared headers + 8 s timeout, see githubFetch)
  const res = await githubFetch(url);

  // 5. GitHub answered with an error status → fetch doesn't throw, so check it
  if ((res.status === 403 || res.status === 429) && res.headers.get('x-ratelimit-remaining') === '0')
    throw httpError(503, 'GitHub rate limit reached, try again shortly');
  else if (!res.ok)
    throw httpError(502, 'GitHub API error');

  // 6. Keep only the fields the app needs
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
  }));

  // 7. Save in the cache, then return
  const result = { issues, totalCount: data.total_count };
  feedCache.set(key, { data: result, expiresAt: Date.now() + FEED_TTL_MS });
  return result;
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
    if (response.status == 404) throw httpError(404, 'No such repo present');
    if (!response.ok) throw httpError(502, 'Could not read the repository');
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
async function fetchFileText(repo,path)
{
  try
  {
    const response=await fetch(`https://raw.githubusercontent.com/${repo}/HEAD/${path}`,
      {signal:AbortSignal.timeout(8000)});
    if(!response.ok) throw httpError(500, 'Could not read the repository');
    return await response.text();
  }
  catch(err)
  {
    return '';
  }
}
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
module.exports = { parseIssueUrl, findLinkedPR, fetchIssue, searchGoodFirstIssue, FEED_LANGUAGES ,getRepoFiles,fetchFileText,firstFound,getProjectDocs,getHeadSha};
