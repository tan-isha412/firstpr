import { ArrowDown, Lock } from 'lucide-react';
import { SignInButton } from './Brand';

// The route a first contribution takes. The last stop is the only one in marker orange.
const STOPS = [
    { title: 'Find', text: 'Good first issues with no assignee and no pull request, from real projects. Ones someone already asked for, and repos where nobody reviews pull requests, are flagged.' },
    { title: 'Understand', text: 'An AI reads the issue and the repository: what it asks, how hard it is, and which files to read first.' },
    { title: 'Ask', text: 'Ask the AI follow-up questions. It answers with the repository\'s code in view.' },
    { title: 'Get unstuck', text: 'Three AI hints, from a nudge to a pointer. Never the fix itself.' },
    { title: 'Merge', text: 'Your pull request, tracked on GitHub until it lands.' },
];

export default function Hero()
{
    return (
        <section className="hero" aria-labelledby="hero-title">
            <div>
                <h1 id="hero-title">Your first pull request, <span className="accent">coached.</span></h1>
                <p className="hero-sub">
                    FirstPR finds beginner issues nobody has claimed, explains them in plain English, and answers your
                    questions while you work. You still write every line yourself.
                </p>
                <div className="hero-actions">
                    <SignInButton size="lg" />
                    <a className="text-link" href="#feed">See a few issues <ArrowDown size={16} aria-hidden="true" /></a>
                </div>
                <p className="hero-note"><Lock size={14} aria-hidden="true" /> Free. FirstPR only reads your public GitHub profile.</p>
            </div>
            <ol className="trail" aria-label="How it works">
                {STOPS.map((s, i) => (
                    <li key={s.title} className="trail-stop">
                        <span className="trail-marker" aria-hidden="true">{i + 1}</span>
                        <div>
                            <h3>{s.title}</h3>
                            <p>{s.text}</p>
                        </div>
                    </li>
                ))}
            </ol>
        </section>
    );
}
