import { useState, useEffect } from 'react';
import { Lock, RotateCcw, Star } from 'lucide-react';
import { apiCall } from '../api';
import { useAuth } from '../context/AuthContext';
import { LANGUAGES } from '../constants';
import IssueCard from '../components/IssueCard';
import Hero from '../components/Hero';
import { SignInButton } from '../components/Brand';

// Smallest repository star count: 10+ by default leaves out empty and throwaway repos
const STAR_OPTIONS = [
    { value: '10', label: '10+' },
    { value: '100', label: '100+' },
    { value: '1000', label: '1k+' },
];

function SkeletonRows()
{
    return (
        <div aria-hidden="true">
            {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="skeleton-row">
                    <span className="skeleton" style={{ width: 140, height: 12 }} />
                    <span className="skeleton" style={{ width: `${60 + ((i * 13) % 30)}%`, height: 18 }} />
                    <span className="skeleton" style={{ width: 180, height: 12 }} />
                </div>
            ))}
        </div>
    );
}

export default function FeedPage()
{
    const { user, loading } = useAuth();
    const userId = user?._id;
    const firstLanguage = user?.languages?.[0];
    const [language, setLanguage] = useState('javascript');
    const [issues, setIssues] = useState([]);
    const [page, setPage] = useState(1);
    const [hasMore, setHasMore] = useState(false);
    const [status, setStatus] = useState('loading');
    const [error, setError] = useState('');
    const [moreError, setMoreError] = useState('');
    const [loadingMore, setLoadingMore] = useState(false);
    const [reload, setReload] = useState(0);
    const [savedIds, setSavedIds] = useState(new Map());   // githubIssueID → this user's saved contribution id
    const [preview, setPreview] = useState(false);          // signed out: the server sends only a few issues
    const [stars, setStars] = useState('10');               // smallest repo star count shown: 10 (default), 100, 1000
    const [hideClaimed, setHideClaimed] = useState(false);  // leave out issues someone recently asked to work on
    const [hideQuiet, setHideQuiet] = useState(false);      // leave out repos where nobody has merged a PR in 4 months
    const filters = `&stars=${stars}${hideClaimed ? '&hideClaimed=1' : ''}${hideQuiet ? '&hideQuiet=1' : ''}`;

    // When the user is known, start on their first preferred language
    useEffect(() => {
        if (firstLanguage)
            setLanguage(firstLanguage);
    }, [firstLanguage]);

    // Logged in → fetch their saved issues once, so those rows show "Saved"
    useEffect(() => {
        if (!userId)
        {
            setSavedIds(new Map());
            return;
        }
        const controller = new AbortController();
        apiCall('/contributions', { signal: controller.signal })
            .then((list) => setSavedIds(new Map(list.map((c) => [c.issue?.githubIssueID, c._id]))))
            .catch(() => {});   // the feed still works without this
        return () => controller.abort();
    }, [userId]);

    // Waits for sign-in to be known, and loads again when it changes (signing out shows the preview).
    useEffect(() => {
        if (loading) return;
        const controller = new AbortController();
        async function load()
        {
            setStatus('loading');
            setMoreError('');
            try
            {
                const data = await apiCall(`/issues/feed?language=${language}&page=1${filters}`, { signal: controller.signal });
                setIssues(data.issues);
                setPage(1);
                setHasMore(data.hasMore);
                setPreview(Boolean(data.preview));
                setStatus('ready');
            }
            catch (err)
            {
                if (err.name === 'AbortError') return;
                setError(err.message);
                setStatus('error');
            }
        }
        load();
        return () => controller.abort();
    }, [language, filters, reload, loading, userId]);

    async function getMorePage()
    {
        const next = page + 1;
        setLoadingMore(true);
        setMoreError('');
        try
        {
            const data = await apiCall(`/issues/feed?language=${language}&page=${next}${filters}`);
            setIssues((prev) => [...prev, ...data.issues.filter((i) => !prev.some((p) => p.githubIssueID === i.githubIssueID))]);
            setHasMore(data.hasMore);
            setPage(next);
        }
        catch (err)
        {
            setMoreError(err.message);   // keep the issues already shown
        }
        finally { setLoadingMore(false); }
    }

    const preferred = new Set(user?.languages ?? []);
    const current = LANGUAGES.find((l) => l.value === language)?.label;
    const signedOut = !loading && !user;
    const Title = signedOut ? 'h2' : 'h1';      // on the landing page the hero has the h1
    return (
        <>
            {signedOut && <Hero />}
            <section id="feed" aria-labelledby="feed-title">
                <div className="page-head">
                    <Title id="feed-title" className="feed-title">Good first issues</Title>
                </div>
                <p className="page-lede">
                    {signedOut
                        ? 'A few from today\'s feed: open, unassigned, no linked pull request.'
                        : 'Open, unassigned, no linked pull request, active in the last 30 days. Issues someone already asked for are marked.'}
                </p>

                {user && (
                    <div className="lang-tabs" role="group" aria-label="Language">
                        {LANGUAGES.map((l) => (
                            <button key={l.value} type="button" className="lang-tab" aria-pressed={language === l.value}
                                    onClick={() => setLanguage(l.value)}>
                                {l.label}
                                {preferred.has(l.value) && <span className="pref-dot" title="One of your languages" />}
                            </button>
                        ))}
                    </div>
                )}
                {user && (
                    <div className="feed-filters">
                        <div className="star-filter" role="group" aria-label="Repository stars">
                            {STAR_OPTIONS.map((o) => (
                                <button key={o.value} type="button" className="filter-chip" aria-pressed={stars === o.value}
                                        onClick={() => setStars(o.value)}>
                                    <Star size={13} aria-hidden="true" /> {o.label}
                                </button>
                            ))}
                        </div>
                        <label className="check">
                            <input type="checkbox" checked={hideClaimed} onChange={(e) => setHideClaimed(e.target.checked)} />
                            Hide issues someone asked for
                        </label>
                        <label className="check">
                            <input type="checkbox" checked={hideQuiet} onChange={(e) => setHideQuiet(e.target.checked)} />
                            Hide quiet repos
                        </label>
                    </div>
                )}

                <div aria-live="polite" aria-busy={status === 'loading'}>
                    {status === 'loading' && <SkeletonRows />}
                    {status === 'error' && (
                        <div className="empty" role="alert">
                            <h3>Couldn't load issues</h3>
                            <p>{error}</p>
                            <button className="btn btn-secondary" onClick={() => setReload((n) => n + 1)}>
                                <RotateCcw size={15} aria-hidden="true" /> Try again
                            </button>
                        </div>
                    )}
                    {status === 'ready' && issues.length === 0 && (
                        <div className="empty">
                            <h3>No free {current} issues right now</h3>
                            <p>{stars !== '10' || hideClaimed || hideQuiet
                                ? 'Nothing matches these filters. Try fewer stars, or turn off a filter.'
                                : 'Everything recent is taken or already has a pull request. Try another language.'}</p>
                        </div>
                    )}
                    {status === 'ready' && issues.length > 0 && (
                        <ul className="issue-list">
                            {issues.map((issue) => (
                                <IssueCard key={issue.githubIssueID} issue={issue} savedId={savedIds.get(issue.githubIssueID)} />
                            ))}
                        </ul>
                    )}
                </div>

                {status === 'ready' && (hasMore || moreError) && (
                    <div className="load-more">
                        <button className="btn btn-secondary" onClick={getMorePage} disabled={loadingMore}>
                            {loadingMore ? 'Loading…' : moreError ? 'Try again' : 'Show more issues'}
                        </button>
                    </div>
                )}
                {moreError && <p className="error-text load-more-error" role="alert">{moreError}</p>}

                {status === 'ready' && preview && (
                    <div className="empty feed-gate">
                        <Lock size={20} aria-hidden="true" />
                        <h3>See every issue, picked for your languages</h3>
                        <p>Sign in to browse the full feed, save issues, and get plain-English explanations, hints and answers while you work.</p>
                        <SignInButton />
                    </div>
                )}
            </section>
        </>
    );
}
