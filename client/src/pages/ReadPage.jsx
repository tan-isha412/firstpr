import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, ArrowUpRight, Lock } from 'lucide-react';
import { apiCall } from '../api';
import { useAuth } from '../context/AuthContext';
import { SignInButton } from '../components/Brand';
import { ExplainCard } from '../components/CoachPanel';
import { Hills } from '../components/CoachSky';
import { GitHubIssue } from '../components/CoachTasks';
import { lastFeedSearch } from '../utils/feedSearch';
import { Inline } from '../utils/richText';
import { signedInBefore } from '../utils/signIn';
import { timeAgo } from '../utils/timeAgo';
import { usePageTitle } from '../utils/usePageTitle';

const AllIssues = () => <Link className="quiet-link" to={`/issues${lastFeedSearch()}`}><ArrowLeft size={15} aria-hidden="true" /> All issues</Link>;

// The way from reading to working. Only this part needs an account.
function Start({ issue })
{
    const { user, loading } = useAuth();
    const navigate = useNavigate();
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    async function save()
    {
        setSaving(true);
        setError('');
        try
        {
            const { _id } = await apiCall('/contributions', { method: 'POST', body: JSON.stringify({ url: issue.url }) });
            navigate(`/my/${_id}`);
        }
        catch (err)
        {
            if (err.status === 409) { navigate('/my'); return; }      // already in their list
            setError(err.message);
            setSaving(false);
        }
    }

    return (
        <aside className="sheet pad read-start" aria-labelledby="start-title">
            <h2 id="start-title">Want to fix this one?</h2>
            <p>{user ? 'Save it' : 'Sign in to save it'}, and your AI coach helps you while you work:</p>
            <ul>
                <li>three hints for when you are stuck</li>
                <li>answers to your own questions</li>
                <li>your next step, until the merge</li>
            </ul>
            {user && <button type="button" className="btn btn-primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save and start'} <ArrowRight size={16} aria-hidden="true" /></button>}
            {!user && (!loading || !signedInBefore()) && (
                <>
                    <SignInButton issue={issue} />
                    <p className="meta"><Lock size={14} aria-hidden="true" /> Free. FirstPR only reads your public GitHub profile.</p>
                </>
            )}
            {error && <p className="error-text" role="alert">{error}</p>}
        </aside>
    );
}

// An explanation that somebody already asked for. Everyone can read it: no sign-in, no AI use.
function Read({ id })
{
    const [issue, setIssue] = useState(null);
    const [error, setError] = useState('');
    usePageTitle(issue ? `${issue.repo} #${issue.number}` : 'Explanation');

    useEffect(() => {
        const controller = new AbortController();
        apiCall(`/issues/${id}`, { signal: controller.signal })
            .then(setIssue, (err) => { if (err.name !== 'AbortError') setError(err.message); });
        return () => controller.abort();
    }, [id]);

    if (error)
        return (
            <div className="narrow empty" role="alert">
                <meta name="robots" content="noindex" />
                <h3>Couldn't open this explanation</h3>
                <p>{error}</p>
                <Link className="btn btn-secondary" to="/issues">See all issues</Link>
            </div>
        );
    if (!issue)
        return (
            <div className="coach-page read-page" data-stop="saved" aria-busy="true">
                <div className="coach-sky"><Hills />
                    <div className="coach-top coach-loading">
                        <span className="skeleton" style={{ width: 160, height: 16 }} />
                        <span className="skeleton" style={{ width: '70%', height: 36 }} />
                    </div>
                </div>
                <p className="visually-hidden" role="status">Opening the explanation</p>
            </div>
        );
    const at = issue.explanationMeta?.explainedAt;
    return (
        <div className="coach-page read-page" data-stop="saved">
            <header className="coach-sky">
                <Hills />
                <div className="coach-top">
                    <AllIssues />
                    <p className="coach-where">
                        <span className="mono">{issue.repo} #{issue.number}</span>
                        <a href={issue.url} target="_blank" rel="noopener noreferrer">View on GitHub <ArrowUpRight size={15} aria-hidden="true" /></a>
                    </p>
                    <h1><Inline text={issue.title} /></h1>
                    <p className="read-when">{at && <>Explained {timeAgo(at)}. </>}Look on GitHub if the issue is still free.</p>
                </div>
            </header>
            <div className="coach-cols">
                <div className="work">
                    <ExplainCard issue={issue} explain={{}} />
                    <div className="sheet pad">
                        <h2 className="visually-hidden">The issue on GitHub</h2>
                        <GitHubIssue issue={issue} />
                    </div>
                </div>
                <Start issue={issue} />
            </div>
        </div>
    );
}

export default function ReadPage()
{
    const { id } = useParams();
    return <Read key={id} id={id} />;
}
