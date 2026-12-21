const { test, expect } = require('./fixtures');

test('deleting the account signs you out and removes your data', async ({ page, signIn, request }) =>
{
    await signIn('student');
    await page.goto('/my');
    await expect(page.getByRole('heading', { name: 'Your data' })).toBeVisible();

    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Delete my account' }).click();

    await expect(page).toHaveURL('http://localhost:5174/');
    await expect(page.getByRole('link', { name: 'Sign in with GitHub' }).first()).toBeVisible();
    const cookies = await page.context().cookies();
    const me = await request.get('http://localhost:5174/api/auth/me', { headers: { cookie: cookies.map((c) => `${c.name}=${c.value}`).join('; ') } });
    expect(me.status()).toBe(401);
});
