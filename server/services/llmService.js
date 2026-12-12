const { GoogleGenAI } = require('@google/genai');
const { z } = require('zod');
const { SYSTEM_PROMPT, buildUserPrompt } = require('../prompts/explainIssue');
const {HINT_SYSTEM_PROMPT, buildHintPrompt}=require('../prompts/hint');
const httpError = require('../utils/httpError');
const LLM_TIMEOUT_MS=20000;
const RETRYABLE_STATUSES = [429, 500, 503, 504];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// 1. The shape we expect back (same 8 fields the system prompt describes).
const IssueExplanationSchema = z.object({
  summary: z.string(),
  difficulty: z.enum(['easy', 'medium', 'hard']),
  difficultyReason: z.string(),
  skillsNeeded: z.array(z.string()),
  firstSteps: z.array(z.string()),
  mentionedFiles: z.array(z.string()),
  questionsToAskMaintainer: z.array(z.string()),
  warnings: z.array(z.string()),
});
const HintSchema = z.object({
  hint: z.string(),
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

// 3. Takes the clean issue object from githubService.fetchIssue()
//    and returns a validated explanation object. No req/res here: services
//    return data or throw errors; the controller sends the response.
async function explainIssue(issue) 
{
  const response = await callGemini({
    model: process.env.GEMINI_MODEL,
    contents: buildUserPrompt(issue), // the data (changes every request)
    config: {
      systemInstruction: SYSTEM_PROMPT, // the rules (same every request)
      responseMimeType: 'application/json',
      responseJsonSchema, // forces this exact shape
    },
  });

  // 4. response.text can be empty (e.g. the response was blocked).
  if (!response.text) {
    throw httpError(502, 'The AI returned an empty response');
  }

  // 5. Parse the JSON text into an object.
  let data;
  try {
    data = JSON.parse(response.text);
  } catch {
    throw httpError(502, 'The AI returned invalid JSON');
  }

  // 6. Validate: never trust LLM output, even with a schema.
  const result = IssueExplanationSchema.safeParse(data);
  if (!result.success) {
    throw httpError(502, 'The AI response was missing or had invalid fields');
  }

  return result.data;
}
async function askForHint(contents) {
    const response=await callGemini({
      model:process.env.GEMINI_MODEL,
      contents,
      config:{
        systemInstruction:HINT_SYSTEM_PROMPT,
        responseMimeType:'application/json',
        responseJsonSchema:hintJsonSchema,
        maxOutputTokens:800
      },
    });
    if (!response.text) {
      throw httpError(502, 'The AI returned an empty response');
    }
    // 5. Parse the JSON text into an object.
    let data;
    try {
      data = JSON.parse(response.text);
    } catch {
      throw httpError(502, 'The AI returned invalid JSON');
    }
    // 6. Validate: never trust LLM output, even with a schema.
    const result = HintSchema.safeParse(data);
    if (!result.success) {
      throw httpError(502, 'The AI response was missing or had invalid fields');
    }
    return result.data;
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

async function callGemini(request)
{
  for(let attempts=1;attempts<=3;attempts++)
  {
    try
    {
      return await getClient().models.generateContent({
        model:process.env.GEMINI_MODEL,
        contents: request.contents,
        config:
        {...request.config,abortSignal: AbortSignal.timeout(LLM_TIMEOUT_MS)}
      });
    }
    catch(error)
    {
      if(RETRYABLE_STATUSES.includes(error.status) && attempts<3)
      {
        await sleep(1000 * 2 ** (attempts - 1) + Math.random()*500);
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
module.exports = { explainIssue, IssueExplanationSchema ,generateHint ,HintSchema};
