import { useEffect, useRef, useState } from 'react';
import { CircleCheck, LoaderCircle, MessageSquare, TriangleAlert } from 'lucide-react';
import { apiCall } from '../api';
import { timeAgo } from '../utils/timeAgo';
import ClaimNote from './ClaimNote';

const TAKEN = {
    missing: "FirstPR can't find this issue on GitHub any more.",
    closed: 'This issue is closed on GitHub. Pick another one.',
    pull_request: 'Someone else has an open pull request for this issue. Look at it before you start.',
    assigned: 'This issue is assigned to someone else. Ask the maintainer before you start.',
};
const CHECK_AGAIN_MS = 60 * 1000;
const time = (value) => new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

// Asks GitHub if the issue is still free, each time the page opens and when the reader comes back to the tab.
export default function IssueCheck({ contributionId })
{
    const [found, setFound] = useState(null);       // the last good answer
    const [failed, setFailed] = useState(false);
    const [hidden, setHidden] = useState(false);    // a server from before this check existed
    const askedAt = useRef(0);

    useEffect(() => {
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
    }, [contributionId]);

    const count = found?.comments?.count ?? 0;      // other people's comments; an older server doesn't send them
    const comments = `${count} ${count === 1 ? 'comment' : 'comments'}`;
    const last = found?.comments?.lastAt ? `, the last one ${timeAgo(found.comments.lastAt)}` : '';
    if (hidden || (found?.result === 'mine' && !count && !failed)) return null;
    return (
        <div className="issue-check" role="status">
            {failed ? <p>Couldn't check GitHub just now. Look at the issue on GitHub before you start.</p>
                : !found ? <p><LoaderCircle size={14} className="spin" aria-hidden="true" /> Checking GitHub…</p>
                : found.claim ? <ClaimNote claim={found.claim} />
                : TAKEN[found.result] ? <p className="claim-note"><TriangleAlert size={14} aria-hidden="true" /> {TAKEN[found.result]}{count > 0 && ` It has ${comments}.`}</p>
                : count > 0 ? <p className="claim-note"><MessageSquare size={14} aria-hidden="true" /> This issue has {comments} on GitHub{last}. Read {count === 1 ? 'it' : 'them'} before you start.</p>
                : <p><CircleCheck size={14} aria-hidden="true" /> Still open, and FirstPR found nobody else on it. Checked at {time(found.checkedAt)}.</p>}
        </div>
    );
}
