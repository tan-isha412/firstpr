const { test, expect } = require('./fixtures');

async function openSavedIssue(page)
{
    await page.goto('/');
    const row = page.getByRole('listitem').filter({ hasText: 'Cart badge says' });
    await row.getByRole('button', { name: 'Save' }).click();
    await row.getByRole('link', { name: 'Saved' }).click();
    await page.getByRole('link', { name: /Cart badge says/ }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Cart badge says');
}
const meter = (page) => page.locator('.ai-meter strong');

test('explain, hint and chat each use one AI use', async ({ page, signIn }) =>
{
    await signIn('student');
    await openSavedIssue(page);
    await expect(meter(page)).toHaveText('30');

    // Explain
    await page.getByRole('button', { name: /Explain this issue/ }).click();
    await expect(page.getByText('The cart badge shows "1 items"')).toBeVisible();
    await expect(page.locator('.facts')).toContainText('easy');
    await expect(meter(page)).toHaveText('29');

    // First hint
    await page.getByRole('button', { name: /Show hint 1/ }).click();
    await expect(page.getByText('What happens when the count is exactly one?')).toBeVisible();
    await expect(page.getByRole('button', { name: /Show hint 2/ })).toBeVisible();
    await expect(meter(page)).toHaveText('28');

    // Chat: the answer streams in, the question box clears, and the page stays where it was
    const box = page.getByRole('textbox', { name: 'Ask about this issue' });
    await box.fill('Where do I start?');
    await box.press('Enter');
    await expect(box).toHaveValue('');
    await expect(page.locator('.chat-log')).toContainText('Where do I start?');
    await expect(page.locator('.chat-log')).toContainText('add one for a single product.');
    await expect(meter(page)).toHaveText('27');

    // Everything is still there after a reload
    await page.reload();
    await expect(page.getByText('The cart badge shows "1 items"')).toBeVisible();
    await expect(page.getByText('What happens when the count is exactly one?')).toBeVisible();
    await expect(page.locator('.chat-log')).toContainText('add one for a single product.');
});
