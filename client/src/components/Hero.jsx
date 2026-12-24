import { Lock } from 'lucide-react';
import { LANGUAGES } from '../constants';
import { SignInButton } from './Brand';
import IssuePaper from './IssuePaper';
import Pen from './Pen';

const names = LANGUAGES.map((l) => l.label);

export default function Hero()
{
    return (
        <section className="hero band-inner" aria-labelledby="hero-title">
            <div>
                <h1 id="hero-title"><span>Your first</span> <span>pull request,</span> <span data-pen="word">coached.</span></h1>
                <p className="hero-sub">Find a real beginner issue. An AI coach explains it and gives hints. You write the fix.</p>
                <SignInButton size="lg" />
                <p className="hero-note"><Lock size={14} aria-hidden="true" /> Free. FirstPR only reads your public GitHub profile.</p>
                <p className="hero-langs">Issues in {names.slice(0, -1).join(', ')} and {names.at(-1)}.</p>
            </div>
            <IssuePaper />
            <Pen />
        </section>
    );
}
