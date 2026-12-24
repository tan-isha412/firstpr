import { useState, useEffect } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { ArrowRight, GitPullRequest, RefreshCw, Trash2 } from 'lucide-react';
import { apiCall } from '../api';
import { useAuth } from '../context/AuthContext';
import { STATUSES } from '../constants';
import { timeAgo } from '../utils/timeAgo';
import SignInCheck from '../components/SignInCheck';
import { usePageTitle } from '../utils/usePageTitle';
import Preferences from '../components/Preferences';
import { Inline } from '../utils/richText';

const EMPTY_COLUMN = {
    saved: 'Issues you saved from the feed.',
    working: 'Move an issue here when you start.',
    pr_opened: 'Found automatically once your PR mentions the issue.',
    merged: 'Your merged pull requests.',
};

function TaskCard({ c, main, onStatus, onRemove, onCheck, checking })
{
    const name = `${c.issue?.repo} #${c.issue?.number}`;      // so each card's buttons say which issue
    return (
        <article className="task-card">
            <span className="issue-repo">{c.issue?.repo} <span className="num">#{c.issue?.number}</span></span>
            <Link className="task-title" to={`/my/${c._id}`}>{c.issue?.title ? <Inline text={c.issue.title} /> : 'Issue no longer available'}</Link>
            <span className="meta">Saved {timeAgo(c.createdAt)}</span>
            {c.pr?.url && (
                <a className="pr-link" href={c.pr.url} target="_blank" rel="noreferrer">
                    <GitPullRequest size={14} aria-hidden="true" /> PR #{c.pr.number}
                    <span className="chip-status" data-state={c.pr.state}>{c.pr.state}</span>
                </a>
            )}
            {/* Explain, hints and chat are on the issue's page: a button says so, the title alone didn't */}
            <Link className={`btn ${main ? 'btn-primary' : 'btn-secondary'} btn-sm task-open`} to={`/my/${c._id}`}>
                {c.status === 'saved' ? 'Get started' : c.status === 'merged' ? 'View' : 'Continue'} <ArrowRight size={15} aria-hidden="true" />
            </Link>
            <div className="task-actions">
                <select className="select" value={c.status} onChange={(e) => onStatus(c._id, e.target.value)} aria-label={`Status of ${name}`}>
                    {STATUSES.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                </select>
                {c.status !== 'merged' && (
                    <button className="btn btn-ghost btn-icon" onClick={() => onCheck(c._id)} disabled={checking}
                            title="Check GitHub for your pull request" aria-label={`Check GitHub for your pull request for ${name}`}>
                        <RefreshCw size={15} className={checking ? 'spin' : undefined} />
                    </button>
                )}
                <button className="btn btn-ghost btn-icon" onClick={() => onRemove(c._id)} title="Remove from my issues" aria-label={`Remove from my issues: ${name}`}>
                    <Trash2 size={15} />
                </button>
            </div>
        </article>
    );
}

// /my: the logged-in user's saved issues, as a board from saved to merged
export default function MyIssuesPage()
{
    const { user, loading, loggedOut, unknown } = useAuth();
    const { hash } = useLocation();
    const userId = user?._id;          // not `user`: refreshMe() makes a new object after every AI use
    const [items, setItems] = useState([]);
    const [status, setStatus] = useState('loading');   // 'loading' | 'ready' | 'error'
    const [error, setError] = useState('');
    const [checkingId, setCheckingId] = useState(null);
    const [syncFailed, setSyncFailed] = useState(false);

    usePageTitle('My issues');

    // Hooks must run on every render, so they come before any early return below.
    useEffect(() => {
        if (!userId) return;
        const controller = new AbortController();
        async function load()
        {
            const getList = async () => setItems(await apiCall('/contributions', { signal: controller.signal }));
            // The saved list first; GitHub's answer can take a while
            try {
                await getList();
                setStatus('ready');
            } catch (err) {
                if (err.name === 'AbortError') return;
                setError(err.message);
                setStatus('error');
                return;
            }
            try {
                await apiCall('/contributions/sync', { method: 'POST', signal: controller.signal });
                await getList();
                setSyncFailed(false);
            } catch (err) {
                if (err.name !== 'AbortError') setSyncFailed(true);
            }
        }
        load();
        return () => controller.abort();
    }, [userId]);

    // "Change languages" on the feed links here. The list above has its height only when it's ready.
    useEffect(() => {
        if (hash === '#preferences' && status !== 'loading')
            document.getElementById('preferences')?.scrollIntoView();
    }, [hash, status]);

    async function changeStatus(id, newStatus)
    {
        setError('');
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
        if (!window.confirm('Remove this issue from your list? Its hints and chat are deleted too.')) return;
        setError('');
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
        setCheckingId(id);
        try
        {
            const updated = await apiCall(`/contributions/${id}/sync`, { method: 'POST' });
            setItems((prev) => prev.map((c) => (c._id === id ? updated : c)));
        }
        catch (err)
        {
            setError(err.message);   // e.g. 429 "Checked GitHub less than a minute ago"
        }
        finally
        {
            setCheckingId(null);
        }
    }

    // One card has the solid button: the open issue that is furthest along
    const main = ['pr_opened', 'working', 'saved'].flatMap((s) => items.filter((c) => c.status === s))[0];

    if (loading) return null;
    if (unknown) return <SignInCheck />;
    if (!user) return <Navigate to="/" replace state={{ signInFor: !loggedOut }} />;   // logged out → back to the feed

    return (
        <>
            <section aria-labelledby="my-title">
                <div className="page-head">
                    <h1 id="my-title" className="feed-title">My issues</h1>
                    {status === 'ready' && <span className="count">{items.length} {items.length === 1 ? 'issue' : 'issues'}</span>}
                </div>
                <p className="page-lede">From saved to merged. FirstPR checks GitHub for your pull requests each time you open this page.</p>

                {error && <div className="callout callout-error" role="alert" style={{ marginBottom: 'var(--s5)' }}>{error}</div>}
                {syncFailed && <p className="callout" role="status" style={{ marginBottom: 'var(--s5)' }}>Couldn't check GitHub for new pull requests. This list shows the last known state.</p>}
                {status === 'loading' && (
                    <div className="board" aria-hidden="true">
                        {STATUSES.map((s) => <span key={s.value} className="skeleton" style={{ height: 140 }} />)}
                    </div>
                )}
                {status === 'ready' && items.length === 0 && (
                    <div className="empty">
                        <h3>No saved issues yet</h3>
                        <p>Save an issue from the feed. Here, you can then get it explained, ask for hints, and follow your pull request until it's merged.</p>
                        <Link className="btn btn-primary" to="/">Browse issues</Link>
                    </div>
                )}
                {status === 'ready' && items.length > 0 && (
                    <div className="board">
                        {STATUSES.map((s) => {
                            const inColumn = items.filter((c) => c.status === s.value);
                            return (
                                <section key={s.value} className="column" data-status={s.value} aria-label={s.label}>
                                    <h2 className="column-head"><span className="dot" aria-hidden="true" />{s.label}<span className="count">{inColumn.length}</span></h2>
                                    {inColumn.length === 0 && <p className="column-empty">{EMPTY_COLUMN[s.value]}</p>}
                                    {inColumn.map((c) => (
                                        <TaskCard key={c._id} c={c} main={c === main} onStatus={changeStatus} onRemove={remove} onCheck={checkGitHub} checking={checkingId === c._id} />
                                    ))}
                                </section>
                            );
                        })}
                    </div>
                )}
            </section>

            <section id="preferences" className="settings" aria-labelledby="prefs-title">
                <div>
                    <h2 id="prefs-title" className="settings-title">Preferences</h2>
                    <p>What your feed shows first, and how much detail the coach gives you.</p>
                </div>
                <Preferences />
            </section>

            <section className="settings" aria-labelledby="data-title">
                <div>
                    <h2 id="data-title" className="settings-title">Your data</h2>
                    <p>Everything FirstPR keeps about you is listed on the <Link className="text-link" to="/privacy">privacy page</Link>.</p>
                </div>
            </section>
        </>
    );
}
