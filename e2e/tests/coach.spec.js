const { test, expect } = require('./fixtures');

async function openSavedIssue(page)
{
    await page.goto('/');
    const row = page.locator('.issue-row').filter({ hasText: 'Cart badge says' });
    await row.getByRole('button', { name: /^Save and read/ }).click();   // straight to the issue's page
    await expect(page).toHaveURL(/\/my\/[0-9a-f]{24}$/);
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
    const card = page.getByRole('region', { name: 'Your AI coach explains it' });
    for (const name of ['What happens now', 'What the author wants', 'Why it is easy', 'Words in this issue', 'You need to know']) await expect(card.getByRole('heading', { name })).toBeVisible();
    await expect(card.getByRole('listitem')).toHaveCount(4);
    await expect(meter(page)).toHaveText('19');
    await expect(card.getByRole('heading', { level: 2 })).toBeFocused();

    // First hint: it comes with the fix, not before the reader understands the issue
    await expect(page.getByRole('button', { name: /Give me a hint/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'I understand it, go on' }).click();
    await page.getByRole('button', { name: /Give me a hint/ }).click();
    await expect(page.getByText('What happens when the count is exactly one?')).toBeVisible();
    await expect(page.getByRole('button', { name: /Next hint/ })).toBeVisible();
    await expect(meter(page)).toHaveText('18');

    // Chat: the answer streams in, the question box clears, and the page stays where it was
    const box = page.getByRole('textbox', { name: 'Ask about this issue' });
    await box.fill('Where do I start?');
    await box.press('Enter');
    await expect(box).toHaveValue('');
    await expect(page.locator('.chat-log')).toContainText('Where do I start?');
    await expect(page.locator('.chat-log')).toContainText('add one for a single product.');
    await expect(meter(page)).toHaveText('17');

    // An answer with steps is a real list
    await expect(page.locator('.chat-log ol > li')).toHaveCount(2);
    await expect(page.locator('.chat-log strong')).toHaveText('add one for a single product.');

    // Everything is still there after a reload
    await page.reload();
    await expect(page.getByText('The cart badge shows "1 items"')).toBeHidden();       // closed, now that they understand it
    await page.getByText('The explanation', { exact: true }).click();
    await expect(page.getByText('The cart badge shows "1 items"')).toBeVisible();
    await expect(page.getByText('What happens when the count is exactly one?')).toBeVisible();
    await expect(page.locator('.chat-log')).toContainText('add one for a single product.');

    // The third hint is a plan with steps. It comes first, and the hints before it are closed.
    await page.getByRole('button', { name: /Next hint/ }).click();
    await expect(page.locator('.old-hint')).toHaveCount(1);
    await page.getByRole('button', { name: /Next hint/ }).click();
    await expect(page.locator('.hint ol > li')).toHaveCount(3);
    await expect(page.locator('.old-hint')).toHaveCount(2);
    await expect(page.getByText('That is every hint.')).toBeVisible();
});

test('an explanation from before the short parts still reads well', async ({ page, signIn }) =>
{
    await signIn('student');
    await openSavedIssue(page);
    const old = { summary: 'The badge has the wrong word. Choose it from the count.', difficulty: 'medium', difficultyReason: 'Two parts work together.', skillsNeeded: ['JavaScript', 'React'], firstSteps: ['Run the tests.'], mentionedFiles: [], questionsToAskMaintainer: [], warnings: [], filesToLookAt: [] };
    await page.route('**/api/contributions/*', async (route) =>
    {
        const response = await route.fetch();
        const body = await response.json();
        return route.fulfill({ response, json: { ...body, issue: { ...body.issue, explanation: old }, hintLevel: 1, hints: [{ level: 1, text: 'Do this: 1. Read it. 2. Run it.' }] } });
    });
    await page.reload();
    const card = page.getByRole('region', { name: 'Your AI coach explains it' });
    await expect(card).toContainText('The badge has the wrong word.');
    await expect(card.getByRole('heading', { name: 'Why it is medium' })).toBeVisible();
    await expect(card).toContainText('JavaScript, React');
    await expect(card.getByRole('heading', { name: 'Words in this issue' })).toHaveCount(0);
});

