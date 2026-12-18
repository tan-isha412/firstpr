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
module.exports={checkCitations};