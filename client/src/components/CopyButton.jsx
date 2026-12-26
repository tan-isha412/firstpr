import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';

// Copies the text. With `open`, it opens that page in a new tab after the copy.
export default function CopyButton({ text, open, children, className = 'btn btn-secondary' })
{
    const [state, setState] = useState('');     // '' | 'copied' | 'failed'
    useEffect(() => {
        if (state !== 'copied') return;
        const timer = setTimeout(() => setState(''), 2500);
        return () => clearTimeout(timer);
    }, [state]);

    async function copy()
    {
        try { await navigator.clipboard.writeText(text); }
        catch { setState('failed'); return; }
        setState('copied');
        if (open) window.open(open, '_blank', 'noopener');
    }
    return (
        <>
            <button type="button" className={className} onClick={copy}>
                {state === 'copied' ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />} {state === 'copied' ? 'Copied' : children}
            </button>
            <span className="visually-hidden" role="status">{state === 'copied' ? 'Copied' : ''}</span>
            {state === 'failed' && (
                <p className="coach-err" role="alert">Your browser did not allow the copy. Select the text and copy it yourself.{open && <> Then <a href={open} target="_blank" rel="noopener noreferrer">open GitHub</a>.</>}</p>
            )}
        </>
    );
}
