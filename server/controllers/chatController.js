// Day 17: "Ask about this issue": follow-up questions answered as a stream (Server-Sent Events).
const Contribution = require('../models/Contribution');
const httpError = require('../utils/httpError');
const { chargeAi, refundAi } = require('../services/quotaService');
const { streamChat } = require('../services/llmService');
const { findUsableIndex, findRelevantChunks, getRepoDocs, getKnownPaths, markUsed } = require('../services/indexService');
const { buildChatContents } = require('../prompts/chat');
const { findUnverifiedPaths } = require('../utils/citations');
const { unknownCommands } = require('../utils/plainLanguage');

const MAX_CHAT = 40;                                             // messages kept per issue (20 questions + answers)
const CHAT_TIMEOUT_MS = Number(process.env.CHAT_TIMEOUT_MS) || 60000;
const FENCE = '```';

// POST /api/contributions/:id/chat   body: { message }   →   text/event-stream
// Each event is one JSON object on a "data:" line:
//   { type: 'start', grounded }          retrieval is done, the answer is coming
//   { type: 'token', text }              the next piece of the answer
//   { type: 'stopped', reason: 'code' }  the answer began a code block, so it was cut there
//   { type: 'done', grounded, stopped, unverified }   finished; unverified = file paths and commands that nothing we read names
//   { type: 'error', message }           it failed (the AI use is refunded if nothing was sent)
async function askAboutIssue(req, res)
{
    const { message } = req.body;
    const c = await Contribution.findOne({ _id: req.params.id, user: req.user._id }).populate('issue');
    if (!c) throw httpError(404, 'Contribution not found');
    if (!c.issue) throw httpError(410, 'This issue is no longer available');

    await chargeAi(req.user._id, 1);                             // before streaming, so a 429 is still a normal JSON error

    // 1. The code and docs related to this question, if the repository has been read.
    let context = null;
    let knownPaths = new Set();
    const index = await findUsableIndex(c.issue.repo);
    await markUsed(index);
    if (index)
    {
        try
        {
            const [chunks, docs, paths] = await Promise.all([
                findRelevantChunks(index.repo, `${message}\n${c.issue.title}`, { limit: 4 }),
                getRepoDocs(index),
                getKnownPaths(index.repo),
            ]);
            context = { chunks, docs };
            knownPaths = paths;
        }
        catch (err)
        {
            console.warn('chat retrieval failed, answering without code:', err.message);
        }
    }
    const grounded = (context?.chunks?.length ?? 0) > 0;
    const contents = buildChatContents({
        issue: c.issue, history: c.chat, question: message, context, skillLevel: req.user.skillLevel,
    });

    // 2. Switch to streaming. From here on errors are events, not HTTP statuses (the 200 is already sent).
    res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',                               // Nginx: pass each piece on at once, don't buffer
    });
    const open = () => !res.writableEnded && !res.destroyed;
    const send = (event) => { if (open()) res.write(`data: ${JSON.stringify(event)}\n\n`); };
    const ping = setInterval(() => { if (open()) res.write(': ping\n\n'); }, 15000);   // a comment line keeps proxies from closing a quiet stream

    const stop = new AbortController();
    let clientLeft = false;
    res.on('close', () => { if (!res.writableFinished) { clientLeft = true; stop.abort(); } });   // Stop pressed or tab closed
    const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(CHAT_TIMEOUT_MS)]);

    send({ type: 'start', grounded });
    let answer = '';
    let stopped = null;
    let errorMessage = null;
    try
    {
        for await (const piece of streamChat({ contents, signal }))
        {
            const next = answer + piece;
            const fence = next.indexOf(FENCE);
            if (fence !== -1)                                    // the no-code rule, enforced while streaming
            {
                const keep = next.slice(answer.length, fence);
                if (keep) send({ type: 'token', text: keep });
                answer = next.slice(0, fence).trimEnd();
                stopped = 'code';
                send({ type: 'stopped', reason: 'code' });
                break;                                           // ends the generator, which ends the Gemini request
            }
            answer = next;
            send({ type: 'token', text: piece });
        }
    }
    catch (err)
    {
        if (clientLeft) stopped = 'user';
        else
        {
            stopped = 'error';
            const timedOut = signal.aborted || err.name === 'TimeoutError' || err.statusCode === 504;
            errorMessage = timedOut ? 'The AI took too long, try again' : (err.statusCode ? err.message : 'The AI service failed');
            if (!err.statusCode && !timedOut) console.error('chat stream failed:', err);
        }
    }
    finally
    {
        clearInterval(ping);
    }

    // Save (or refund) BEFORE the last event, so when the browser hears "done" the answer is
    // already stored and the AI meter it re-reads is already right.
    try
    {
        if (!answer)                                             // nothing came back: give the use back, save nothing
            await refundAi(req.user._id, 1);
        else
            await Contribution.updateOne({ _id: c._id }, {
                $push: { chat: { $each: [
                    { role: 'user', text: message, at: new Date() },
                    { role: 'model', text: answer, grounded, stopped: stopped ?? undefined, at: new Date() },
                ], $slice: -MAX_CHAT } },                        // keep only the newest MAX_CHAT messages
            });
    }
    catch (err)
    {
        console.error('saving chat failed:', err.message);      // the user still gets the answer they already saw
    }

    const issueText = `${c.issue.title}\n${c.issue.body || ''}`;
    const shown = contents.at(-1).parts[0].text;                 // everything the AI was given for this question
    if (errorMessage) send({ type: 'error', message: errorMessage });
    else send({ type: 'done', grounded, stopped, unverified: answer ? [...findUnverifiedPaths(answer, knownPaths, issueText), ...unknownCommands(answer, shown)] : [], refunded: !answer });
    if (open()) res.end();
}

// DELETE /api/contributions/:id/chat   → start the conversation again (free)
async function clearChat(req, res)
{
    const c = await Contribution.findOneAndUpdate(
        { _id: req.params.id, user: req.user._id },
        { $set: { chat: [] } },
        { returnDocument: 'after' });
    if (!c) throw httpError(404, 'Contribution not found');
    res.status(204).end();
}

module.exports = { askAboutIssue, clearChat, MAX_CHAT };
