export async function apiCall(path, options = {})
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
