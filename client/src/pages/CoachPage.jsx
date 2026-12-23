import { useEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, Check, Clock, FileCode, FileText, GitMerge, GitPullRequest, LoaderCircle, RefreshCw, TriangleAlert } from 'lucide-react';
import { apiCall } from '../api';
import { useAuth } from '../context/AuthContext';
import { timeAgo } from '../utils/timeAgo';
import { Inline } from '../utils/richText';
import IssueChat from '../components/IssueChat';
import PrChecklist from '../components/PrChecklist';

const DIFFICULTY = { easy: 1, medium: 2, hard: 3 };
const RUNGS = ['A gentle nudge', 'A clearer direction', 'A specific pointer'];

// Where this issue is on the route, for the side panel.
function RouteProgress({ data })
{
    const explained = Boolean(data.issue.explanation);
    const prOpen = data.status === 'pr_opened' || data.status === 'merged' || Boolean(data.pr?.url);
    const merged = data.status === 'merged';
    const steps = [
        { label: 'Saved', done: true },
        { label: 'Understood', done: explained, sub: explained ? null : 'Get the explanation' },
        { label: 'Working on it', done: prOpen || data.status === 'working' || data.hintLevel > 0,
          sub: data.hintLevel > 0 ? `${data.hintLevel} of 3 hints used` : null },
        { label: 'Pull request opened', done: prOpen, sub: prOpen && data.pr?.number ? `#${data.pr.number}` : null },
        { label: 'Merged', done: merged },
    ];
    const here = steps.findIndex((s) => !s.done);
    return (
        <section className="panel" aria-labelledby="route-title">
            <h2 id="route-title">Your route</h2>
            <ol className="progress">
                {steps.map((s, i) => {
                    const state = s.done ? 'done' : i === here ? 'here' : 'todo';
                    return (
                        <li key={s.label} data-state={state} aria-current={state === 'here' ? 'step' : undefined}>
                            <span className="pmark" aria-hidden="true">{s.done && <Check size={12} strokeWidth={3} />}</span>
                            <span className="plabel">{s.label}{s.sub && <span className="psub">{s.sub}</span>}</span>
                        </li>
                    );
                })}
            </ol>
        </section>
    );
}

