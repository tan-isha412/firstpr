import { Bookmark } from 'lucide-react';
import { startSignIn } from '../utils/signIn';

// Signs in, and FeedPage then saves this issue. quiet: a text link, for the landing page, where the big button leads.
export default function SignInToSave({ issue, quiet })
{
    return (
        <a className={quiet ? 'text-link' : 'btn btn-secondary btn-sm'} href="/api/auth/github"
            aria-label={`Sign in to save: ${issue.title.replaceAll('`', '')}`} onClick={() => startSignIn(issue)}>
            <Bookmark size={15} aria-hidden="true" /> Sign in to save
        </a>
    );
}
