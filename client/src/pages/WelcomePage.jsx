import { useNavigate, Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Hills, Route } from '../components/CoachSky';
import Preferences from '../components/Preferences';
import { usePageTitle } from '../utils/usePageTitle';

// The first page after the first sign-in: the trail ahead, and the two choices that the feed and the coach need
export default function WelcomePage()
{
    usePageTitle('Welcome');
    const { user, loading } = useAuth();
    const navigate = useNavigate();
    if (loading) return null;
    if (!user) return <Navigate to="/" replace />;
    return (
        <div className="coach-page welcome-page" data-stop="saved">
            <header className="coach-sky">
                <Hills />
                <div className="coach-top">
                    <h1>Welcome, {user.userName}.</h1>
                    <p className="welcome-lede">This is the trail to your first merged pull request. You write the code, and the coach helps you at each stop.</p>
                    <Route here={-1} />
                </div>
            </header>
            <div className="my-body">
                <div className="sheet pad">
                    <Preferences submitLabel="Show me issues" note="You can change both later in Settings." onSaved={() => navigate('/issues')} />
                </div>
            </div>
        </div>
    );
}
