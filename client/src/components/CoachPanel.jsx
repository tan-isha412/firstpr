import { Clock, FileCode, Footprints, LoaderCircle, RefreshCw, X } from 'lucide-react';
import { Inline, RichText, toSteps } from '../utils/richText';
import { clockTime } from '../utils/clockTime';
import { RUNGS } from '../constants';
import IssueChat from './IssueChat';

const READ_COST = 5;

const WHY = { easy: 'Why it is easy', medium: 'Why it is medium', hard: 'Why it is hard' };

const Points = ({ items }) => <ul>{items.map((t, i) => <li key={i}><Inline text={t} /></li>)}</ul>;
const Meanings = ({ items }) => <ul className="needs">{items.map(([word, meaning], i) => <li key={i}><strong><Inline text={word} /></strong>: <Inline text={meaning} /></li>)}</ul>;

// Short parts with titles. An explanation from before this format has only `summary`: it stays one paragraph.
function Explanation({ issue, canGround, explain, noUses })
{
    const e = issue.explanation;
    const meta = issue.explanationMeta;
    return (
        <div className="explanation">
            {e.whatHappens ? (
                <>
                    <section><h3>What happens now</h3><div className="voice"><RichText text={e.whatHappens} /></div></section>
                    <section>
                        <h3>What the author wants</h3>
                        <div className="voice"><RichText text={e.whatIsWanted} />{e.parts?.length > 0 && <Points items={e.parts} />}</div>
                    </section>
                </>
            ) : <div className="voice"><RichText text={e.summary} /></div>}
            <section>
                <h3 className="why-title">{WHY[e.difficulty] ?? WHY.medium} <Bars level={e.difficulty} /></h3>
                <div className="voice"><RichText text={e.difficultyReason} /></div>
            </section>
            {e.hardWords?.length > 0 && (
                <section>
                    <h3>Words in this issue</h3>
                    <Meanings items={e.hardWords.map((w) => [w.word, w.meaning])} />
                </section>
            )}
            {e.skillsNeeded?.length > 0 && (
                <section>
                    <h3>You need to know</h3>
                    {e.skills?.length > 0
                        ? <Meanings items={e.skills.map((k) => [k.name, k.meaning])} />
                        : <p className="voice">{e.skillsNeeded.join(', ')}</p>}
                </section>
            )}
            <p className="meta">{meta?.grounded ? <>Explained from the code at <code>{meta.commitSha?.slice(0, 7)}</code></> : 'Explained from the text of the issue, not from the code'}</p>
            {!meta?.grounded && canGround && (
                <button type="button" className="btn btn-secondary" onClick={() => explain.run(true)} aria-disabled={explain.busy} disabled={noUses}>
                    {explain.busy ? 'Reading the code…' : <>Explain again with the code <span className="cost">1 AI use</span></>}
                </button>
            )}
        </div>
    );
}

function Bars({ level })
{
    const n = { easy: 1, medium: 2, hard: 3 }[level] ?? 2;
    return <span className="difficulty-scale" aria-hidden="true">{[1, 2, 3].map((x) => <span key={x} className={x <= n ? 'on' : undefined} />)}</span>;
}

// While the reader still has to understand the issue, the explanation has the wide column, above the author's text
export function ExplainCard({ issue, canGround, explain, noUses, titleRef })
{
    const e = issue.explanation;
    return (
        <section className="coach-explains" aria-labelledby="explains-title">
            <h2 id="explains-title" ref={titleRef} tabIndex={-1}><Footprints size={18} aria-hidden="true" /> {e ? 'Your AI coach explains it' : 'Not sure what this means?'}</h2>
            {e ? <Explanation issue={issue} canGround={canGround} explain={explain} noUses={noUses} /> : (
                <>
                    <p className="voice">Your AI coach can explain it in simple words: what happens now, what must change, and what you need to know.</p>
                    <button type="button" className="btn btn-primary" onClick={() => explain.run()} aria-disabled={explain.busy} disabled={noUses}>
                        {explain.busy ? <><LoaderCircle size={16} className="spin" aria-hidden="true" /> Reading the issue…</> : <>Explain this issue <span className="cost">1 AI use</span></>}
                    </button>
                    {explain.busy && <p className="meta">This can take up to 20 seconds.</p>}
                </>
            )}
            {explain.error && <p className="coach-err" role="alert">{explain.error}</p>}
        </section>
    );
}

