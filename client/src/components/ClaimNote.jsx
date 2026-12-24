import { Hand } from 'lucide-react';
import { timeAgo } from '../utils/timeAgo';

// Someone commented that they want this issue
export default function ClaimNote({ claim })
{
    return (
        <p className="claim-note" data-stale={claim.stale}>
            <Hand size={14} aria-hidden="true" />
            {claim.stale
                ? <>Someone asked to take this {timeAgo(claim.at)}, with no pull request yet. Ask on the issue if they're still on it.</>
                : <>Someone asked to work on this {timeAgo(claim.at)}. Check the comments before you start.</>}
        </p>
    );
}
