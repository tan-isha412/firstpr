import { SAMPLE } from './sampleIssue';

// The example's repository name. On a narrow screen it breaks after the slash, not inside a word.
export default function SampleRepo()
{
    return <span className="gh-repo">{SAMPLE.owner}/<wbr />{SAMPLE.name}</span>;
}
