import { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { apiCall } from '../api';
import { pickPreview } from '../utils/pickPreview';
import LiveIssue from './LiveIssue';
import SkeletonRow from './SkeletonRow';

// One issue from each, so most students see a language they know
const PREVIEW_LANGUAGES = ['javascript', 'python', 'java'];

// A few live issues for the landing page. Each language loads by itself, so a slow one doesn't hold back the others.
export default function LandingFeed()
{
    const [lists, setLists] = useState({});       // language → its issues; missing = still loading
    const [error, setError] = useState('');       // the last failure; shown only if nothing loaded
    const [reload, setReload] = useState(0);

    useEffect(() => {
        const controller = new AbortController();
        for (const language of PREVIEW_LANGUAGES)
            apiCall(`/issues/feed?language=${language}&page=1&stars=10&preview=1`, { signal: controller.signal })
                .then((data) => data.issues)
                .catch((err) => {
                    if (!controller.signal.aborted) setError(err.message);
                    return [];
                })
                .then((issues) => { if (!controller.signal.aborted) setLists((prev) => ({ ...prev, [language]: issues })); });
        return () => controller.abort();
    }, [reload]);

    function retry()
    {
        setLists({});
        setError('');
        setReload((n) => n + 1);
    }

    const loading = PREVIEW_LANGUAGES.some((l) => !lists[l]);
    const rows = pickPreview(PREVIEW_LANGUAGES.map((l) => lists[l]));
    const nothing = !loading && rows.length === 0;

    return (
        <div aria-busy={loading}>
            <p className="visually-hidden" role="status">{loading ? 'Loading live issues' : nothing ? '' : `${rows.length} live issues shown`}</p>
            {nothing ? (
                <div className="empty" role={error ? 'alert' : undefined}>
                    <h3>{error ? 'Couldn\'t load issues' : 'No free issues right now'}</h3>
                    <p>{error || 'Everything recent is taken or already has a pull request.'}</p>
                    {error && (
                        <button className="btn btn-secondary" onClick={retry}>
                            <RotateCcw size={15} aria-hidden="true" /> Try again
                        </button>
                    )}
                </div>
            ) : (
                <ul className="issue-list">
                    {rows.map((issue, i) => issue
                        ? <LiveIssue key={issue.githubIssueID} issue={issue} />
                        : <li key={`loading-${i}`}><SkeletonRow /></li>)}
                </ul>
            )}
        </div>
    );
}
