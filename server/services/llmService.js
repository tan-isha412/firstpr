const { GoogleGenAI } = require('@google/genai');
const { z } = require('zod');
const {checkCitations}=require('../utils/citations');
const { SYSTEM_PROMPT, buildUserPrompt } = require('../prompts/explainIssue');
const {HINT_SYSTEM_PROMPT, buildHintPrompt}=require('../prompts/hint');
const { CHAT_SYSTEM_PROMPT } = require('../prompts/chat');
const httpError = require('../utils/httpError');
const { recordUsage } = require('./usageService');
const { findProblems, dropUnknownCommands } = require('../utils/plainLanguage');
const LLM_TIMEOUT_MS=20000;
const RETRYABLE_STATUSES = [429, 500, 503, 504];
const QUOTA_WAIT_MAX_MS = 65000;      // background work waits up to this long when Gemini asks; longer = a daily limit
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// 1. The shape we expect back (the same fields the system prompt describes). hardWords comes first, so the AI
//    finds the simple meanings before it writes the rest.
const IssueExplanationSchema = z.object({
  hardWords: z.array(z.object({ word: z.string(), meaning: z.string() })),
  whatHappens: z.string(),
  whatIsWanted: z.string(),
  parts: z.array(z.string()),
  difficulty: z.enum(['easy', 'medium', 'hard']),
  difficultyReason: z.string(),
  skills: z.array(z.object({ name: z.string(), meaning: z.string() })),
  firstSteps: z.array(z.string()),
  mentionedFiles: z.array(z.string()),
  questionsToAskMaintainer: z.array(z.string()),
  warnings: z.array(z.string()),
  filesToLookAt: z.array(z.object({ path: z.string(), reason: z.string() })),
});
const HintSchema = z.object({
  hint: z.string(),
  steps: z.array(z.string()),       // only rung 3
  encouragement: z.string(),
});
const { $schema: _unusedHintSchema, ...hintJsonSchema}=z.toJSONSchema(HintSchema);
// Convert the zod schema to plain JSON Schema so Gemini can enforce it.
// Gemini doesn't use the "$schema" key, so drop it.
const { $schema, ...responseJsonSchema } = z.toJSONSchema(IssueExplanationSchema);

// 2. Create the client lazily, so the server can still start without a key.
let ai;
function getClient() {
  if (!process.env.GEMINI_API_KEY) {
    throw httpError(500, 'GEMINI_API_KEY is not set');
  }
  if (!ai) ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  return ai;
}

// Asks Gemini for JSON, and returns it only if it has the right shape: never trust LLM output, even with a schema.
async function askForJson(kind, request, Schema, options)
{
  const response = await callGemini(kind, request, options);
  // response.text can be empty (e.g. the response was blocked).
  if (!response.text) throw httpError(502, 'The AI returned an empty response');
  let data;
  try { data = JSON.parse(response.text); }
  catch { throw httpError(502, 'The AI returned invalid JSON'); }
  const result = Schema.safeParse(data);
  if (!result.success) throw httpError(502, 'The AI response was missing or had invalid fields');
  return result.data;
}

// Like askForJson, but an answer with hard language or invented commands goes back to Gemini once.
// The second try is a bonus: if it fails or isn't better, the student gets the first answer.
async function askInPlainLanguage(kind, request, Schema, sources)
{
  const first = await askForJson(kind, request, Schema);
  const { note, score } = findProblems(first, sources);
  if (!note) return first;
  try
  {
    const contents = [
      { role: 'user', parts: [{ text: request.contents }] },
      { role: 'model', parts: [{ text: JSON.stringify(first) }] },
      { role: 'user', parts: [{ text: note }] },
    ];
    const second = await askForJson(kind, { ...request, contents }, Schema, { attempts: 1 });
    return findProblems(second, sources).score <= score ? second : first;
  }
  catch (err)
  {
    console.warn(`${kind}: the second try failed, keeping the first answer:`, err.message);
    return first;
  }
}

// 3. Takes the clean issue object from githubService.fetchIssue()
//    and returns a validated explanation object. No req/res here: services
//    return data or throw errors; the controller sends the response.
async function explainIssue(issue,context=null) 
{
  const prompt = buildUserPrompt(issue,context);
  const e = await askInPlainLanguage('explain', {
    contents: prompt, // the data (changes every request)
    config: {
      systemInstruction: SYSTEM_PROMPT, // the rules (same every request)
      responseMimeType: 'application/json',
      responseJsonSchema, // forces this exact shape
    },
  }, IssueExplanationSchema, prompt);
  return {
    ...e,
    firstSteps: dropUnknownCommands(e.firstSteps, prompt),
    // The fields from before prompt version 3. The hint and chat prompts read them, and so does an old page.
    summary: [e.whatHappens, e.whatIsWanted, ...e.parts].join(' '),
    skillsNeeded: e.skills.map((s) => s.name),
  };
}
async function askForHint(contents) {
    const r = await askInPlainLanguage('hint', {
      contents,
      config:{
        systemInstruction:HINT_SYSTEM_PROMPT,
        responseMimeType:'application/json',
        responseJsonSchema:hintJsonSchema,
        maxOutputTokens:1200
      },
    }, HintSchema, contents);
    // One text, as the database keeps it: the steps are a numbered list, one on each line
    const steps = r.steps.length ? dropUnknownCommands(r.steps, contents) : [];
    return { hint: [r.hint, steps.map((s, i) => `${i + 1}. ${s}`).join('\n')].filter(Boolean).join('\n\n'), encouragement: r.encouragement };
}
const containsCode = (text) => text.includes('```');
async function generateHint({ issue, level, previousHints, skillLevel })
{
  if (![1,2,3].includes(level) || previousHints.length !== level - 1) 
    throw httpError(500, 'Hint level and previous hints do not match');
  const contents=buildHintPrompt({issue,level,previousHints,skillLevel});
  let result=await askForHint(contents);
  if (containsCode(result.hint)) {
       result = await askForHint(contents + '\n\nYour previous answer contained code. Rewrite the hint in plain words only, with no code at all.');
     }
  if (containsCode(result.hint)) throw httpError(502, 'The AI kept writing code, please try again');
  return result; 
}

