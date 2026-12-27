import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Check, Footprints } from 'lucide-react';
import { apiCall } from '../api';
import { useAuth } from '../context/AuthContext';
import CoachPanel, { ExplainCard } from '../components/CoachPanel';
import CoachSky, { Hills, STOPS } from '../components/CoachSky';
import { GitHubIssue, Merged, Review, StatusNotice, Tasks } from '../components/CoachTasks';
import SignInCheck from '../components/SignInCheck';
import { notMine, progress, STOP } from '../utils/step';
import { useChecklist } from '../utils/useChecklist';
import { useIssueCheck } from '../utils/useIssueCheck';
import { useMedia } from '../utils/useMedia';
import { usePageTitle } from '../utils/usePageTitle';
import { useRepoCode } from '../utils/useRepoCode';

// "Understand" again, only to read: nothing here changes the progress or costs an AI use, except the first explanation
function LookBack({ issue, explain, noUses, offer, back, onBack, lineRef })
{
    return (
        <div className="work">
            <div className="look-back">
                <p ref={lineRef} tabIndex={-1}>You are reading an earlier step. Your progress is saved.</p>
                <button type="button" className="btn btn-secondary" onClick={onBack}><ArrowLeft size={16} aria-hidden="true" /> {back}</button>
            </div>
            {(issue.explanation || offer) && <ExplainCard issue={issue} explain={explain} noUses={noUses} />}
            <div className="sheet pad">
                <h2 className="visually-hidden">The issue on GitHub</h2>
                <GitHubIssue issue={issue} />
                <div className="actions look-end"><button type="button" className="btn btn-primary" onClick={onBack}><ArrowLeft size={16} aria-hidden="true" /> {back}</button></div>
            </div>
            <div className="coach-bar"><button type="button" className="btn" onClick={onBack}><ArrowLeft size={18} aria-hidden="true" /> {back}</button></div>
        </div>
    );
}

