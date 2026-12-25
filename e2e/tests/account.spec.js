const { test, expect } = require('./fixtures');

// No delete button anymore. Logging out makes the next GitHub sign-in show the account picker,
// so someone can come back with a different GitHub account.
test('logging out signs you out, and the next sign-in lets you pick a GitHub account', async ({ page, signIn }) =>
{
    await signIn('student');
    await page.goto('/my');
    await expect(page.getByRole('heading', { name: 'Your trail starts with one issue' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Delete my account' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Log out' }).click();
    await expect(page.getByRole('link', { name: 'Sign in with GitHub' }).first()).toBeVisible();

    const res = await page.request.get('http://localhost:5174/api/auth/github', { maxRedirects: 0 });
    expect(res.status()).toBe(302);
    expect(new URL(res.headers().location).searchParams.get('prompt')).toBe('select_account');
});
