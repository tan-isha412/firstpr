// Turns AI text into React elements: paragraphs, numbered steps, points, **bold** and `inline code`.
// Never uses dangerouslySetInnerHTML: the text came from a model that read untrusted issue text.
export function Inline({ text })
{
    return String(text).split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g).map((part, i) => {
        if (part.length > 2 && part.startsWith('`') && part.endsWith('`')) return <code key={i}>{part.slice(1, -1)}</code>;
        if (part.length > 4 && part.startsWith('**') && part.endsWith('**')) return <strong key={i}><Inline text={part.slice(2, -2)} /></strong>;
        return part;
    });
}

// "1. Do this. 2. Do that." on one line, as the AI writes its plan, becomes a list of steps
export function toSteps(text)
{
    const steps = [];
    let rest = String(text).trim();
    if (!rest.startsWith('1. ')) return null;
    for (let n = 1; rest; n++)
    {
        rest = rest.slice(`${n}. `.length);
        const next = rest.search(new RegExp(`\\s${n + 1}\\. `));
        steps.push((next < 0 ? rest : rest.slice(0, next)).trim());
        rest = next < 0 ? '' : rest.slice(next).trim();
    }
    return steps.length > 1 ? steps : null;
}

const MARK = /^(\s*)(\d+\.|[-*])\s+(.*)$/;
function blocksOf(text)
{
    const blocks = [];
    let gap = true;
    for (const line of String(text).split('\n'))
    {
        const last = blocks.at(-1);
        const m = MARK.exec(line);
        if (!line.trim()) { gap = true; continue; }
        if (m)
        {
            const type = /\d/.test(m[2]) ? 'ol' : 'ul';
            if (m[1].length >= 2 && last?.items) last.items.at(-1).points.push(m[3]);
            else if (last?.type === type) last.items.push({ text: m[3], points: [] });
            else blocks.push({ type, start: parseInt(m[2], 10) || 1, items: [{ text: m[3], points: [] }] });
        }
        else if (last?.items && !gap) last.items.at(-1).text += ` ${line.trim()}`;
        else if (last?.type === 'p' && !gap) last.text += `\n${line}`;
        else blocks.push({ type: 'p', text: line });
        gap = false;
    }
    return blocks;
}

export function RichText({ text, children })
{
    const blocks = blocksOf(text);
    return blocks.map((b, i) => {
        const end = i === blocks.length - 1 && children;
        if (b.type === 'p') return <p key={i}><Inline text={b.text} />{end}</p>;
        const List = b.type;
        return (
            <List key={i} start={b.type === 'ol' ? b.start : undefined}>
                {b.items.map((it, k) => (
                    <li key={k}><Inline text={it.text} />
                        {it.points.length > 0 && <ul>{it.points.map((p, n) => <li key={n}><Inline text={p} /></li>)}</ul>}
                        {k === b.items.length - 1 && end}
                    </li>
                ))}
            </List>
        );
    });
}