function HintText({ text })
{
    const steps = toSteps(text);
    return steps
        ? <ol className="voice plan">{steps.map((s, i) => <li key={i}><Inline text={s} /></li>)}</ol>
        : <div className="voice"><RichText text={text} /></div>;
}

const rung = (h) => RUNGS[h.level - 1].replace(/\.$/, '').replace('. Still', ', still');

// The newest hint is open and comes first. The ones before it are one line each.
function Hint({ h, latest, latestRef })
{
    return (
        <div className="hint" ref={latest ? latestRef : undefined} tabIndex={latest ? -1 : undefined} data-new={latest}>
            <h4>{rung(h)}</h4>
            <HintText text={h.text} />
        </div>
    );
}
function OlderHints({ hints })
{
    return hints.map((h) => <details key={h.level} className="old-hint"><summary>Hint {h.level}: {rung(h).toLowerCase()}</summary><HintText text={h.text} /></details>);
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
export default function CoachPanel({ id, data, step, code, left, explain, hint, titleRef, sheet, open, onClose, closeRef, looking })
{
    const { issue } = data;
    const e = issue.explanation;
    const inReview = step === 'review';
    const noUses = left < 1;
    const chat = data.chat ?? [];
    const newest = data.hints.at(-1);
    const older = <OlderHints hints={data.hints.slice(0, -1).reverse()} />;
    const modal = sheet && open;
    return (
        <aside className="coach" data-sheet={sheet} data-open={open} aria-labelledby="coach-title" role={modal ? 'dialog' : undefined} aria-modal={modal || undefined}>
            <div className="coach-title">
                <h2 id="coach-title" ref={titleRef} tabIndex={-1}><Footprints size={18} aria-hidden="true" /> {step === 'new' ? 'Ask your AI coach' : 'Your AI coach'}</h2>
                {sheet && <button type="button" ref={closeRef} className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close the coach"><X size={20} /></button>}
            </div>
            {noUses && <p className="coach-err">No AI uses left today. They reset at midnight IST.</p>}
            {!inReview && step !== 'new' && e && (
                <section aria-labelledby="hints-title">
                    <h3 id="hints-title">Stuck?</h3>
                    {newest && <Hint h={newest} latest={hint.latest === newest.level} latestRef={hint.ref} />}
                    {hint.encouragement && <p className="meta">{hint.encouragement}</p>}
                    {data.hintLevel < 3 ? (
                        <button type="button" className="btn btn-secondary" onClick={hint.next} aria-disabled={hint.busy} disabled={noUses}>
                            {hint.busy ? <><LoaderCircle size={16} className="spin" aria-hidden="true" /> Thinking…</> : <>{data.hintLevel ? 'Next hint' : 'Give me a hint'} <span className="cost">1 AI use, {3 - data.hintLevel} left</span></>}
                        </button>
                    ) : <p className="meta">That is every hint. The maintainer is the best next step: ask on the issue.</p>}
                    {hint.error && <p className="coach-err" role="alert">{hint.error}</p>}
                    {older}
                </section>
            )}
            {!inReview && step !== 'new' && !looking && (e
                ? <details className="again"><summary>The explanation</summary><Explanation issue={issue} canGround={code.status === 'ready'} explain={explain} noUses={noUses} /></details>
                : <ExplainCard issue={issue} explain={explain} noUses={noUses} />)}
            <IssueChat key="chat" contributionId={id} initial={chat} grounded={code.status === 'ready'} inReview={inReview} noUses={noUses} />
            {!inReview && <ReadCode code={code} left={left} />}
            {inReview && e && (
                <details>
                    <summary><FileCode size={15} aria-hidden="true" /> The explanation{data.hints.length > 0 && ` and ${data.hints.length} ${data.hints.length === 1 ? 'hint' : 'hints'}`}</summary>
                    <Explanation issue={issue} explain={explain} noUses={noUses} />
                    {newest && <Hint h={newest} />}{older}
                </details>
            )}
        </aside>
    );
}
