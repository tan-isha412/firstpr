import { ArrowUpRight, CircleDot, Hand, Star } from 'lucide-react';
import { compact } from '../utils/issueFacts';
import { timeAgo } from '../utils/timeAgo';
import GitHubLabels from './GitHubLabels';
import RepoActivity from './RepoActivity';
import SignInToSave from './SignInToSave';

// One real issue on the signed-out page: the same facts as in the feed, dressed like GitHub's own list.
// Quieter than the feed: no code font in the title, and a claim is one more fact in the line, not a coloured box.
export default function LiveIssue({ issue })
{
    return (
        <li className="issue-row live-issue">
            <CircleDot className="gh-dot" size={20} aria-hidden="true" />
            <div>
                <a className="issue-title" href={issue.url} target="_blank" rel="noopener noreferrer">
                    <span className="live-name">{issue.title.replaceAll('`', '')} <span className="gh-number">#{issue.number}</span></span><ArrowUpRight size={15} aria-hidden="true" />
                </a>
                <p className="gh-state"><span className="gh-repo">{issue.repo}</span><ArrowUpRight className="phone-only" size={14} aria-hidden="true" /><GitHubLabels labels={issue.labels.filter((l) => !/^good[ -]first[ -]issue$/i.test(l))} /></p>
                <div className="issue-meta">
                    {issue.stars != null && <span><Star size={14} aria-hidden="true" /> {compact(issue.stars)} stars</span>}
                    {issue.activity && <RepoActivity activity={issue.activity} />}
                    {issue.claim && <span><Hand size={14} aria-hidden="true" /> Someone asked for it {timeAgo(issue.claim.at)}</span>}
                </div>
            </div>
            <SignInToSave issue={issue} quiet />
        </li>
    );
}
