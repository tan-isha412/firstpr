export async function apiCall(path, options = {})
{
    try
    {
        const res=await fetch("/api"+path,{ credentials: 'include', ...options, headers: { 'Content-Type': 'application/json', ...options.headers } });
        if(!res.ok)
        {
            const body = await res.json().catch(() => ({}));   // the error body might not be JSON
            const err = new Error(body.message || `Request failed (${res.status})`);
            err.status = res.status;
            throw err;
        }
        if(res.status==204)
            return null;
        return res.json();
    }
    catch(err)
    {
        // A cancelled request, or an HTTP error made above: pass it on untouched.
        if (err.name === 'AbortError' || err.status)
            throw err;
        // Otherwise fetch couldn't reach the server: make a NEW error (the browser's may be read-only).
        const e = new Error("Can't reach FirstPR right now. Check your connection and try again.");
        e.status = 0;
        throw e;
    }
}

// Day 17: POST and read a text/event-stream answer. onEvent gets each parsed event
// ({ type: 'start' | 'token' | 'stopped' | 'done' | 'error', ... }) as it arrives.
// Errors before the stream starts (401, 404, 429, 400) are thrown like apiCall's.
// Pass an AbortController's signal to stop it; that throws an AbortError.
export async function apiStream(path, { body, signal, onEvent })
{
    let res;
    try
    {
        res = await fetch('/api' + path, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
            body: JSON.stringify(body),
            signal,
        });
    }
    catch (err)
    {
        if (err.name === 'AbortError') throw err;
        const e = new Error("Can't reach FirstPR right now. Check your connection and try again.");
        e.status = 0;
        throw e;
    }
    if (!res.ok)
    {
        const data = await res.json().catch(() => ({}));
        const err = new Error(data.message || `Request failed (${res.status})`);
        err.status = res.status;
        throw err;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;)
    {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let end;
        while ((end = buffer.indexOf('\n\n')) !== -1)            // one event = lines up to a blank line
        {
            const frame = buffer.slice(0, end);
            buffer = buffer.slice(end + 2);
            const data = frame.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('');
            if (data) onEvent(JSON.parse(data));                 // lines starting with ":" are keep-alive pings
        }
    }
}
