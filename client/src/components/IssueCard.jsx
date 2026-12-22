import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Bookmark, BookmarkCheck, Clock, Hand, MessageSquare, Star } from 'lucide-react';
import { apiCall } from '../api';
import { useAuth } from '../context/AuthContext';
import { timeAgo } from '../utils/timeAgo';
import { Inline } from '../utils/richText';

const MAX_TAGS = 3;
// Maintainer activity from the repo's recent merges (server/utils/activity.js): plain words, no score
const ACTIVITY = {
    active: { label: 'Maintainers active', tip: 'A pull request was merged in the last month' },
    slow:   { label: 'Slow reviews',       tip: 'Last merge 1 to 4 months ago: a review may take a while' },
    quiet:  { label: 'Quiet repo',         tip: 'No pull request merged in 4 months: yours may not get reviewed' },
};
function activityTitle(a)
{
    const parts = [ACTIVITY[a.level].tip];
    if (a.lastMergedAt) parts.push(`last merge ${timeAgo(a.lastMergedAt)}`);
    if (a.recentMerged) parts.push(`${a.outsideMerged} of the last ${a.recentMerged} merges were from outside contributors`);
    return parts.join(', ');
}
const compact = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, '')}k` : String(n));
const HIDDEN_LABELS = new Set(['good first issue', 'good-first-issue']);   // every issue in the feed has it

// One issue in the feed. savedId = this user's saved contribution for it, if any (from GET /contributions).
export default function IssueCard({ issue, savedId })
{
    const { user } = useAuth();
    const [saveState, setSaveState] = useState('idle');   // 'idle' | 'saving' | 'saved' | 'error'
    const [saveError, setSaveError] = useState('');       // the server's reason, e.g. the 50 saved limit
    const [newId, setNewId] = useState(null);            // the contribution POST /contributions just made
    const saved = Boolean(savedId) || saveState === 'saved';
    const coachLink = (savedId || newId) ? `/my/${savedId || newId}` : '/my';
    const labels = issue.labels.filter((l) => !HIDDEN_LABELS.has(l.toLowerCase()));

    async function save()
    {
        setSaveState('saving');
        setSaveError('');
        try
        {
            const created = await apiCall('/contributions', { method: 'POST', body: JSON.stringify({ url: issue.url }) });
            setNewId(created?._id ?? null);
            setSaveState('saved');
        }
        catch (err)
        {
            // 409 = it's already in this user's list, which is what they wanted anyway
            setSaveState(err.status === 409 ? 'saved' : 'error');
            setSaveError(err.message);
        }
    }

    let action;
    if (!user)
        action = <a className="btn btn-secondary btn-sm" href="/api/auth/github"><Bookmark size={15} aria-hidden="true" /> Sign in to save</a>;
    else if (saved)
        action = (
            <>
                <span className="saved-link"><BookmarkCheck size={16} aria-hidden="true" /> Saved</span>
                {/* Explain, hints and chat live on the issue's own page: make the way in obvious */}
                <Link className="btn btn-primary btn-sm" to={coachLink}>Get started <ArrowRight size={15} aria-hidden="true" /></Link>
            </>
        );
    else
        action = (
            <button className="btn btn-secondary btn-sm" onClick={save} disabled={saveState === 'saving'}>
                <Bookmark size={15} aria-hidden="true" />
                {saveState === 'saving' ? 'Saving…' : 'Save'}
            </button>
        );

    return (
        <li className="issue-row">
            <div>
                <div className="issue-head">
                    <span className="issue-repo">{issue.repo} <span className="num">#{issue.number}</span></span>
                    <a className="issue-title" href={issue.url} target="_blank" rel="noopener noreferrer">
                        <Inline text={issue.title} /><ArrowUpRight size={15} aria-hidden="true" />
                    </a>
                </div>
                {labels.length > 0 && (
                    <div className="issue-tags">
                        {labels.slice(0, MAX_TAGS).map((label) => <span key={label} className="tag">{label}</span>)}
                        {labels.length > MAX_TAGS && <span className="tag tag-more">+{labels.length - MAX_TAGS}</span>}
                    </div>
                )}
                {issue.claim && (
                    <p className="claim-note" data-stale={issue.claim.stale}>
                        <Hand size={14} aria-hidden="true" />
                        {issue.claim.stale
                            ? <>Someone asked to take this {timeAgo(issue.claim.at)}, with no pull request yet. Ask on the issue if they're still on it.</>
                            : <>Someone asked to work on this {timeAgo(issue.claim.at)}. Check the comments before you start.</>}
                    </p>
                )}
                <div className="issue-meta">
                    {issue.stars != null && <span title={`${issue.stars} stars on GitHub`}><Star size={14} aria-hidden="true" /> {compact(issue.stars)}</span>}
                    {issue.activity && (
                        <span className="activity" data-level={issue.activity.level} title={activityTitle(issue.activity)}>
                            <span className="activity-dot" aria-hidden="true" /> {ACTIVITY[issue.activity.level].label}
                        </span>
                    )}
                    <span><Clock size={14} aria-hidden="true" /> Updated {timeAgo(issue.updatedAt)}</span>
                    <span><MessageSquare size={14} aria-hidden="true" /> {issue.comments} {issue.comments === 1 ? 'comment' : 'comments'}</span>
                </div>
            </div>
            <div className="issue-action">
                {action}
                {saveState === 'error' && <span className="error-text" role="alert">{saveError || "Couldn't save"}</span>}
            </div>
        </li>
    );
}
