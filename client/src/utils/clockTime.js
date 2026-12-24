// "1:30 PM", or "1:30 PM tomorrow" / "1:30 PM on Dec 26" when it isn't today, in the user's own time zone.
// Rounded up to the next minute, so nobody comes back a few seconds too early.
export function clockTime(value, now = new Date())
{
    const at = new Date(Math.ceil(new Date(value).getTime() / 60000) * 60000);
    const time = at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, '\u00a0');     // "1:30" and "PM" stay on one line
    if (at.toDateString() === now.toDateString()) return time;
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    if (at.toDateString() === tomorrow.toDateString()) return `${time} tomorrow`;
    return `${time} on ${at.toLocaleDateString([], { month: 'short', day: 'numeric' })}`;
}