function Explanation({ issue, meta, canGround, explaining, onRegenerate })
{
    const e = issue.explanation;
    const level = DIFFICULTY[e.difficulty] ?? 2;
    const blobBase = `https://github.com/${issue.repo}/blob/${meta?.commitSha || 'HEAD'}/`;
    return (
        <div className="explanation">
            <div className="reading summary"><p><Inline text={e.summary} /></p></div>

            <dl className="facts">
                <dt>Difficulty</dt>
                <dd>
                    <span className="difficulty">
                        <span className="difficulty-scale" aria-hidden="true">
                            {[1, 2, 3].map((n) => <span key={n} className={n <= level ? 'on' : undefined} />)}
                        </span>
                        <strong>{e.difficulty}</strong>
                    </span>
                    <p className="difficulty-reason"><Inline text={e.difficultyReason} /></p>
                </dd>
                {e.skillsNeeded.length > 0 && (
                    <>
                        <dt>You'll use</dt>
                        <dd className="skill-tags">{e.skillsNeeded.map((s) => <span key={s} className="tag">{s}</span>)}</dd>
                    </>
                )}
            </dl>

            {e.warnings.length > 0 && (
                <div className="callout callout-warn" role="note">
                    <TriangleAlert size={18} aria-hidden="true" />
                    <div className="callout-body">
                        <strong>Before you start</strong>
                        <ul>{e.warnings.map((w) => <li key={w}><Inline text={w} /></li>)}</ul>
                    </div>
                </div>
            )}

            <div className="block">
                <h3>First steps</h3>
                <ol className="steps reading">{e.firstSteps.map((s) => <li key={s}><span><Inline text={s} /></span></li>)}</ol>
            </div>

            {e.filesToLookAt?.length > 0 && (
                <div className="block">
                    <h3>Files to read</h3>
                    <ul className="file-refs">
                        {e.filesToLookAt.map((f) => (
                            <li key={f.path}>
                                <a href={blobBase + f.path} target="_blank" rel="noreferrer"><FileCode size={14} aria-hidden="true" />{f.path}<ArrowUpRight size={13} aria-hidden="true" /></a>
                                <p>{f.reason}</p>
                            </li>
                        ))}
                    </ul>
                </div>
            )}

            {e.mentionedFiles.length > 0 && (
                <div className="block">
                    <h3>Mentioned in the issue</h3>
                    <ul className="file-refs">{e.mentionedFiles.map((f) => <li key={f}><code>{f}</code></li>)}</ul>
                </div>
            )}

            {e.questionsToAskMaintainer.length > 0 && (
                <div className="block">
                    <h3>Worth asking the maintainer</h3>
                    <ul className="bullets reading">{e.questionsToAskMaintainer.map((q) => <li key={q}><Inline text={q} /></li>)}</ul>
                </div>
            )}

            {!meta?.grounded && canGround && (
                <div className="callout">
                    <FileCode size={18} aria-hidden="true" />
                    <div className="callout-body">
                        <span>This explanation was written from the issue text only. FirstPR has read the code since then.</span>
                        <button className="btn btn-secondary btn-sm" onClick={onRegenerate} disabled={explaining} style={{ justifySelf: 'start' }}>
                            {explaining ? 'Explaining…' : <>Explain again with the code <span className="cost">1 AI use</span></>}
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}

export default function CoachPage()
{
    const { id } = useParams();
    const { user, loading, refreshMe } = useAuth();
    const userId = user?._id;          // not `user`: refreshMe() makes a new object after every AI use
    const [data, setData] = useState(null);
    const [status, setStatus] = useState('loading');
    const [error, setError] = useState('');
    const [explaining, setExplaining] = useState(false);
    const [explainError, setExplainError] = useState('');
    const [hintLoading, setHintLoading] = useState(false);
    const [hintError, setHintError] = useState('');
    const [encouragement, setEncouragement] = useState('');
    const [newHint, setNewHint] = useState(0);                  // the level just revealed, for the animation
    const [syncing, setSyncing] = useState(false);
    const [syncError, setSyncError] = useState('');
    // "Where to look first"
    const [repoStatus, setRepoStatus] = useState('checking');   // checking | not_indexed | queued | indexing | ready | failed
    const [repoInfo, setRepoInfo] = useState(null);             // the whole status answer (position, source, updating)
    const [files, setFiles] = useState(null);
    const [filesError, setFilesError] = useState('');

    async function explain(regenerate = false)
    {
        setExplaining(true);
        setExplainError('');
        try
        {
            const issue = await apiCall('/issues/explain', { method: 'POST', body: JSON.stringify({ url: data.issue.url, regenerate }) });
            setData((prev) => ({ ...prev, issue }));
            refreshMe();                 // update the AI-uses meter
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
        if (!userId) return;
        const controller = new AbortController();
        async function load()
        {
            setStatus('loading');
            try
            {
                setData(await apiCall(`/contributions/${id}`, { signal: controller.signal }));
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
    }, [id, userId]);
    const repo = data?.issue?.repo;

    function applyStatus(s)
    {
        // a job parked until Gemini's daily limit resets has its start time in the future
        setRepoInfo({ ...s, parkedUntil: s.queuedAt && new Date(s.queuedAt) > Date.now() ? s.queuedAt : null });
        if (s.status === 'failed') setFilesError(s.error || 'Could not read this repository');
        setRepoStatus(s.status);
    }

    // 1. Has this repo been read already?
    useEffect(() => {
        if (!repo) return;
        const controller = new AbortController();
        apiCall(`/repos/status?repo=${encodeURIComponent(repo)}`, { signal: controller.signal })
            .then(applyStatus)
            .catch((err) => { if (err.name !== 'AbortError') setFilesError(err.message); });
        return () => controller.abort();
    }, [repo]);

    // 2. While it waits in line or is being read, ask again (every 10 s in line, every 3 s while reading).
    useEffect(() => {
        if (repoStatus !== 'queued' && repoStatus !== 'indexing') return;
        const timer = setInterval(async () => {
            try { applyStatus(await apiCall(`/repos/status?repo=${encodeURIComponent(repo)}`)); }
            catch (err) { setFilesError(err.message); }
        }, repoStatus === 'queued' ? 10000 : 3000);
        return () => clearInterval(timer);
    }, [repoStatus, repo]);

    // 3. When the repo is ready: the files for this issue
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
            await apiCall('/repos/index', { method: 'POST', body: JSON.stringify({ repo }) });   // puts a ticket in the queue
            refreshMe();
            applyStatus(await apiCall(`/repos/status?repo=${encodeURIComponent(repo)}`));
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
            setData((prev) => ({ ...prev, hintLevel: h.level, hints: [...prev.hints, { level: h.level, text: h.hint }] }));
            setNewHint(h.level);
            setEncouragement(h.encouragement);
            refreshMe();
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

    async function checkGitHub()
    {
        setSyncing(true);
        setSyncError('');
        try
        {
            setData(await apiCall(`/contributions/${id}/sync`, { method: 'POST' }));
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
    if (status === 'loading')
        return (
            <div aria-busy="true">
                <span className="skeleton" style={{ width: 120, height: 14, marginBottom: 24 }} />
                <span className="skeleton" style={{ width: '60%', height: 32, marginBottom: 12 }} />
                <span className="skeleton" style={{ width: '40%', height: 16 }} />
            </div>
        );
    if (status === 'error')
        return (
            <div className="narrow empty" role="alert">
                <h3>Couldn't open this issue</h3>
                <p>{error}</p>
                <Link className="btn btn-secondary" to="/my">Back to my issues</Link>
            </div>
        );

    const issue = data.issue;
    const e = issue.explanation;
    const meta = issue.explanationMeta;
    return (
        <>
            <Link className="text-link back-link" to="/my"><ArrowLeft size={16} aria-hidden="true" /> My issues</Link>
            <header className="coach-head">
                <span className="issue-repo">{issue.repo} <span className="num">#{issue.number}</span></span>
                <h1><Inline text={issue.title} /></h1>
                <div className="row">
                    <a className="text-link" href={issue.url} target="_blank" rel="noopener noreferrer">View on GitHub <ArrowUpRight size={15} aria-hidden="true" /></a>
                    {e && (
                        <span className="provenance" data-grounded={Boolean(meta?.grounded)}>
                            {meta?.grounded
                                ? <><FileCode size={14} aria-hidden="true" /> Explained from the code at <code>{meta.commitSha?.slice(0, 7)}</code></>
                                : <><FileText size={14} aria-hidden="true" /> Explained from the issue text</>}
                        </span>
                    )}
                </div>
            </header>

            <div className="coach-grid">
                <div className="coach-main">
                    <section aria-labelledby="explain-title">
                        <div className="section-head"><h2 id="explain-title">What this issue asks</h2></div>
                        {e ? (
                            <Explanation issue={issue} meta={meta} canGround={repoStatus === 'ready'} explaining={explaining} onRegenerate={() => explain(true)} />
                        ) : (
                            <div className="explain-start">
                                <p>Get a plain-English breakdown: what needs to change, how hard it is, where to start, and what to ask the maintainer.</p>
                                <button className="btn btn-primary" onClick={() => explain()} disabled={explaining}>
                                    {explaining
                                        ? <><LoaderCircle size={16} className="spin" aria-hidden="true" /> Reading the issue…</>
                                        : <>Explain this issue <span className="cost">1 AI use</span></>}
                                </button>
                                {explaining && <p className="meta">This usually takes 10 to 20 seconds.</p>}
                            </div>
                        )}
                        {explainError && <p className="error-text" role="alert" style={{ marginTop: 'var(--s3)' }}>{explainError}</p>}
                    </section>

                    <section aria-labelledby="hints-title">
                        <div className="section-head">
                            <h2 id="hints-title">Stuck? Climb the hint ladder</h2>
                            <span className="meta">{data.hintLevel} of 3 used</span>
                        </div>
                        <ol className="ladder">
                            {RUNGS.map((label, i) => {
                                const level = i + 1;
                                const hint = data.hints.find((h) => h.level === level);
                                const next = !hint && level === data.hintLevel + 1;
                                return (
                                    <li key={level} className="rung" data-open={Boolean(hint)} data-next={next}>
                                        <span className="rung-marker" aria-hidden="true">{level}</span>
                                        <span className="rung-label">{label}</span>
                                        {hint && <div className={`reading${newHint === level ? ' rung-reveal' : ''}`}><p><Inline text={hint.text} /></p></div>}
                                    </li>
                                );
                            })}
                        </ol>
                        {encouragement && <p className="encourage" style={{ marginTop: 'var(--s4)' }}>{encouragement}</p>}
                        <div className="ladder-foot">
                            {data.hintLevel >= 3 ? (
                                <p className="muted">That's every hint. The maintainer is the best next step: ask on the issue.</p>
                            ) : (
                                <button className="btn btn-secondary" onClick={getNextHint} disabled={!e || hintLoading}>
                                    {hintLoading
                                        ? <><LoaderCircle size={16} className="spin" aria-hidden="true" /> Thinking…</>
                                        : <>Show hint {data.hintLevel + 1} <span className="cost">1 AI use</span></>}
                                </button>
                            )}
                            {!e && <span className="meta">Get the explanation first. Hints build on it.</span>}
                            {hintError && <span className="error-text" role="alert">{hintError}</span>}
                        </div>
                    </section>

                    <section aria-labelledby="chat-title">
                        <div className="section-head">
                            <h2 id="chat-title">Ask the AI about this issue</h2>
                        </div>
                        <IssueChat contributionId={id} initial={data.chat ?? []} grounded={repoStatus === 'ready'} />
                    </section>
                </div>

                <aside className="coach-aside" aria-label="Progress, files and pull request">
                    <RouteProgress data={data} />

                    <section className="panel" aria-labelledby="files-title">
                        <h2 id="files-title">Where to look first</h2>
                        {repoStatus === 'checking' && <p className="meta">Checking…</p>}
                        {(repoStatus === 'not_indexed' || repoStatus === 'failed') && (
                            <>
                                <p>FirstPR can read this repository's code and show you where to look first for this issue. It also makes explanations and answers more specific.</p>
                                <button className="btn btn-secondary btn-sm" onClick={readRepo}>
                                    {repoStatus === 'failed' ? 'Try again' : 'Read the code'} <span className="cost">5 AI uses</span>
                                </button>
                            </>
                        )}
                        {repoStatus === 'queued' && repoInfo?.source === 'user' && (
                            <p className="queue-state"><Clock size={15} aria-hidden="true" />
                                <span>{repoInfo.parkedUntil
                                    // parked: Gemini's free daily limit for reading code is used up until it resets
                                    ? <>Waiting for today's free limit for reading code to reset at {new Date(repoInfo.parkedUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. It starts by itself then. Explanations, hints and chat work meanwhile.</>
                                    : <>In line, number {repoInfo.position ?? 1}. It starts by itself and takes a few minutes, longer for big repositories. Keep reading meanwhile.</>}</span></p>
                        )}
                        {repoStatus === 'queued' && repoInfo?.source !== 'user' && (
                            <>
                                <p>FirstPR already plans to read this repository in the background.</p>
                                <button className="btn btn-secondary btn-sm" onClick={readRepo}>Read it now <span className="cost">free</span></button>
                            </>
                        )}
                        {repoStatus === 'indexing' && (
                            <p className="queue-state"><LoaderCircle size={15} className="spin" aria-hidden="true" />
                                <span>Reading the repository. This takes a few minutes the first time, longer for big repositories.</span></p>
                        )}
                        {repoStatus === 'ready' && repoInfo?.updating && (
                            <p className="meta">The repository changed. FirstPR is reading the new version; these results are from the previous one.</p>
                        )}
                        {repoStatus === 'ready' && !files && !filesError && <p className="meta">Searching the code…</p>}
                        {files && files.length === 0 && <p className="meta">Nothing in the code matched this issue closely.</p>}
                        {files && files.length > 0 && (
                            <>
                                <ol className="found-files">
                                    {files.map((f) => (
                                        <li key={f.path}>
                                            <a href={`https://github.com/${repo}/blob/HEAD/${f.path}#L${f.startLine}-L${f.endLine}`} target="_blank" rel="noreferrer">
                                                <span className="path">{f.path}</span>
                                                <span className="lines">Lines {f.startLine} to {f.endLine}</span>
                                            </a>
                                        </li>
                                    ))}
                                </ol>
                                <p className="meta">The code that best matches this issue, best first. Start here; your fix may touch other files too.</p>
                            </>
                        )}
                        {filesError && <p className="error-text" role="alert">{filesError}</p>}
                    </section>

                    <section className="panel" aria-labelledby="pr-title">
                        <h2 id="pr-title">Your pull request</h2>
                        {data.status === 'merged' ? (
                            <p className="queue-state" style={{ color: 'var(--ok-ink)' }}><GitMerge size={16} aria-hidden="true" /><span>Merged. You're an open-source contributor.</span></p>
                        ) : !data.pr?.url && (
                            <>
                                <p>When you open it, write <code>Fixes #{issue.number}</code> in the description. GitHub then links it here and closes the issue on merge.</p>
                                <PrChecklist id={id} issue={issue} />
                            </>
                        )}
                        {data.pr?.url && (
                            <a className="text-link" href={data.pr.url} target="_blank" rel="noreferrer">
                                <GitPullRequest size={15} aria-hidden="true" /> PR #{data.pr.number}
                                <span className="chip-status" data-state={data.pr.state}>{data.pr.state}</span>
                            </a>
                        )}
                        {data.status !== 'merged' && (
                            <button className="btn btn-secondary btn-sm" onClick={checkGitHub} disabled={syncing}>
                                <RefreshCw size={14} className={syncing ? 'spin' : undefined} aria-hidden="true" /> {syncing ? 'Checking…' : 'Check GitHub'}
                            </button>
                        )}
                        {syncError && <p className="error-text" role="alert">{syncError}</p>}
                        {data.lastSyncedAt && <p className="meta">Last checked {timeAgo(data.lastSyncedAt)}</p>}
                    </section>
                </aside>
            </div>
        </>
    );
}
