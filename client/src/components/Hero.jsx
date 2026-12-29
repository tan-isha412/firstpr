import { Link } from 'react-router-dom';
import { ArrowRight, Lock } from 'lucide-react';
import { SignInButton } from './Brand';
import IssuePaper from './IssuePaper';
import Pen from './Pen';

// All five stops at once, for people who don't scroll
const STOPS = ['Find', 'Understand', 'Ask', 'Get unstuck', 'Merge'];

export default function Hero()
{
    return (
        <section className="hero band-inner" aria-labelledby="hero-title">
            <div>
                <h1 id="hero-title"><span>Your first</span> <span>pull request,</span> <span data-pen="word">coached.</span></h1>
                <p className="hero-sub">
                    <span className="wide-only">Find a real beginner issue. An AI coach explains it and gives hints. You write the fix.</span>
                    <span className="phone-only">Find a real beginner issue. An AI coach explains it. You write the fix.</span>
                </p>
                <div className="hero-actions">
                    <SignInButton size="lg" />
                    <Link className="hero-look" to="/issues">See all issues <ArrowRight size={16} aria-hidden="true" /></Link>
                </div>
                <p className="hero-note"><Lock size={14} aria-hidden="true" /> Free. FirstPR only reads your public GitHub profile.</p>
                <ol className="hero-route" aria-label="How it works">
                    {STOPS.map((s, i) => <li key={s}><a href={`#stop-${i + 1}`}><span aria-hidden="true">{i + 1}</span>{s}</a></li>)}
                </ol>
            </div>
            <IssuePaper />
            <Pen />
        </section>
    );
}
