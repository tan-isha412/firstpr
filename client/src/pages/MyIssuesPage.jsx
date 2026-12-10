import { useState, useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import { apiCall } from '../api';
import { useAuth } from '../context/AuthContext';
import { STATUSES } from '../constants';
import { timeAgo } from '../utils/timeAgo';
import Preferences from '../components/Preferences';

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
            try
            {
                const list = await apiCall('/contributions', { signal: controller.signal });
                setItems(list);
                setStatus('ready');
            }
            catch (err)
            {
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
                                        <a className="title" href={c.issue?.url} target="_blank" rel="noopener noreferrer">
                                            {c.issue?.title ?? 'Issue no longer available'}
                                        </a>
                                        <span className="meta">saved {timeAgo(c.createdAt)}</span>
                                        <div className="card-row">
                                            <select value={c.status} onChange={(e) => changeStatus(c._id, e.target.value)}>
                                                {STATUSES.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                                            </select>
                                            <button className="link-button" onClick={() => remove(c._id)}>Remove</button>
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
