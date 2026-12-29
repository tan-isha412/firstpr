import { startSignIn } from '../utils/signIn';

// The FirstPR mark: a start point, a dashed trail, and the destination marker.
export function BrandMark({ size = 24 })
{
    return (
        <svg className="brand-mark" width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="5" cy="19" r="2.5" fill="currentColor" />
            <path d="M7.5 18c5-1 3.5-8.5 8-10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray="0.5 3.5" />
            <circle className="dest" cx="18.5" cy="6.5" r="3.5" />
        </svg>
    );
}

// GitHub's mark (from Primer Octicons, MIT). Brand icons are not in lucide.
export function GitHubMark({ size = 16 })
{
    return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z" />
        </svg>
    );
}

// issue: saved after the sign-in (see startSignIn)
export function SignInButton({ size = 'md', issue, children = 'Sign in with GitHub' })
{
    return (
        <a className={`btn btn-primary${size === 'lg' ? ' btn-lg' : size === 'sm' ? ' btn-sm' : ''}`} href="/api/auth/github" onClick={() => startSignIn(issue)}>
            <GitHubMark size={size === 'lg' ? 18 : 16} />
            {children}
        </a>
    );
}
