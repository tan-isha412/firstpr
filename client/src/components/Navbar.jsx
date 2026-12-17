import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function Navbar()
{
    const { user, loading, logOut, ai } = useAuth();
    const ele = loading ? null
        : user ? (
            <>
                {ai && <span className="ai-left" title="AI uses left today">⚡ {ai.left}</span>}
                <img src={user.avatarUrl} alt={user.userName} width="28" height="28" />
                <span>{user.userName}</span>
                <button onClick={logOut}>Log out</button>
            </>
        )
        : <a href="/api/auth/github">Sign in using your GitHub account</a>;

    return (
        <nav className="navbar">
            <div>
                <Link to="/">FirstPR</Link>
                {user && <Link to="/my">My issues</Link>}
            </div>
            <div>
                {ele}
            </div>
        </nav>
    );
}