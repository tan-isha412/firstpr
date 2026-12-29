const { test, expect } = require('./fixtures');

test('a new user picks languages first, and the feed opens on their first choice', async ({ page, signIn }) =>
{
    await signIn('newbie');
    await page.goto('/my');
    await expect(page).toHaveURL(/\/welcome$/);
    await expect(page.getByRole('heading', { name: 'Welcome, e2e-newbie.' })).toBeVisible();

    await page.getByRole('button', { name: /^Python/ }).click();
    await page.getByRole('button', { name: /^JavaScript/ }).click();
    await page.getByRole('button', { name: 'Show me issues' }).click();

    await expect(page).toHaveURL('http://localhost:5174/issues');
    await expect(page.getByRole('button', { name: /Python/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('Document the --quiet flag')).toBeVisible();
    await expect(page.getByText(/AI uses left/)).toContainText('20');
});

test('the privacy page stays readable before onboarding', async ({ page, signIn }) =>
{
    await signIn('newbie');
    await page.goto('/privacy');
    await expect(page.getByRole('heading', { name: 'Privacy', level: 1 })).toBeVisible();
});
