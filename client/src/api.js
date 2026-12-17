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
