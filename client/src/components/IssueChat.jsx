import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileCode, RotateCcw, Square, TriangleAlert } from 'lucide-react';
import { apiCall, apiStream } from '../api';
import { useAuth } from '../context/AuthContext';
import { RichText } from '../utils/richText';

const MAX_CHARS = 1000;

// Notes under an answer: why it stopped early, paths we couldn't find in the repository.
function AnswerNotes({ m })
{
    return (
        <>
            {m.stopped === 'code' && (
                <p className="msg-note warn"><TriangleAlert size={14} aria-hidden="true" />Stopped here: FirstPR doesn't write the fix. Ask where to look or what to check instead.</p>
            )}
            {m.stopped === 'user' && <p className="msg-note">You stopped this answer.</p>}
            {m.unverified?.length > 0 && (
                <p className="msg-note warn">
                    <TriangleAlert size={14} aria-hidden="true" />
                    <span>
                        {m.grounded ? 'Not found in the code FirstPR has read: ' : "FirstPR hasn't read this repository's code yet, so it couldn't check: "}
                        {m.unverified.map((p, i) => <span key={p}>{i > 0 && ', '}<code>{p}</code></span>)}. Check it exists before relying on it.
                    </span>
                </p>
            )}
        </>
    );
}

// "Ask about this issue" (Day 17): follow-up questions, answers streamed in as they're written.
export default function IssueChat({ contributionId, initial = [], grounded, inReview, noUses })
{
    const { refreshMe } = useAuth();
    const [messages, setMessages] = useState(initial);
    const [draft, setDraft] = useState('');
    const [streaming, setStreaming] = useState(false);
    const [error, setError] = useState('');
    const [announce, setAnnounce] = useState('');
    const stopRef = useRef(null);
    const inputRef = useRef(null);

    function updateLast(change)
    {
        setMessages((prev) => [...prev.slice(0, -1), { ...prev.at(-1), ...change(prev.at(-1)) }]);
    }

    async function ask(question)
    {
        const message = question.trim();
        if (!message || streaming) return;
        setError('');
        setAnnounce('');
        setDraft('');
        setStreaming(true);
        setMessages((prev) => [...prev, { role: 'user', text: message }, { role: 'model', text: '', pending: true }]);
        const controller = new AbortController();
        stopRef.current = controller;
        let failed = null;
        try
        {
            await apiStream(`/contributions/${contributionId}/chat`, {
                body: { message },
                signal: controller.signal,
                onEvent: (e) =>
                {
                    if (e.type === 'start') updateLast(() => ({ grounded: e.grounded }));
                    else if (e.type === 'token') updateLast((m) => ({ text: m.text + e.text }));
                    else if (e.type === 'stopped') updateLast(() => ({ stopped: e.reason }));
                    else if (e.type === 'done') updateLast(() => ({ pending: false, unverified: e.unverified, stopped: e.stopped ?? undefined }));
                    else if (e.type === 'error') failed = e.message;
                },
            });
        }
        catch (err)
        {
            if (err.name === 'AbortError') updateLast(() => ({ pending: false, stopped: 'user' }));
            else failed = err.message;
        }
        finally
        {
            stopRef.current = null;
            setStreaming(false);
            refreshMe();                                   // the AI-uses meter
        }
        if (failed)
        {
            // Drop the empty answer, keep the question in the box so trying again is one click.
            setMessages((prev) => (prev.at(-1)?.text ? prev.map((m, i) => (i === prev.length - 1 ? { ...m, pending: false } : m)) : prev.slice(0, -2)));
            setDraft(message);
            setError(failed);
        }
        else
        {
            updateLast(() => ({ pending: false }));
            setAnnounce('Answer ready');
        }
        inputRef.current?.focus();
    }

    async function clear()
    {
        if (!window.confirm('Start a new conversation? This one is deleted.')) return;
        try
        {
            await apiCall(`/contributions/${contributionId}/chat`, { method: 'DELETE' });
            setMessages([]);
            setError('');
        }
        catch (err)
        {
            setError(err.message);
        }
    }

    function onKeyDown(e)
    {
        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing)
        {
            e.preventDefault();
            if (!noUses) ask(draft);
        }
    }

    return (
        <section className="chat" aria-labelledby="chat-title">
            <h3 id="chat-title"><label htmlFor="chat-input">Ask about {inReview ? 'a review comment' : 'this issue'}</label></h3>
            {messages.length > 0 && (
                <ol className="chat-log" aria-label="Conversation">
                    {messages.map((m, i) => (
                        <li key={i} className={`msg msg-${m.role}`}>
                            <span className="msg-who">
                                {m.role === 'user' ? 'You' : 'Your coach'}
                                {m.role === 'model' && m.grounded && <span className="provenance" data-grounded="true"><FileCode size={12} aria-hidden="true" /> read the code</span>}
                            </span>
                            {m.role === 'user'
                                ? <p className="msg-text">{m.text}</p>
                                : (
                                    <div className="msg-text reading">
                                        {m.text
                                            ? <RichText text={m.text}>{m.pending && <span className="caret" aria-hidden="true" />}</RichText>
                                            : m.pending && <p className="muted">Reading the issue{grounded ? ' and the code' : ''}…<span className="caret" aria-hidden="true" /></p>}
                                    </div>
                                )}
                            {m.role === 'model' && !m.pending && <AnswerNotes m={m} />}
                        </li>
                    ))}
                </ol>
            )}

            {error && <p className="coach-err" role="alert">{error}</p>}
            <p className="visually-hidden" role="status">{announce}</p>

            <form className="ask-coach" onSubmit={(e) => { e.preventDefault(); if (!noUses) ask(draft); }}>
                <textarea
                    id="chat-input"
                    ref={inputRef}
                    rows={2}
                    maxLength={MAX_CHARS}
                    value={draft}
                    placeholder={inReview ? 'What does “rebase” mean?' : 'How do I run only one test?'}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={onKeyDown}
                />
                {draft.length > MAX_CHARS * 0.8 && <span className="meta">{MAX_CHARS - draft.length} characters left</span>}
                {streaming
                    ? <button type="button" className="btn btn-secondary" onClick={() => stopRef.current?.abort()}><Square size={12} fill="currentColor" aria-hidden="true" /> Stop</button>
                    : <button type="submit" className="btn btn-secondary" disabled={!draft.trim() || noUses}>Ask <span className="cost">1 AI use</span></button>}
                {messages.length > 0 && !streaming && (
                    <button type="button" className="quiet-link" onClick={clear}><RotateCcw size={14} aria-hidden="true" /> Start a new conversation</button>
                )}
            </form>
            <p className="meta">Questions go to Google's Gemini AI. Leave out anything private. <Link to="/privacy">Privacy</Link></p>
        </section>
    );
}
