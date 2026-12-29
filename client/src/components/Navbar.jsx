import { useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { LogOut, Settings } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { lastFeedSearch } from '../utils/feedSearch';
import { signedInBefore } from '../utils/signIn';
import { BrandMark, SignInButton } from './Brand';

// How many AI uses are left today, as a number and a small bar.
function AiMeter({ ai })
{
    const left = Math.max(0, ai.left);
    const low = left <= Math.ceil(ai.limit * 0.2);
    return (
        <span className="ai-meter" data-low={low} title={`${left} of ${ai.limit} AI uses left today. Resets at midnight IST.`}>
            <span className="ai-meter-bar" aria-hidden="true"><span style={{ width: `${Math.min(1, left / ai.limit) * 100}%` }} /></span>
            <span><strong>{left}</strong> AI<span className="long"> uses</span><span className="left"> left</span>{low && <span className="long">, resets at midnight IST</span>}</span>
        </span>
    );
}

export default function Navbar()
{
    const { user, loading, logOut, ai } = useAuth();
    const ready = user?.onBoarded;      // on /welcome the links would only lead back there
    const [error, setError] = useState('');
    useLocation();      // render again after each navigation, so the Issues link has the feed's latest filters

    async function leave()
    {
        setError('');
        try { await logOut(); }
        catch { setError("Couldn't log out. Try again."); }
    }

    return (
        <header className="navbar" data-signed-in={Boolean(user)}>
            <div className="navbar-inner">
                <Link to="/" className="brand" aria-label="FirstPR home">
                    <BrandMark />
                    <span>FirstPR</span>
                </Link>
                {(!user || ready) && (
                    <nav className="nav-links" aria-label="Main">
                        <NavLink to={`/issues${lastFeedSearch()}`}>Issues</NavLink>
                        {ready && <NavLink to="/my">My issues</NavLink>}
                    </nav>
                )}
                <div className="nav-right">
                    {!loading && user && (
                        <>
                            {ready && ai && <AiMeter ai={ai} />}
                            {ready && (
                                <Link className="user-link" to="/settings" title="Settings" aria-label={`Settings for ${user.userName}`}>
                                    {user.avatarUrl ? <img className="avatar" src={user.avatarUrl} alt="" width="28" height="28" /> : <Settings size={16} aria-hidden="true" />}
                                    <span className="user-name">{user.userName}</span>
                                </Link>
                            )}
                            <button className="btn btn-ghost btn-icon" onClick={leave} title="Log out" aria-label="Log out">
                                <LogOut size={16} />
                            </button>
                        </>
                    )}
                    {/* a new visitor doesn't have to wait for the sign-in check */}
                    {!user && (!loading || !signedInBefore()) && <SignInButton size="sm">Sign in</SignInButton>}
                </div>
            </div>
            {error && <p className="navbar-error error-text" role="alert">{error}</p>}
        </header>
    );
}
