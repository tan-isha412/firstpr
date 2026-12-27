const { test, expect } = require('./fixtures');

test('the landing page explains FirstPR and shows a 3-issue preview', async ({ page }) =>
{
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Your first pull request');
    await expect(page.getByRole('link', { name: 'Sign in with GitHub' }).first()).toHaveAttribute('href', '/api/auth/github');
    await expect(page.getByText('Cart badge says "1 items"')).toBeVisible();
    await expect(page.locator('.issue-row')).toHaveCount(3);
    // issues someone asked for go last, so the freshly claimed one is the 4th and needs sign-in
    await expect(page.getByText('Add a loading state')).toHaveCount(0);
    await expect(page.getByText('brand-new repo')).toHaveCount(0);                   // a 2-star repo is left out
    await expect(page.getByRole('link', { name: 'Sign in to save' }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Python' })).toHaveCount(0);       // no language switch
    await expect(page.getByRole('heading', { name: 'Ready to write yours?' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Show more issues' })).toHaveCount(0);
});

test('signed in: the whole feed, and switching language loads that feed', async ({ page, signIn }) =>
{
    await signIn('student');
    await page.goto('/');
    await expect(page.getByText('Sort order resets')).toBeVisible();
    await expect(page.locator('.feed-gate')).toHaveCount(0);
    await page.getByRole('button', { name: 'Python' }).click();
    await expect(page.getByText('Document the --quiet flag')).toBeVisible();
    await expect(page.getByText('Cart badge says')).toHaveCount(0);
});

test('signed in: claimed issues are flagged, and star and claim filters work', async ({ page, signIn }) =>
{
    await signIn('student');
    await page.goto('/');
    const fresh = page.locator('.issue-row').filter({ hasText: 'Add a loading state' });
    const stale = page.locator('.issue-row').filter({ hasText: 'Typo in the contributing guide' });
    await expect(fresh.getByText('Someone asked to work on this')).toBeVisible();
    await expect(stale.getByText("Ask on the issue if they're still on it")).toBeVisible();
    await expect(page.locator('.project').filter({ hasText: 'Cart badge says' }).getByText('1.2k')).toBeVisible();
    await expect(page.getByText('brand-new repo')).toHaveCount(0);

    await page.getByLabel('Hide issues someone asked for').check();
    await expect(page.getByText('Add a loading state')).toHaveCount(0);
    await expect(page.getByText('Typo in the contributing guide')).toBeVisible();   // an old claim stays

    await page.getByRole('button', { name: '1k+' }).click();
    await expect(page.getByText('Typo in the contributing guide')).toHaveCount(0);  // 45 stars
    await expect(page.getByText('Cart badge says')).toBeVisible();                  // 1240 stars
});

test('signed in: each repo shows if its maintainers are active, and quiet repos can be hidden', async ({ page, signIn }) =>
{
    await signIn('student');
    await page.goto('/');
    await expect(page.locator('.project').filter({ hasText: 'Cart badge says' }).getByText('Maintainers: Active')).toBeVisible();
    await expect(page.locator('.project').filter({ hasText: 'Typo in the contributing guide' }).getByText('Maintainers: Quiet')).toBeVisible();

    await page.getByLabel('Hide quiet repos').check();
    await expect(page.getByText('Typo in the contributing guide')).toHaveCount(0);  // no merge in 300 days
    await expect(page.getByText('Cart badge says')).toBeVisible();
});

test('signed in: a project with many issues shows two, says how many there are, and opens all of them', async ({ page, signIn }) =>
{
    await signIn('student');
    await page.goto('/?lang=go');
    const big = page.locator('.project').filter({ hasText: 'big-co/toolbox' });
    const small = page.locator('.project').filter({ hasText: 'small-co/parser' });
    await expect(big.getByRole('heading', { name: 'big-co/toolbox' })).toBeVisible();
    await expect(big).toContainText('5.2k');
    await expect(big.locator('.issue-row')).toHaveCount(2);
    await expect(big).toContainText('2 of 15 issues shown');
    await expect(big).not.toContainText('Someone wants this one');               // asked for: last, but not hidden
    await expect(small.locator('.issue-row')).toHaveCount(1);
    await expect(small.getByRole('button', { name: /more/ })).toHaveCount(0);

    await big.getByRole('button', { name: 'Show 10 more issues from big-co/toolbox' }).click();
    await expect(big.locator('.issue-row')).toHaveCount(12);
    await expect(big.locator('.issue-row').nth(2).getByRole('link').first()).toBeFocused();
    await big.getByRole('button', { name: 'Show 3 more issues' }).click();
    await expect(big).toContainText('15 of 15 issues shown');
    await expect(big.locator('.issue-row').last()).toContainText('Someone wants this one');
    await big.getByRole('button', { name: 'Show fewer' }).click();
    await expect(big.locator('.issue-row')).toHaveCount(2);
    await expect(big.getByRole('button', { name: /Show 10 more/ })).toBeFocused();

    await page.getByLabel('Hide issues someone asked for').check();
    await expect(big).toContainText('2 of 14 issues shown');                     // counts only what matches the filters
});

test('signed in, on a phone: the filters are behind one button that says how many are on', async ({ page, signIn }) =>
{
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn('student');
    await page.goto('/');
    const filters = page.getByRole('button', { name: /^Filters/ });
    await expect(page.getByLabel('Hide quiet repos')).toBeHidden();
    await filters.click();
    await page.getByLabel('Hide quiet repos').check();
    await expect(page.getByText('Typo in the contributing guide')).toHaveCount(0);
    await filters.click();
    await expect(filters).toHaveText(/1 on/);
    await expect(page.getByLabel('Hide quiet repos')).toBeHidden();
});

test('signed out: the first screen leads to the issues and to every step', async ({ page }) =>
{
    await page.goto('/');
    await expect(page.getByRole('list', { name: 'How it works' }).getByRole('link')).toHaveCount(5);
    await page.getByRole('link', { name: 'See a few issues' }).click();
    await expect(page.getByRole('heading', { name: 'Find an issue worth your time' })).toBeInViewport();
    await expect(page.getByRole('link', { name: 'Sign in to see all issues' })).toHaveAttribute('href', '/api/auth/github');
});

test('the privacy page is linked from the footer, and visits are counted without private parts of the address', async ({ page }) =>
{
    await page.goto('/');
    await page.getByRole('contentinfo').getByRole('link', { name: 'Privacy' }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.getByRole('heading', { name: 'Privacy', level: 1 })).toBeVisible();
    await expect(page.getByText('it can\'t see your email')).toBeVisible();
    await expect(page.getByText('Vercel Web Analytics')).toBeVisible();
    await expect(page.locator('script[src*="insights"]')).toHaveCount(0);   // a local run counts nothing

    // The same build on another address, as on the real site. This small script takes the place of Vercel's.
    await page.route('http://firstpr.test/**', async (route) =>
    {
        const url = route.request().url();
        if (url.endsWith('/_vercel/insights/script.js'))
            return route.fulfill({ contentType: 'application/javascript', body: 'window.clean = window.vaq.find(([type]) => type === "beforeSend")[1];' });
        return route.fulfill({ response: await route.fetch({ url: url.replace('http://firstpr.test', 'http://localhost:5174') }) });
    });
    await page.goto('http://firstpr.test/privacy');
    await page.waitForFunction(() => window.clean);
    const sent = (path) => page.evaluate((p) => window.clean({ type: 'pageview', url: `http://firstpr.test${p}` }).url, path);
    expect(await sent('/my/66f0c0ffee?view=understand#main')).toBe('http://firstpr.test/my/[id]');   // not which saved issue
    expect(await sent('/?language=python')).toBe('http://firstpr.test/');
    expect(await sent('/my')).toBe('http://firstpr.test/my');
});

test('signed-out visitors are sent home from My issues, and unknown pages get a 404', async ({ page }) =>
{
    await page.goto('/my');
    await expect(page).toHaveURL('http://localhost:5174/');
    await page.goto('/no/such/page');
    await expect(page.getByRole('heading', { name: "This trail doesn't go anywhere." })).toBeVisible();
});

// The live API was once unreachable and the landing page stayed almost empty. Now reads time out.
test('when the API hangs, the landing page still loads and the feed says what went wrong', async ({ page }) =>
{
    test.setTimeout(45_000);
    await page.route('**/api/**', () => {});          // never answered
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Your first pull request', { timeout: 12_000 });
    await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in' })).toBeVisible();
    const alert = page.getByRole('alert');
    await expect(alert).toContainText("Couldn't load issues", { timeout: 25_000 });
    await expect(alert).toContainText("Can't reach FirstPR right now");
    await page.unroute('**/api/**');
    await alert.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByText('Cart badge says')).toBeVisible();
});
