// Two small notes that survive the trip to GitHub and back. Both only help: without storage, everything still works.

// 1. Has someone signed in on this browser? Then the feed's loading rows show while we check, else the landing page.
const SIGNED_IN = 'firstpr.signed-in';
export function rememberSignedIn(yes)
{
    try { if (yes) localStorage.setItem(SIGNED_IN, '1'); else localStorage.removeItem(SIGNED_IN); } catch { /* private mode */ }
}
export function signedInBefore()
{
    try { return localStorage.getItem(SIGNED_IN) === '1'; } catch { return false; }
}

// 2. The issue they chose with "Sign in to save". It's saved when they come back to the feed, in this tab, within an hour.
const CHOSEN = 'firstpr.save-after-sign-in';
const HOUR = 3600e3;
export function startSignIn(issue)
{
    rememberSignedIn(true);
    try
    {
        // The other sign-in buttons pass no issue: forget an older choice
        if (issue) sessionStorage.setItem(CHOSEN, JSON.stringify({ url: issue.url, title: issue.title, at: Date.now() }));
        else sessionStorage.removeItem(CHOSEN);
    }
    catch { /* private mode: they can still save it from the feed */ }
}
export function chosenIssue()
{
    try
    {
        const chosen = JSON.parse(sessionStorage.getItem(CHOSEN));
        return chosen && Date.now() - chosen.at < HOUR ? chosen : null;
    }
    catch { return null; }
}
export function forgetChosenIssue()
{
    try { sessionStorage.removeItem(CHOSEN); } catch { /* private mode */ }
}
