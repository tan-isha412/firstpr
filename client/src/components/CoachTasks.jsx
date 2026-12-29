import { lazy, Suspense, useState } from 'react';
import { ArrowUpRight, Check, CircleHelp, GitPullRequest, GitPullRequestClosed, RefreshCw, TriangleAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Inline } from '../utils/richText';
import { timeAgo } from '../utils/timeAgo';
import CopyButton from './CopyButton';
import GitHubLabels from './GitHubLabels';

const IssueBody = lazy(() => import('./IssueBody'));       // it brings the Markdown reader, which no other page needs

const COMMENT = `Hi! I'd like to work on this issue. Is it still free to take?

My plan:
- `;
const description = (n) => `Fixes #${n}

## What changed
-

## Why
-

## How I tested it
-
`;
// For a reader who went on without the AI explanation
const PLAIN_STEPS = ['Get the project running on your computer. The README usually says how.', 'Find the code that the issue is about.', 'Change it, then run the tests.'];
const out = { target: '_blank', rel: 'noopener noreferrer' };

export function GitHubIssue({ issue })
{
    return (
        <>
            <div className="issue-head"><span className="mono">{issue.repo} #{issue.number}</span><GitHubLabels labels={issue.labels ?? []} /></div>
            <div className="issue-text"><p className="issue-text-head">What the author wrote on GitHub</p><div className="issue-body"><Suspense fallback={<p className="meta">Opening the text…</p>}><IssueBody body={issue.body} repo={issue.repo} url={issue.url} /></Suspense></div></div>
        </>
    );
}

export function Notice({ children, inside })
{
    return <div className="coach-notice" data-inside={inside} role="alert"><TriangleAlert size={18} aria-hidden="true" /><div>{children}</div></div>;
}

const TAKEN = {
    missing: 'FirstPR cannot find this issue on GitHub. It was moved or deleted.',
    closed: 'This issue is closed. The project does not need a fix for it now.',
    pull_request: 'Somebody else has an open pull request for this issue. If you start now, your work can be for nothing.',
    assigned: 'This issue is assigned to somebody else. Ask the maintainer before you start.',
};
// Only when the reader must know it before the next step
export function StatusNotice({ check })
{
    if (check.hidden) return null;
    if (check.failed) return (
        <Notice>
            <p>FirstPR could not check if this issue is still free. Look on GitHub before you start.</p>
            <button type="button" className="btn btn-secondary" onClick={check.again}><RefreshCw size={16} aria-hidden="true" /> Check again</button>
        </Notice>
    );
    if (!TAKEN[check.found?.result]) return null;
    return <Notice><p>{TAKEN[check.found.result]}</p><Link className="btn btn-secondary" to="/issues">Find another issue</Link></Notice>;
}

function readFirst({ found, failed })
{
    const count = found?.comments?.count ?? 0;
    if (failed || !found) return 'Then nobody else starts the same fix.';
    if (found.claim) return found.claim.stale
        ? `Somebody asked for it ${timeAgo(found.claim.at)}, with no pull request yet. Ask if they still work on it.`
        : `Somebody asked for it ${timeAgo(found.claim.at)}. Read the comments before you ask.`;
    if (count) return `Read the ${count === 1 ? 'comment' : `${count} comments`} first, then ask if it is free.`;
    return 'Ask if it is free. Then nobody else starts the same fix.';
}

// Back to the explanation, which has the author's text below it. Without an explanation there is only the author's text.
function ReadAgain({ issue, read })
{
    return issue.explanation
        ? <button type="button" className="quiet-link" onClick={read.explanation}>Read the explanation again</button>
        : <button type="button" className="quiet-link" onClick={read.issue}>Read the issue again</button>;
}

