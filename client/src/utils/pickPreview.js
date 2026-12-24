const isDocs = (issue) => issue.labels.some((l) => /\bdoc/i.test(l)) || /^docs?\b|\btypo\b|\breadme\b/i.test(issue.title);
const isBest = (issue) => issue?.activity?.level === 'active' && !issue.claim;

// Lower is better: a free issue in an active project, then in a slow (or unknown) one, then an issue that someone
// asked for, then a quiet project. Code goes before documentation, and the feed's own order breaks ties.
const PROJECT = { active: 0, slow: 1, quiet: 3 };
const rank = (issue) => (PROJECT[issue.activity?.level] ?? 1) + (issue.claim ? 2 : 0) + (isDocs(issue) ? 0.5 : 0);

// One issue per language, in order, if that language has a free issue in an active project. lists[i] is undefined
// while it loads. The other rows stay null until everything has loaded, and then get the next best of all languages.
export function pickPreview(lists)
{
    const ranked = lists.map((list) => list && [...list].sort((a, b) => rank(a) - rank(b)));
    const rows = ranked.map((list) => (isBest(list?.[0]) ? list[0] : null));
    if (ranked.some((list) => !list)) return rows;

    const rest = ranked.flat().filter((issue) => !rows.includes(issue)).sort((a, b) => rank(a) - rank(b));
    return rows.map((row) => row ?? rest.shift()).filter(Boolean);
}
