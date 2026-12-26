import { useEffect, useRef, useState } from 'react';
import { Ellipsis } from 'lucide-react';

// The actions that people need rarely, behind one button. items: [{ label, icon, run, href, danger }]
export default function MoreMenu({ name, items, busy })
{
    const [open, setOpen] = useState(false);
    const box = useRef(null);
    const button = useRef(null);

    useEffect(() => {
        if (!open) return;
        const outside = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
        const onKey = (e) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } };
        document.addEventListener('pointerdown', outside);
        document.addEventListener('focusin', outside);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('pointerdown', outside);
            document.removeEventListener('focusin', outside);
            document.removeEventListener('keydown', onKey);
        };
    }, [open]);

    return (
        <div className="more" ref={box}>
            <button type="button" ref={button} className="btn btn-ghost btn-icon" aria-expanded={open} aria-label={`More actions for ${name}`} title="More actions" onClick={() => setOpen(!open)}>
                <Ellipsis size={20} aria-hidden="true" className={busy ? 'more-busy' : undefined} />
            </button>
            {open && (
                <ul className="more-list">
                    {items.map(({ label, icon: Icon, run, href, danger }) => (
                        <li key={label} data-danger={danger}>
                            {href
                                ? <a href={href} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)}><Icon size={16} aria-hidden="true" /> {label}</a>
                                : <button type="button" onClick={() => { setOpen(false); button.current?.focus(); run(); }}><Icon size={16} aria-hidden="true" /> {label}</button>}
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
