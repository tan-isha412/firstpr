import {createContext,useEffect,useContext,useCallback} from 'react';
import {useState} from 'react';
import {apiCall} from '../api';
import {rememberSignedIn} from '../utils/signIn';
const AuthContext=createContext(null);
export function AuthProvider({children})
{
    const [user,setUser]=useState(null);
    const [ai, setAi] = useState(null);
    const [loading, setLoading] = useState(true);
    const [loggedOut, setLoggedOut] = useState(false);   // left on purpose, so don't ask them to sign in again
    const [unknown, setUnknown] = useState(false);       // the server didn't answer, so signed in or not isn't known
    // Outside the effect, so pages can call it too (e.g. after an AI use, to update the ⚡ count).
    // useCallback keeps it the same function on every render, so pages can list it in useEffect deps.
    const refreshMe = useCallback(async () => {
        try {
        // 8 s: until this answers, the navbar and the landing page don't know what to show
        const data = await apiCall('/auth/me', { timeout: 8000 });
        setUser(data.user);
        setAi(data.ai);
        setUnknown(false);
        rememberSignedIn(true);
        } catch (err) {
        // Only a 401 means signed out. After any other failure, a signed-in user stays signed in.
        setUnknown(err.status !== 401);
        if (err.status === 401) { setUser(null); setAi(null); rememberSignedIn(false); }
        } finally {
        setLoading(false);
        }
    }, []);
    useEffect(() => { refreshMe(); }, [refreshMe]);
    async function logOut()
    {
        await apiCall('/auth/logout',{method:'POST'});
        setLoggedOut(true);
        rememberSignedIn(false);
        setUser(null);
        setAi(null);
    }
    return(
        <AuthContext.Provider value={{user,loading,unknown: unknown && !user,loggedOut,logOut,setUser,ai,refreshMe}}>
            {children}
        </AuthContext.Provider>
    );
}
export function useAuth()
{
    return useContext(AuthContext);
}