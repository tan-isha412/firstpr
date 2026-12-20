import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Bookmark, BookmarkCheck, Clock, MessageSquare } from 'lucide-react';
import { apiCall } from '../api';
import { useAuth } from '../context/AuthContext';
import { timeAgo } from '../utils/timeAgo';
import { Inline } from '../utils/richText';

const MAX_TAGS = 3;
const HIDDEN_LABELS = new Set(['good first issue', 'good-first-issue']);   // every issue in the feed has it

// One issue in the feed. alreadySaved = this user saved it before (from GET /contributions).
export default function IssueCard({ issue, alreadySaved })
{
    const { user } = useAuth();
    const [saveState, setSaveState] = useState('idle');   // 'idle' | 'saving' | 'saved' | 'error'
    const [saveError, setSaveError] = useState('');       // the server's reason, e.g. the 50 saved limit
    const saved = alreadySaved || saveState === 'saved';
    const labels = issue.labels.filter((l) => !HIDDEN_LABELS.has(l.toLowerCase()));

    async function save()
    {
        setSaveState('saving');
        setSaveError('');
        try
        {
            await apiCall('/contributions', { method: 'POST', body: JSON.stringify({ url: issue.url }) });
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
        action = <Link className="saved-link" to="/my"><BookmarkCheck size={16} aria-hidden="true" /> Saved</Link>;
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
                <div className="issue-meta">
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
