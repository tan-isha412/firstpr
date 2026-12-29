import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Check, RefreshCw, Trash2, TriangleAlert, Undo2 } from 'lucide-react';
import { apiCall } from '../api';
import { useAuth } from '../context/AuthContext';
import MoreMenu from '../components/MoreMenu';
import MyTrail, { MiniTrail } from '../components/MyTrail';
import SignInCheck from '../components/SignInCheck';
import { Inline } from '../utils/richText';
import { progress, STOP } from '../utils/step';
import { timeAgo } from '../utils/timeAgo';
import { usePageTitle } from '../utils/usePageTitle';

const SHOWN = 4;       // rows before "Show all"

// What to do next, in the same words as the Coach page. `why` is only on the large sheet.
const NEXT = {
    new: { text: 'Understand the issue', why: 'Read what the author wants. The coach can explain it.', button: 'Get started' },
    tell: { text: 'Tell the maintainer you want it', why: 'Then nobody else starts the same fix.', button: 'Continue' },
    write: { text: 'Write the fix', why: 'The coach has hints if you are stuck.', button: 'Continue' },
    ready: { text: 'Open your pull request', why: 'Your fix is ready. Check it, then send it.', button: 'Continue' },
    review: { text: 'Wait for the maintainer', why: 'They read your fix now. This can take days.', button: 'See the review' },
    closed: { text: 'See why it was closed', why: 'Your pull request was closed without a merge.', button: 'See what to do' },
};
// The issue to continue: the closest to a merge where the next move is the reader's. Waiting comes last.
const ORDER = ['closed', 'ready', 'write', 'tell', 'new', 'review'];

function place(c)
{
    const { pr, step } = progress(c);
    return { c, pr, step, stop: STOP[step], next: step === 'review' && pr?.state === 'closed' ? 'closed' : step };
}
const nameOf = (c) => `${c.issue.repo} #${c.issue.number}`;
const title = (c) => <Inline text={c.issue.title} />;

function PrLink({ pr })
{
    return <a className="my-pr" href={pr.url} target="_blank" rel="noopener noreferrer">Pull request #{pr.number}</a>;
}

function NextIssue({ item, menu })
{
    const { c, pr, next } = item;
    const { text, why, button } = NEXT[next];
    return (
        <article className="sheet next-issue" aria-labelledby="next-title">
            <div className="pad">
                <p className="my-meta"><span className="mono">{nameOf(c)}</span>{pr ? <PrLink pr={pr} /> : <span>Saved {timeAgo(c.createdAt)}</span>}</p>
                <h2 id="next-title"><Link to={`/my/${c._id}`}>{title(c)}</Link></h2>
            </div>
            <div className="next-step">
                <p><strong>{text}</strong><span>{why}</span></p>
                <div className="next-actions">
                    <Link className="btn btn-primary" to={`/my/${c._id}`}>{button} <ArrowRight size={17} aria-hidden="true" /></Link>
                    {menu}
                </div>
            </div>
        </article>
    );
}

function Rows({ items, render, className, label })
{
    const [all, setAll] = useState(false);
    const first = useRef(null);
    useEffect(() => { if (all) first.current?.querySelector('a')?.focus(); }, [all]);      // the button is gone
    return (
        <>
            <ul className={className} aria-label={label}>
                {(all ? items : items.slice(0, SHOWN)).map((item, i) => <li key={item.c._id} ref={i === SHOWN ? first : undefined}>{render(item, i)}</li>)}
            </ul>
            {!all && items.length > SHOWN && <button type="button" className="show-all" onClick={() => setAll(true)}>Show all {items.length}</button>}
        </>
    );
}

