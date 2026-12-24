const { test, expect } = require('./fixtures');

test('save an issue from the feed, then move it across the board', async ({ page, signIn }) =>
{
    await signIn('student');
    await page.goto('/');
    const row = page.locator('.issue-row').filter({ hasText: 'Cart badge says' });
    await row.getByRole('button', { name: 'Save' }).click();
    await expect(row.getByText('Saved', { exact: true })).toBeVisible();
    await expect(row.getByRole('link', { name: 'Get started' })).toBeVisible();

    await page.getByRole('link', { name: 'My issues' }).click();
    await expect(page).toHaveURL(/\/my$/);
    const card = page.locator('.task-card').filter({ hasText: 'Cart badge says' });
    await expect(card).toBeVisible();
    await expect(page.locator('.column[data-status="saved"]')).toContainText('Cart badge says');
    await expect(card.getByRole('link', { name: 'Get started' })).toHaveAttribute('href', /\/my\/[0-9a-f]{24}$/);

    await card.getByRole('combobox', { name: 'Status' }).selectOption('working');
    await expect(page.locator('.column[data-status="working"]')).toContainText('Cart badge says');
    await expect(card.getByRole('link', { name: 'Continue' })).toBeVisible();

    page.once('dialog', (d) => d.accept());
    await card.getByRole('button', { name: 'Remove from my issues' }).click();
    await expect(page.locator('.task-card')).toHaveCount(0);
});
