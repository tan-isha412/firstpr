// Turns AI text into React elements: paragraphs on blank lines, `inline code` as <code>.
// Never uses dangerouslySetInnerHTML: the text came from a model that read untrusted issue text.
export function Inline({ text })
{
    return String(text).split(/(`[^`\n]+`)/g).map((part, i) =>
        part.length > 2 && part.startsWith('`') && part.endsWith('`')
            ? <code key={i}>{part.slice(1, -1)}</code>
            : part
    );
}

export function RichText({ text, children })
{
    const paragraphs = String(text).split(/\n{2,}/);
    return (
        <>
            {paragraphs.map((p, i) => (
                <p key={i}>
                    <Inline text={p} />
                    {i === paragraphs.length - 1 && children}
                </p>
            ))}
        </>
    );
}
