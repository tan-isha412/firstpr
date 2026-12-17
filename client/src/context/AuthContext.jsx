import {createContext,useEffect,useContext,useCallback} from 'react';
import {useState} from 'react';
import {apiCall} from '../api';
const AuthContext=createContext(null);
export function AuthProvider({children})
{
    const [user,setUser]=useState(null);
    const [ai, setAi] = useState(null);
    const [loading, setLoading] = useState(true);
    // Outside the effect, so pages can call it too (e.g. after an AI use, to update the ⚡ count).
    // useCallback keeps it the same function on every render, so pages can list it in useEffect deps.
    const refreshMe = useCallback(async () => {
        try {
        const data = await apiCall('/auth/me');
        setUser(data.user);
        setAi(data.ai);
        } catch (err) {
        if (err.status !== 401) console.error(err);
        setUser(null);
        setAi(null);
        } finally {
        setLoading(false);
        }
    }, []);
    useEffect(() => { refreshMe(); }, [refreshMe]);
    async function logOut()
    {
        await apiCall('/auth/logout',{method:'POST'});
        setUser(null);
        setAi(null);
    }
    return(
        <AuthContext.Provider value={{user,loading,logOut,setUser,ai,refreshMe}}>
            {children}
        </AuthContext.Provider>
    );
}
export function useAuth()
{
    return useContext(AuthContext);
}