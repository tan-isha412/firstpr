const ISSUE_URL_REGEX =
  /^https?:\/\/(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+)\/issues\/(\d+)\/?(?:[?#].*)?$/;
const httpError=require('../utils/httpError')
function parseIssueUrl(url) {
  const match = ISSUE_URL_REGEX.exec(url?.trim() ?? '');
  if (!match) return null;

  const [, owner, repo, number] = match;   // skip match[0], the full string
  return { owner, repo, number: Number(number) };
}
async function fetchIssue(url)                   //creates a request to github API
{
  const parsed = parseIssueUrl(url);
  if (!parsed) {
    throw httpError(400,'Not a valid GitHub issue URL');
  }

  const { owner, repo, number } = parsed;
  const apiUrl = `https://api.github.com/repos/${owner}/${repo}/issues/${number}`;

  const res = await fetch(apiUrl, {
    headers: {
      Accept: 'application/vnd.github+json',   // GitHub's recommended format
      'X-GitHub-Api-Version': '2022-11-28',     // lock the API version
      'User-Agent': 'FirstPR',                  // GitHub requires a User-Agent
    },
  });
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
module.exports = { parseIssueUrl, fetchIssue };