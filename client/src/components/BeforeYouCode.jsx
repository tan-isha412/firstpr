import { useState } from 'react';
import { ArrowUpRight, Check, Copy } from 'lucide-react';

const COMMENT = `Hi! I'd like to work on this issue. Is it still free to take?

My plan:
- `;

// The step beginners miss: tell the maintainer first. Shares its tick with the pull request checklist.
export default function BeforeYouCode({ issue, commented, onCommented })
{
    const [copied, setCopied] = useState(false);
    const folder = issue.repo.split('/')[1];
    const branch = `fix-${issue.number}`;
    const commands = `git clone https://github.com/YOUR-USERNAME/${folder}.git
cd ${folder}
git switch -c ${branch}

# after your change
git add .
git commit -m "Describe your change"
git push -u origin ${branch}`;

    async function copy()
    {
        try
        {
            await navigator.clipboard.writeText(COMMENT);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        }
        catch { setCopied(false); }
    }

    return (
        <section aria-labelledby="before-title">
            <div className="section-head"><h2 id="before-title">Before you write code</h2></div>
            <div className="before-code">
                {commented ? (
                    <p className="before-done">
                        <Check size={16} aria-hidden="true" /> You commented on the issue.
                        <button type="button" className="text-link" onClick={onCommented}>Undo</button>
                    </p>
                ) : (
                    <>
                        <p>Comment on the issue first. Then the maintainer knows you're on it, and nobody else starts the same fix. You can start from this, in your own words:</p>
                        <pre>{COMMENT}</pre>
                        <div className="row">
                            <button type="button" className="btn btn-secondary btn-sm" onClick={copy}>
                                {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />} {copied ? 'Copied' : 'Copy comment'}
                            </button>
                            <a className="btn btn-secondary btn-sm" href={issue.url} target="_blank" rel="noopener noreferrer">Open the issue <ArrowUpRight size={14} aria-hidden="true" /></a>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={onCommented}><Check size={14} aria-hidden="true" /> I commented</button>
                        </div>
                    </>
                )}
                <details>
                    <summary>New to forks and branches? The Git steps</summary>
                    <ol className="bullets-num">
                        <li><a className="text-link" href={`https://github.com/${issue.repo}/fork`} target="_blank" rel="noopener noreferrer">Fork the repository</a>. A fork is your own copy on GitHub.</li>
                        <li>Get your copy, make a branch, and push your change:<pre>{commands}</pre></li>
                        <li>Open the <a className="text-link" href={`https://github.com/${issue.repo}/compare`} target="_blank" rel="noopener noreferrer">pull request page</a>, select “compare across forks”, and pick your branch.</li>
                    </ol>
                </details>
            </div>
        </section>
    );
}
