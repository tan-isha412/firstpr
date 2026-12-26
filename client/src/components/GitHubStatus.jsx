import { CircleCheck, CircleDot, CircleHelp, GitMerge, GitPullRequest, GitPullRequestClosed, Hand, LoaderCircle, MessageSquare, UserRound } from 'lucide-react';
import { timeAgo } from '../utils/timeAgo';

// One fact: an icon, the value, and a short line about it. `of` tells screen readers what the value is about.
function Fact({ icon: Icon, value, label, kind, href, of })
{
    const Box = href ? 'a' : 'div';
    return (
        <li className="gh-fact" data-kind={kind}>
            <Box {...(href && { href, target: '_blank', rel: 'noopener noreferrer' })}>
                <Icon size={18} strokeWidth={1.75} className={kind === 'busy' ? 'spin' : undefined} aria-hidden="true" />
                <span><b>{of && <span className="visually-hidden">{of} </span>}{value}</b><small>{label}</small></span>
            </Box>
        </li>
    );
}

function PullFacts({ pr, merged, checkedAt })
{
    const [icon, value, kind] = merged ? [GitMerge, 'Merged', 'merged']
        : !pr ? [GitPullRequest, 'Not found', undefined]
        : pr.state === 'closed' ? [GitPullRequestClosed, 'Closed', 'closed'] : [GitPullRequest, 'Open', 'open'];
    return (
        <>
            <Fact icon={icon} value={value} kind={kind} of="Your pull request:" label={merged && pr?.state !== 'merged' ? 'You marked it' : checkedAt ? `Checked ${timeAgo(checkedAt)}` : 'On GitHub'} />
            {pr && <Fact icon={UserRound} value="Yours" label={`Pull request #${pr.number}`} href={pr.url} />}
        </>
    );
}

// The server says only the most important thing that it found, so a fact that it didn't look at isn't shown.
function IssueFacts({ check: { found, failed }, url })
{
    if (failed) return <Fact icon={CircleHelp} value="Unknown" label="GitHub did not answer" />;
    if (!found) return <Fact icon={LoaderCircle} value="Checking…" label="Asking GitHub" kind="busy" />;
    const { result, claim, comments, checkedAt } = found;
    const checked = `Checked ${timeAgo(checkedAt)}`;
    if (result === 'missing') return <Fact icon={CircleHelp} value="Not found" label={checked} kind="bad" of="Issue:" />;
    const open = !['closed', 'mine'].includes(result);
    return (
        <>
            {result === 'closed' && <Fact icon={CircleCheck} value="Closed" label={checked} kind="closed" of="Issue:" />}
            {result === 'mine' && <Fact icon={UserRound} value="Yours" label="Assigned to you, or your pull request" kind="open" of="Issue:" />}
            {open && <Fact icon={CircleDot} value="Open" label={checked} kind="open" of="Issue:" />}
            {result === 'assigned' && <Fact icon={UserRound} value="Assigned" label="To somebody else" kind="bad" />}
            {result === 'claimed' && <Fact icon={Hand} value="Not assigned" label={`Somebody asked ${timeAgo(claim.at)}`} kind="warn" href={url} />}
            {result === 'clear' && <Fact icon={UserRound} value="Not assigned" label="Nobody so far" />}
            {result === 'pull_request' && <Fact icon={GitPullRequest} value="Pull request" label="Open, from somebody else" kind="bad" href={url} />}
            {['clear', 'claimed', 'assigned'].includes(result) && <Fact icon={GitPullRequest} value="No pull request" label="None open" />}
            {comments && (comments.count > 0
                ? <Fact icon={MessageSquare} value={`${comments.count} ${comments.count === 1 ? 'comment' : 'comments'}`} label={comments.lastAt ? `Last one ${timeAgo(comments.lastAt)}` : 'Read them first'} kind="warn" href={url} />
                : <Fact icon={MessageSquare} value="No comments" label="From other people" />)}
        </>
    );
}

// What is true on GitHub now, as facts to see at once. Before there is a pull request it's about the issue, after that about the pull request.
export default function GitHubStatus({ check, issue, pr, stop, checkedAt })
{
    const about = stop === 'review' || stop === 'merged';
    if (!about && check.hidden) return null;
    return (
        <div className="gh-status" data-wide={!about}>
            <ul aria-label="Status on GitHub">
                {about ? <PullFacts pr={pr} merged={stop === 'merged'} checkedAt={checkedAt} /> : <IssueFacts check={check} url={issue.url} />}
            </ul>
        </div>
    );
}