test('one task at a time: comment, fix, pull request, review, and back again', async ({ page, signIn, context }) =>
{
    await signIn('student');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await context.route('https://github.com/**', (route) => route.fulfill({ body: 'GitHub' }));
    await openSavedIssue(page);
    const here = page.getByRole('list', { name: 'Your route' }).locator('[aria-current=step]');
    const title = (name) => page.getByRole('heading', { level: 2, name });
    const copied = () => page.evaluate(() => navigator.clipboard.readText());
    await expect(here).toContainText('Understand');

    // Without the AI: the page still goes on
    await page.getByRole('button', { name: 'I understand it, go on' }).click();
    await expect(here).toContainText('Fix');
    await expect(title('Tell the maintainer you want it')).toBeFocused();
    const box = page.getByRole('textbox', { name: /Your comment/ });
    await box.fill('My own plan');
    await page.reload();
    await expect(box).toHaveValue('My own plan');
    const [github] = await Promise.all([context.waitForEvent('page'), page.getByRole('button', { name: 'Copy and open the issue' }).click()]);
    expect(github.url()).toMatch(/github\.com\/acme\/storefront\/issues\/88$/);
    await github.close();
    await page.bringToFront();
    expect(await copied()).toBe('My own plan');

    await page.getByRole('button', { name: 'I commented' }).click();
    await expect(title('Write the fix')).toBeFocused();
    await page.getByRole('checkbox').first().check();
    await page.reload();
    await expect(page.getByRole('checkbox').first()).toBeChecked();
    await page.getByRole('button', { name: 'My fix is ready' }).click();

    await expect(title('Open your pull request')).toBeFocused();
    await expect(page.getByText('compare across forks')).toBeVisible();
    await page.getByRole('checkbox', { name: /The tests pass/ }).check();
    const [compare] = await Promise.all([context.waitForEvent('page'), page.getByRole('button', { name: 'Copy description and open GitHub' }).click()]);
    expect(compare.url()).toContain('/acme/storefront/compare');
    await compare.close();
    await page.bringToFront();
    expect(await copied()).toMatch(/^Fixes #88\r?\n\r?\n## What changed/);   // Windows clipboards use \r\n

    // GitHub has no pull request from this person yet (the real API)
    await page.getByRole('button', { name: 'I opened it' }).click();
    await expect(page.getByRole('alert')).toContainText('found no pull request from you');

    // Now it has one: made-up answers with the API's shape
    const id = page.url().split('/').at(-1);
    const saved = await page.evaluate((i) => fetch(`/api/contributions/${i}`).then((r) => r.json()), id);
    const pr = (number, state = 'open') => ({ ...saved, status: state === 'merged' ? 'merged' : 'pr_opened', lastSyncedAt: new Date().toISOString(), pr: { url: `https://github.com/acme/storefront/pull/${number}`, number, repo: 'acme/storefront', state } });
    let answer = pr(231);
    await page.route('**/api/contributions/*/sync', (route) => route.fulfill({ json: answer }));
    await page.getByRole('button', { name: 'I opened it' }).click();
    await expect(title('Now the maintainer reads your fix')).toBeFocused();
    await expect(here).toContainText('Review');
    await expect(page.locator('.gh-status')).toContainText('Pull request #231');

    // Not this one: back one step, and the same pull request doesn't count until they say so
    await page.getByRole('button', { name: 'Go back one step' }).click();
    await expect(title('Open your pull request')).toBeFocused();
    await page.getByRole('button', { name: 'I opened it' }).click();
    await expect(page.getByRole('alert')).toContainText('found only pull request #231');
    answer = pr(240);
    await page.getByRole('button', { name: 'I opened it' }).click();
    await expect(page.locator('.gh-status')).toContainText('Pull request #240');

    answer = pr(240, 'closed');
    await page.getByRole('button', { name: 'Check GitHub' }).click();
    await expect(title('This pull request is closed')).toBeVisible();
    answer = pr(240, 'merged');
    await page.getByRole('button', { name: 'Check GitHub' }).click();
    await expect(title("Merged. You're an open-source contributor.")).toBeFocused();
});

test('looking back at Understand: everything to read is there, and the work stays as it was', async ({ page, signIn }) =>
{
    await signIn('student');
    await openSavedIssue(page);
    const route = page.getByRole('list', { name: 'Your route' });
    const here = route.locator('[aria-current=step]');
    const title = (name) => page.getByRole('heading', { level: 2, name });
    const card = page.getByRole('region', { name: 'Your AI coach explains it' });
    const line = page.getByText('You are reading an earlier step. Your progress is saved.');
    const back = (name) => page.getByRole('button', { name, exact: true });
    await page.getByRole('button', { name: /Explain this issue/ }).click();
    await expect(card).toBeVisible();
    await expect(route.getByRole('button')).toHaveCount(0);             // nothing to look back at yet
    await page.getByRole('button', { name: 'I understand it, go on' }).click();
    await page.getByRole('button', { name: 'I commented' }).click();
    await page.getByRole('checkbox').first().check();
    const question = page.getByRole('textbox', { name: 'Ask about this issue' });
    await question.fill('Not sent yet');
    const address = page.url();
    const before = await page.evaluate(() => JSON.stringify(localStorage));

    // From the trail: only the finished stop opens
    await expect(route.getByRole('button')).toHaveCount(1);
    await route.getByRole('button', { name: 'Understand, done. Read it again' }).click();
    await expect(line).toBeFocused();
    await expect(page).toHaveURL(/\?view=understand$/);
    await expect(card.getByRole('heading', { name: 'What the author wants' })).toBeVisible();
    await expect(page.locator('.issue-text:visible')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'I understand it, go on' })).toHaveCount(0);
    await expect(title('Write the fix')).toBeHidden();
    await expect(here).toContainText('Fix');                            // the marker stays on the real step
    await expect(question).toHaveValue('Not sent yet');
    await back('Back to Fix').first().click();
    await expect(page).toHaveURL(address);
    await expect(route.getByRole('button', { name: /^Understand/ })).toBeFocused();
    await expect(page.getByRole('checkbox').first()).toBeChecked();
    await expect(question).toHaveValue('Not sent yet');

    // From the link in the task, and back with the browser: the same place on the page
    const link = page.getByRole('button', { name: 'Read the explanation again' });
    await link.scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, 120));
    const y = await page.evaluate(() => window.scrollY);
    await link.click();
    await expect(line).toBeInViewport();
    await page.goBack();
    await expect(title('Write the fix')).toBeVisible();
    await expect(link).toBeFocused();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(y);

    // The current stop leads back as well, also after a reload. Nothing was charged or changed.
    await link.click();
    await page.reload();
    await expect(line).toBeVisible();
    await route.getByRole('button', { name: 'Fix, your step. Go back to it' }).click();
    await expect(title('Write the fix')).toBeVisible();
    await expect(page).toHaveURL(address);
    await expect(meter(page)).toHaveText('19');
    expect(await page.evaluate(() => JSON.stringify(localStorage))).toBe(before);

    // Somebody who opens the address itself has no step in the history to go back to
    await page.goto('/my');
    await page.goto(`${address}?view=understand`);
    await back('Back to Fix').first().click();
    await expect(page).toHaveURL(address);
    await expect(title('Write the fix')).toBeVisible();
});

