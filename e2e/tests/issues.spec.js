const { test, expect } = require('./fixtures');

test('save an issue from the feed, then follow it on My issues', async ({ page, signIn }) =>
{
    await signIn('student');
    await page.goto('/');
    const row = page.locator('.issue-row').filter({ hasText: 'Cart badge says' });
    await row.getByRole('button', { name: /^Save for later/ }).click();
    await expect(row.getByText('Saved', { exact: true })).toBeVisible();
    await expect(row.getByRole('link', { name: 'Get started' })).toBeVisible();

    await page.getByRole('link', { name: 'My issues' }).click();
    await expect(page).toHaveURL(/\/my$/);
    const next = page.getByRole('article', { name: /Cart badge says/ });
    const trail = page.getByRole('list', { name: 'Your issues on the trail' });
    const heading = page.getByRole('heading', { level: 1 });
    await expect(next.getByText('Understand the issue')).toBeVisible();
    await expect(trail).toContainText('Understand: 1 issue');

    // The Coach page and this page say the same next step, and the server knows that the work started
    await next.getByRole('link', { name: 'Get started' }).click();
    await expect(page).toHaveURL(/\/my\/[0-9a-f]{24}$/);
    await page.getByRole('button', { name: 'I understand it, go on' }).click();
    const [saved] = await Promise.all([page.waitForResponse((r) => r.request().method() === 'PATCH'), page.getByRole('button', { name: 'I commented' }).click()]);
    expect((await saved.json()).status).toBe('working');
    await page.getByRole('link', { name: 'My issues' }).click();
    await expect(next.getByText('Write the fix')).toBeVisible();
    await expect(trail).toContainText('Fix: 1 issue');
    await expect(next.getByRole('link', { name: 'Continue' })).toBeVisible();

    // The rare actions are in one menu
    const more = next.getByRole('button', { name: 'More actions for acme/storefront #88' });
    await more.click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Mark as merged' })).toHaveCount(0);
    await expect(more).toBeFocused();
    await more.click();
    await page.getByRole('button', { name: 'Mark as merged' }).click();
    const merged = page.locator('.my-merged');
    await expect(merged).toContainText('Cart badge says');
    await expect(heading).toBeFocused();
    await expect(page.getByRole('heading', { name: 'All your issues are merged' })).toBeVisible();
    await merged.getByRole('button', { name: /^More actions/ }).click();
    await page.getByRole('button', { name: 'Not merged yet' }).click();
    await expect(next.getByText('Write the fix')).toBeVisible();

    page.once('dialog', (d) => d.accept());
    await more.click();
    await page.getByRole('button', { name: 'Remove from my issues' }).click();
    await expect(page.getByRole('heading', { name: 'Your trail starts with one issue' })).toBeVisible();
});

test('many issues: the one closest to a merge is large, waiting comes last, and only four rows show', async ({ page, signIn }) =>
{
    const card = (n, status, extra = {}) => ({ _id: String(n).padStart(24, '0'), status, createdAt: new Date().toISOString(), hints: [], chat: [], ...extra,
        issue: { _id: `i${n}`, repo: 'acme/storefront', number: n, title: `Issue number ${n}`, url: `https://github.com/acme/storefront/issues/${n}`, labels: [] } });
    const pr = (number, state) => ({ pr: { number, state, repo: 'acme/storefront', url: `https://github.com/acme/storefront/pull/${number}` } });
    const list = [card(1, 'pr_opened', pr(91, 'open')), card(2, 'saved'), card(3, 'saved'), card(4, 'saved'), card(5, 'saved'), card(6, 'working'), card(7, 'merged', pr(97, 'merged'))];
    let broken = true;
    await signIn('student');
    await page.route('**/api/contributions', (r) => (broken ? r.fulfill({ status: 503, json: { message: 'Not now' } }) : r.fulfill({ json: list })));
    await page.route('**/api/contributions/sync', (r) => r.fulfill({ status: 503, json: { message: 'GitHub is away' } }));

    await page.goto('/my');
    await expect(page.getByRole('alert')).toContainText('Not now');
    broken = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('article')).toContainText('Issue number 6');
    await expect(page.getByText('Your pull requests can be out of date')).toBeVisible();

    const rows = page.locator('.my-rows > li');
    await expect(rows).toHaveCount(4);
    await page.getByRole('button', { name: 'Show all 5' }).click();
    await expect(rows).toHaveCount(5);
    await expect(rows.last()).toContainText('Wait for the maintainer');
    await expect(rows.last().getByRole('link')).toBeFocused();
    await expect(page.locator('.my-merged').getByRole('link', { name: 'Pull request #97' })).toBeVisible();
});

test('settings have their own page, and old links still find it', async ({ page, signIn }) =>
{
    await signIn('student');
    await page.goto('/my#preferences');
    await expect(page).toHaveURL(/\/settings$/);
    await page.getByRole('button', { name: 'Go', exact: true }).click();
    await page.getByRole('button', { name: 'Save preferences' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
    await page.goto('/');
    await page.getByRole('link', { name: /^Settings for/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Go/ })).toHaveAttribute('aria-pressed', 'true');
});
