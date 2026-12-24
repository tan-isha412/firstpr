import { useState, useEffect } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, RotateCcw, Star } from 'lucide-react';
import { apiCall } from '../api';
import { useAuth } from '../context/AuthContext';
import { LANGUAGES } from '../constants';
import ProjectIssues from '../components/ProjectIssues';
import Landing from '../components/Landing';
import FeedGate from '../components/FeedGate';
import SkeletonRow from '../components/SkeletonRow';
import { rememberFeedSearch } from '../utils/feedSearch';
import { chosenIssue, forgetChosenIssue, signedInBefore } from '../utils/signIn';
import { Inline } from '../utils/richText';
import { usePageTitle } from '../utils/usePageTitle';

// Smallest repository star count: 10+ by default leaves out empty and throwaway repos
const STAR_OPTIONS = [
    { value: '10', label: '10+' },
    { value: '100', label: '100+' },
    { value: '1000', label: '1k+' },
];

// Someone who signed in on this browser before sees the feed's loading rows during the sign-in check, but not for
// longer than this: a sleeping server must not hide the landing page. Everyone else sees the landing page at once.
const LANDING_WAIT_MS = 400;

// The list as projects, in the order the server sent them
function byProject(issues)
{
    const projects = new Map();
    for (const i of issues) projects.set(i.repo, [...(projects.get(i.repo) ?? []), i]);
    return [...projects];
}

// "/" is two pages: the landing page when signed out, the feed when signed in.
export default function FeedPage()
{
    const { user, loading } = useAuth();
    const { state } = useLocation();
    const [waited, setWaited] = useState(() => !signedInBefore());
    useEffect(() => {
        const timer = setTimeout(() => setWaited(true), LANDING_WAIT_MS);
        return () => clearTimeout(timer);
    }, []);

    if (!user && (!loading || waited))
        return <Landing askedToSignIn={Boolean(state?.signInFor)} />;
    return <Feed />;
}

// A filter that lives in the URL. The router can update the URL a moment after the click, so the box keeps its own
// tick and changes at once. It follows the URL when that changes: Back, Reset filters, a shared link.
function FilterCheck({ on, onChange, children })
{
    const [ticked, setTicked] = useState(on);
    const [lastOn, setLastOn] = useState(on);
    if (on !== lastOn)
    {
        setLastOn(on);
        setTicked(on);
    }
    return (
        <label className="check">
            <input type="checkbox" checked={ticked} onChange={(e) => { setTicked(e.target.checked); onChange(e.target.checked); }} />
            {children}
        </label>
    );
}

