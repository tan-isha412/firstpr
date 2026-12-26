import { Clock, FileCode, Footprints, LoaderCircle, RefreshCw, X } from 'lucide-react';
import { Inline } from '../utils/richText';
import { clockTime } from '../utils/clockTime';
import { RUNGS } from '../constants';
import Difficulty from './Difficulty';
import IssueChat from './IssueChat';

const READ_COST = 5;

function Explanation({ issue, canGround, explain, noUses })
{
    const e = issue.explanation;
    const meta = issue.explanationMeta;
    return (
        <div className="explanation">
            <p className="voice"><Inline text={e.summary} /></p>
            <Difficulty level={e.difficulty} />
            <p className="difficulty-reason"><Inline text={e.difficultyReason} /></p>
            {e.skillsNeeded.length > 0 && <p className="difficulty-reason">You'll use {e.skillsNeeded.join(', ')}.</p>}
            <p className="meta">{meta?.grounded ? <>Explained from the code at <code>{meta.commitSha?.slice(0, 7)}</code></> : 'Explained from the text of the issue, not from the code'}</p>
            {!meta?.grounded && canGround && (
                <button type="button" className="btn btn-secondary" onClick={() => explain.run(true)} aria-disabled={explain.busy} disabled={noUses}>
                    {explain.busy ? 'Reading the code…' : <>Explain again with the code <span className="cost">1 AI use</span></>}
                </button>
            )}
        </div>
    );
}

function Hints({ hints, newHint, newHintRef })
{
    return hints.map((h) => (
        <div key={h.level} className="hint" ref={newHint === h.level ? newHintRef : undefined} tabIndex={newHint === h.level ? -1 : undefined} data-new={newHint === h.level}>
            <h4>{RUNGS[h.level - 1]}</h4>
            <p className="voice"><Inline text={h.text} /></p>
        </div>
    ));
}

// Everything about reading the repository's code, until it has been read. After that, the files are in the task "Write the fix".
function ReadCode({ code, left })
{
    const { status, info } = code;
    const mine = info?.source === 'user';
    if (status === 'ready') return null;
    return (
        <section aria-labelledby="code-title">
            <h3 id="code-title">The code of this project</h3>
            {status === 'checking' && <p className="meta">Checking…</p>}
            {(status === 'not_indexed' || status === 'failed') && (
                <>
                    {info?.pause && <p>Today's limit for reading code is used up. You can ask now, but the read starts after {clockTime(info.pause.until)}.</p>}
                    <p>I can read it and show you the files that match this issue. My explanation and answers then use the code too.</p>
                    <button type="button" className="btn btn-secondary" onClick={code.read} disabled={code.asking || left < READ_COST}>
                        {status === 'failed' ? 'Try again' : 'Read the code'} <span className="cost">{READ_COST} AI uses</span>
                    </button>
                    <p className="meta">It waits in a line first, so it can take a while. If the read fails, you get the AI uses back.</p>
                </>
            )}
            {status === 'queued' && mine && (
                <p className="queue-state"><Clock size={15} aria-hidden="true" />
                    <span>{info.pause
                        ? <>In line, number {info.position ?? 1}. Today's limit for reading code is used up, so the line moves again at {clockTime(info.pause.until)}. It starts by itself. Explanations, hints and questions work meanwhile.</>
                        : info.retryAt
                        ? <>The last try didn't work{info.error ? `: ${info.error}` : ''}. FirstPR tries again by itself at {clockTime(info.retryAt)}.</>
                        : <>In line, number {info.position ?? 1}. It starts by itself, so you can close this page. The read takes a few minutes once it starts, longer for big repositories.</>}</span></p>
            )}
            {status === 'queued' && !mine && (
                <>
                    <p>FirstPR already plans to read this repository in the background.{info?.pause && <> Today's limit for reading code is used up, so the read starts after {clockTime(info.pause.until)}.</>}</p>
                    <button type="button" className="btn btn-secondary" onClick={code.read} disabled={code.asking}>Read it now <span className="cost">free</span></button>
                </>
            )}
            {status === 'indexing' && (
                <p className="queue-state"><LoaderCircle size={15} className="spin" aria-hidden="true" />
                    <span>Reading the repository. This takes a few minutes the first time, longer for big repositories.</span></p>
            )}
            {code.error && <p className="coach-err" role="alert">{code.error}</p>}
            {status === 'unknown' && <button type="button" className="btn btn-secondary" onClick={code.retry}><RefreshCw size={16} aria-hidden="true" /> Try again</button>}
        </section>
    );
}

// What the AI says, and everything that costs AI uses. On a phone it's a sheet that opens over the page (`sheet`).
export default function CoachPanel({ id, data, step, code, left, explain, hint, titleRef, sheet, open, onClose, closeRef })
{
    const { issue } = data;
    const e = issue.explanation;
    const inReview = step === 'review';
    const noUses = left < 1;
    const chat = data.chat ?? [];
    const shown = <Hints hints={data.hints} newHint={hint.latest} newHintRef={hint.ref} />;
    const modal = sheet && open;
    return (
        <aside className="coach" data-sheet={sheet} data-open={open} aria-labelledby="coach-title" role={modal ? 'dialog' : undefined} aria-modal={modal || undefined}>
            <div className="coach-title">
                <h2 id="coach-title" ref={titleRef} tabIndex={-1}><Footprints size={18} aria-hidden="true" /> Your AI coach</h2>
                {sheet && <button type="button" ref={closeRef} className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close the coach"><X size={20} /></button>}
            </div>
            {noUses && <p className="coach-err">No AI uses left today. They reset at midnight IST.</p>}
            {!inReview && (e ? <Explanation issue={issue} canGround={code.status === 'ready'} explain={explain} noUses={noUses} /> : (
                <div className="explanation">
                    <p className="voice">Not sure what this means? I can read it with you: what must change, how hard it is, and where to start.</p>
                    <button type="button" className="btn btn-primary" onClick={() => explain.run()} aria-disabled={explain.busy} disabled={noUses}>
                        {explain.busy ? <><LoaderCircle size={16} className="spin" aria-hidden="true" /> Reading the issue…</> : <>Explain this issue <span className="cost">1 AI use</span></>}
                    </button>
                    {explain.busy && <p className="meta">This usually takes 10 to 20 seconds.</p>}
                </div>
            ))}
            {explain.error && <p className="coach-err" role="alert">{explain.error}</p>}
            {!inReview && step !== 'new' && e && (
                <section aria-labelledby="hints-title">
                    <h3 id="hints-title">Stuck?</h3>
                    {shown}
                    {hint.encouragement && <p className="meta">{hint.encouragement}</p>}
                    {data.hintLevel < 3 ? (
                        <button type="button" className="btn btn-secondary" onClick={hint.next} aria-disabled={hint.busy} disabled={noUses}>
                            {hint.busy ? <><LoaderCircle size={16} className="spin" aria-hidden="true" /> Thinking…</> : <>{data.hintLevel ? 'Next hint' : 'Give me a hint'} <span className="cost">1 AI use, {3 - data.hintLevel} left</span></>}
                        </button>
                    ) : <p className="meta">That is every hint. The maintainer is the best next step: ask on the issue.</p>}
                    {hint.error && <p className="coach-err" role="alert">{hint.error}</p>}
                </section>
            )}
            {(step !== 'new' || e || chat.length > 0) && <IssueChat key="chat" contributionId={id} initial={chat} grounded={code.status === 'ready'} inReview={inReview} noUses={noUses} />}
            {!inReview && <ReadCode code={code} left={left} />}
            {inReview && e && (
                <details>
                    <summary><FileCode size={15} aria-hidden="true" /> Explanation{data.hints.length > 0 && ` and ${data.hints.length} ${data.hints.length === 1 ? 'hint' : 'hints'}`}</summary>
                    <Explanation issue={issue} explain={explain} noUses={noUses} />
                    {shown}
                </details>
            )}
        </aside>
    );
}