test('the explanation opens again in Review and after the merge', async ({ page, signIn }) =>
{
    await signIn('student');
    await openSavedIssue(page);
    await page.getByRole('button', { name: /Explain this issue/ }).click();
    const card = page.getByRole('region', { name: 'Your AI coach explains it' });
    await expect(card).toBeVisible();
    let state = 'open';
    await page.route('**/api/contributions/*', async (route) =>
    {
        const response = await route.fetch();
        const pr = { url: 'https://github.com/acme/storefront/pull/240', number: 240, repo: 'acme/storefront', state };
        return route.fulfill({ response, json: { ...await response.json(), status: state === 'merged' ? 'merged' : 'pr_opened', pr } });
    });
    for (const [next, heading, stop] of [['open', 'Now the maintainer reads your fix', 'Review'], ['merged', "Merged. You're an open-source contributor.", 'Merged']])
    {
        state = next;
        await page.reload();
        await expect(page.getByRole('heading', { level: 2, name: heading })).toBeVisible();
        await page.getByRole('button', { name: 'Read the explanation again' }).click();
        await expect(card.getByRole('heading', { name: 'What happens now' })).toBeVisible();
        await expect(card.getByRole('button')).toHaveCount(0);          // nothing here costs an AI use
        await page.getByRole('button', { name: `Back to ${stop}`, exact: true }).first().click();
        await expect(page.getByRole('heading', { level: 2, name: heading })).toBeVisible();
    }
});

