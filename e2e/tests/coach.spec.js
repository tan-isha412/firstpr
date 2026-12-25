const { test, expect } = require('./fixtures');

async function openSavedIssue(page)
{
    await page.goto('/');
    const row = page.locator('.issue-row').filter({ hasText: 'Cart badge says' });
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

// The worker isn't part of these tests, so the status answer is a made-up one with the API's shape
test('reading the code: the page says when a pause ends, before and after paying, and when a failed read tries again', async ({ page, signIn }) =>
{
    let answer;
    await page.route('**/api/repos/status?**', (route) => route.fulfill({ json: answer }));
    const at = (daysAhead, h, m, s = 0) => { const d = new Date(); d.setDate(d.getDate() + daysAhead); d.setHours(h, m, s, 0); return d.toISOString(); };
    const pause = { until: at(1, 13, 29, 59), reason: 'gemini' };          // Gemini's times end a second early: shown as 1:30
    const panel = page.getByRole('region', { name: 'Code that matches this issue' });

    answer = { status: 'not_indexed', pause };
    await signIn('student');
    await openSavedIssue(page);
    await expect(panel).toContainText(/the read starts after 1:30\sPM tomorrow/);
    await expect(panel.getByRole('button', { name: /Read the code/ })).toBeVisible();

    answer = { status: 'queued', source: 'user', position: 2, queuedAt: at(-1, 9, 0), pause };
    await page.reload();
    await expect(panel).toContainText(/number 2\. Today's limit for reading code is used up, so the line moves again at 1:30\sPM tomorrow/);
    await expect(panel).not.toContainText('a few minutes');

    answer = { status: 'queued', source: 'user', position: 1, queuedAt: at(1, 9, 0), error: 'Could not read the repository' };
    await page.reload();
    await expect(panel).toContainText(/The last try didn't work: Could not read the repository\. FirstPR tries again by itself at 9:00\sAM tomorrow/);
    await expect(panel).not.toContainText('limit');

    answer = { status: 'queued', source: 'user', position: 1, queuedAt: at(-1, 9, 0) };
    await page.reload();
    await expect(panel).toContainText('The read takes a few minutes once it starts');
});

test('reading the code: a failed read gives the AI uses back, and the meter shows it without a reload', async ({ page, signIn }) =>
{
    let status = { status: 'not_indexed' };
    let left = 20;
    await page.route('**/api/repos/status?**', (route) => route.fulfill({ json: status }));
    await page.route('**/api/repos/index', (route) => { left = 15; status = { status: 'indexing', source: 'user' }; return route.fulfill({ status: 202, json: status }); });
    await page.route('**/api/auth/me', async (route) =>
    {
        const response = await route.fetch();
        const body = await response.json();
        return route.fulfill({ response, json: body.ai ? { ...body, ai: { ...body.ai, left } } : body });
    });
    await signIn('student');
    await openSavedIssue(page);
    const panel = page.getByRole('region', { name: 'Code that matches this issue' });
    await expect(panel).toContainText('If the read fails, you get the AI uses back.');
    await panel.getByRole('button', { name: /Read the code/ }).click();
    await expect(page.getByText(/AI uses left/)).toContainText('15');
    left = 20;
    status = { status: 'failed', source: 'user', error: 'Repository not found (deleted, renamed or private)' };
    await expect(panel).toContainText('Repository not found');
    await expect(page.getByText(/AI uses left/)).toContainText('20');
    await expect(panel.getByRole('button', { name: /Try again/ })).toBeEnabled();
});

test('the page asks GitHub if the issue is still free, and nothing moves when the answer arrives', async ({ page, signIn }) =>
{
    let answer = { json: { result: 'claimed', claim: { at: new Date(Date.now() - 5 * 3600e3).toISOString(), stale: false }, checkedAt: new Date().toISOString() } };
    let release;
    let calls = 0;
    await signIn('student');
    await openSavedIssue(page);
    const line = page.locator('.issue-check');
    await expect(line).toContainText('Still open, and FirstPR found nobody else on it.');       // the real API

    await page.route('**/api/contributions/*/check', async (route) => { calls += 1; await new Promise((r) => { release = r; }); await route.fulfill(answer); });
    const title = page.getByRole('heading', { name: 'What this issue asks' });
    for (const text of ['Someone asked to work on this 5 h ago', 'closed on GitHub', "Couldn't check GitHub just now"])
    {
        await page.reload();
        await expect(line).toContainText('Checking GitHub');
        const before = (await title.boundingBox()).y;
        release();
        await expect(line).toContainText(text);
        expect(Math.abs((await title.boundingBox()).y - before)).toBeLessThan(2);
        answer = text.startsWith('Someone') ? { json: { result: 'closed', checkedAt: new Date().toISOString() } } : { status: 503, json: { message: 'GitHub rate limit reached' } };
    }

    // Ordinary comments: nobody asked for the issue, but the reader must know they are there
    answer = { json: { result: 'clear', comments: { count: 2, lastAt: new Date(Date.now() - 3 * 3600e3).toISOString() }, checkedAt: new Date().toISOString() } };
    await page.reload();
    await expect(line).toContainText('Checking GitHub');
    release();
    await expect(line).toContainText('This issue has 2 comments on GitHub, the last one 3 h ago. Read them before you start.');

    // Back from another tab after more than a minute: it asks again. Sooner: it doesn't.
    const seen = calls;
    const comeBack = (minutes) => page.evaluate((m) =>
    {
        const now = Date.now;
        Date.now = () => now() + m * 60000;
        document.dispatchEvent(new Event('visibilitychange'));
        Date.now = now;
    }, minutes);
    await comeBack(0.5);
    await page.waitForTimeout(200);
    expect(calls).toBe(seen);
    await comeBack(2);
    await expect.poll(() => calls).toBe(seen + 1);
    release();

    // A server that doesn't have the check yet: no line and no error
    answer = { status: 404, json: { message: 'Not found' } };
    await page.reload();
    await expect(line).toContainText('Checking GitHub');
    release();
    await expect(line).toHaveCount(0);
});
