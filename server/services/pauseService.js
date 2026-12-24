// Reading repos stops for the rest of Gemini's day when a daily limit is used up. The worker saves the
// pause here and the API shows it, so nobody waits for "a few minutes" that are really many hours.
const WorkerState = require('../models/WorkerState');

const california = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' });
const geminiDay = (at = new Date()) => california.format(at);       // "YYYY-MM-DD"

// The next midnight in California: 08:00 UTC in winter, 07:00 UTC in summer (13:30 or 12:30 in India).
function nextGeminiReset(now = new Date())
{
    const [y, m, d] = geminiDay(now).split('-').map(Number);
    const summer = new Date(Date.UTC(y, m - 1, d + 1, 7));
    return geminiDay(summer) !== geminiDay(now) ? summer : new Date(Date.UTC(y, m - 1, d + 1, 8));
}

// Never throws: the worker must keep running when this write fails.
async function savePause(until, reason)
{
    try { await WorkerState.updateOne({ name: 'worker' }, { pausedUntil: until, reason }, { upsert: true }); }
    catch (err) { console.warn('pause not saved:', err.message); }
}
const clearPause = () => savePause(null, null);

// { until, reason }, or undefined when the worker isn't paused
async function currentPause()
{
    const s = await WorkerState.findOne({ name: 'worker', pausedUntil: { $gt: new Date() } }).lean();
    return s ? { until: s.pausedUntil, reason: s.reason } : undefined;
}
module.exports = { geminiDay, nextGeminiReset, savePause, clearPause, currentPause };