test('without an explanation, looking back offers one and shows the issue', async ({ page, signIn }) =>
{
    await signIn('student');
    await openSavedIssue(page);
    await page.getByRole('button', { name: 'I understand it, go on' }).click();
    await expect(page.getByRole('button', { name: 'Read the issue again' })).toBeVisible();
    await page.getByRole('button', { name: 'Understand, done. Read it again' }).click();
    await expect(page.locator('.issue-text:visible')).toHaveCount(1);
    await page.getByRole('button', { name: /Explain this issue/ }).click();       // one offer, not two
    await expect(page.getByRole('region', { name: 'Your AI coach explains it' })).toBeVisible();
    await expect(meter(page)).toHaveText('19');
    await page.getByRole('button', { name: 'Back to Fix', exact: true }).first().click();
    await expect(page.getByRole('button', { name: 'Read the explanation again' })).toBeVisible();
});

test('on a phone, looking back has one button to return, at the bottom', async ({ page, signIn }) =>
{
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn('student');
    await openSavedIssue(page);
    await page.getByRole('button', { name: /Explain this issue/ }).click();
    await page.getByRole('button', { name: 'I understand it, go on' }).click();
    const box = await page.getByRole('button', { name: /^Understand, done/ }).evaluate((el) => { const s = getComputedStyle(el, '::after'); return [parseFloat(s.width), parseFloat(s.height)]; });
    for (const side of box) expect(side).toBeGreaterThanOrEqual(44);
    await page.getByRole('button', { name: 'Read the explanation again' }).click();
    await expect(page.getByText('You are reading an earlier step.')).toBeInViewport();
    await expect(page.getByRole('button', { name: /Ask your coach/ })).toBeHidden();
    const back = page.getByRole('button', { name: 'Back to Fix', exact: true });
    await expect(back).toHaveCount(1);
    await expect(back).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await back.click();
    await expect(page.getByRole('heading', { name: 'Tell the maintainer you want it' })).toBeVisible();
});

test('on a phone the coach is a sheet over the page', async ({ page, signIn }) =>
{
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn('student');
    await openSavedIssue(page);
    await page.getByRole('button', { name: /Explain this issue/ }).click();
    const coach = page.getByRole('dialog', { name: 'Your AI coach' });
    await expect(page.getByText('The cart badge shows "1 items"')).toBeVisible();      // on the page, above the issue
    await page.getByRole('button', { name: 'I understand it, go on' }).click();
    await expect(page.getByRole('heading', { name: 'Tell the maintainer you want it' })).toBeFocused();
    await expect(coach).toBeHidden();                  // the sheet opens only when they ask for it
    await page.getByRole('button', { name: /Ask your coach/ }).click();
    await expect(coach).toContainText('The cart badge shows "1 items"');
    await expect(coach.getByRole('button', { name: 'Close the coach' })).toBeFocused();
    await expect(page.locator('.navbar')).toHaveAttribute('inert', '');
    await page.keyboard.press('Escape');
    await expect(coach).toBeHidden();
    await expect(page.getByRole('button', { name: /Ask your coach/ })).toBeFocused();
    await expect(page.locator('.navbar')).not.toHaveAttribute('inert', '');

    // The chat is still there after the sheet closes and the task changes
    await page.getByRole('button', { name: /Ask your coach/ }).click();
    await coach.getByRole('textbox').fill('Where do I start?');
    await coach.getByRole('button', { name: /^Ask/ }).click();
    await expect(coach.locator('.chat-log')).toContainText('add one for a single product.');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'I commented' }).click();
    await page.getByRole('button', { name: /Ask your coach/ }).click();
    await expect(coach.locator('.chat-log')).toContainText('add one for a single product.');
});