function Tell({ id, issue, check, onDone, read })
{
    const key = `firstpr:comment:${id}`;
    const [text, setText] = useState(() => { try { return localStorage.getItem(key) ?? COMMENT; } catch { return COMMENT; } });
    function write(value)
    {
        setText(value);
        try { localStorage.setItem(key, value); } catch { /* private mode: the text lasts until reload */ }
    }
    const e = issue.explanation;
    return (
        <>
            <p className="say">{readFirst(check)} <ReadAgain issue={issue} read={read} /></p>
            {e?.warnings.map((w) => <p key={w} className="tip" data-kind="warn"><TriangleAlert size={16} aria-hidden="true" /><span><Inline text={w} /></span></p>)}
            <div className="comment-box">
                <label htmlFor="comment-text">Your comment. Write the plan in your own words.</label>
                <textarea id="comment-text" rows={5} value={text} onChange={(event) => write(event.target.value)} />
            </div>
            {e?.questionsToAskMaintainer.map((q) => <p key={q} className="tip"><CircleHelp size={16} aria-hidden="true" /><span>You can also ask: <Inline text={q} /></span></p>)}
            <div className="actions">
                <CopyButton className="btn btn-primary" text={text} open={issue.url}>Copy and open the issue</CopyButton>
                <button type="button" className="btn btn-secondary" onClick={onDone}><Check size={16} aria-hidden="true" /> I commented</button>
            </div>
        </>
    );
}

// One list: the files that match the issue (with lines), then the ones the explanation or the issue names
function fileList(issue, matched)
{
    const e = issue.explanation;
    const base = `https://github.com/${issue.repo}/blob/`;
    const why = new Map((e?.filesToLookAt ?? []).map((f) => [f.path, f.reason]));
    const files = (matched ?? []).map((f) => ({ path: f.path, why: why.get(f.path), lines: `lines ${f.startLine} to ${f.endLine}`, url: `${base}HEAD/${encodeURI(f.path)}#L${f.startLine}-L${f.endLine}` }));
    const add = (path, reason, ref = 'HEAD') => { if (!files.some((f) => f.path === path)) files.push({ path, why: reason, url: `${base}${ref}/${encodeURI(path)}` }); };
    for (const [path, reason] of why) add(path, reason, issue.explanationMeta?.commitSha || 'HEAD');
    for (const path of e?.mentionedFiles ?? []) add(path, 'The issue names this file.');
    return files;
}

function Files({ issue, code })
{
    const files = fileList(issue, code.files);
    const searching = code.status === 'ready' && !code.files && !code.error;
    const broken = code.status === 'ready' && code.error;
    const nothing = code.files && !files.length;
    if (!files.length && !searching && !broken && !nothing) return null;
    return (
        <div className="files">
            <h3>Start in these files</h3>
            {files.length > 0 && (
                <ul>
                    {files.map((f) => (
                        <li key={f.path}><a href={f.url} {...out}><span className="mono">{f.path}</span>{f.lines && <small>{f.lines}</small>}{f.why && <small className="why"><Inline text={f.why} /></small>}</a></li>
                    ))}
                </ul>
            )}
            {searching && <p className="meta">Searching the code…</p>}
            {nothing && <p className="meta">Nothing in the code matched this issue closely.</p>}
            {code.info?.updating && <p className="meta">The repository changed. FirstPR is reading the new version; these results are from the previous one.</p>}
            {broken && (
                <>
                    <p className="coach-err" role="alert">{code.error}</p>
                    <button type="button" className="btn btn-secondary" onClick={code.retry}><RefreshCw size={16} aria-hidden="true" /> Try again</button>
                </>
            )}
        </div>
    );
}

function GitSteps({ issue })
{
    const folder = issue.repo.split('/')[1];
    const branch = `fix-${issue.number}`;
    const start = `git clone https://github.com/YOUR-USERNAME/${folder}.git\ncd ${folder}\ngit switch -c ${branch}`;
    const push = `git add .\ngit commit -m "Describe your change"\ngit push -u origin ${branch}`;
    return (
        <details className="git-steps">
            <summary>New to forks and branches? The Git steps</summary>
            <ol>
                <li><a href={`https://github.com/${issue.repo}/fork`} {...out}>Fork the repository</a>. A fork is your own copy on GitHub.</li>
                <li>Get your copy and make a branch.<pre tabIndex={0}>{start}</pre><CopyButton text={start}>Copy</CopyButton></li>
                <li>After your change, push it.<pre tabIndex={0}>{push}</pre><CopyButton text={push}>Copy</CopyButton></li>
            </ol>
        </details>
    );
}

function Tick({ name, ticks, change, children })
{
    return <li><label><input type="checkbox" checked={Boolean(ticks[name])} onChange={(e) => change({ [name]: e.target.checked })} /><span>{children}</span></label></li>;
}

