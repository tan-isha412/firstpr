import { useState } from 'react';

// What the reader marked as done on one saved issue ("I commented", the steps, the pull request checks).
// Kept in this browser only (localStorage, per saved issue).
const storageKey = (id) => `firstpr:checklist:${id}`;
export function loadTicks(id)
{
    try { return JSON.parse(localStorage.getItem(storageKey(id))) ?? {}; }
    catch { return {}; }
}

// change({ comment: true, ready: false }) sets those and keeps the others
export function useChecklist(id)
{
    const [ticks, setTicks] = useState(() => loadTicks(id));

    function change(changes)
    {
        const next = { ...ticks, ...changes };
        setTicks(next);
        try { localStorage.setItem(storageKey(id), JSON.stringify(next)); } catch { /* private mode: ticks last until reload */ }
    }
    return [ticks, change];
}
