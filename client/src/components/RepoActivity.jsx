import { ACTIVITY } from '../utils/issueFacts';
import { timeAgo } from '../utils/timeAgo';

function tip(a)
{
    const parts = [ACTIVITY[a.level].tip];
    if (a.recentMerged) parts.push(`${a.outsideMerged} of the last ${a.recentMerged} merges were from outside contributors`);
    return parts.join(', ');
}

// Are the people who run this project merging pull requests?
export default function RepoActivity({ activity })
{
    return (
        <span className="activity" data-level={activity.level} title={tip(activity)}>
            <span className="activity-dot" aria-hidden="true" /> {ACTIVITY[activity.level].label}{activity.lastMergedAt && `, last merge ${timeAgo(activity.lastMergedAt)}`}
        </span>
    );
}
