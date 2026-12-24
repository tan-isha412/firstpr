import { GitPullRequest } from 'lucide-react';
import { SAMPLE } from './sampleIssue';
import SampleRepo from './SampleRepo';
import FeedGate from './FeedGate';

// The end of the landing page's route: the pull request for the issue it followed.
// Everything is filled in except the change itself, because that's the reader's part.
export default function UnwrittenPr()
{
    return (
        <div className="unwritten">
            <div className="unwritten-head">
                <GitPullRequest size={20} aria-hidden="true" />
                <div>
                    <h3>Your pull request</h3>
                    <p><SampleRepo /></p>
                </div>
            </div>
            <p className="unwritten-body mono">Fixes #{SAMPLE.number}: {SAMPLE.title}</p>
            <div className="unwritten-diff">
                <ol aria-hidden="true">{[1, 2, 3, 4, 5].map((n) => <li key={n}><span>{n}</span><span>+</span></li>)}</ol>
                <p>You write this part.</p>
            </div>
            <div className="tone-night"><FeedGate title="Ready to write yours?" text="Sign in and pick your first issue. Your AI coach is there when you get stuck." /></div>
        </div>
    );
}
