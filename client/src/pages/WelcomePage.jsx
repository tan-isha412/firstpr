import {useAuth} from '../context/AuthContext';
import { useNavigate, Navigate } from 'react-router-dom';
import Preferences from '../components/Preferences';
export default function  WelcomePage()
{
    const { user, loading } = useAuth();
    const navigate = useNavigate();         
    if (loading) return null;
    if (!user) return <Navigate to="/" replace />;
    return(
        <section id='welcome'>
            <div>
                <h1>Welcome, {user.userName} 👋</h1>
                <img src={user.avatarUrl} alt="GitHub Avatar" width="100" height="100" style={{ borderRadius: '50%' }} />
                <p>Pick the languages you know. Your feed starts with the first one.</p>
            </div>
            <div>
                <Preferences submitLabel="Start Exploring!" onSaved={() => navigate('/')} />
            </div>
        </section>
    );
}