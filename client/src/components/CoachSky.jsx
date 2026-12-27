import { ArrowUpRight, Check } from 'lucide-react';
import { Inline } from '../utils/richText';
import GitHubStatus from './GitHubStatus';
import { NIGHT_TO_BLUE } from './ridges';

export const STOPS = [
    { key: 'saved', label: 'Saved', x: 4, y: 50 },
    { key: 'understand', label: 'Understand', x: 27, y: 36 },
    { key: 'fix', label: 'Fix', x: 50, y: 40 },
    { key: 'review', label: 'Review', x: 73, y: 18 },
    { key: 'merged', label: 'Merged', x: 96, y: 4 },
];
const LOOK_BACK = 'understand';      // the only stop with something to read again
const NEAR = '0 137 35 143 80 159 134 150 222 131 315 147 372 155 416 149 490 128 568 152 613 159 671 132 704 124 764 137 806 154 847 143 905 130 935 136 986 159 1038 147 1115 130 1163 140 1239 150 1313 136 1359 122 1408 137 1440 150';

export function Hills()
{
    return (
        <svg className="coach-hills" viewBox="0 0 1440 170" preserveAspectRatio="none" aria-hidden="true">
            <polygon className="far" points={`${NIGHT_TO_BLUE[0].points} 1440 171 0 171`} />
            <polygon className="near" points={`${NEAR} 1440 171 0 171`} />
        </svg>
    );
}

// One stop. The finished "Understand" opens again, only to read; the real stop then leads back to the work.
function Stop({ mark, label, done, onClick, looking })
{
    const inside = (
        <>
            <span className="dot" aria-hidden="true">{mark}</span>
            <span className="label">{label}</span>
        </>
    );
    if (!onClick) return <>{inside}{done && <span className="visually-hidden">, done</span>}</>;
    return (
        <button type="button" onClick={onClick} aria-pressed={looking} aria-label={`${label}, ${looking === undefined ? 'your step. Go back to it' : 'done. Read it again'}`}>{inside}</button>
    );
}

// Where this issue is on the way to a merge. -1: not on the trail yet. look = { on, open, close } on the Coach page
export function Route({ here, look })
{
    const all = here === STOPS.length - 1;
    return (
        <>
            {here >= 0 && <p className="route-now" aria-hidden="true">Stop {here + 1} of {STOPS.length}: {STOPS[here].label}</p>}
            <div className="coach-route">
                <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                    {STOPS.slice(1).map((to, i) => {
                        const from = STOPS[i];
                        const bend = (to.x - from.x) / 2;
                        return <path key={to.key} data-ahead={i >= here} d={`M${from.x} ${from.y}C${from.x + bend} ${from.y} ${to.x - bend} ${to.y} ${to.x} ${to.y}`} />;
                    })}
                </svg>
                <ol aria-label="Your route">
                    {STOPS.map((s, i) => (
                        <li key={s.key} data-state={i < here ? 'done' : i === here ? 'here' : 'todo'} data-looking={(look?.on && s.key === LOOK_BACK) || undefined} style={{ left: `${s.x}%`, top: `${s.y}%` }} aria-current={i === here ? 'step' : undefined}>
                            <Stop mark={i < here || all ? <Check size={14} strokeWidth={3} /> : i + 1} label={s.label} done={i < here}
                                looking={s.key === LOOK_BACK ? Boolean(look?.on) : undefined}
                                onClick={!look ? undefined : s.key === LOOK_BACK && i < here ? (look.on ? look.close : look.open) : i === here && look.on ? look.close : undefined} />
                        </li>
                    ))}
                </ol>
            </div>
        </>
    );
}

// The top of the Coach page. Its sky gets lighter as the merge gets closer (the colours are in index.css, by data-stop).
export default function CoachSky({ issue, stop, check, pr, checkedAt, inert, look })
{
    return (
        <header className="coach-sky" inert={inert}>
            <Hills />
            <div className="coach-top">
                <p className="coach-where">
                    <span className="mono">{issue.repo} #{issue.number}</span>
                    <a href={issue.url} target="_blank" rel="noopener noreferrer">View on GitHub <ArrowUpRight size={15} aria-hidden="true" /></a>
                </p>
                <h1><Inline text={issue.title} /></h1>
                <GitHubStatus check={check} issue={issue} pr={pr} stop={stop} checkedAt={checkedAt} />
                <Route here={STOPS.findIndex((s) => s.key === stop)} look={look} />
            </div>
        </header>
    );
}
