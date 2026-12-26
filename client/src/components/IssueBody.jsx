import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

const outside = { target: '_blank', rel: 'noopener noreferrer nofollow' };
// Where GitHub keeps the pictures that people add to issues. vercel.json (img-src) allows only these too:
// a picture from another site could follow our readers, so it becomes a link.
const GITHUB_PICTURE = /^https:\/\/(?:github\.com|(?:[\w-]+\.)?githubusercontent\.com)\//i;

const attribute = (tag, name) => tag.match(new RegExp(`\\s${name}\\s*=\\s*["']([^"'<>]*)["']`, 'i'))?.[1];

// GitHub writes pictures as <img>, and authors use <details> and <br>. HTML isn't shown (see below), so these
// become Markdown first. Code stays as it is.
function withoutHtml(body)
{
    return body.replace(/\r\n?/g, '\n').split(/(```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]+`)/).map((part, i) => (i % 2 ? part : part
        .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
        .replace(/<img\b[^<>]*>/gi, (tag) => (attribute(tag, 'src') ? `![${(attribute(tag, 'alt') ?? '').replace(/[[\]]/g, '')}](<${attribute(tag, 'src')}>)` : ''))
        .replace(/<summary[^<>]*>([^<]*)<\/summary>/gi, '\n\n**$1**\n\n')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/?(?:details|summary|p|div|span|center|sub|sup|kbd|b|i|strong|em|u|h[1-6])\b[^<>]*>/gi, ''))).join('');
}

const components = {
    a: ({ href, children }) => (href ? <a href={href} {...outside}>{children}</a> : children),
    img: ({ src, alt }) => (GITHUB_PICTURE.test(src ?? '')
        ? <a href={src} {...outside}><img src={src} alt={alt || 'Picture from the issue'} loading="lazy" referrerPolicy="no-referrer" /></a>
        : src ? <a href={src} {...outside}>{alt ? `Picture: ${alt}` : 'Open the picture'}</a> : null),
    // The page has its own headings, so the author's are only bold text to a screen reader's outline
    ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`h${n}`, ({ children }) => <p className="issue-heading" data-level={n}>{children}</p>])),
    pre: ({ children }) => <pre tabIndex={0}>{children}</pre>,
    table: ({ children }) => <div className="issue-table" tabIndex={0}><table>{children}</table></div>,
};

// Everything the author wrote in the issue. react-markdown makes React elements and never puts HTML in the page:
// anybody can write an issue, so its text isn't trusted.
export default function IssueBody({ body, repo, url })
{
    const text = withoutHtml(String(body ?? '')).trim();
    if (!text) return <p>The author wrote only the title. Look at the comments on <a href={url} {...outside}>GitHub</a>.</p>;
    // Links like "docs/setup.md" are about the repository, not about FirstPR
    const address = (link, key) => {
        if (/^https?:\/\//i.test(link)) return link;
        if (/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(link)) return '';
        return `https://github.com/${link.startsWith('/') ? link.slice(1) : `${repo}/${key === 'src' ? 'raw' : 'blob'}/HEAD/${link.replace(/^\.\//, '')}`}`;
    };
    return <Markdown remarkPlugins={[remarkGfm]} skipHtml components={components} urlTransform={address}>{text}</Markdown>;
}
