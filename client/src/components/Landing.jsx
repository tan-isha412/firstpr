import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronDown, Lock } from 'lucide-react';
import { LANGUAGES } from '../constants';
import LanguageIcon from './LanguageIcon';
import { SAMPLE } from './sampleIssue';
import { NIGHT_TO_BLUE, BLUE_TO_DAWN, DAWN_TO_DAY } from './ridges';
import Hero from './Hero';
import Trail from './Trail';
import Ridge from './Ridge';
import LandingFeed from './LandingFeed';
import UnwrittenPr from './UnwrittenPr';
import Difficulty from './Difficulty';

const NIGHT = '#0a152a';      // --paper of .tone-night, for the browser's own bars

function Stop({ n, title, lede, children })
{
    return (
        <section className="stop" data-n={n} aria-labelledby={`stop-${n}`}>
            <span className="trail-marker" data-stop aria-hidden="true">{n}</span>
            <h2 id={`stop-${n}`}>{title}</h2>
            <p className="stop-lede">{lede}</p>
            {children}
        </section>
    );
}

function Band({ tone, className = '', ridge, children })
{
    return (
        <div className={`band tone-${tone} ${className}`}>
            <div className="band-inner">{children}</div>
            {ridge && <Ridge layers={ridge} />}
        </div>
    );
}

// The signed-out page. It walks the product's own route from night to day, and follows one small issue along it.
// It has its own fixed colours, the same in light and dark mode ("landing" in index.css).
export default function Landing({ askedToSignIn })
{
    useEffect(() => {
        const metas = [...document.querySelectorAll('meta[name="theme-color"]')];
        const before = metas.map((m) => m.content);
        for (const m of metas) m.content = NIGHT;
        return () => metas.forEach((m, i) => { m.content = before[i]; });
    }, []);

    return (
        <div className="landing">
            <Trail>
                <div className="band tone-night">
                    {askedToSignIn && (
                        <div className="band-inner landing-notice">
                            <p className="callout" role="status"><Lock size={18} aria-hidden="true" /> Sign in to open that page. Your saved issues are under My issues.</p>
                        </div>
                    )}
                    <Hero />
                </div>

                <Band tone="night" className="band-find" ridge={NIGHT_TO_BLUE}>
                    <Stop n={1} title="Find an issue worth your time" lede="FirstPR checks the issue and its project first.">
                        <h3 className="live-title">Live good first issues from GitHub: open, unassigned, no linked pull request</h3>
                        <LandingFeed />
                        <div className="find-more">
                            <ul aria-label="Languages">{LANGUAGES.map((l) => <li key={l.value}><Link to={`/issues?lang=${l.value}`}><LanguageIcon language={l.value} /> {l.label}</Link></li>)}</ul>
                            <Link className="btn btn-primary btn-lg" to="/issues">See all issues <ArrowRight size={18} aria-hidden="true" /></Link>
                        </div>
                    </Stop>
                </Band>

                <Band tone="blue" ridge={BLUE_TO_DAWN}>
                    <Stop n={2} title="Understand it before you start" lede="Your AI coach explains the calculator issue in plain words.">
                        <div className="explained tone-day">
                            <div>
                                <h3>What this issue asks</h3>
                                <p className="reading">{SAMPLE.summary}</p>
                                <Difficulty level={SAMPLE.difficulty} />
                            </div>
                            <div>
                                <h3>First steps</h3>
                                <ol className="steps reading">{SAMPLE.firstSteps.map((step) => <li key={step}><span>{step}</span></li>)}</ol>
                            </div>
                        </div>
                    </Stop>
                </Band>

                <Band tone="dawn" ridge={DAWN_TO_DAY}>
                    <Stop n={3} title="Ask what you’d be shy to ask" lede="You get 20 AI uses a day for explanations, hints and questions.">
                        <p className="coach-says you-ask phone-only">You ask</p>
                        <p className="ask">{SAMPLE.question}</p>
                        <div className="answer tone-day">
                            <p className="coach-says">Your AI coach</p>
                            <p>{SAMPLE.answer}</p>
                        </div>
                    </Stop>
                    <Stop n={4} title="Get unstuck, not solved" lede="Three hints. Each one opens only when you ask for it. Try it.">
                        <ol className="hints">
                            {SAMPLE.hints.map(({ gives, text, phone }, i) => (
                                <li key={gives}>
                                    <details>
                                        <summary>
                                            <svg viewBox="0 0 40 40" aria-hidden="true">
                                                <path d="M10 7C18 1 36 4 37 19c1 14-14 19-24 15C2 30 1 14 9 8c4-3 9-4 13-4" />
                                                <text x="19.5" y="26.5" textAnchor="middle">{i + 1}</text>
                                            </svg>
                                            <span>{gives}</span>
                                            <ChevronDown size={20} aria-hidden="true" />
                                        </summary>
                                        {phone && <p className="reading phone-only">{phone}</p>}
                                        <p className={phone ? 'reading wide-only' : 'reading'}>{text}</p>
                                    </details>
                                </li>
                            ))}
                        </ol>
                    </Stop>
                </Band>

                <Band tone="day" className="band-merge">
                    <Stop n={5} title="Merge a fix you wrote yourself" lede="A pull request offers your change to the project. FirstPR follows it until it’s merged.">
                        <UnwrittenPr />
                    </Stop>
                </Band>
            </Trail>
        </div>
    );
}
