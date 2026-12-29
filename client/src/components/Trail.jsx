import { useEffect, useRef } from 'react';
import { rectIn } from '../utils/rectIn';

const LANE = 12;           // on a phone the line runs this far from the screen's edge, so the text gets the full width
const SAMPLES = 120;       // points kept along the path, to look up "how far along is this height"

// The dashed route down the landing page, and the orange "you are here" marker that follows the reader.
// It starts below the [data-trail-from] element and goes through the [data-stop] elements: down beside each stop,
// then across to the next one in the space between them. The page goes from night to day, so the line is drawn twice:
// white above the first light hill ([data-trail-light]) and dark below it.
// It's drawn after layout and only decorates: the page reads the same without it.
export default function Trail({ children })
{
    const box = useRef(null);
    const svg = useRef(null);

    useEffect(() => {
        const root = box.current;
        const find = (selector) => svg.current.querySelectorAll(selector);
        const lines = [...find('.trail-line path')], walked = [...find('.trail-walked')];
        const [night, day] = find('clipPath path'), [here] = find('.trail-here');
        const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
        const narrow = window.matchMedia('(max-width: 980px)');
        const phone = window.matchMedia('(max-width: 720px)');
        let stops = [];         // { el, x, y, bottom }
        let points = [];        // { y, length }, top to bottom
        let lightFrom = 0;      // about where the ground becomes light
        let frame = 0;

        function measure()
        {
            stops = [...root.querySelectorAll('[data-stop]')].map((el) => {
                const { x, y } = rectIn(el, root);
                return { el, x, y, bottom: rectIn(el.closest('section'), root).bottom };
            });
            const start = rectIn(root.querySelector('[data-trail-from]'), root);
            const width = root.offsetWidth;
            let from = phone.matches ? { x: Math.min(width * 0.72, 300), bottom: start.bottom - 24 }      // from under the sheet
                : { x: narrow.matches ? stops[0].x : start.left + 70, bottom: start.bottom + 14 };
            let d = `M${from.x} ${from.bottom}`;
            for (const s of stops)
            {
                const y = Math.min(from.bottom, s.y);
                const bend = (s.y - y) * 0.55;
                const arrive = phone.matches ? (s.y - y) * 0.8 : bend;       // steeper at the end, clear of the title beside it
                d += `V${y}C${from.x} ${y + bend} ${s.x} ${s.y - arrive} ${s.x} ${s.y}`;
                from = s;
                // A phone: from the number out to the nearest edge, down beside the text, and across to the next one
                if (phone.matches && s !== stops.at(-1))
                {
                    const lane = s.x < width / 2 ? LANE : width - LANE;
                    d += `C${s.x} ${s.y + 34} ${lane} ${s.y + 26} ${lane} ${s.y + 64}`;
                    from = { x: lane, bottom: s.bottom };
                }
            }
            for (const path of lines) path.setAttribute('d', d);

            const hill = root.querySelector('[data-trail-light]');
            const ground = rectIn(hill.ownerSVGElement, root);
            const edge = hill.dataset.trailLight.split(' ').map((n, i) => (i % 2 ? ground.top + (n * ground.height) / 170 : ground.left + (n * ground.width) / 1440)).join(' ');
            night.setAttribute('d', `M${edge}V0H${ground.left}Z`);
            day.setAttribute('d', `M${edge}V${root.offsetHeight}H${ground.left}Z`);
            lightFrom = ground.top + ground.height * 0.6;

            const total = lines[0].getTotalLength();
            points = Array.from({ length: SAMPLES + 1 }, (_, i) => {
                const length = (total * i) / SAMPLES;
                return { length, y: lines[0].getPointAtLength(length).y };
            });
            walk();
        }

        function lengthAt(y)
        {
            const i = points.findIndex((p) => p.y >= y);
            if (i === -1) return points.at(-1).length;
            if (i === 0) return 0;
            const [a, b] = [points[i - 1], points[i]];
            return a.length + ((b.length - a.length) * (y - a.y)) / (b.y - a.y || 1);
        }

        function walk()
        {
            frame = 0;
            if (!points.length) return;
            const view = window.innerHeight;
            const most = document.documentElement.scrollHeight - view;
            const done = most > 0 ? window.scrollY / most : 1;
            // Mid-screen at the top of the page, near the bottom edge at the end, so the last stop is reached
            let y = view * (0.5 + 0.45 * done) - root.getBoundingClientRect().top;
            if (calm.matches) y = stops.findLast((s) => s.y <= y)?.y ?? 0;      // from stop to stop, no travel
            const length = lengthAt(y);
            const at = lines[0].getPointAtLength(length);
            for (const path of walked) path.setAttribute('stroke-dasharray', `${length} 99999`);
            here.setAttribute('transform', `translate(${at.x} ${at.y})`);
            here.dataset.light = at.y > lightFrom;
            for (const s of stops) s.el.dataset.passed = s.y <= at.y + 1;
        }
        const onScroll = () => { frame ||= requestAnimationFrame(walk); };

        // Also fires when the live issues load. One redraw per frame at most.
        let redraw = 0;
        const again = () => { redraw ||= requestAnimationFrame(() => { redraw = 0; measure(); }); };
        const resize = new ResizeObserver(again);
        resize.observe(root);
        let live = true;
        document.fonts?.ready.then(() => { if (live) again(); });
        window.addEventListener('scroll', onScroll, { passive: true });
        return () => {
            live = false;
            resize.disconnect();
            window.removeEventListener('scroll', onScroll);
            cancelAnimationFrame(frame);
            cancelAnimationFrame(redraw);
        };
    }, []);

    return (
        <div className="trail" ref={box}>
            {children}
            <svg ref={svg} className="trail-svg" aria-hidden="true">
                <defs>
                    <clipPath id="trail-night"><path /></clipPath>
                    <clipPath id="trail-day"><path /></clipPath>
                </defs>
                <g className="trail-line" clipPath="url(#trail-night)"><path className="trail-route" /><path className="trail-walked" /></g>
                <g className="trail-line" data-light="true" clipPath="url(#trail-day)"><path className="trail-route" /><path className="trail-walked" /></g>
                <g className="trail-here"><circle r="16" /><circle r="8.5" /></g>
            </svg>
        </div>
    );
}
