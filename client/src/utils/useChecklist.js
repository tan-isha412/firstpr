import { useState } from 'react';

// The pull request checklist's ticks, kept in this browser only (localStorage, per saved issue).
const storageKey = (id) => `firstpr:checklist:${id}`;
function loadTicks(id)
{
    try { return JSON.parse(localStorage.getItem(storageKey(id))) ?? {}; }
    catch { return {}; }
}

export function useChecklist(id)
{
    const [ticks, setTicks] = useState(() => loadTicks(id));

    function toggle(key)
    {
        const next = { ...ticks, [key]: !ticks[key] };
        setTicks(next);
        try { localStorage.setItem(storageKey(id), JSON.stringify(next)); } catch { /* private mode: ticks last until reload */ }
    }
    return [ticks, toggle];
}
