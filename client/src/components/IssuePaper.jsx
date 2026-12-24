import { CircleDot, Smile } from 'lucide-react';
import { GitHubMark } from './Brand';
import { SAMPLE } from './sampleIssue';
import SampleRepo from './SampleRepo';
import GitHubLabels from './GitHubLabels';

// The example issue the way it looks on GitHub, with the coach's first hint below it.
// Pen.jsx finds the ring and the hint by their data-pen attributes and draws on them.
export default function IssuePaper()
{
    return (
        <div className="paper tone-day" data-trail-from data-pen="paper">
            <p className="gh-where"><GitHubMark /><span><SampleRepo /> <strong>Issue</strong></span></p>
            <p className="gh-title">
                {SAMPLE.title.slice(0, -SAMPLE.wrong.length)}<span className="gh-ring" data-pen="ring">{SAMPLE.wrong}</span> <span className="gh-number">#{SAMPLE.number}</span>
            </p>
            <p className="gh-state">
                <span className="gh-open"><CircleDot size={16} aria-hidden="true" /> Open</span>
                <GitHubLabels labels={SAMPLE.labels} />
            </p>
            <div className="gh-comment">
                <p className="gh-by">
                    {/* a block picture like the ones GitHub gives to accounts with no photo */}
                    <svg viewBox="0 0 7 7" shapeRendering="crispEdges" aria-hidden="true">
                        <path className="gh-face-bg" d="M0 0h7v7H0z" />
                        <path className="gh-face" d="M2 1h1v1H2zM4 1h1v1H4zM1 2h5v1H1zM1 3h1v1H1zM3 3h1v1H3zM5 3h1v1H5zM2 4h3v1H2zM1 5h1v1H1zM5 5h1v1H5z" />
                    </svg>
                    <span><strong>{SAMPLE.owner}</strong> opened 3d ago</span>
                    <span className="gh-owner">Owner</span>
                </p>
                <p className="gh-body">{SAMPLE.body}</p>
                <span className="gh-react" aria-hidden="true"><Smile size={16} /></span>
            </div>
            <div className="first-hint" data-pen="hint">
                <p className="coach-says">First hint from your AI coach</p>
                <p className="first-hint-text" data-pen="hint-text">{SAMPLE.hints[0].text}</p>
            </div>
        </div>
    );
}
