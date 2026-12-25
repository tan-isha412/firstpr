// Maintainer activity from the repo's recent merges (server/utils/activity.js): plain words, no score
export const ACTIVITY = {
    active: { label: 'Maintainers active', short: 'Active', tip: 'A pull request was merged in the last month' },
    slow:   { label: 'Slow reviews',       short: 'Slow',   tip: 'Last merge 1 to 4 months ago: a review may take a while' },
    quiet:  { label: 'Quiet repo',         short: 'Quiet',  tip: 'No pull request merged in 4 months: yours may not get reviewed' },
};

export const compact = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, '')}k` : String(n));