// How long Gemini asked us to wait in a 429 error ("retryDelay":"55s"), in ms. null if it didn't say.
function retryDelayMs(error)
{
  const m = /retryDelay"?:\s*"(\d+(?:\.\d+)?)s/.exec(String(error.message));
  return m ? Math.ceil(Number(m[1]) * 1000) : null;
}

// Runs any Gemini call with a timeout, up to 3 attempts, and friendly errors.
// makeCall receives an abort signal and must return the SDK's promise.
// Used for text generation (callGemini) and for embeddings (embeddingService).
// options.attempts: fewer attempts, for a call that we can do without.
// options.waitForQuota: on a 429, wait as long as Gemini asks (up to ~65 s) instead of 1-2 s.
//   Only for background work (repo indexing): a user's request can't wait a whole minute.
async function withRetry(makeCall, options = {})
{
  const max = options.attempts ?? 3;
  for(let attempts=1;attempts<=max;attempts++)
  {
    try
    {
      return await makeCall(AbortSignal.timeout(LLM_TIMEOUT_MS));
    }
    catch(error)
    {
      const asked = error.status === 429 && options.waitForQuota ? retryDelayMs(error) : null;
      // Day 23: Gemini asks to wait hours, not seconds: a DAILY limit is used up. Retrying can't help,
      // so say when it resets and let the worker park the job until then (worker.js).
      if (asked > QUOTA_WAIT_MAX_MS)
      {
        const resetAt = new Date(Date.now() + asked);
        throw Object.assign(httpError(503, "Gemini's daily limit for reading code is used up"), { quotaResetAt: resetAt });
      }
      if(RETRYABLE_STATUSES.includes(error.status) && attempts<max)
      {
        if (asked) console.warn(`Gemini quota hit, waiting ${Math.round(asked / 1000) + 1} s as asked`);
        await sleep(asked ? asked + 1000 : 1000 * 2 ** (attempts - 1) + Math.random()*500);
      }
      else
      {
        if (error.statusCode) throw error;
        if (error.name === 'TimeoutError' || error.name === 'AbortError')
          throw httpError(504, 'The AI took too long, try again');
        if(error.status==429 || error.status==503)
          throw httpError(503, 'The AI is busy right now, try again in a minute');
        if ([400, 401, 403, 404].includes(error.status)) 
        {
          console.error('Gemini setup problem:', error.message);
          throw httpError(500, 'AI is not configured correctly');
        }
        throw httpError(502,'The AI service failed');
      }
    }
  }
}

// kind ('explain' | 'hint') is only for the usage log.
async function callGemini(kind, request, options)
{
  const response = await withRetry((signal) => getClient().models.generateContent({
    model:process.env.GEMINI_MODEL,
    contents: request.contents,
    config: {...request.config, abortSignal: signal},
  }), options);
  await recordUsage(kind, response.usageMetadata);
  return response;
}
// Day 17: stream a chat answer piece by piece. Yields text as Gemini produces it.
// signal: aborts the stream (the browser left, Stop was pressed, or the time limit passed).
// withRetry only covers STARTING the stream (429/5xx before any text). Once text has been sent
// to the browser we can't take it back, so a failure mid-stream is not retried.
async function* streamChat({ contents, signal })
{
  const stream = await withRetry(() => getClient().models.generateContentStream({
    model: process.env.GEMINI_MODEL,
    contents,
    config: { systemInstruction: CHAT_SYSTEM_PROMPT, maxOutputTokens: 1024, abortSignal: signal },
  }));
  let usage;                                    // Gemini sends the token counts with the last pieces
  try
  {
    for await (const chunk of stream)
    {
      if (chunk.usageMetadata) usage = chunk.usageMetadata;
      const text = chunk.text;
      if (text) yield text;
    }
  }
  finally
  {
    await recordUsage('chat', usage);           // also when stopped early: the request still counted
  }
}
module.exports = { explainIssue, IssueExplanationSchema ,generateHint ,HintSchema, getClient, withRetry, streamChat};
