import { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Landing from '../components/Landing';
import { signedInBefore } from '../utils/signIn';
import FeedPage from './FeedPage';

// Someone who signed in on this browser before sees the list's loading rows during the sign-in check, but not for
// longer than this: a sleeping server must not hide the landing page. Everyone else sees the landing page at once.
const LANDING_WAIT_MS = 400;

// "/": the landing page when signed out. Signed in, the list of issues is the start.
export default function HomePage()
{
    const { user, loading } = useAuth();
    const { state, search } = useLocation();
    const [waited, setWaited] = useState(() => !signedInBefore());
    useEffect(() => {
        const timer = setTimeout(() => setWaited(true), LANDING_WAIT_MS);
        return () => clearTimeout(timer);
    }, []);

    if (user) return <Navigate to={`/issues${search}`} replace />;      // with the filters of an old link
    if (loading && !waited) return <FeedPage />;
    return <Landing askedToSignIn={Boolean(state?.signInFor)} />;
}