function Feed()
{
    const { user, loading } = useAuth();
    const userId = user?._id;
    const firstLanguage = user?.languages?.[0];
    const [params, setParams] = useSearchParams();
    const search = params.toString();
    // The URL holds the language and filters, so Back and a reload keep them. Without one: their first language.
    const asked = params.get('lang');
    const language = LANGUAGES.some((l) => l.value === asked) ? asked : firstLanguage ?? 'javascript';
    const [issues, setIssues] = useState([]);
    const [page, setPage] = useState(1);
    const [hasMore, setHasMore] = useState(false);
    const [status, setStatus] = useState('loading');
    const [error, setError] = useState('');
    const [moreError, setMoreError] = useState('');
    const [loadingMore, setLoadingMore] = useState(false);
    const [reload, setReload] = useState(0);
    const [savedIds, setSavedIds] = useState(null);   // githubIssueID → this user's saved contribution id; null until known
    const [chosen, setChosen] = useState(null);       // the issue from "Sign in to save": { title, id } or { title, error }
    const [preview, setPreview] = useState(false);          // the sign-in ran out: the server sends only a few issues
    const stars = STAR_OPTIONS.some((o) => o.value === params.get('stars')) ? params.get('stars') : '10';   // smallest repo star count shown
    const hideClaimed = params.has('hideClaimed');          // leave out issues someone recently asked to work on
    const hideQuiet = params.has('hideQuiet');              // leave out repos where nobody has merged a PR in 4 months
    const filters = `&stars=${stars}${hideClaimed ? '&hideClaimed=1' : ''}${hideQuiet ? '&hideQuiet=1' : ''}`;

    usePageTitle('Good first issues');
    useEffect(() => { rememberFeedSearch(search && `?${search}`); }, [search]);

    // null removes it from the URL. Starts from the address bar, not from params: those can be one click behind.
    function setParam(key, value)
    {
        const next = new URLSearchParams(window.location.search);
        if (value === null) next.delete(key);
        else next.set(key, value);
        setParams(next, { replace: true });
    }

    // Logged in → fetch their saved issues once, so those rows show "Saved"
    useEffect(() => {
        if (!userId)
        {
            setSavedIds(null);
            return;
        }
        const controller = new AbortController();
        async function load()
        {
            // First save the issue they chose on the landing page, so the list below already has it
            const pick = chosenIssue();
            let problem = '';
            if (pick)
                await apiCall('/contributions', { method: 'POST', body: JSON.stringify({ url: pick.url }) })
                    .catch((err) => { if (err.status !== 409) problem = err.message; });      // 409: it's already saved
            if (controller.signal.aborted) return;
            forgetChosenIssue();
            if (problem) setChosen({ ...pick, error: problem });
            const list = await apiCall('/contributions', { signal: controller.signal });
            setSavedIds(new Map(list.map((c) => [c.issue?.githubIssueID, c._id])));
            if (pick && !problem) setChosen({ ...pick, id: list.find((c) => c.issue?.url === pick.url)?._id });
        }
        load().catch(() => {});   // the feed still works without this
        return () => controller.abort();
    }, [userId]);

    // Waits for sign-in to be known, and loads again when it changes.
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

    const projects = byProject(issues);
    const filtered = stars !== '10' || hideClaimed || hideQuiet;
    function resetFilters()
    {
        setParams({ lang: language }, { replace: true });
    }

    // Their languages first, in the order they picked them
    const mine = LANGUAGES.filter((l) => user?.languages?.includes(l.value))
        .sort((a, b) => user.languages.indexOf(a.value) - user.languages.indexOf(b.value));
    const tabs = [...mine, ...LANGUAGES.filter((l) => !mine.includes(l))];
    const current = LANGUAGES.find((l) => l.value === language)?.label;
    return (
        <section id="feed" aria-labelledby="feed-title">
            <div className="page-head">
                <h1 id="feed-title" className="feed-title">Good first issues</h1>
            </div>
            <p className="page-lede">
                Open, unassigned, no linked pull request, active in the last 30 days. Issues someone already asked for are marked.
                {' '}Projects with active maintainers come first. In each project, issues nobody asked for come first, then the newest activity.
            </p>
            {user && (
                <p className="feed-langs">
                    {mine.length > 0 && <span>Your languages come first: {mine.map((l) => l.label).join(', ')}.</span>}
                    <Link className="text-link" to="/my#preferences">{mine.length > 0 ? 'Change languages' : 'Choose your languages'}</Link>
                </p>
            )}
            {chosen && (
                <div className={`callout first-step${chosen.error ? ' callout-error' : ''}`} role={chosen.error ? 'alert' : 'status'}>
                    <div className="callout-body">
                        <strong>{chosen.error ? 'Couldn\'t save the issue you chose' : 'Saved: the issue you chose'}</strong>
                        <span><Inline text={chosen.title} />{chosen.error && <>. {chosen.error}</>}</span>
                        {chosen.error
                            ? <a className="text-link" href={chosen.url} target="_blank" rel="noopener noreferrer">Open it on GitHub <ArrowUpRight size={14} aria-hidden="true" /></a>
                            : <Link className="btn btn-primary btn-sm" to={chosen.id ? `/my/${chosen.id}` : '/my'}>Get started <ArrowRight size={15} aria-hidden="true" /></Link>}
                    </div>
                </div>
            )}
            {savedIds?.size === 0 && !chosen && (
                <div className="callout first-step">
                    <div className="callout-body">
                        <strong>Your first step: save one issue</strong>
                        <span>Look for active maintainers and a title you understand. Then select Get started, and the AI explains the issue and helps you while you work.</span>
                    </div>
                </div>
            )}

            {user && (
                <div className="lang-tabs" role="group" aria-label="Language">
                    {tabs.map((l) => (
                        <button key={l.value} type="button" className="lang-tab" aria-pressed={language === l.value}
                                onClick={() => setParam('lang', l.value)}>
                            {l.label}
                        </button>
                    ))}
                </div>
            )}
            {user && (
                <div className="feed-filters">
                    <div className="star-filter" role="group" aria-labelledby="stars-label">
                        <span id="stars-label" className="filter-label">Repo stars</span>
                        {STAR_OPTIONS.map((o) => (
                            <button key={o.value} type="button" className="filter-chip" aria-pressed={stars === o.value}
                                    onClick={() => setParam('stars', o.value)}>
                                <Star size={13} aria-hidden="true" /> {o.label}
                            </button>
                        ))}
                    </div>
                    <FilterCheck on={hideClaimed} onChange={(on) => setParam('hideClaimed', on ? '1' : null)}>Hide issues someone asked for</FilterCheck>
                    <FilterCheck on={hideQuiet} onChange={(on) => setParam('hideQuiet', on ? '1' : null)}>Hide quiet repos</FilterCheck>
                </div>
            )}

            {/* One short sentence for screen readers, not the whole list */}
            <p className="visually-hidden" role="status">
                {status === 'loading' ? 'Loading issues' : status === 'ready' ? `${projects.length} projects with ${issues.length} ${current} issues` : ''}
            </p>
            <div aria-busy={status === 'loading'}>
                {status === 'loading' && [0, 1, 2, 3, 4].map((i) => <SkeletonRow key={i} width={`${60 + ((i * 13) % 30)}%`} />)}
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
                        <p>{filtered
                            ? 'Nothing matches these filters. Try fewer stars, or turn off a filter.'
                            : 'Everything recent is taken or already has a pull request. Try another language.'}</p>
                        {filtered && <button className="btn btn-secondary" onClick={resetFilters}>Reset filters</button>}
                    </div>
                )}
                {status === 'ready' && issues.length > 0 && (
                    <ul className="project-list">
                        {projects.map(([repo, list]) => (
                            <ProjectIssues key={`${language}${filters}${repo}`} repo={repo} issues={list} savedIds={savedIds} />
                        ))}
                    </ul>
                )}
            </div>

            {status === 'ready' && (hasMore || moreError) && (
                <div className="load-more">
                    <button className="btn btn-secondary" onClick={getMorePage} disabled={loadingMore}>
                        {loadingMore ? 'Loading…' : moreError ? 'Try again' : 'Show more projects'}
                    </button>
                </div>
            )}
            {moreError && <p className="error-text load-more-error" role="alert">{moreError}</p>}

            {status === 'ready' && preview && <FeedGate />}
        </section>
    );
}
