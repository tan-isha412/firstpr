import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

const SITE = 'https://firstpr-peach.vercel.app';      // also in index.html, public/robots.txt and public/sitemap.xml
const tag = document.querySelector('meta[name="description"]');
const HOME = tag?.content;      // from index.html

// The pages for search engines, each with the text that Google can show under its title.
const PAGES = {
    '/': HOME,
    '/issues': 'A list of good first issues on GitHub that are free to take, for beginners. Filter by language, and read what an issue means in simple English. No account needed.',
    '/privacy': 'What FirstPR stores about you, what it sends to Google Gemini and GitHub, and how to delete your data.',
};

// Tells search engines what a page is about, and that /issues?lang=python is the same page as /issues.
export default function SearchTags()
{
    const { pathname } = useLocation();
    const text = PAGES[pathname];
    useEffect(() => { if (tag) tag.content = text ?? HOME; }, [text]);
    return text ? <link rel="canonical" href={SITE + pathname} /> : null;
}
