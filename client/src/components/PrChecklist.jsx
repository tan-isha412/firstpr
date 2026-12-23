import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

// "Before you open your PR": what maintainers most often reject beginner PRs for, plus a description
// to paste. No AI and no server: ticks are kept in this browser only (localStorage, per saved issue).
function items(issue)
{
    return [
        { key: 'comment', text: <>Comment on <a className="text-link" href={issue.url} target="_blank" rel="noreferrer">the issue</a> that you're working on it, so nobody else starts the same fix</> },
        { key: 'rules', text: <>Read the repo's contributing guide, if it has one: branch names, commit style, PR template</> },
        { key: 'small', text: <>Keep the change to this one issue. Small PRs get reviewed faster</> },
        { key: 'tests', text: <>Run the tests and the linter on your machine before you push</> },
        { key: 'fixes', text: <>Write <code>Fixes #{issue.number}</code> in the description</> },
        { key: 'screens', text: <>Changed something people can see? Add a before and after screenshot</> },
    ];
}

const template = (n) => `Fixes #${n}

## What changed
-

## Why
-

## How I tested it
-
`;

const storageKey = (id) => `firstpr:checklist:${id}`;
function loadTicks(id)
{
    try { return JSON.parse(localStorage.getItem(storageKey(id))) ?? {}; }
    catch { return {}; }
}

export default function PrChecklist({ id, issue })
{
    const [ticks, setTicks] = useState(() => loadTicks(id));
    const [copied, setCopied] = useState(false);
    const list = items(issue);
    const done = list.filter((i) => ticks[i.key]).length;

    function toggle(key)
    {
        const next = { ...ticks, [key]: !ticks[key] };
        setTicks(next);
        try { localStorage.setItem(storageKey(id), JSON.stringify(next)); } catch { /* private mode: ticks last until reload */ }
    }

    async function copy()
    {
        try
        {
            await navigator.clipboard.writeText(template(issue.number));
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        }
        catch { setCopied(false); }
    }

    return (
        <div className="pr-checklist">
            <h3>Before you open it <span className="meta">{done} of {list.length}</span></h3>
            <ul>
                {list.map((i) => (
                    <li key={i.key}>
                        <label className="check">
                            <input type="checkbox" checked={Boolean(ticks[i.key])} onChange={() => toggle(i.key)} />
                            <span>{i.text}</span>
                        </label>
                    </li>
                ))}
            </ul>
            <details>
                <summary>A description you can paste</summary>
                <pre>{template(issue.number)}</pre>
            </details>
            <button type="button" className="btn btn-secondary btn-sm" onClick={copy}>
                {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />} {copied ? 'Copied' : 'Copy PR description'}
            </button>
        </div>
    );
}
