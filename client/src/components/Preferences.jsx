import { useState } from 'react';
import { apiCall } from '../api';
import { useAuth } from '../context/AuthContext';
import { LANGUAGES, SKILL_LEVELS } from '../constants';

// Languages (first one = default feed language) and skill level → PATCH /api/auth/me
export default function Preferences({ onSaved, submitLabel = 'Save preferences' })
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
            setState('saved');
            onSaved?.();
        }
        catch (err)
        {
            setError(err.message);
            setState('error');
        }
    }

    return (
        <form className="prefs" onSubmit={save}>
            <h3>Preferences</h3>
            <fieldset>
                <legend>Languages (the first one ticked opens your feed)</legend>
                {LANGUAGES.map((l) => (
                    <label key={l.value}>
                        <input type="checkbox" checked={languages.includes(l.value)} onChange={() => toggle(l.value)} />
                        {l.label}
                    </label>
                ))}
            </fieldset>
            <label>
                Skill level{' '}
                <select value={skillLevel} onChange={(e) => { setSkillLevel(e.target.value); setState('idle'); }}>
                    {SKILL_LEVELS.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
            </label>
            <button type="submit" disabled={state === 'saving'}>
                {state === 'saving' ? 'Saving…' : submitLabel}
            </button>
            {state === 'saved' && <span className="saved">Saved ✓</span>}
            {state === 'error' && <span className="error">{error}</span>}
        </form>
    );
}
