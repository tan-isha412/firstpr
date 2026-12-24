import { useNavigate, Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Preferences from '../components/Preferences';
import { usePageTitle } from '../utils/usePageTitle';

export default function WelcomePage()
{
    usePageTitle('Welcome');
    const { user, loading } = useAuth();
    const navigate = useNavigate();
    if (loading) return null;
    if (!user) return <Navigate to="/" replace />;
    return (
        <section className="narrow" aria-labelledby="welcome-title">
            <div className="welcome-head">
                {user.avatarUrl && <img className="avatar" src={user.avatarUrl} alt="" width="48" height="48" />}
                <h1 id="welcome-title">Welcome, {user.userName}.</h1>
            </div>
            <p className="welcome-lede">Two quick choices, and your feed is ready. You can change both later on My issues.</p>
            <Preferences submitLabel="Show me issues" onSaved={() => navigate('/')} />
        </section>
    );
}
