const LEVEL = { easy: 1, medium: 2, hard: 3 };

// Three bars and the word, so the level never depends on the bars alone
export default function Difficulty({ level })
{
    return (
        <span className="difficulty">
            <span className="difficulty-scale" aria-hidden="true">
                {[1, 2, 3].map((n) => <span key={n} className={n <= (LEVEL[level] ?? 2) ? 'on' : undefined} />)}
            </span>
            <strong>{level}</strong>
        </span>
    );
}
