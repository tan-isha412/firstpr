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

test('on a phone the bar is one row with Settings in it, and a new page starts at its top', async ({ browser, tokens }) =>
{
    const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 800 } });
    await context.addCookies([{ name: 'token', value: tokens.student, url: 'http://localhost:5174', httpOnly: true, sameSite: 'Lax' }]);
    const page = await context.newPage();
    await page.goto('http://localhost:5174/');
    await expect(page.locator('.issue-row').first()).toBeVisible();
    for (const width of [320, 360, 375, 389, 390, 412, 421, 430, 480])
    {
        await page.setViewportSize({ width, height: 800 });
        await expect(page.getByRole('link', { name: /^Settings for/ })).toBeVisible();
        await expect.poll(async () => (await page.locator('.navbar').boundingBox()).height, `the bar at ${width}px`).toBeLessThan(70);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `no sideways scroll at ${width}px`).toBeLessThanOrEqual(0);
    }

    await page.setViewportSize({ width: 390, height: 600 });
    await page.getByRole('contentinfo').getByRole('link', { name: 'Privacy' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toBeInViewport();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await context.close();
});
