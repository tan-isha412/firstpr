import { Hills } from './CoachSky';

const STOPS = [
    { key: 'understand', label: 'Understand', x: 10, y: 52 },
    { key: 'fix', label: 'Fix', x: 37, y: 34 },
    { key: 'review', label: 'Review', x: 65, y: 40 },
    { key: 'merged', label: 'Merged', x: 92, y: 8 },
];

// The top of My issues: one trail, with the number of issues at each stop. `here` is the stop of the issue to continue.
export default function MyTrail({ counts, here, titleRef })
{
    const at = STOPS.findIndex((s) => s.key === here);
    return (
        <header className="coach-sky my-sky">
            <Hills />
            <div className="coach-top">
                <h1 ref={titleRef} tabIndex={-1}>My issues</h1>
                <div className="coach-route my-route">
                    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                        {STOPS.slice(1).map((to, i) => {
                            const from = STOPS[i];
                            const bend = (to.x - from.x) / 2;
                            return <path key={to.key} data-ahead={i >= at} d={`M${from.x} ${from.y}C${from.x + bend} ${from.y} ${to.x - bend} ${to.y} ${to.x} ${to.y}`} />;
                        })}
                    </svg>
                    <ol aria-label="Your issues on the trail">
                        {STOPS.map((s) => {
                            const n = counts[s.key] ?? 0;
                            return (
                                <li key={s.key} data-state={n === 0 ? 'none' : s.key === here ? 'here' : 'some'} style={{ left: `${s.x}%`, top: `${s.y}%` }}>
                                    <span className="dot" aria-hidden="true">{n || ''}</span>
                                    <span className="label">{s.label}</span>
                                    <span className="visually-hidden">: {n} {n === 1 ? 'issue' : 'issues'}</span>
                                </li>
                            );
                        })}
                    </ol>
                </div>
            </div>
        </header>
    );
}

// The same four stops, small, for one issue in a list. The text beside it says the same.
export function MiniTrail({ stop })
{
    const at = STOPS.findIndex((s) => s.key === stop);
    return <span className="mini-trail" aria-hidden="true">{STOPS.map((s, i) => <i key={s.key} data-state={i < at ? 'done' : i === at ? 'here' : 'todo'} />)}</span>;
}
