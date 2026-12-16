const CHUNK_LINES = 60;
const OVERLAP = 10;

function chunkFile(path, text)  
{
    if(text.trim().length==0) return [];
    const lines=text.split('\n');
    let start=0,end=0;
    const res=[];
    while(end<lines.length)
    {
        end=Math.min(start+CHUNK_LINES,lines.length);
        const piece=lines.slice(start,end).join('\n');
        res.push({ path, startLine: start + 1, endLine: end, text: `// File: ${path}\n${piece}` });
        start+=(CHUNK_LINES-OVERLAP);
    }
    return res;
}
module.exports = { chunkFile };