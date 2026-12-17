import {useState,useEffect} from 'react'
import {apiCall} from '../api'
import {useAuth} from '../context/AuthContext'
import {LANGUAGES} from '../constants'
import IssueCard from '../components/IssueCard'
import Hero from '../components/Hero'
export default function FeedPage()
{
    const { user, loading } = useAuth();
    const [language,setLanguage]=useState('javascript');
    const [issues,setIssues]=useState([]);
    const [page,setPage]=useState(1);
    const [hasMore,setHasMore]=useState(false);
    const [status,setStatus]=useState('loading');
    const [error,setError]=useState('');
    const [loadingMore,setLoadingMore]=useState(false);
    const [savedIds,setSavedIds]=useState(new Set());   // githubIssueIDs this user already saved

    // When the user is known, start on their first preferred language
    useEffect(()=>{
        if(user?.languages?.length)
            setLanguage(user.languages[0]);
    },[user]);

    // Logged in → fetch their saved issues once, so those cards show "Saved ✓"
    useEffect(()=>{
        if(!user)
        {
            setSavedIds(new Set());
            return;
        }
        const controller=new AbortController();
        apiCall('/contributions',{signal:controller.signal})
            .then((list)=>setSavedIds(new Set(list.map((c)=>c.issue?.githubIssueID))))
            .catch(()=>{});   // the feed still works without this
        return ()=>controller.abort();
    },[user]);

    useEffect(()=>{
        const controller=new AbortController();
        async function load()
        {
            setStatus('loading');
            try
            {
                const data=await apiCall(`/issues/feed?language=${language}&page=1`,{
                    signal:controller.signal
                });
                setIssues(data.issues);
                setPage(1);
                setHasMore(data.hasMore);
                setStatus('ready');
            }
            catch(err)
            {
                if(err.name==='AbortError') return;
                setError(err.message);
                setStatus('error');
            }
        }
        load();
        return ()=>controller.abort();
    },[language]);

    async function getMorePage()
    {
        const next = page + 1;
        setLoadingMore(true);
        try
        {
            const data=await apiCall(`/issues/feed?language=${language}&page=${next}`);
            setIssues((prev)=>[...prev,...data.issues]);
            setHasMore(data.hasMore);
            setPage(next);
        }
        catch(err)
        {
            setStatus('error');
            setError(err.message);
        }
        finally { setLoadingMore(false); }
    }

    return(
        <>
        {!loading && !user && <Hero />}
        <section id='feed'>
        <div className="page-head">
            <h2>Good first issues</h2>
            <select value={language} onChange={(e) => setLanguage(e.target.value)}>
                {LANGUAGES.map((l)=>(
                    <option key={l.value} value={l.value}>{l.label}</option>
                ))}
            </select>
        </div>
        <p className="muted">Open, unassigned, no linked PR, active in the last 30 days.</p>
        {status==='loading' && <p>Loading issues...</p>}
        {status==='error' && <p className="error">{error}</p>}
        {status==='ready' && issues.length===0 && <p>No live issues right now</p>}
        {status==='ready' &&
            (
                <ul className="card-list">
                    {issues.map((issue)=>(
                        <IssueCard key={issue.githubIssueID} issue={issue} alreadySaved={savedIds.has(issue.githubIssueID)}/>
                    ))}
                </ul>
            )
        }
        {status === 'ready' && hasMore && (
        <button className="load-more" onClick={getMorePage} disabled={loadingMore}>
            {loadingMore ? 'Loading…' : 'Load more'}
        </button>
        )}
        </section>
        </>
    );
}
