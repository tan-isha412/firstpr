import { useState, useEffect } from 'react';
import { apiCall } from '../api';
import { useAuth } from '../context/AuthContext';
import { STATUSES } from '../constants';
import { timeAgo } from '../utils/timeAgo';
import Preferences from '../components/Preferences';
import { Link, Navigate } from 'react-router-dom';
// /my: the logged-in user's saved issues, grouped by status
export default function MyIssuesPage()
{
    const { user, loading } = useAuth();
    const [items, setItems] = useState([]);
    const [status, setStatus] = useState('loading');   // 'loading' | 'ready' | 'error'
    const [error, setError] = useState('');

    // Hooks must run on every render, so they come before any early return below.
    useEffect(() => {
        if (!user) return;
        const controller = new AbortController();
        async function load()
        {
            try {
                await apiCall('/contributions/sync', { method: 'POST', signal: controller.signal });
            } catch (err) {
                if (err.name === 'AbortError') return;
            }
            try {
                const list = await apiCall('/contributions', { signal: controller.signal });
                setItems(list);
                setStatus('ready');
            } catch (err) {
                if (err.name === 'AbortError') return;
                setError(err.message);
                setStatus('error');
            }
        }            
        load();
        return () => controller.abort();
    }, [user]);

    async function changeStatus(id, newStatus)
    {
        try
        {
            const updated = await apiCall(`/contributions/${id}`, { method: 'PATCH', body: JSON.stringify({ status: newStatus }) });
            setItems((prev) => prev.map((c) => (c._id === id ? updated : c)));
        }
        catch (err)
        {
            setError(err.message);
        }
    }

    async function remove(id)
    {
        if (!window.confirm('Remove this issue from your list?')) return;
        try
        {
            await apiCall(`/contributions/${id}`, { method: 'DELETE' });
            setItems((prev) => prev.filter((c) => c._id !== id));
        }
        catch (err)
        {
            setError(err.message);
        }
    }
    async function checkGitHub(id)
    {
        setError('');   // clear the message from an earlier click
        try
        {
            const updated = await apiCall(`/contributions/${id}/sync`, { method: 'POST' });
            setItems((prev) => prev.map((c) => (c._id === id ? updated : c)));
        }
        catch (err)
        {
            setError(err.message);   // e.g. 429 "Checked GitHub less than a minute ago"
        }
    }
    if (loading) return <p>Loading…</p>;
    if (!user) return <Navigate to="/" replace />;   // logged out → back to the feed

    return (
        <section>
            <div className="page-head">
                <h2>My issues</h2>
                <span className="muted">{items.length} saved</span>
            </div>

            {status === 'loading' && <p>Loading your issues…</p>}
            {error && <p className="error">{error}</p>}
            {status === 'ready' && items.length === 0 && (
                <p>Nothing saved yet. Pick an issue from the feed and press Save.</p>
            )}

            {status === 'ready' && items.length > 0 && (
                <div className="board">
                    {STATUSES.map((s) => {
                        const inColumn = items.filter((c) => c.status === s.value);
                        return (
                            <div key={s.value} className="column">
                                <h3>{s.label} <span className="muted">({inColumn.length})</span></h3>
                                {inColumn.map((c) => (
                                    <div key={c._id} className="card small">
                                        <span className="repo">{c.issue?.repo}</span>
                                        <Link className="title" to={`/my/${c._id}`}>
                                            {c.issue?.title ?? 'Issue no longer available'}
                                        </Link>
                                        <span className="meta">saved {timeAgo(c.createdAt)}</span>
                                        {c.pr?.url && (
                                            <a className="pr-link" href={c.pr.url} target="_blank" rel="noreferrer">
                                                PR #{c.pr.number} <span className={`badge ${c.pr.state}`}>{c.pr.state}</span>
                                            </a>
                                        )}
                                        <div className="card-row">
                                            <select value={c.status} onChange={(e) => changeStatus(c._id, e.target.value)}>
                                                {STATUSES.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                                            </select>
                                            <button className="link-button" onClick={() => remove(c._id)}>Remove</button>
                                            {c.status!=='merged' && <button className="link-button check" onClick={() => checkGitHub(c._id)}>Check GitHub</button>}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        );
                    })}
                </div>
            )}

            <Preferences />
        </section>
    );
}
