import { loadTicks } from './useChecklist';

// Which stop of the trail a step belongs to
export const STOP = { new: 'understand', tell: 'fix', write: 'fix', ready: 'fix', review: 'review', merged: 'merged' };
export const notMine = (number) => `not-pr-${number}`;      // "this isn't my pull request", kept with the ticks

// The one thing to do now. It comes from what is saved on the server, and from what the reader marked as done.
export function stepOf(data, pr, ignored, ticks)
{
    if (data.status === 'merged') return 'merged';
    if (pr || (data.status === 'pr_opened' && !ignored)) return 'review';
    // Another reader's explanation comes with the issue, so it doesn't mean that this reader understood it
    if (data.status === 'saved' && !ticks.understood && ticks.comment === undefined) return 'new';
    // On another device there are no ticks: "working" on the server means they commented
    if (!(ticks.comment ?? data.status === 'working')) return 'tell';
    return ticks.ready ? 'ready' : 'write';
}

// { ignored, pr, step } of one saved issue: the Coach page and My issues must say the same
export function progress(data, ticks = loadTicks(data._id))
{
    const ignored = data.pr?.number && ticks[notMine(data.pr.number)] ? data.pr.number : null;
    const pr = data.pr?.url && !ignored ? data.pr : null;
    return { ignored, pr, step: stepOf(data, pr, ignored, ticks) };
}
