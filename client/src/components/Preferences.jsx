import { useState } from 'react';
import { Check } from 'lucide-react';
import { apiCall } from '../api';
import { useAuth } from '../context/AuthContext';
import LanguageIcon from './LanguageIcon';
import { rememberFeedSearch } from '../utils/feedSearch';
import { LANGUAGES, SKILL_LEVELS } from '../constants';

const SKILL_HELP = {
    Beginner: 'More explanation, smaller steps.',
    Intermediate: 'Less hand-holding, more pointers.',
    Advanced: 'Short, direct answers.',
};
const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th'];

// Languages (the first one picked opens the feed) and skill level → PATCH /api/auth/me
export default function Preferences({ onSaved, submitLabel = 'Save preferences', note })
{
    const { user, setUser } = useAuth();
    const [languages, setLanguages] = useState(user.languages ?? []);
    const [skillLevel, setSkillLevel] = useState(user.skillLevel ?? 'Beginner');
    const [state, setState] = useState('idle');   // 'idle' | 'saving' | 'saved' | 'error'
    const [error, setError] = useState('');

    function toggle(value)
    {
        setLanguages((prev) => prev.includes(value) ? prev.filter((v) => v !== value) : [...prev, value]);
        setState('idle');
    }

    async function save(e)
    {
        e.preventDefault();   // a form submit would otherwise reload the page
        setState('saving');
        try
        {
            const data = await apiCall('/auth/me', { method: 'PATCH', body: JSON.stringify({ languages, skillLevel }) });
            setUser(data.user);   // the navbar and feed see the change immediately
            rememberFeedSearch('');   // open the feed on the new first language
            setState('saved');
            onSaved?.();
        }
        catch (err)
        {
            setError(err.message);
            setState('error');
        }
    }

    const first = LANGUAGES.find((l) => l.value === languages[0]);
    return (
        <form className="prefs" onSubmit={save}>
            <fieldset className="field">
                <legend>Languages you can read</legend>
                <p className="hint">{first ? `Your feed opens on ${first.label}.` : 'Pick one or more. Your feed opens on the first one, or on JavaScript if you pick none.'}</p>
                <div className="choice-row">
                    {LANGUAGES.map((l) => {
                        const index = languages.indexOf(l.value);
                        return (
                            <button key={l.value} type="button" className="choice" aria-pressed={index !== -1} onClick={() => toggle(l.value)}>
                                <LanguageIcon language={l.value} />
                                {l.label}
                                {index !== -1 && <Check size={14} aria-hidden="true" />}
                                {index !== -1 && languages.length > 1 && <span className="order">{ORDINALS[index]}</span>}
                            </button>
                        );
                    })}
                </div>
            </fieldset>
            <fieldset className="field">
                <legend>How much help do you want?</legend>
                <p className="hint">This sets how the coach explains, gives hints and answers.</p>
                <div className="help-levels">
                    {SKILL_LEVELS.map((s) => (
                        <label key={s}>
                            <input type="radio" name="skill" value={s} checked={skillLevel === s}
                                   onChange={() => { setSkillLevel(s); setState('idle'); }} />
                            <span><strong>{s}</strong><small>{SKILL_HELP[s]}</small></span>
                        </label>
                    ))}
                </div>
            </fieldset>
            <div className="prefs-actions">
                <button className="btn btn-primary" type="submit" disabled={state === 'saving'}>
                    {state === 'saving' ? 'Saving…' : submitLabel}
                </button>
                {note && state !== 'error' && <span className="hint">{note}</span>}
                {state === 'saved' && <span className="success-text" role="status">Saved</span>}
                {state === 'error' && <span className="error-text" role="alert">{error}</span>}
            </div>
        </form>
    );
}
