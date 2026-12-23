const { test, expect } = require('./fixtures');

async function openSavedIssue(page)
{
    await page.goto('/');
    const row = page.getByRole('listitem').filter({ hasText: 'Cart badge says' });
    await row.getByRole('button', { name: 'Save' }).click();
    await row.getByRole('link', { name: 'Get started' }).click();   // straight to the issue's page
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Cart badge says');
}
const meter = (page) => page.locator('.ai-meter strong');

test('explain, hint and chat each use one AI use', async ({ page, signIn }) =>
{
    await signIn('student');
    await openSavedIssue(page);
    await expect(meter(page)).toHaveText('20');

    // Explain
    await page.getByRole('button', { name: /Explain this issue/ }).click();
    await expect(page.getByText('The cart badge shows "1 items"')).toBeVisible();
    await expect(page.locator('.facts')).toContainText('easy');
    await expect(meter(page)).toHaveText('19');

    // First hint
    await page.getByRole('button', { name: /Show hint 1/ }).click();
    await expect(page.getByText('What happens when the count is exactly one?')).toBeVisible();
    await expect(page.getByRole('button', { name: /Show hint 2/ })).toBeVisible();
    await expect(meter(page)).toHaveText('18');

    // Chat: the answer streams in, the question box clears, and the page stays where it was
    const box = page.getByRole('textbox', { name: 'Ask about this issue' });
    await box.fill('Where do I start?');
    await box.press('Enter');
    await expect(box).toHaveValue('');
    await expect(page.locator('.chat-log')).toContainText('Where do I start?');
    await expect(page.locator('.chat-log')).toContainText('add one for a single product.');
    await expect(meter(page)).toHaveText('17');

    // Everything is still there after a reload
    await page.reload();
    await expect(page.getByText('The cart badge shows "1 items"')).toBeVisible();
    await expect(page.getByText('What happens when the count is exactly one?')).toBeVisible();
    await expect(page.locator('.chat-log')).toContainText('add one for a single product.');
});

test('before opening a PR: a checklist that remembers ticks, and a description to copy', async ({ page, signIn, context }) =>
{
    await signIn('student');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openSavedIssue(page);
    const list = page.locator('.pr-checklist');
    await expect(list.getByRole('heading')).toContainText('0 of 6');

    await list.getByRole('checkbox', { name: /Run the tests/ }).check();
    await expect(list.getByRole('heading')).toContainText('1 of 6');
    await page.reload();
    await expect(list.getByRole('checkbox', { name: /Run the tests/ })).toBeChecked();

    await list.getByRole('button', { name: 'Copy PR description' }).click();
    await expect(list.getByRole('button', { name: 'Copied' })).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toMatch(/^Fixes #\d+\r?\n\r?\n## What changed/);   // Windows clipboards use \r\n
});
