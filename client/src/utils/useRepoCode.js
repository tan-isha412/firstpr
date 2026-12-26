import { useEffect, useState } from 'react';
import { apiCall } from '../api';

// Has FirstPR read this repository's code, and which files match this issue?
// status: checking | unknown (the check failed) | not_indexed | queued | indexing | ready | failed
export function useRepoCode(contributionId, repo, refreshMe)
{
    const [status, setStatus] = useState('checking');
    const [info, setInfo] = useState(null);             // the whole status answer (position, source, updating)
    const [files, setFiles] = useState(null);
    const [error, setError] = useState('');
    const [tries, setTries] = useState(0);              // "Try again" after a failed check or search
    const [asking, setAsking] = useState(false);        // "Read the code" was clicked: a second click must not ask again

    function apply(s)
    {
        // pause: today's limit for reading code is used up, so nothing is read until then.
        // Without a pause, a start time in the future means the last try failed and it will try again.
        setInfo({ ...s, retryAt: !s.pause && s.queuedAt && new Date(s.queuedAt) > Date.now() ? s.queuedAt : null });
        if (s.status === 'failed') setError(s.error || 'Could not read this repository');
        setStatus(s.status);
    }

    // 1. Has this repo been read already?
    useEffect(() => {
        if (!repo) return;
        const controller = new AbortController();
        apiCall(`/repos/status?repo=${encodeURIComponent(repo)}`, { signal: controller.signal })
            .then(apply)
            .catch((err) => { if (err.name !== 'AbortError') { setError(err.message); setStatus('unknown'); } });
        return () => controller.abort();
    }, [repo, tries]);

    // 2. While it waits in line or is being read, ask again (every 10 s in line, every 3 s while reading).
    useEffect(() => {
        if (status !== 'queued' && status !== 'indexing') return;
        const timer = setInterval(async () => {
            try
            {
                const s = await apiCall(`/repos/status?repo=${encodeURIComponent(repo)}`);
                apply(s);
                if (s.status === 'failed') refreshMe();          // the 5 AI uses came back: update the meter
            }
            catch (err) { setError(err.message); }
        }, status === 'queued' ? 10000 : 3000);
        return () => clearInterval(timer);
    }, [status, repo, refreshMe]);

    // 3. When the repo is ready: the files for this issue
    useEffect(() => {
        if (status !== 'ready') return;
        const controller = new AbortController();
        apiCall(`/contributions/${contributionId}/files`, { signal: controller.signal })
            .then((r) => setFiles(r.files))
            .catch((err) => { if (err.name !== 'AbortError') setError(err.message); });
        return () => controller.abort();
    }, [status, contributionId, tries]);

    function retry()
    {
        setError('');
        if (status === 'unknown') setStatus('checking');
        setTries((n) => n + 1);
    }

    async function read()
    {
        setError('');
        setAsking(true);
        try
        {
            await apiCall('/repos/index', { method: 'POST', body: JSON.stringify({ repo }) });   // puts a ticket in the queue
            refreshMe();
            apply(await apiCall(`/repos/status?repo=${encodeURIComponent(repo)}`));
        }
        catch (err) { setError(err.message); }
        finally { setAsking(false); }
    }
    return { status, info, files, error, asking, read, retry };
}
