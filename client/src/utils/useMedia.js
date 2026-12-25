import { useSyncExternalStore } from 'react';

// true while the CSS media query matches
export function useMedia(query)
{
    return useSyncExternalStore((changed) => {
        const media = window.matchMedia(query);
        media.addEventListener('change', changed);
        return () => media.removeEventListener('change', changed);
    }, () => window.matchMedia(query).matches);
}
