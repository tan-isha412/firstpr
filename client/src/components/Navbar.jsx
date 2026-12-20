import { Link, NavLink } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BrandMark, SignInButton } from './Brand';

// How many AI uses are left today, as a number and a small bar.
function AiMeter({ ai })
{
    const left = Math.max(0, ai.left);
    const low = left <= Math.ceil(ai.limit * 0.2);
    return (
        <span className="ai-meter" data-low={low} title={`${left} of ${ai.limit} AI uses left today. Resets at midnight IST.`}>
            <span className="ai-meter-bar" aria-hidden="true"><span style={{ width: `${(left / ai.limit) * 100}%` }} /></span>
            <span><strong>{left}</strong><span className="long"> AI uses</span> left</span>
        </span>
    );
}

export default function Navbar()
{
    const { user, loading, logOut, ai } = useAuth();

    return (
        <header className="navbar">
            <div className="navbar-inner">
                <Link to="/" className="brand" aria-label="FirstPR home">
                    <BrandMark />
                    <span>FirstPR</span>
                </Link>
                {user && (
                    <nav className="nav-links" aria-label="Main">
                        <NavLink to="/" end>Issues</NavLink>
                        <NavLink to="/my">My issues</NavLink>
                    </nav>
                )}
                <div className="nav-right">
                    {!loading && user && (
                        <>
                            {ai && <AiMeter ai={ai} />}
                            {user.avatarUrl && <img className="avatar" src={user.avatarUrl} alt="" width="28" height="28" />}
                            <span className="user-name">{user.userName}</span>
                            <button className="btn btn-ghost btn-icon" onClick={logOut} title="Log out" aria-label="Log out">
                                <LogOut size={16} />
                            </button>
                        </>
                    )}
                    {!loading && !user && <SignInButton size="sm">Sign in</SignInButton>}
                </div>
            </div>
        </header>
    );
}