function Write({ issue, code, ticks, change, read })
{
    const steps = issue.explanation?.firstSteps?.length ? issue.explanation.firstSteps : PLAIN_STEPS;
    return (
        <>
            <p className="say">Follow what the author asks for. <ReadAgain issue={issue} read={read} /></p>
            <ol className="ticks reading">{steps.map((s, i) => <Tick key={s} name={`step-${i}`} ticks={ticks} change={change}><Inline text={s} /></Tick>)}</ol>
            <Files issue={issue} code={code} />
            <GitSteps issue={issue} />
            <div className="actions"><button type="button" className="btn btn-primary" onClick={() => change({ ready: true })}>My fix is ready</button></div>
        </>
    );
}

function Ready({ issue, ticks, change, sync, read })
{
    const text = description(issue.number);
    const tick = { ticks, change };
    return (
        <>
            <p className="say">Check these first. Maintainers often send pull requests back for them. <ReadAgain issue={issue} read={read} /></p>
            <ul className="ticks">
                <Tick name="rules" {...tick}>Read the contributing guide of the project, if it has one</Tick>
                <Tick name="small" {...tick}>The change is only about this issue</Tick>
                <Tick name="tests" {...tick}>The tests pass on your computer, and the linter too. A linter checks the code style.</Tick>
                <Tick name="fixes" {...tick}><code>Fixes #{issue.number}</code> is in the description. Then GitHub closes the issue at the merge.</Tick>
                <Tick name="screens" {...tick}>A picture before and after, if people can see the change</Tick>
            </ul>
            <div className="open-pr">
                <h3>Then open it on GitHub</h3>
                <ol>
                    <li>Push your branch to your fork, if you did not do it yet.<pre tabIndex={0}>git push -u origin HEAD</pre></li>
                    <li>Click the button below. On the GitHub page, click <strong>compare across forks</strong>.</li>
                    <li>For <strong>head</strong>, choose your fork. For <strong>compare</strong>, choose your branch.</li>
                    <li>Click <strong>Create pull request</strong>, paste the description and complete it.</li>
                </ol>
            </div>
            <details><summary>The description that you copy</summary><pre tabIndex={0}>{text}</pre></details>
            <div className="actions">
                <CopyButton className="btn btn-primary" text={text} open={`https://github.com/${issue.repo}/compare`}>Copy description and open GitHub</CopyButton>
                <button type="button" className="btn btn-secondary" onClick={sync.run} aria-disabled={sync.busy}>
                    <RefreshCw size={16} className={sync.busy ? 'spin' : undefined} aria-hidden="true" /> {sync.busy ? 'Looking on GitHub…' : 'I opened it'}
                </button>
            </div>
            {sync.error && <p className="coach-err" role="alert">{sync.error}</p>}
            {sync.missing && (
                <Notice inside>
                    {sync.ignored
                        ? <><p>FirstPR found only pull request #{sync.ignored}, and you said that it is not the right one.</p><button type="button" className="btn btn-secondary" onClick={sync.accept}>#{sync.ignored} is the right one</button></>
                        : <p>FirstPR found no pull request from you for this issue. Open it on GitHub with <code>Fixes #{issue.number}</code> in the description, then click “I opened it” again.</p>}
                </Notice>
            )}
        </>
    );
}

const TITLES = { tell: 'Tell the maintainer you want it', write: 'Write the fix', ready: 'Open your pull request' };
const ORDER = Object.keys(TITLES);

// Three tasks, one open at a time. The others are one line each.
export function Tasks({ step, titleRef, id, issue, check, code, ticks, change, sync, read })
{
    const now = ORDER.indexOf(step);
    const body = {
        tell: <Tell id={id} issue={issue} check={check} onDone={() => change({ comment: true })} read={read} />,
        write: <Write issue={issue} code={code} ticks={ticks} change={change} read={read} />,
        ready: <Ready issue={issue} ticks={ticks} change={change} sync={sync} read={read} />,
    };
    return ORDER.map((key, i) => (
        <section key={key} className="task" aria-labelledby={`task-${key}`}>
            {i === now
                ? <div className="pad"><h2 id={`task-${key}`} ref={titleRef} tabIndex={-1}>{TITLES[key]}</h2>{body[key]}</div>
                : (
                    <div className="task-line" data-done={i < now}>
                        <span className="mark" aria-hidden="true">{i < now && <Check size={13} strokeWidth={3} />}</span>
                        <h2 id={`task-${key}`}>{TITLES[key]}{i < now && <span className="visually-hidden">, done</span>}</h2>
                        {i < now && <button type="button" className="quiet-link" aria-label={`Open again: ${TITLES[key]}`} onClick={() => change(key === 'tell' ? { comment: false, ready: false } : { ready: false })}>Open again</button>}
                    </div>
                )}
        </section>
    ));
}

export function Review({ issue, pr, titleRef, sync, onBack, read })
{
    const closed = pr?.state === 'closed';
    const Icon = closed ? GitPullRequestClosed : GitPullRequest;
    const [title, say] = !pr ? ['Your pull request is not linked yet', <>FirstPR found no pull request from you for this issue. Write <code>Fixes #{issue.number}</code> in its description, then check GitHub again.</>]
        : closed ? ['This pull request is closed', 'It was closed without a merge. The last comments usually say why. You can correct it and open a new one, or take another issue.']
        : ['Now the maintainer reads your fix', 'This can take some days. If they ask for changes, push them to the same branch. The pull request updates by itself.'];
    return (
        <div className="sheet pad">
            <div className="pr-head" data-closed={closed}><Icon size={26} aria-hidden="true" /><div><h2 ref={titleRef} tabIndex={-1}>{title}</h2><p className="say">{say} <ReadAgain issue={issue} read={read} /></p></div></div>
            <div className="actions">
                {pr && <a className="btn btn-primary" href={pr.url} {...out}>Open pull request #{pr.number} <ArrowUpRight size={16} aria-hidden="true" /></a>}
                <button type="button" className="btn btn-secondary" onClick={sync.run} aria-disabled={sync.busy}>
                    <RefreshCw size={16} className={sync.busy ? 'spin' : undefined} aria-hidden="true" /> {sync.busy ? 'Checking…' : 'Check GitHub'}
                </button>
                {closed && <Link className="btn btn-secondary" to="/issues">Find another issue</Link>}
            </div>
            {sync.error && <p className="coach-err" role="alert">{sync.error}</p>}
            {sync.same && !sync.error && <p className="meta sync-note" role="status">No change since the last check.</p>}
            <p className="step-back">{!pr ? 'Did you not open one yet?' : closed ? 'Do you want to open a new one?' : `Is #${pr.number} not your pull request?`} <button type="button" className="quiet-link" onClick={onBack}>Go back one step</button></p>
            {pr && !closed && (
                <ul className="wait">
                    <li><b>They ask a question</b><span>Answer it on the pull request, even if the answer is “I'm not sure”.</span></li>
                    <li><b>They ask for a change</b><span>That is normal. Most pull requests change before the merge.</span></li>
                    <li><b>No answer for a week</b><span>One short, friendly comment is fine.</span></li>
                </ul>
            )}
        </div>
    );
}

export function Merged({ issue, pr, titleRef, read })
{
    const confirmed = pr?.state === 'merged';      // GitHub said so; the status alone can be set by hand
    return (
        <div className="sheet">
            <div className="pad">
                <h2 ref={titleRef} tabIndex={-1}>{confirmed ? "Merged. You're an open-source contributor." : 'You marked this as merged'}</h2>
                <p className="say">{confirmed ? `Your change is now part of ${issue.repo}.` : <>FirstPR hasn't found the merged pull request on GitHub. If this is a mistake, change it on <Link to="/my">My issues</Link>.</>} <ReadAgain issue={issue} read={read} /></p>
            </div>
            {confirmed && <div className="wrote"><span className="mono" aria-hidden="true">1 +<br />2 +<br />3 +</span><p>You wrote this part.</p></div>}
            <div className="pad">
                <div className="actions">
                    <Link className="btn btn-primary" to="/issues">Find your next issue</Link>
                    <a className="btn btn-secondary" href={pr?.url ?? issue.url} {...out}>See it on GitHub <ArrowUpRight size={16} aria-hidden="true" /></a>
                </div>
            </div>
        </div>
    );
}