test("another reader's explanation doesn't skip Understand, and another device knows that they commented", async ({ page, signIn }) =>
{
    await signIn('student');
    await openSavedIssue(page);
    await page.getByRole('button', { name: /Explain this issue/ }).click();
    await expect(page.getByText('The cart badge shows "1 items"')).toBeVisible();

    // The issue and its explanation are shared by everyone who saves it
    await page.context().clearCookies();
    await signIn('newbie');
    await page.goto('/');
    await page.getByRole('button', { name: 'Show me issues' }).click();
    await expect(page.getByRole('heading', { name: /Good first issues in/ })).toBeVisible();
    await openSavedIssue(page);
    const here = page.getByRole('list', { name: 'Your route' }).locator('[aria-current=step]');
    await expect(page.getByText('The cart badge shows "1 items"')).toBeVisible();
    await expect(here).toContainText('Understand');
    await page.getByRole('button', { name: 'I understand it, go on' }).click();
    const [saved] = await Promise.all([page.waitForResponse((r) => r.request().method() === 'PATCH'), page.getByRole('button', { name: 'I commented' }).click()]);
    expect(saved.ok()).toBe(true);

    // Another device has nothing in its storage
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    const title = (name) => page.getByRole('heading', { level: 2, name });
    await expect(title('Write the fix')).toBeVisible();
    await expect(page.getByRole('button', { name: 'My fix is ready' })).toBeVisible();
    await page.getByRole('button', { name: 'Open again: Tell the maintainer you want it' }).click();
    await expect(page.getByRole('button', { name: 'I commented' })).toBeVisible();
});

test('no AI uses left: the page says so, and the work can go on', async ({ page, signIn }) =>
{
    await page.route('**/api/auth/me', async (route) =>
    {
        const response = await route.fetch();
        const body = await response.json();
        return route.fulfill({ response, json: body.ai ? { ...body, ai: { ...body.ai, left: 0 } } : body });
    });
    await signIn('student');
    await openSavedIssue(page);
    await expect(page.locator('.coach')).toContainText('No AI uses left today');
    await expect(page.getByRole('button', { name: /Explain this issue/ })).toBeDisabled();
    await page.getByRole('button', { name: 'I understand it, go on' }).click();
    await expect(page.getByRole('heading', { name: 'Tell the maintainer you want it' })).toBeVisible();
});

// The worker isn't part of these tests, so the status answer is a made-up one with the API's shape
test('reading the code: the page says when a pause ends, before and after paying, and when a failed read tries again', async ({ page, signIn }) =>
{
    let answer;
    await page.route('**/api/repos/status?**', (route) => route.fulfill({ json: answer }));
    const at = (daysAhead, h, m, s = 0) => { const d = new Date(); d.setDate(d.getDate() + daysAhead); d.setHours(h, m, s, 0); return d.toISOString(); };
    const pause = { until: at(1, 13, 29, 59), reason: 'gemini' };          // Gemini's times end a second early: shown as 1:30
    const panel = page.getByRole('region', { name: 'The code of this project' });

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
    const panel = page.getByRole('region', { name: 'The code of this project' });
    await expect(panel).toContainText('If the read fails, you get the AI uses back.');
    await panel.getByRole('button', { name: /Read the code/ }).click();
    await expect(page.getByText(/AI uses left/)).toContainText('15');
    left = 20;
    status = { status: 'failed', source: 'user', error: 'Repository not found (deleted, renamed or private)' };
    await expect(panel).toContainText('Repository not found');
    await expect(page.getByText(/AI uses left/)).toContainText('20');
    await expect(panel.getByRole('button', { name: /Try again/ })).toBeEnabled();
});

