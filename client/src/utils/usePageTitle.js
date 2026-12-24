import { useEffect } from 'react';

const HOME = document.title;      // from index.html

// The browser tab's title while a page is open: "My issues | FirstPR"
export function usePageTitle(title)
{
    useEffect(() => {
        document.title = title ? `${title} | FirstPR` : HOME;
        return () => { document.title = HOME; };
    }, [title]);
}
