import { useEffect, useRef, useState } from 'react';
import { apiCall } from '../api';

const CHECK_AGAIN_MS = 60 * 1000;

// Asks GitHub if the issue is still free: when the page opens, and when the reader comes back to the tab.
// found: the last good answer. hidden: a server from before this check existed.
export function useIssueCheck(contributionId, active)
{
    const [found, setFound] = useState(null);
    const [failed, setFailed] = useState(false);
    const [hidden, setHidden] = useState(false);
    const [tries, setTries] = useState(0);
    const askedAt = useRef(0);

    useEffect(() => {
        if (!active) return;
        const controller = new AbortController();
        async function check()
        {
            askedAt.current = Date.now();
            try
            {
                setFound(await apiCall(`/contributions/${contributionId}/check`, { signal: controller.signal }));
                setFailed(false);
            }
            catch (err)
            {
                if (err.name === 'AbortError') return;
                if (err.status === 404) setHidden(true);
                else setFailed(true);
            }
        }
        const comeBack = () => {
            if (document.visibilityState === 'visible' && Date.now() - askedAt.current > CHECK_AGAIN_MS) check();
        };
        check();
        document.addEventListener('visibilitychange', comeBack);
        return () => { controller.abort(); document.removeEventListener('visibilitychange', comeBack); };
    }, [contributionId, active, tries]);

    function again()
    {
        setFound(null);
        setFailed(false);
        setTries((n) => n + 1);
    }
    return { found, failed, hidden, again };
}
