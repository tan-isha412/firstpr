import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUp, FileCode, RotateCcw, Square, TriangleAlert } from 'lucide-react';
import { apiCall, apiStream } from '../api';
import { useAuth } from '../context/AuthContext';
import { RichText } from '../utils/richText';
import { SUGGESTIONS } from '../constants';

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
export default function IssueChat({ contributionId, initial = [], grounded })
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
            ask(draft);
        }
    }

    return (
        <div className="chat">
            {messages.length > 0 && (
                <ol className="chat-log" aria-label="Conversation">
                    {messages.map((m, i) => (
                        <li key={i} className={`msg msg-${m.role}`}>
                            <span className="msg-who">
                                {m.role === 'user' ? 'You' : 'FirstPR'}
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

            {messages.length === 0 && (
                <p className="meta">Ask one of these, or write your own. Each question uses 1 AI use.</p>
            )}
            {messages.length === 0 && (
                <div className="suggestions" role="group" aria-label="Suggested questions">
                    {SUGGESTIONS.map((s) => (
                        <button key={s} type="button" className="choice" onClick={() => ask(s)} disabled={streaming}>{s}</button>
                    ))}
                </div>
            )}

            {error && <p className="error-text" role="alert">{error}</p>}
            <p className="visually-hidden" role="status">{announce}</p>

            <form className="composer" onSubmit={(e) => { e.preventDefault(); ask(draft); }}>
                <label className="visually-hidden" htmlFor="chat-input">Ask about this issue</label>
                <textarea
                    id="chat-input"
                    ref={inputRef}
                    rows={2}
                    maxLength={MAX_CHARS}
                    value={draft}
                    placeholder="Ask anything about this issue, like what a file does or how to test your change"
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={onKeyDown}
                />
                <div className="composer-foot">
                    <span className="meta">
                        {draft.length > MAX_CHARS * 0.8 ? `${MAX_CHARS - draft.length} characters left` : '1 AI use per question. Shift+Enter for a new line.'}
                    </span>
                    {messages.length > 0 && !streaming && (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={clear}><RotateCcw size={14} aria-hidden="true" /> New</button>
                    )}
                    {streaming
                        ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => stopRef.current?.abort()}><Square size={12} fill="currentColor" aria-hidden="true" /> Stop</button>
                        : <button type="submit" className="btn btn-primary btn-sm" disabled={!draft.trim()}><ArrowUp size={15} aria-hidden="true" /> Ask</button>}
                </div>
            </form>
            <p className="meta">Your questions go to Google's Gemini AI. Leave out anything private. <Link to="/privacy">Privacy</Link></p>
        </div>
    );
}
