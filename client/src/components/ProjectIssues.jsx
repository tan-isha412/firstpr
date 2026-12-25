import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, ChevronDown } from 'lucide-react';
import { ACTIVITY, compact } from '../utils/issueFacts';
import IssueCard from './IssueCard';
import { timeAgo } from '../utils/timeAgo';

const FIRST = 2;        // enough to compare, without one project filling the page
const STEP = 10;

// One project in the feed: what makes it a good place to start, its first issues, and a way to all the others.
export default function ProjectIssues({ repo, issues, savedIds })
{
    const total = issues.length;
    const first = total === FIRST + 1 ? total : Math.min(FIRST, total);      // a button for one single issue isn't worth a click
    const [extra, setExtra] = useState(0);
    const shown = Math.min(first + extra, total);
    const left = total - shown;
    const next = Math.min(STEP, left);
    const { stars, activity } = issues[0];

    // More: continue at the first new issue. Fewer: back to the button, which can be far above by then.
    const list = useRef(null);
    const moreButton = useRef(null);
    const goTo = useRef(null);
    useEffect(() => {
        if (goTo.current === null) return;
        if (goTo.current === 'button')
        {
            moreButton.current?.focus({ preventScroll: true });
            moreButton.current?.scrollIntoView({ block: 'center' });
        }
        else list.current?.children[goTo.current]?.querySelector('a')?.focus({ preventScroll: true });
        goTo.current = null;
    }, [shown]);

    return (
        <li className="sheet project">
            <div className="signpost" data-level={activity?.level}>
                <h2><a href={`https://github.com/${repo}`} target="_blank" rel="noopener noreferrer">{repo}<ArrowUpRight size={14} aria-hidden="true" /></a></h2>
                {activity && <p title={ACTIVITY[activity.level].tip}><i aria-hidden="true" /><span className="visually-hidden">Maintainers: </span>{ACTIVITY[activity.level].short}</p>}
                <dl>
                    {activity?.lastMergedAt && <div><dt>Last merge</dt><dd>{timeAgo(activity.lastMergedAt)}</dd></div>}
                    {activity?.recentMerged > 0 && (
                        <div title="Merged pull requests that came from people outside the team">
                            <dt>Merged from outside<span className="visually-hidden"> the team</span></dt><dd>{activity.outsideMerged} of last {activity.recentMerged}</dd>
                        </div>
                    )}
                    {stars != null && <div><dt>Stars</dt><dd>{compact(stars)}</dd></div>}
                </dl>
            </div>
            <div className="project-issues">
                <ul className="issue-list" ref={list} aria-label={`Issues in ${repo}`}>
                    {issues.slice(0, shown).map((issue) => (
                        <IssueCard key={issue.githubIssueID} issue={issue} savedId={savedIds?.get(issue.githubIssueID)} />
                    ))}
                </ul>
                {total > first && (
                    <div className="project-more">
                        {left > 0 && (
                            <button ref={moreButton} type="button" className="btn btn-ghost"
                                    onClick={() => { goTo.current = shown; setExtra(shown - first + STEP); }}>
                                <ChevronDown size={15} aria-hidden="true" /> Show {next} more {next === 1 ? 'issue' : 'issues'}
                                <span className="visually-hidden"> from {repo}</span>
                            </button>
                        )}
                        {extra > 0 && (
                            <button type="button" className="quiet-link" onClick={() => { goTo.current = 'button'; setExtra(0); }}>
                                Show fewer<span className="visually-hidden"> from {repo}</span>
                            </button>
                        )}
                        <span role="status">{shown} of {total} issues shown</span>
                    </div>
                )}
            </div>
        </li>
    );
}
