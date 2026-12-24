import { RotateCcw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

// The server didn't answer, so we don't know if this person is signed in. Don't treat them as signed out.
export default function SignInCheck()
{
    const { refreshMe } = useAuth();
    return (
        <div className="callout" role="status">
            <div className="callout-body">
                <strong>Couldn't check if you're signed in</strong>
                <span>FirstPR didn't answer. Your saved issues are safe.</span>
                <button type="button" className="btn btn-secondary btn-sm" style={{ justifySelf: 'start' }} onClick={refreshMe}>
                    <RotateCcw size={14} aria-hidden="true" /> Check again
                </button>
            </div>
        </div>
    );
}
