// Checks what the AI wrote before a student sees it: long sentences, formal words, and commands that nobody showed it.
const LIMIT = 15;                        // words in a sentence, as prompts/language.js asks
const TOO_LONG = 18;                     // one sentence over this is enough to ask again
const FORMAL = /\b(currently|ensur\w+|utili[sz]\w+|verif\w+|scenarios?|implement\w*|crucial|leverag\w+|functionalit\w+|refactor\w*|architectur\w+|examin\w+|robust|seamless\w*|facilitat\w+|instrument\w*|intermittent\w*|respective\w*|existing|requires?|modif\w+|navigate|identify)\b/gi;

// Every text a student reads, from an explanation or a hint
const textsOf = (o) => [
    o.whatHappens, o.whatIsWanted, ...(o.parts ?? []), o.difficultyReason,
    ...(o.hardWords ?? []).map((w) => w.meaning), ...(o.skills ?? []).map((s) => s.meaning),
    ...(o.firstSteps ?? []), ...(o.warnings ?? []), ...(o.questionsToAskMaintainer ?? []), ...(o.filesToLookAt ?? []).map((f) => f.reason),
    o.hint, ...(o.steps ?? []), o.encouragement,
].filter(Boolean);
const sentencesOf = (text) => text.replace(/`[^`]*`/g, 'X').split(/(?<=[.!?:])\s+|\n+/).filter((s) => /[a-z]/i.test(s));
const countWords = (s) => s.split(/\s+/).filter((w) => /\w/.test(w)).length;

// Commands in backticks. git is left out: its commands are the same in every project.
const COMMAND = /`((?:\.\/)?(?:npm|npx|pnpm|yarn|bun|node|deno|python3?|pip3?|poetry|uv|pytest|tox|cargo|go|make|cmake|mvnw?|gradlew?|docker|docker-compose|bundle|rake|rails|composer|php|dotnet|swift|flutter|dart)(?: [^`]+)?)`/g;
const oneLine = (s) => s.replace(/\s+/g, ' ');
function unknownCommands(text, sources)
{
    const known = oneLine(sources);
    const isKnown = (command) =>
    {
        if (known.includes(command)) return true;
        // "npm run dev" and "npm dev" name the same script; package.json only has "dev":
        const [, manager, script] = /^(npm|pnpm|yarn|bun) (?:run )?([\w:.-]+)$/.exec(command) ?? [];
        return Boolean(script) && (known.includes(`${manager} ${script}`) || known.includes(`${manager} run ${script}`) || known.includes(`"${script}":`));
    };
    // The name of a tool alone (`node`, `docker`) isn't a command to run
    return [...new Set([...text.matchAll(COMMAND)].map((m) => oneLine(m[1]).trim()))]
        .filter((c) => (c.includes(' ') || /^(pytest|tox|make)$/.test(c)) && !isKnown(c));
}

// What to tell the AI about its answer, or null if the answer is good enough
function findProblems(answer, sources)
{
    const texts = textsOf(answer);
    const long = texts.flatMap(sentencesOf).filter((s) => countWords(s) > LIMIT);
    const formal = [...new Set(texts.flatMap((t) => t.replace(/`[^`]*`/g, '').match(FORMAL) ?? []).map((w) => w.toLowerCase()))];
    const commands = unknownCommands(texts.join('\n'), sources);
    const score = long.length + formal.length + 10 * commands.length;       // an invented command is worse than a long sentence
    const mustRetry = commands.length > 0 || long.length > 2 || formal.length > 3 || long.some((s) => countWords(s) > TOO_LONG);
    if (!mustRetry) return { score, note: null };
    const note = [
        long.length && `These sentences are too long:\n${long.map((s) => `- ${s}`).join('\n')}\nSplit each one into sentences of ${LIMIT} words or fewer, inside the same field or the same list item.`,
        formal.length && `These words are too formal: ${formal.join(', ')}. Use everyday words.`,
        commands.length && `You were not shown these commands: ${commands.join(', ')}. Do not name them. Say in words what to do, or say where the project explains it.`,
        'Write the whole answer again. Keep every fact, and add none.',
    ].filter(Boolean).join('\n\n');
    return { score, note };
}

// The second answer can still name an invented command. A list item with one is left out: no step is better than a wrong step.
function dropUnknownCommands(items, sources)
{
    const good = items.filter((item) => unknownCommands(item, sources).length === 0);
    return good.length ? good : items.map((item) => item.replace(COMMAND, 'the command from the project guide'));
}

module.exports = { findProblems, unknownCommands, dropUnknownCommands };
