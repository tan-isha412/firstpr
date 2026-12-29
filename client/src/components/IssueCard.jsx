import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Bookmark, BookmarkCheck, Footprints } from 'lucide-react';
import { apiCall } from '../api';
import { useAuth } from '../context/AuthContext';
import { timeAgo } from '../utils/timeAgo';
import { Inline } from '../utils/richText';
import ClaimNote from './ClaimNote';
import GitHubLabels from './GitHubLabels';
import SignInToSave from './SignInToSave';

const HIDDEN_LABELS = new Set(['good first issue', 'good-first-issue']);   // every issue in the feed has it

// One issue in the feed, inside its project (ProjectIssues shows the repo's name, stars and activity). savedId = this user's saved contribution for it, if any (from GET /contributions).
export default function IssueCard({ issue, savedId })
{
    const { user } = useAuth();
    const navigate = useNavigate();
    const [saveState, setSaveState] = useState('idle');   // 'idle' | 'saving' | 'saved' | 'error'
    const [saveError, setSaveError] = useState('');       // the server's reason, e.g. the 50 saved limit
    const [newId, setNewId] = useState(null);            // the contribution POST /contributions just made
    const saved = Boolean(savedId) || saveState === 'saved';
    const coachLink = (savedId || newId) ? `/my/${savedId || newId}` : '/my';
    const labels = issue.labels.filter((l) => !HIDDEN_LABELS.has(l.toLowerCase()));
    const name = `${issue.repo} #${issue.number}`;

    // Save is replaced by Get started: keep the keyboard there, not back at the top of the page
    const startLink = useRef(null);
    useEffect(() => {
        if (saveState === 'saved' && document.activeElement === document.body) startLink.current?.focus({ preventScroll: true });
    }, [saveState]);

    // read: go on to the issue's page, where its whole text is. The feed doesn't have that text.
    async function save(read)
    {
        setSaveState('saving');
        setSaveError('');
        try
        {
            const created = await apiCall('/contributions', { method: 'POST', body: JSON.stringify({ url: issue.url }) });
            setNewId(created?._id ?? null);
            setSaveState('saved');
            if (read && created?._id) navigate(`/my/${created._id}`);
        }
        catch (err)
        {
            // 409 = it's already in this user's list, which is what they wanted anyway
            setSaveState(err.status === 409 ? 'saved' : 'error');
            setSaveError(err.message);
            if (read && err.status === 409) navigate('/my');
        }
    }

    let action;
    if (!user)
        action = <SignInToSave issue={issue} />;
    else if (saved)
        action = (
            <>
                <span className="saved-link"><BookmarkCheck size={16} aria-hidden="true" /> Saved</span>
                <Link ref={startLink} className="btn btn-primary" to={coachLink}>Get started <ArrowRight size={16} aria-hidden="true" /></Link>
            </>
        );
    else
        action = (
            <>
                <button type="button" className="btn btn-ghost btn-icon" onClick={() => save(false)} disabled={saveState === 'saving'} title="Save for later" aria-label={`Save for later: ${name}`}>
                    <Bookmark size={18} aria-hidden="true" />
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => save(true)} disabled={saveState === 'saving'}>
                    {saveState === 'saving' ? 'Saving…' : 'Save and read'}<span className="visually-hidden"> {name}</span>
                </button>
            </>
        );

    return (
        <li className="issue-row">
            <div className="feed-issue">
                <h3><Inline text={issue.title} /></h3>
                {issue.claim && <ClaimNote claim={issue.claim} />}
                <div className="feed-facts">
                    <a href={issue.url} target="_blank" rel="noopener noreferrer">#{issue.number}<span className="visually-hidden"> on GitHub</span><ArrowUpRight size={14} aria-hidden="true" /></a>
                    <span>Updated {timeAgo(issue.updatedAt)}</span>
                    <span>{issue.comments} {issue.comments === 1 ? 'comment' : 'comments'}</span>
                    {labels.length > 0 && <span className="feed-labels"><GitHubLabels labels={labels} /></span>}
                </div>
                {issue.explanationId && !saved && (
                    <Link className="quiet-link feed-explained" to={`/issues/${issue.explanationId}`}><Footprints size={16} aria-hidden="true" /> Read the explanation<span className="visually-hidden"> of {name}</span></Link>
                )}
            </div>
            <div className="feed-action">
                {action}
                <span className="visually-hidden" role="status">{saveState === 'saved' && `${name} is in My issues`}</span>
                {saveState === 'error' && <span className="error-text" role="alert">{saveError || "Couldn't save"}</span>}
            </div>
        </li>
    );
}
