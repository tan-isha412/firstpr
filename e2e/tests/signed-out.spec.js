const { test, expect } = require('./fixtures');

test('the landing page explains FirstPR and shows a 3-issue preview', async ({ page }) =>
{
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Your first pull request');
    await expect(page.getByRole('link', { name: 'Sign in with GitHub' }).first()).toHaveAttribute('href', '/api/auth/github');
    await expect(page.getByText('Cart badge says "1 items"')).toBeVisible();
    await expect(page.locator('.issue-row')).toHaveCount(3);
    await expect(page.getByText('Sort order resets')).toHaveCount(0);                 // the 4th issue needs sign-in
    await expect(page.getByRole('link', { name: 'Sign in to save' }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Python' })).toHaveCount(0);       // no language switch
    await expect(page.getByRole('heading', { name: 'See every issue, picked for your languages' })).toBeVisible();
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

test('the privacy page is linked from the footer', async ({ page }) =>
{
    await page.goto('/');
    await page.getByRole('contentinfo').getByRole('link', { name: 'Privacy' }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.getByRole('heading', { name: 'Privacy', level: 1 })).toBeVisible();
    await expect(page.getByText('it can\'t see your email')).toBeVisible();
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
