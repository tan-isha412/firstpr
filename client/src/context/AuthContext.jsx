import {createContext,useEffect,useContext} from 'react';
import {useState} from 'react';
import {apiCall} from '../api';
const AuthContext=createContext(null);
export function AuthProvider({children})
{
    const [user,setUser]=useState(null);
    const [loading, setLoading] = useState(true);
    useEffect(() => {
        async function loadUser() {
            try {
            const data = await apiCall('/auth/me');
            setUser(data.user);
            } catch (err) {
            if (err.status !== 401) console.error(err);
            setUser(null);
            } finally {
            setLoading(false);
            }
        }
        loadUser();
    }, []);
    async function logOut()
    {
        await apiCall('/auth/logout',{method:'POST'});
        setUser(null);
    }
    return(
        <AuthContext.Provider value={{user,loading,logOut,setUser}}>
            {children}
        </AuthContext.Provider>
    );
}
export function useAuth()
{
    return useContext(AuthContext);
}