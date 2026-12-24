// The hills at the bottom of one part of the landing page, in the colour of the next part.
export default function Ridge({ layers })
{
    return (
        <svg className="ridge" viewBox="0 0 1440 170" preserveAspectRatio="none" aria-hidden="true">
            {layers.map(({ tone, points, light }) => (
                <polygon key={tone} className={`ridge-${tone}`} points={`${points} 1440 171 0 171`} data-trail-light={light ? points : undefined} />
            ))}
        </svg>
    );
}