function Coach({ id })
{
    const { user, loading, loggedOut, unknown, refreshMe, ai } = useAuth();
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
    const [sync, setSync] = useState({});                       // { busy, error, missing, same }
    const [ticks, setTicks] = useChecklist(id);
    const [issueOpen, setIssueOpen] = useState(null);           // the author's text: open during the work, until the reader closes it
    const [coachOpen, setCoachOpen] = useState(false);          // the coach's sheet on a phone
    const [announce, setAnnounce] = useState('');               // for screen readers
    const phone = useMedia('(max-width: 900px)');
    const taskTitle = useRef(null);
    const coachTitle = useRef(null);
    const newHintRef = useRef(null);
    const closeRef = useRef(null);
    const openRef = useRef(null);
    const originalRef = useRef(null);
    const code = useRepoCode(id, data?.issue?.repo, refreshMe);
    usePageTitle(data ? `${data.issue.repo} #${data.issue.number}` : 'My issues');

    const { ignored, pr, step } = data ? progress(data, ticks) : {};
    const check = useIssueCheck(id, Boolean(step) && step !== 'review' && step !== 'merged');
    const sheet = phone && step !== 'new';
    // Looking back has its own address, so the browser's Back button returns to the work too
    const [params] = useSearchParams();
    const navigate = useNavigate();
    const location = useLocation();
    const looking = Boolean(step) && step !== 'new' && params.get('view') === 'understand';
    const lookLine = useRef(null);
    const leftAt = useRef(null);             // { y, opener }: where the reader was in the work
    const covered = sheet && coachOpen && !looking;      // the sheet is open, so nothing behind it takes a click or the focus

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

    function change(changes)
    {
        setTicks(changes);
        // The work started, so the issue doesn't count as "only saved" any more (the server allows 50 of those).
        // The page doesn't wait for this: without it, only the count is wrong.
        if (changes.comment && data.status === 'saved')
            apiCall(`/contributions/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'working' }) })
                .then(({ status: saved }) => setData((prev) => ({ ...prev, status: saved })), () => {});
    }

    // The button was disabled while it loaded, so the keyboard lost its place: continue at the new hint
    useEffect(() => { if (newHint) newHintRef.current?.focus({ preventScroll: true }); }, [newHint]);

    // Another task opened: start at its top. Not on the first load.
    const lastStep = useRef(null);
    useEffect(() => {
        const moved = lastStep.current && step !== lastStep.current;
        lastStep.current = step;
        if (!moved) return;
        window.scrollTo({ top: 0 });
        taskTitle.current?.focus({ preventScroll: true });
    }, [step]);

    // The work stays on the page, hidden, so the reader comes back to the same place with nothing lost. Not on the first load.
    const wasLooking = useRef(null);
    useLayoutEffect(() => {
        if (!step) return;
        const before = wasLooking.current;
        wasLooking.current = looking;
        if (before === null || before === looking) return;
        if (looking)
        {
            const line = lookLine.current;
            const { top } = line.getBoundingClientRect();
            if (top < 0 || top > window.innerHeight * 0.6) line.scrollIntoView({ block: 'start', behavior: 'instant' });
            line.focus({ preventScroll: true });
            return;
        }
        const { y = 0, opener } = leftAt.current ?? {};
        window.scrollTo({ top: y, behavior: 'instant' });
        (opener?.isConnected ? opener : taskTitle.current)?.focus({ preventScroll: true });
    }, [looking, step]);

    useEffect(() => {
        if (!covered) return;
        const opener = openRef.current;
        const rest = [...document.querySelectorAll('.skip-link, .navbar, .footer')];
        const onKey = (e) => { if (e.key === 'Escape') setCoachOpen(false); };
        for (const el of rest) el.inert = true;
        document.body.style.overflow = 'hidden';
        document.addEventListener('keydown', onKey);
        closeRef.current?.focus();
        return () => {
            for (const el of rest) el.inert = false;
            document.body.style.overflow = '';
            document.removeEventListener('keydown', onKey);
            opener?.focus({ preventScroll: true });
        };
    }, [covered]);

    async function explain(regenerate = false)
    {
        if (explaining) return;
        setExplaining(true);
        setExplainError('');
        try
        {
            const issue = await apiCall('/issues/explain', { method: 'POST', body: JSON.stringify({ url: data.issue.url, regenerate }) });
            setData((prev) => ({ ...prev, issue }));
            if (regenerate) change({ 'step-0': false, 'step-1': false, 'step-2': false, 'step-3': false, 'step-4': false, 'step-5': false });     // other steps now
            setAnnounce('Explanation ready');
            (looking ? lookLine : coachTitle).current?.focus({ preventScroll: true });      // its button is gone now
            refreshMe();                 // update the AI-uses meter
        }
        catch (err) { setExplainError(err.message); }
        finally { setExplaining(false); }
    }

    async function getNextHint()
    {
        if (hintLoading) return;
        setHintLoading(true);
        setHintError('');
        try
        {
            const h = await apiCall(`/contributions/${id}/hint`, { method: 'POST' });
            setData((prev) => ({ ...prev, hintLevel: h.level, hints: [...prev.hints, { level: h.level, text: h.hint }] }));
            setNewHint(h.level);
            setEncouragement(h.encouragement);
            setAnnounce(`Hint ${h.level} of 3 shown`);
            refreshMe();
        }
        catch (err) { setHintError(err.message); }
        finally { setHintLoading(false); }
    }

    async function checkGitHub()
    {
        if (sync.busy) return;
        setSync({ busy: true });
        setAnnounce('Looking on GitHub');
        try
        {
            const next = await apiCall(`/contributions/${id}/sync`, { method: 'POST' });
            setSync({ missing: true, same: next.pr?.number === data.pr?.number && next.pr?.state === data.pr?.state });
            setData(next);
        }
        catch (err) { setSync({ error: err.message }); }     // e.g. 429 "Checked GitHub less than a minute ago"
    }

    // From "in review" back to "open your pull request"
    async function goBack()
    {
        const done = { comment: true, ready: true };
        setSync({});
        if (pr) { change({ ...done, [notMine(pr.number)]: true }); return; }
        try
        {
            const next = await apiCall(`/contributions/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'working' }) });
            change(done);
            setData(next);
        }
        catch (err) { setSync({ error: err.message }); }
    }

    function lookBack()
    {
        leftAt.current = { y: window.scrollY, opener: document.activeElement };
        setCoachOpen(false);
        navigate('?view=understand', { state: { fromWork: true } });
    }
    // One step back in the browser's history; a reader who opened the address itself has no such step
    function stopLooking()
    {
        if (location.state?.fromWork) navigate(-1);
        else navigate(location.pathname, { replace: true });
    }

    function readIssueAgain()
    {
        setIssueOpen(true);
        const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        requestAnimationFrame(() => {
            originalRef.current?.querySelector('summary').focus({ preventScroll: true });
            originalRef.current?.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
        });
    }

    if (loading) return null;
    if (unknown) return <SignInCheck />;
    if (!user) return <Navigate to="/" replace state={{ signInFor: !loggedOut }} />;
    if (status === 'error')
        return (
            <div className="narrow empty" role="alert">
                <h3>Couldn't open this issue</h3>
                <p>{error}</p>
                <Link className="btn btn-secondary" to="/my">Back to my issues</Link>
            </div>
        );
    if (status === 'loading')
        return (
            <div className="coach-page" data-stop="understand" aria-busy="true">
                <div className="coach-sky"><Hills />
                    <div className="coach-top coach-loading">
                        <span className="skeleton" style={{ width: 160, height: 16 }} />
                        <span className="skeleton" style={{ width: '70%', height: 36 }} />
                        <span className="skeleton" style={{ width: '50%', height: 60 }} />
                    </div>
                </div>
                <p className="visually-hidden" role="status">Opening the issue</p>
            </div>
        );

    const { issue } = data;
    const syncing = { ...sync, ignored, run: checkGitHub, accept: () => change({ [notMine(ignored)]: false }) };
    const read = { explanation: lookBack, issue: readIssueAgain };
    const work = (
        <div key="work" className="work" inert={covered} hidden={looking}>
            {step === 'new' && <ExplainCard issue={issue} canGround={code.status === 'ready'} explain={{ run: explain, busy: explaining, error: explainError }} noUses={(ai?.left ?? Infinity) < 1} titleRef={coachTitle} />}
            {step === 'new' && (
                <div className="sheet">
                    <StatusNotice check={check} />
                    <div className="pad">
                        <h2 ref={taskTitle} tabIndex={-1} className="visually-hidden">The issue on GitHub</h2>
                        <GitHubIssue issue={issue} />
                        <div className="actions"><button type="button" className={`btn ${issue.explanation ? 'btn-primary' : 'btn-secondary'}`} onClick={() => change({ understood: true })}><Check size={16} aria-hidden="true" /> I understand it, go on</button></div>
                    </div>
                </div>
            )}
            {STOP[step] === 'fix' && (
                <div className="sheet">
                    <StatusNotice check={check} />
                    <Tasks step={step} titleRef={taskTitle} id={id} issue={issue} check={check} code={code} ticks={ticks} change={change} sync={syncing} read={read} />
                </div>
            )}
            {step === 'review' && <Review issue={issue} pr={pr} titleRef={taskTitle} sync={syncing} onBack={goBack} read={read} />}
            {step === 'merged' && <Merged issue={issue} pr={pr} titleRef={taskTitle} read={read} />}
            {step !== 'new' && (
                <details className="original" ref={originalRef} open={issueOpen ?? STOP[step] === 'fix'} onToggle={(e) => { const { open } = e.currentTarget; if (open !== (issueOpen ?? STOP[step] === 'fix')) setIssueOpen(open); }}>
                    <summary>The issue</summary>
                    <div className="sheet pad"><GitHubIssue issue={issue} /></div>
                </details>
            )}
            {sheet && step !== 'merged' && (
                <div className="coach-bar"><button type="button" ref={openRef} className="btn" onClick={() => setCoachOpen(true)}><Footprints size={18} aria-hidden="true" /> {step === 'review' ? 'Ask your coach' : 'Stuck? Ask your coach'}</button></div>
            )}
        </div>
    );
    const panel = step !== 'merged' && (
        <CoachPanel key="coach" id={id} data={data} step={step} code={code} left={ai?.left ?? Infinity} titleRef={step === 'new' ? undefined : coachTitle}
            explain={{ run: explain, busy: explaining, error: explainError }}
            hint={{ next: getNextHint, busy: hintLoading, error: hintError, encouragement, latest: newHint, ref: newHintRef }}
            sheet={sheet} open={coachOpen} onClose={() => setCoachOpen(false)} closeRef={closeRef} looking={looking} />
    );
    const lookView = looking && (
        <LookBack key="look" issue={issue} explain={{ run: explain, busy: explaining, error: explainError }} noUses={(ai?.left ?? Infinity) < 1} offer={step !== 'merged'}
            back={`Back to ${STOPS.find((s) => s.key === STOP[step]).label}`} onBack={stopLooking} lineRef={lookLine} />
    );
    return (
        <div className="coach-page" data-stop={STOP[step]}>
            <CoachSky issue={issue} stop={STOP[step]} check={check} pr={pr} checkedAt={data.lastSyncedAt} inert={covered} look={step === 'new' ? undefined : { on: looking, open: lookBack, close: stopLooking }} />
            <p className="visually-hidden" role="status">{announce}</p>
            {covered && <div className="coach-backdrop" onClick={() => setCoachOpen(false)} />}
            <div className="coach-cols">{[lookView, work, panel]}</div>
        </div>
    );
}

export default function CoachPage()
{
    const { id } = useParams();
    return <Coach key={id} id={id} />;       // another issue: start again
}
