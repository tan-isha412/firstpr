// The shape of one issue while the feed loads.
export default function SkeletonRow({ width = '70%' })
{
    return (
        <div className="skeleton-row" aria-hidden="true">
            <span className="skeleton" style={{ width: 140, height: 12 }} />
            <span className="skeleton" style={{ width, height: 18 }} />
            <span className="skeleton" style={{ width: 60, height: 22 }} />
            <span className="skeleton" style={{ width: 180, height: 12 }} />
        </div>
    );
}
