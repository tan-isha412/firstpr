const clean = (p) => p.trim().replace(/^\.?\//, '');   
function checkCitations(explanation,knownPaths,issue)
{
    const seen = new Set();
    const dropped = [];
    const filesToLookAt = [];
    for(const f of explanation.filesToLookAt)
    {
        const cleanP=clean(f.path);
        if(!knownPaths.has(cleanP))
        {
            dropped.push(cleanP);
            continue;
        }
        if (seen.has(cleanP)) continue;                              // same file twice → skip
        seen.add(cleanP);
        filesToLookAt.push({ ...f, path: cleanP });
    }
    const issueText = `${issue.title}\n${issue.body || ''}`;
    const mentionedFiles = explanation.mentionedFiles.filter((p) => issueText.includes(p));
    const PATH_LIKE = /[\w./-]+\.(js|jsx|ts|tsx|py|java|go|rb|rs|c|cpp|cs|php|css|html|json|md)\b/g;
    const suspicious = explanation.firstSteps
        .flatMap((s) => s.match(PATH_LIKE) || [])
        .filter((p) => !knownPaths.has(clean(p)) && !issueText.includes(p));
    return {
        explanation: { ...explanation, filesToLookAt, mentionedFiles },
        report: { dropped, suspicious },
    };
}
// Day 17: file paths in a chat answer that are neither in the indexed code nor in the issue.
// The answer is already streamed, so we can't drop them; the page shows them as "not verified".
// README and CONTRIBUTING are the standard files every project guide points to (and the ones
// FirstPR reads as docs), so naming them is never a made-up path: don't warn about them.
const STANDARD_DOC = /(^|\/)(readme|contributing)\.(md|rst|txt)$/i;
function findUnverifiedPaths(text, knownPaths, issueText)
{
    const PATH_LIKE = /[\w./-]+\.(js|jsx|ts|tsx|py|java|go|rb|rs|c|cpp|cs|php|css|html|json|md)\b/g;
    const found = new Set((text.match(PATH_LIKE) || []).map(clean));
    return [...found].filter((p) => !knownPaths.has(p) && !issueText.includes(p) && !STANDARD_DOC.test(p));
}
module.exports={checkCitations, findUnverifiedPaths};