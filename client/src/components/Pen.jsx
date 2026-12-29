import { useLayoutEffect, useRef } from 'react';
import { rectIn } from '../utils/rectIn';

const EASE = 'cubic-bezier(.3, .1, .2, 1)';
const STROKES = [{ delay: 150, duration: 650 }, { delay: 700, duration: 450 }, { delay: 1100, duration: 250 }];   // line, ring, arrow
const HINT = { delay: 1200, duration: 600 };

// The coach's pen on the first screen: a line under "coached." that runs to the issue, a ring around the mistake,
// and an arrow to the first hint. It measures the [data-pen] elements in the parent, so it follows every layout.
// Only decoration: the page says the same without it.
export default function Pen()
{
    const svg = useRef(null);

    useLayoutEffect(() => {
        const hero = svg.current.parentElement;
        const at = (name) => rectIn(hero.querySelector(`[data-pen="${name}"]`), hero);
        const [line, ring, arrow] = svg.current.children;

        function draw()
        {
            const narrow = window.matchMedia('(max-width: 980px)').matches;
            const word = at('word'), wrong = at('ring'), paper = at('paper'), hint = at('hint'), text = at('hint-text');

            const y = word.bottom + 1;
            const under = `M${word.left} ${y}C${word.left + word.width * 0.4} ${y - 7} ${word.left + word.width * 0.8} ${y + 7} ${word.right + 8} ${y - 5}`;
            // Side by side: the same line goes on to the issue's title. A phone: down the right edge, and into the ring from above
            const phone = window.matchMedia('(max-width: 720px)').matches;
            const edge = hero.offsetWidth - 9, top = wrong.y - wrong.height / 2 - 6;
            const down = `${under}C${edge - 26} ${y - 14} ${edge} ${y + 6} ${edge} ${y + 60}V${paper.top - 40}C${edge} ${top - 6} ${wrong.right + 24} ${top - 12} ${wrong.right + 1} ${top + 7}`;
            line.setAttribute('d', phone && wrong.x > hero.offsetWidth / 2 ? down : narrow ? under : `${under}C${paper.left - 20} ${y - 36} ${paper.left - 44} ${wrong.y} ${paper.left + 8} ${wrong.y}`);

            const p = (a, b) => `${wrong.x + (wrong.width / 2 + 6) * a} ${wrong.y + (wrong.height / 2 + 4) * b} `;
            ring.setAttribute('d', `M${p(-0.86, -0.7)}C${p(-0.2, -1.35)}${p(1.12, -1.15)}${p(1, 0.1)}C${p(0.9, 1.2)}${p(-0.9, 1.3)}${p(-1, 0.15)}C${p(-1.04, -0.7)}${p(-0.5, -1.1)}${p(-0.1, -1.12)}`);

            const x = hint.left - 34, t = text.top;
            arrow.setAttribute('d', `M${x - 8} ${t - 24}C${x - 16} ${t + 6} ${x - 6} ${t + 18} ${x + 20} ${t + 15}M${x + 10} ${t + 6}L${x + 21} ${t + 15}L${x + 9} ${t + 23}`);
        }
        draw();

        // Once, when the page opens. pathLength is 1, so a stroke can change its size while it is drawn.
        const moves = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? [] : [
            ...[line, ring, arrow].map((path, i) => path.animate(
                [{ strokeDasharray: '1 2', strokeDashoffset: 1.02 }, { strokeDasharray: '1 2', strokeDashoffset: 0 }],
                { ...STROKES[i], easing: EASE, fill: 'backwards' })),
            hero.querySelector('[data-pen="hint"]').animate(
                [{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 -10% 0)' }],
                { ...HINT, easing: EASE, fill: 'backwards' }),
        ];

        let live = true;
        document.fonts?.ready.then(() => { if (live) draw(); });
        const resize = new ResizeObserver(draw);
        resize.observe(hero);
        return () => {
            live = false;
            resize.disconnect();
            for (const move of moves) move.cancel();
        };
    }, []);

    return (
        <svg className="pen" ref={svg} aria-hidden="true">
            <path className="pen-line" pathLength="1" />
            <path pathLength="1" />
            <path pathLength="1" />
        </svg>
    );
}