// /my: the reader's saved issues. One to continue, the others as short rows, and what is already merged.
export default function MyIssuesPage()
{
    const { user, loading, loggedOut, unknown } = useAuth();
    const { hash } = useLocation();
    const userId = user?._id;          // not `user`: refreshMe() makes a new object after every AI use
    const [items, setItems] = useState([]);
    const [status, setStatus] = useState('loading');   // 'loading' | 'ready' | 'error'
    const [note, setNote] = useState(null);             // { text, bad }: the answer to the last action
    const [checkingId, setCheckingId] = useState(null);
    const [syncFailed, setSyncFailed] = useState(false);
    const titleRef = useRef(null);
    usePageTitle('My issues');

    const load = useCallback(async (signal) => {
        const getList = async () => {
            const list = await apiCall('/contributions', { signal });
            setItems(list.filter((c) => c.issue));
        };
        // The saved list first; GitHub's answer can take a while
        try {
            await getList();
            setStatus('ready');
        } catch (err) {
            if (err.name === 'AbortError') return;
            setNote({ text: err.message, bad: true });
            setStatus('error');
            return;
        }
        try {
            await apiCall('/contributions/sync', { method: 'POST', signal });
            await getList();
            setSyncFailed(false);
        } catch (err) {
            if (err.name !== 'AbortError') setSyncFailed(true);
        }
    }, []);

    // Hooks must run on every render, so they come before any early return below.
    useEffect(() => {
        if (!userId) return;
        const controller = new AbortController();
        load(controller.signal);
        return () => controller.abort();
    }, [userId, load]);

    async function move(c, newStatus)
    {
        setNote(null);
        try
        {
            const updated = await apiCall(`/contributions/${c._id}`, { method: 'PATCH', body: JSON.stringify({ status: newStatus }) });
            setItems((prev) => prev.map((x) => (x._id === c._id ? updated : x)));
            setNote({ text: newStatus === 'merged' ? `${nameOf(c)} is marked as merged.` : `${nameOf(c)} is back in your open issues.` });
            titleRef.current?.focus();       // the issue moved, and its menu with it
        }
        catch (err) { setNote({ text: err.message, bad: true }); }
    }

    async function remove(c)
    {
        if (!window.confirm('Remove this issue from your list? Its hints and chat are deleted too.')) return;
        setNote(null);
        try
        {
            await apiCall(`/contributions/${c._id}`, { method: 'DELETE' });
            setItems((prev) => prev.filter((x) => x._id !== c._id));
            setNote({ text: `${nameOf(c)} is removed.` });
            titleRef.current?.focus();
        }
        catch (err) { setNote({ text: err.message, bad: true }); }
    }

    async function checkGitHub(c)
    {
        if (checkingId) return;
        setNote(null);
        setCheckingId(c._id);
        try
        {
            const updated = await apiCall(`/contributions/${c._id}/sync`, { method: 'POST' });
            setItems((prev) => prev.map((x) => (x._id === c._id ? updated : x)));
            setNote({ text: updated.pr?.url ? `Pull request #${updated.pr.number} for ${nameOf(c)} is ${updated.pr.state}.` : `No pull request for ${nameOf(c)} yet. Write "Fixes #${c.issue.number}" in its description, so FirstPR can find it.` });
        }
        catch (err) { setNote({ text: err.message, bad: true }); }   // e.g. 429 "Checked GitHub less than a minute ago"
        finally { setCheckingId(null); }
    }

    if (loading) return null;
    if (unknown) return <SignInCheck />;
    if (!user) return <Navigate to="/" replace state={{ signInFor: !loggedOut }} />;   // logged out → back to the feed
    if (hash === '#preferences') return <Navigate to="/settings" replace />;            // an old link

    const placed = items.map(place);
    const merged = placed.filter((p) => p.step === 'merged');
    const [main, ...others] = ORDER.flatMap((next) => placed.filter((p) => p.next === next));
    const counts = {};
    for (const p of placed) counts[p.stop] = (counts[p.stop] ?? 0) + 1;
    const here = main?.stop ?? (merged.length ? 'merged' : 'understand');

    const menu = ({ c, step, pr }) => (
        <MoreMenu name={nameOf(c)} busy={checkingId === c._id} items={[
            step !== 'merged' && { label: 'Look for my pull request', icon: RefreshCw, run: () => checkGitHub(c) },
            step !== 'merged' && { label: 'Mark as merged', icon: Check, run: () => move(c, 'merged') },
            step === 'merged' && pr?.state !== 'merged' && { label: 'Not merged yet', icon: Undo2, run: () => move(c, 'working') },
            { label: 'Open the issue on GitHub', icon: ArrowUpRight, href: c.issue.url },
            { label: 'Remove from my issues', icon: Trash2, run: () => remove(c), danger: true },
        ].filter(Boolean)} />
    );

    return (
        <div className="coach-page my-page" data-stop={here} aria-busy={status === 'loading'}>
            <MyTrail counts={counts} here={here} titleRef={titleRef} />
            <div className="my-body">
                <p className="my-note" role="status" data-shown={Boolean(note && !note.bad)}>{note && !note.bad && note.text}</p>
                {note?.bad && (
                    <div className="coach-notice" role="alert"><TriangleAlert size={18} aria-hidden="true" />
                        <div><p>{note.text}</p>{status === 'error' && <button type="button" className="btn btn-secondary" onClick={() => { setNote(null); setStatus('loading'); load(); }}>Try again</button>}</div>
                    </div>
                )}
                {syncFailed && <p className="my-note" data-shown="true">FirstPR could not reach GitHub. Your pull requests can be out of date.</p>}
                {status === 'loading' && <div className="sheet my-loading"><span className="skeleton" style={{ width: 180, height: 15 }} /><span className="skeleton" style={{ width: '65%', height: 32 }} /></div>}

                {status === 'ready' && !main && (
                    <div className="sheet pad my-start">
                        <h2>{merged.length ? 'All your issues are merged' : 'Your trail starts with one issue'}</h2>
                        <p className="say">{merged.length ? 'The next one is easier.' : 'Save one that you like. FirstPR then goes with you from the first read to the merge.'}</p>
                        <div className="actions"><Link className="btn btn-primary" to="/issues">{merged.length ? 'Find your next issue' : 'Find an issue'} <ArrowRight size={17} aria-hidden="true" /></Link></div>
                    </div>
                )}
                {main && <NextIssue item={main} menu={menu(main)} />}
                {others.length > 0 && (
                    <section aria-labelledby="others-title">
                        <h2 id="others-title" className="my-heading">Your other issues</h2>
                        <div className="sheet">
                            <Rows items={others} className="my-rows" render={(p) => (
                                <>
                                    <MiniTrail stop={p.stop} />
                                    <div className="row-issue"><Link to={`/my/${p.c._id}`}>{title(p.c)}</Link><span className="mono">{nameOf(p.c)}</span></div>
                                    <span className="row-next" data-kind={p.next}>{NEXT[p.next].text}</span>
                                    {menu(p)}
                                </>
                            )} />
                        </div>
                    </section>
                )}
                {merged.length > 0 && (
                    <section aria-labelledby="merged-title">
                        <h2 id="merged-title" className="my-heading">Merged</h2>
                        <div className="sheet">
                            <Rows items={merged} className="my-merged" render={(p, i) => (
                                <>
                                    <span className="mono line" aria-hidden="true">{i + 1} +</span>
                                    <div className="row-issue"><Link to={`/my/${p.c._id}`}>{title(p.c)}</Link><span className="mono">{nameOf(p.c)}</span></div>
                                    {p.pr ? <PrLink pr={p.pr} /> : <span className="my-pr">Marked by you</span>}
                                    {menu(p)}
                                </>
                            )} />
                        </div>
                    </section>
                )}
                {status === 'ready' && (
                    <p className="my-links">
                        {main && <Link className="quiet-link" to="/issues">Find another issue</Link>}
                        <Link className="quiet-link" to="/settings">Change your languages or the level of help</Link>
                    </p>
                )}
            </div>
        </div>
    );
}
