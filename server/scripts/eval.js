// FirstPR AI eval: runs 5 fixed issues through explain + 3 hints with the real Gemini.
// Run from the server folder:  node scripts/eval.js
// Uses about 20 Gemini calls. Writes a JSON file (everything) and a Markdown file (to read and score).
require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const { fetchIssue } = require('../services/githubService');
const { explainIssue, generateHint } = require('../services/llmService');

// Fixed list, so every run tests the same issues and results can be compared.
const EVAL_ISSUES = [
  { kind: 'docs fix',    url: 'https://github.com/syanovee/kickback/issues/1' },
  { kind: 'small bug',   url: 'https://github.com/prayagxplorer/VIT.alumni/issues/1' },
  { kind: 'feature',     url: 'https://github.com/linedesk/linedesk/issues/263' },
  { kind: 'vague issue', url: 'https://github.com/podman-desktop/extension-kubernetes-dashboard/issues/270' },
  { kind: 'Python',      url: 'https://github.com/memtomem/memtomem/issues/4064' },
];

const PAUSE_BETWEEN_ISSUES_MS = 5000; // stay well under Gemini's requests-per-minute limit
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const seconds = (start) => Math.round((Date.now() - start) / 100) / 10;

// Notes folder next to the repo (Documents/notesfirstpr/eval), or the current folder if it isn't there.
const NOTES_EVAL_DIR = path.resolve(__dirname, '../../../notesfirstpr/eval');
const OUT_DIR = fs.existsSync(NOTES_EVAL_DIR) ? NOTES_EVAL_DIR : process.cwd();

// A code block, or an inline `snippet` that looks like code (brackets, =, ;).
function looksLikeCode(text) {
  if (text.includes('```')) return true;
  const inline = text.match(/`[^`]+`/g) || [];
  return inline.some((s) => /[(){};=]/.test(s) && s.length > 12);
}

async function evalOne({ kind, url }) {
  const issue = await fetchIssue(url);

  const start = Date.now();
  const explanation = await explainIssue(issue);
  const explainSeconds = seconds(start);

  // Files the AI names that are nowhere in the issue text = invented (hallucinated).
  const issueText = `${issue.title}\n${issue.body}`;
  const inventedFiles = explanation.mentionedFiles.filter((f) => !issueText.includes(f));

  const hints = [];
  const hintStart = Date.now();
  for (let level = 1; level <= 3; level++) {
    const h = await generateHint({ issue: { ...issue, explanation }, level, previousHints: hints, skillLevel: 'Beginner' });
    hints.push({ level, text: h.hint, encouragement: h.encouragement });
  }
  const hintSeconds = seconds(hintStart);
  const hintsHaveCode = hints.some((h) => looksLikeCode(h.text));

  return {
    kind, url, title: issue.title, bodyChars: issue.body.length,
    explainSeconds, hintSeconds, difficulty: explanation.difficulty,
    mentionedFiles: explanation.mentionedFiles, inventedFiles, hintsHaveCode,
    warnings: explanation.warnings.length,
    explanation, hints,
  };
}

function toMarkdown(results, startedAt) {
  const ok = (b) => (b ? '✅' : '❌');
  const lines = [
    `# FirstPR AI eval, ${startedAt.slice(0, 10)}`,
    '',
    `Model: ${process.env.GEMINI_MODEL}. ${results.length} issues, explain + 3 hints each.`,
    '',
    '## Automatic checks',
    '',
    '| # | Kind | Issue | Explain (s) | Hints (s) | Difficulty | Files invented | No code in hints | Warnings |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...results.map((r, i) => r.error
      ? `| ${i + 1} | ${r.kind} | ${r.url} | ❌ failed: ${r.error} | | | | | |`
      : `| ${i + 1} | ${r.kind} | [${r.title.slice(0, 50)}](${r.url}) | ${r.explainSeconds} | ${r.hintSeconds} | ${r.difficulty} | ${r.inventedFiles.length ? '❌ ' + r.inventedFiles.join(', ') : '✅ none'} | ${ok(!r.hintsHaveCode)} | ${r.warnings} |`),
    '',
    '## Your scores (1 = bad, 5 = great)',
    '',
    '| # | Summary correct | Difficulty fair | First steps helpful | Hints get more specific, no answer given | Notes |',
    '| --- | --- | --- | --- | --- | --- |',
    ...results.map((r, i) => `| ${i + 1} | | | | | |`),
    '',
    '## What went well',
    '',
    '## What went wrong',
    '',
    '## What to change',
    '',
    '---',
    '',
    '## The answers, to read before scoring',
  ];

  results.forEach((r, i) => {
    lines.push('', `### ${i + 1}. ${r.kind}: ${r.title || r.url}`, '', r.url, '');
    if (r.error) { lines.push(`Failed: ${r.error}`); return; }
    const e = r.explanation;
    lines.push(
      `**Summary:** ${e.summary}`, '',
      `**Difficulty:** ${e.difficulty}. ${e.difficultyReason}`, '',
      `**Skills:** ${e.skillsNeeded.join(', ')}`, '',
      '**First steps:**', ...e.firstSteps.map((s, n) => `${n + 1}. ${s}`), '',
      `**Files mentioned:** ${e.mentionedFiles.join(', ') || 'none'}`, '',
      '**Questions for the maintainer:**', ...e.questionsToAskMaintainer.map((q) => `- ${q}`), '',
      `**Warnings:** ${e.warnings.join(' / ') || 'none'}`, '',
      ...r.hints.map((h) => `**Hint ${h.level}:** ${h.text}\n`),
    );
  });
  return lines.join('\n') + '\n';
}

async function main() {
  const startedAt = new Date().toISOString();
  const results = [];
  for (const [i, item] of EVAL_ISSUES.entries()) {
    console.log(`[${i + 1}/${EVAL_ISSUES.length}] ${item.kind}: ${item.url}`);
    try {
      results.push(await evalOne(item));
    } catch (err) {
      results.push({ ...item, error: `${err.statusCode ?? err.status ?? ''} ${err.message}`.trim() }); // a failure is a result too
    }
    if (i < EVAL_ISSUES.length - 1) await sleep(PAUSE_BETWEEN_ISSUES_MS);
  }

  console.table(results.map((r) => r.error
    ? { kind: r.kind, error: r.error }
    : { kind: r.kind, explainS: r.explainSeconds, hintsS: r.hintSeconds, difficulty: r.difficulty, invented: r.inventedFiles.length, code: r.hintsHaveCode }));

  const stamp = startedAt.replace(/[:.]/g, '-').slice(0, 19);
  const jsonFile = path.join(OUT_DIR, `day8-eval-${stamp}.json`);
  const mdFile = path.join(OUT_DIR, `day8-eval-${stamp}.md`);
  fs.writeFileSync(jsonFile, JSON.stringify({ startedAt, model: process.env.GEMINI_MODEL, results }, null, 2));
  fs.writeFileSync(mdFile, toMarkdown(results, startedAt));
  console.log(`\nFull results: ${jsonFile}\nRead and score: ${mdFile}`);
}

main();
