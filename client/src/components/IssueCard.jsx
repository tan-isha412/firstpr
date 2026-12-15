import { useState } from 'react';
import { apiCall } from '../api';
import { useAuth } from '../context/AuthContext';
import { timeAgo } from '../utils/timeAgo';

// One issue in the feed. alreadySaved = this user saved it before (from GET /contributions).
export default function IssueCard({ issue, alreadySaved })
{
    const { user } = useAuth();
    const [saveState, setSaveState] = useState('idle');   // 'idle' | 'saving' | 'saved' | 'error'
    const [saveError, setSaveError] = useState('');       // the server's reason, e.g. the 50 saved limit
    const saved = alreadySaved || saveState === 'saved';

    async function save()
    {
        setSaveState('saving');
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
        action = <a href="/api/auth/github">Sign in to save</a>;
    else if (saved)
        action = <span className="saved">Saved ✓</span>;
    else
        action = (
            <button onClick={save} disabled={saveState === 'saving'}>
                {saveState === 'saving' ? 'Saving…' : 'Save'}
            </button>
        );

    return (
        <li className="card">
            <div className="card-main">
                <span className="repo">{issue.repo}</span>
                <a className="title" href={issue.url} target="_blank" rel="noopener noreferrer">
                    {issue.title}
                </a>
                <div className="labels">
                    {issue.labels.map((label) => <span key={label} className="label">{label}</span>)}
                </div>
                <span className="meta">
                    updated {timeAgo(issue.updatedAt)} · {issue.comments} {issue.comments === 1 ? 'comment' : 'comments'}
                </span>
            </div>
            <div className="card-action">
                {action}
                {saveState === 'error' && <span className="error">{saveError || "Couldn't save"}</span>}
            </div>
        </li>
    );
}
