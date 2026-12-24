const MAX_LABELS = 3;

// GitHub's own colours for its standard labels. Every other label stays neutral: the API doesn't send its colour.
function kindOf(label)
{
    const name = label.toLowerCase().replaceAll('-', ' ');
    if (name === 'good first issue') return 'first';
    if (name === 'help wanted') return 'help';
    return /\bbug\b/.test(name) ? 'bug' : undefined;
}

// Labels the way GitHub shows them. Only the landing page uses these: the feed has quiet tags.
export default function GitHubLabels({ labels })
{
    const more = labels.length - MAX_LABELS;
    return (
        <>
            {labels.slice(0, MAX_LABELS).map((label) => <span key={label} className="gh-label" data-kind={kindOf(label)}>{label}</span>)}
            {more > 0 && <span className="gh-label">+{more}</span>}
        </>
    );
}
