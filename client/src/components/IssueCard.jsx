import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Bookmark, BookmarkCheck, Clock, MessageSquare, Star } from 'lucide-react';
import { apiCall } from '../api';
import { useAuth } from '../context/AuthContext';
import { timeAgo } from '../utils/timeAgo';
import { Inline } from '../utils/richText';
import { compact } from '../utils/issueFacts';
import ClaimNote from './ClaimNote';
import RepoActivity from './RepoActivity';
import SignInToSave from './SignInToSave';

const MAX_TAGS = 3;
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

    // Save is replaced by Get started: keep the keyboard there, not back at the top of the page
    const startLink = useRef(null);
    useEffect(() => {
        if (saveState === 'saved' && document.activeElement === document.body) startLink.current?.focus({ preventScroll: true });
    }, [saveState]);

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
        action = <SignInToSave issue={issue} />;
    else if (saved)
        action = (
            <>
                <span className="saved-link"><BookmarkCheck size={16} aria-hidden="true" /> Saved</span>
                {/* Explain, hints and chat live on the issue's own page: make the way in obvious */}
                <Link ref={startLink} className="btn btn-primary btn-sm" to={coachLink}>Get started <ArrowRight size={15} aria-hidden="true" /></Link>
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
                {issue.claim && <ClaimNote claim={issue.claim} />}
                <div className="issue-meta">
                    {issue.stars != null && <span title={`${issue.stars} stars on GitHub`}><Star size={14} aria-hidden="true" /> {compact(issue.stars)}</span>}
                    {issue.activity && <RepoActivity activity={issue.activity} />}
                    <span><Clock size={14} aria-hidden="true" /> Updated {timeAgo(issue.updatedAt)}</span>
                    <span><MessageSquare size={14} aria-hidden="true" /> {issue.comments} {issue.comments === 1 ? 'comment' : 'comments'}</span>
                </div>
            </div>
            <div className="issue-action">
                {action}
                <span className="visually-hidden" role="status">{saveState === 'saved' && `${issue.repo} #${issue.number} is in My issues`}</span>
                {saveState === 'error' && <span className="error-text" role="alert">{saveError || "Couldn't save"}</span>}
            </div>
        </li>
    );
}
