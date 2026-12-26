import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Preferences from '../components/Preferences';
import SignInCheck from '../components/SignInCheck';
import { usePageTitle } from '../utils/usePageTitle';

// /settings: what the feed shows first, and how much the coach explains
export default function SettingsPage()
{
    const { user, loading, loggedOut, unknown } = useAuth();
    usePageTitle('Settings');

    if (loading) return null;
    if (unknown) return <SignInCheck />;
    if (!user) return <Navigate to="/" replace state={{ signInFor: !loggedOut }} />;
    return (
        <div className="settings-page">
            <h1>Settings</h1>
            <Preferences />
            <p className="settings-data">The <Link className="text-link" to="/privacy">privacy page</Link> lists everything that FirstPR keeps about you.</p>
        </div>
    );
}
