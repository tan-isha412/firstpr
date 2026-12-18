import { useEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { apiCall } from '../api';
import { useAuth } from '../context/AuthContext';
import { timeAgo } from '../utils/timeAgo';
export default function CoachPage()
{
    const { id } = useParams();
    const { user, loading ,refreshMe} = useAuth();
    const [data, setData] = useState(null);
    const [status, setStatus] = useState('loading');
    const [error, setError] = useState('');
    const [explaining, setExplaining] = useState(false);
    const [explainError, setExplainError] = useState('');
    const [hintLoading, setHintLoading] = useState(false);
    const [hintError, setHintError] = useState('');
    const [encouragement, setEncouragement] = useState('');
    const [syncing,setSyncing]=useState(false);
    const [syncError,setSyncError]=useState('');
    // Part 7: "Files likely involved"
    const [repoStatus, setRepoStatus] = useState('checking');   // checking | not_indexed | indexing | ready | failed
    const [files, setFiles] = useState(null);
    const [filesError, setFilesError] = useState('');
    async function explain(regenerate = false)
    {
        setExplaining(true);
        setExplainError('');
        try
        {
            const issue = await apiCall('/issues/explain', {
                method: 'POST',
                body: JSON.stringify({ url: data.issue.url, regenerate }),
            });
            setData((prev) => ({ ...prev, issue }));
            refreshMe();                 // update the ⚡ count in the navbar
        }
        catch (err)
        {
            setExplainError(err.message);
        }
        finally
        {
            setExplaining(false);
        }
    }
    useEffect(() => {
        if (!user) return;
        const controller = new AbortController();
        async function load()
        {
            setStatus('loading');
            try
            {
                const c = await apiCall(`/contributions/${id}`, { signal: controller.signal });
                setData(c);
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
    }, [id, user]);
    const repo = data?.issue?.repo;

    // 1. Once the card is loaded: has this repo been read already?
    useEffect(() => {
        if (!repo) return;
        const controller = new AbortController();
        apiCall(`/repos/status?repo=${encodeURIComponent(repo)}`, { signal: controller.signal })
            .then((s) => setRepoStatus(s.status))
            .catch((err) => { if (err.name !== 'AbortError') setFilesError(err.message); });
        return () => controller.abort();
    }, [repo]);

    // 2. While the repo is being read: ask again every 3 seconds until it's ready or failed
    useEffect(() => {
        if (repoStatus !== 'indexing') return;
        const timer = setInterval(async () => {
            try
            {
                const s = await apiCall(`/repos/status?repo=${encodeURIComponent(repo)}`);
                if (s.status === 'failed') setFilesError(s.error || 'Could not read this repository');
                setRepoStatus(s.status);
            }
            catch (err)
            {
                setFilesError(err.message);
            }
        }, 3000);
        return () => clearInterval(timer);   // stop polling when the status changes or the page closes
    }, [repoStatus, repo]);

    // 3. When the repo is ready: get the files for this issue
    useEffect(() => {
        if (repoStatus !== 'ready') return;
        const controller = new AbortController();
        apiCall(`/contributions/${id}/files`, { signal: controller.signal })
            .then((r) => { setFiles(r.files); refreshMe(); })
            .catch((err) => { if (err.name !== 'AbortError') setFilesError(err.message); });
        return () => controller.abort();
    }, [repoStatus, id, refreshMe]);

    async function readRepo()
    {
        setFilesError('');
        try
        {
            await apiCall('/repos/index', { method: 'POST', body: JSON.stringify({ repo }) });
            setRepoStatus('indexing');   // starts effect 2 (polling)
            refreshMe();
        }
        catch (err)
        {
            setFilesError(err.message);
        }
    }

    async function getNextHint()
    {
        setHintLoading(true);
        setHintError('');
        try
        {
            const h = await apiCall(`/contributions/${id}/hint`, { method: 'POST' });
            setData((prev) => ({
                ...prev,
                hintLevel: h.level,
                hints: [...prev.hints, { level: h.level, text: h.hint }],
            }));
            refreshMe();
            setEncouragement(h.encouragement);
        }
        catch (err)
        {
            setHintError(err.message);
        }
        finally
        {
            setHintLoading(false);
        }
    }
    // Ask the server to look for this user's PR on the issue's GitHub timeline (Part 4 endpoint)
    async function checkGitHub()
    {
        setSyncing(true);
        setSyncError('');
        try
        {
            const updated = await apiCall(`/contributions/${id}/sync`, { method: 'POST' });
            setData(updated);   // the response is the whole card (issue populated), so the page re-draws with the new pr + status
        }
        catch (err)
        {
            setSyncError(err.message);   // e.g. 429 "Checked GitHub less than a minute ago"
        }
        finally
        {
            setSyncing(false);
        }
    }
    if (loading) return null;
    if (!user) return <Navigate to="/" replace />;
    if (status === 'loading') return <p>Loading…</p>;
    if (status === 'error') return <p className="error">{error}</p>;

    const e = data.issue.explanation;
    const meta = data.issue.explanationMeta;      // how the explanation was made (older ones have none)
    const ele = e ? (
        <>
            {meta?.grounded
                ? <p className="grounded-badge">✓ Based on the code (commit <code>{meta.commitSha?.slice(0, 7)}</code>)</p>
                : <p className="muted">Based on the issue text only</p>}
            <p>{e.summary}</p>
            <p><strong>Difficulty:</strong> {e.difficulty}. {e.difficultyReason}</p>

            <h4>Skills you'll need</h4>
            <ul>{e.skillsNeeded.map((s) => <li key={s}>{s}</li>)}</ul>

            <h4>First steps</h4>
            <ol>{e.firstSteps.map((s) => <li key={s}>{s}</li>)}</ol>

            {e.filesToLookAt?.length > 0 && (
                <>
                    <h4>Files to look at</h4>
                    <ul className="files-to-look-at">
                        {e.filesToLookAt.map((f) => (
                            <li key={f.path}>
                                <a href={`https://github.com/${data.issue.repo}/blob/${meta?.commitSha || 'HEAD'}/${f.path}`}
                                   target="_blank" rel="noreferrer"><code>{f.path}</code> ↗</a>
                                <p className="muted">{f.reason}</p>
                            </li>
                        ))}
                    </ul>
                </>
            )}

            {e.mentionedFiles.length > 0 && (
                <>
                    <h4>Files mentioned in the issue</h4>
                    <ul>{e.mentionedFiles.map((f) => <li key={f}><code>{f}</code></li>)}</ul>
                </>
            )}

            <h4>Questions to ask the maintainer</h4>
            <ul>{e.questionsToAskMaintainer.map((q) => <li key={q}>{q}</li>)}</ul>

            {e.warnings.length > 0 && (
                <>
                    <h4>Watch out</h4>
                    <ul>{e.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
                </>
            )}

            {!meta?.grounded && repoStatus === 'ready' && (
                <button onClick={() => explain(true)} disabled={explaining}>
                    {explaining ? 'Explaining…' : 'Explain again using the code (1 AI use)'}
                </button>
            )}
            {explainError && <p className="error">{explainError}</p>}
        </>
    ) : (
    <>
        <p className="muted">No explanation yet.</p>
        <button onClick={() => explain()} disabled={explaining}>
            {explaining ? 'Explaining… (this can take 10–20 s)' : 'Explain this issue'}
        </button>
        {explainError && <p className="error">{explainError}</p>}
    </>
);

    return (
        <section>
            <div>
                <Link to="/my">← Back to my issues</Link>
                <p className="muted">{data.issue.repo} #{data.issue.number}</p>
                <div>
                    <h2>{data.issue.title}</h2>
                    <a href={data.issue.url} target="_blank" rel="noopener noreferrer">
                        View on GitHub
                    </a>
                </div>
            </div>
            <div>
                <h3>Explanation</h3>
                {ele}
            </div>
            <div>
                <h3>Hints</h3>
                {data.hints.length === 0 && (
                    <p className="muted">Stuck? Hints go from a gentle nudge to more specific, but never give the answer.</p>
                )}
                <ol>
                    {data.hints.map((h) => <li key={h.level}>{h.text}</li>)}
                </ol>
                {encouragement && <p className="muted">{encouragement}</p>}

                {data.hintLevel >= 3 ? (
                    <p className="muted">No more hints. Time to ask the maintainer!</p>
                ) : (
                    <button onClick={getNextHint} disabled={!e || hintLoading}>
                        {hintLoading ? 'Thinking…' : `Get hint ${data.hintLevel + 1} (${3 - data.hintLevel} left)`}
                    </button>
                )}
                {!e && <p className="muted">Explain the issue first to unlock hints.</p>}
                {hintError && <p className="error">{hintError}</p>}
            </div>
            <div>
                <h3>Files likely involved</h3>
                {repoStatus === 'checking' && <p className="muted">Checking…</p>}
                {(repoStatus === 'not_indexed' || repoStatus === 'failed') && (
                    <>
                        <p className="muted">FirstPR can read this repository's code and point you to the files this issue probably touches.</p>
                        <button onClick={readRepo}>{repoStatus === 'failed' ? 'Try again' : 'Find the files'}</button>
                    </>
                )}
                {repoStatus === 'indexing' && (
                    <p className="muted">Reading the repository… this takes 1–5 minutes the first time, depending on its size. You can keep reading the explanation meanwhile.</p>
                )}
                {repoStatus === 'ready' && !files && !filesError && <p className="muted">Searching…</p>}
                {files && files.length === 0 && <p className="muted">No matching code found.</p>}
                {files && files.length > 0 && (
                    <>
                        <ol className="file-list">
                            {files.map((f) => (
                                <li key={f.path}>
                                    <a href={`https://github.com/${repo}/blob/HEAD/${f.path}#L${f.startLine}-L${f.endLine}`}
                                       target="_blank" rel="noreferrer">
                                        <code>{f.path}</code>
                                    </a>{' '}
                                    <span className="meta">lines {f.startLine}–{f.endLine} · {Math.round(f.score * 100)}% match</span>
                                </li>
                            ))}
                        </ol>
                        <p className="meta">Found by meaning, not keywords. A starting point, not a guarantee.</p>
                    </>
                )}
                {filesError && <p className="error">{filesError}</p>}
            </div>
            <div>
                <h3>Your pull request</h3>
                {/* merged is checked first: a merged card also has pr.url */}
                {data.status === 'merged' ? (
                    <p>🎉 Merged! You're officially an open-source contributor.</p>
                ) : !data.pr?.url && (
                    <p className="muted">
                        When you open your PR, write <code>Fixes #{data.issue.number}</code> in its description
                        so GitHub links it to this issue (and closes the issue when the PR is merged).
                    </p>
                )}

                {data.pr?.url && (
                    <p>
                        <a className="pr-link" href={data.pr.url} target="_blank" rel="noreferrer">
                            PR #{data.pr.number} <span className={`badge ${data.pr.state}`}>{data.pr.state}</span>
                        </a>
                    </p>
                )}

                {data.status !== 'merged' && (
                    <button onClick={checkGitHub} disabled={syncing}>
                        {syncing ? 'Checking…' : 'Check GitHub'}
                    </button>
                )}
                {syncError && <p className="error">{syncError}</p>}
                {data.lastSyncedAt && <p className="meta">Last checked {timeAgo(data.lastSyncedAt)}</p>}
            </div>
        </section>
    );
}