test('the page asks GitHub if the issue is still free, and only a problem moves the page', async ({ page, signIn }) =>
{
    let answer = { json: { result: 'claimed', claim: { at: new Date(Date.now() - 5 * 3600e3).toISOString(), stale: false }, checkedAt: new Date().toISOString() } };
    let release;
    let calls = 0;
    await signIn('student');
    await openSavedIssue(page);
    const line = page.locator('.gh-status');
    await expect(line).toContainText('Not assigned');       // the real API

    await page.route('**/api/contributions/*/check', async (route) => { calls += 1; await new Promise((r) => { release = r; }); await route.fulfill(answer); });
    const title = page.locator('.issue-head');
    for (const text of ['Somebody asked 5 h ago', 'Closed', 'Unknown'])
    {
        await page.reload();
        await expect(line).toContainText('Checking…');
        const before = (await title.boundingBox()).y;
        release();
        await expect(line).toContainText(text);
        // Only a problem may push the issue down: its notice comes first
        if (text.startsWith('Somebody')) expect(Math.abs((await title.boundingBox()).y - before)).toBeLessThan(2);
        else await expect(page.getByRole('alert')).toBeVisible();
        answer = text.startsWith('Somebody') ? { json: { result: 'closed', checkedAt: new Date().toISOString() } } : { status: 503, json: { message: 'GitHub rate limit reached' } };
    }

    // "Check again" asks once more
    await page.getByRole('button', { name: 'Check again' }).click();
    await expect(line).toContainText('Checking…');
    release();
    await expect(line).toContainText('Unknown');

    // Ordinary comments: nobody asked for the issue, but the reader must know they are there
    answer = { json: { result: 'clear', comments: { count: 2, lastAt: new Date(Date.now() - 3 * 3600e3).toISOString() }, checkedAt: new Date().toISOString() } };
    await page.reload();
    await expect(line).toContainText('Checking…');
    release();
    await expect(line).toContainText(/2 comments\s*Last one 3 h ago/);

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
    await expect(line).toContainText('Checking…');
    release();
    await expect(line).toHaveCount(0);
});

test('the whole issue is on the page: every word, pictures, and nothing the author wrote can run', async ({ page, signIn, context }) =>
{
    const pictures = [];
    await context.route('https://github.com/user-attachments/**', (route) => { pictures.push(route.request().url()); return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="80"/>' }); });
    await context.route('https://pictures.example.com/**', (route) => { pictures.push(route.request().url()); return route.abort(); });
    await signIn('student');
    await openSavedIssue(page);

    const text = page.locator('.issue-body');
    await expect(text.getByText('The last line of the issue.')).toBeVisible();
    await expect(text.getByRole('listitem').first()).toHaveText('Open src/cart.js');
    await expect(text.getByRole('cell', { name: '1 items' })).toBeVisible();
    await expect(text.getByRole('link', { name: 'the guide' })).toHaveAttribute('href', 'https://github.com/acme/storefront/blob/HEAD/docs/guide.md');
    await expect(text.getByText('Bad link')).toBeVisible();
    await expect(text.getByRole('link', { name: 'Bad link' })).toHaveCount(0);
    await text.getByRole('img', { name: 'The badge' }).scrollIntoViewIfNeeded();
    await expect.poll(() => pictures).toEqual(['https://github.com/user-attachments/assets/badge']);      // and not the one from another site
    await expect(text.getByRole('link', { name: 'Picture: Tracker' })).toBeVisible();
    await expect(page).not.toHaveTitle(/broken/);

    // It stays open during the work, until the reader closes it
    await page.getByRole('button', { name: 'I understand it, go on' }).click();
    await expect(text).toBeVisible();
    await page.getByRole('button', { name: 'I commented' }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Write the fix' })).toBeVisible();
    await expect(text).toBeVisible();
    await page.getByText('The issue', { exact: true }).click();
    await expect(text).toBeHidden();
    await page.getByRole('button', { name: 'Read the issue again' }).click();
    await expect(text).toBeVisible();
});
