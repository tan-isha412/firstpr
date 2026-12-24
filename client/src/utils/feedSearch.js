// The feed's language and filters live in its URL. This keeps the last ones, so "Issues" in the
// navbar goes back to the same list. Lasts until the page is reloaded or the preferences change.
let last = '';
export const lastFeedSearch = () => last;
export function rememberFeedSearch(search) { last = search; }
