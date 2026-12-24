import { Lock } from 'lucide-react';
import { SignInButton } from './Brand';

// The last invitation to sign in. The feed's preview says what signing in adds; the landing page passes its own words.
export default function FeedGate({
    title = 'See every issue, picked for your languages',
    text = 'Sign in to browse the full feed, save issues, and get explanations, hints and answers while you work.',
})
{
    return (
        <div className="feed-gate">
            <div>
                <h3>{title}</h3>
                <p>{text}</p>
            </div>
            <div>
                <SignInButton size="lg" />
                <p className="hero-note"><Lock size={14} aria-hidden="true" /> Free. FirstPR only reads your public GitHub profile.</p>
            </div>
        </div>
    );
}
