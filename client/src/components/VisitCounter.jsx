import { Analytics } from '@vercel/analytics/react';

// Vercel serves the script only on the deployed site. A local run has nothing to count.
const DEPLOYED = import.meta.env.PROD && !['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);

// Vercel gets the page, but not which issue it is, and nothing after ? or #.
function cleanAddress(event)
{
    const url = new URL(event.url);
    const path = url.pathname.replace(/^\/(my|issues)\/[^/]+/, '/$1/[id]');
    return { ...event, url: url.origin + path };
}

// Page visits, without cookies. The privacy page describes this: keep both the same.
export default function VisitCounter()
{
    return DEPLOYED ? <Analytics beforeSend={cleanAddress} /> : null;
}
