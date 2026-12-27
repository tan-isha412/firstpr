// npm run screenshots: README pictures (docs/screenshots) and the link preview image (client/public/og.png).
const { test, expect } = require('@playwright/test');
const path = require('path');

const API = 'http://localhost:5099';
const OUT = path.join(__dirname, '..', '..', 'docs', 'screenshots');
test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, colorScheme: 'light', contextOptions: { reducedMotion: 'reduce' } });

async function demo(page, request)
{
    const res = await request.post(`${API}/__e2e/demo`);
    expect(res.ok()).toBeTruthy();
    const { token, coachId, newId } = await res.json();
    await page.context().addCookies([{ name: 'token', value: token, url: 'http://localhost:5174', httpOnly: true, sameSite: 'Lax' }]);
    return { coachId, newId };
}
// The final state: fonts loaded, and every animation and colour change that ends has ended
const settle = async (page) =>
{
    await page.waitForTimeout(300);
    await page.evaluate(() => Promise.all([document.fonts.ready, ...document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished.catch(() => {}))]));
};

test('landing page', async ({ page, request }) =>
{
    await request.post(`${API}/__e2e/reset`);
    await page.goto('/');
    await expect(page.getByText('Cart badge says')).toBeVisible();
    await settle(page);
    // As tall as the phone picture, its neighbour in the README (390x844): the trail from step 1 to step 4
    await page.screenshot({ path: path.join(OUT, 'landing.png'), fullPage: true, clip: { x: 0, y: 0, width: 1280, height: 2770 } });
});

test('coach page', async ({ page, request }) =>
{
    await page.setViewportSize({ width: 1280, height: 1000 });      // the whole explanation
    const { newId } = await demo(page, request);
    await page.goto(`/my/${newId}`);
    await expect(page.getByText('Words in this issue')).toBeVisible();
    await settle(page);
    await page.screenshot({ path: path.join(OUT, 'coach.png') });
});

test('hints and chat, dark', async ({ page, request }) =>
{
    await page.emulateMedia({ colorScheme: 'dark' });
    const { coachId } = await demo(page, request);
    await page.goto(`/my/${coachId}`);
    await expect(page.getByText('How do I run only the search tests?')).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 330));
    await settle(page);
    await page.screenshot({ path: path.join(OUT, 'hints-chat-dark.png') });
});

test('my issues', async ({ page, request }) =>
{
    await demo(page, request);
    await page.goto('/my');
    await expect(page.locator('.next-issue, .my-rows > li, .my-merged > li')).toHaveCount(5);
    await settle(page);
    await page.screenshot({ path: path.join(OUT, 'board.png') });
});

test('phone', async ({ browser, request }) =>
{
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: 'light', reducedMotion: 'reduce', baseURL: 'http://localhost:5174' });
    const page = await context.newPage();
    const { newId } = await demo(page, request);
    await page.goto(`/my/${newId}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await settle(page);
    await page.screenshot({ path: path.join(OUT, 'phone.png') });
    await context.close();
});

// 1200x630 card for LinkedIn, WhatsApp, Slack and X. Drawn with the app's own fonts and colours.
test('link preview image', async ({ browser, request }) =>
{
    await request.post(`${API}/__e2e/reset`);
    const context = await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1, colorScheme: 'light', baseURL: 'http://localhost:5174' });
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.locator('.brand-mark').first()).toBeVisible();
    await page.evaluate(() =>
    {
        const mark = document.querySelector('.brand-mark').outerHTML.replace(/width="\d+" height="\d+"/, 'width="44" height="44"');
        const stops = ['Find', 'Understand', 'Ask', 'Get unstuck', 'Merge'];
        document.body.innerHTML = `
          <div style="width:1200px;height:630px;box-sizing:border-box;padding:64px 80px 60px;background:var(--paper);color:var(--ink);font-family:var(--font-ui);display:flex;flex-direction:column;justify-content:space-between">
            <div style="display:flex;align-items:center;gap:14px;font-weight:700;font-size:32px;letter-spacing:-0.02em">${mark}FirstPR</div>
            <div>
              <div style="font-size:84px;font-weight:700;letter-spacing:-0.035em;line-height:1.0">Your first pull request,<br><span style="color:var(--marker-ink)">coached.</span></div>
              <div style="margin-top:26px;font-size:29px;line-height:1.4;color:var(--ink-2);max-width:940px">Good first issues nobody has claimed, explained in plain English, with hints while you write every line yourself.</div>
            </div>
            <div style="display:flex;align-items:center;gap:0;font-size:22px;font-weight:600;color:var(--ink-2)">
              ${stops.map((s, i) => `<span style="display:inline-flex;align-items:center;gap:10px"><span style="width:14px;height:14px;border-radius:50%;${i === stops.length - 1 ? 'background:var(--marker)' : 'border:2.5px solid var(--ink-2)'}"></span>${s}</span>${i < stops.length - 1 ? '<span style="flex:1;max-width:70px;margin:0 14px;border-top:2.5px dashed var(--line-strong, var(--ink-3))"></span>' : ''}`).join('')}
            </div>
          </div>`;
        document.body.style.margin = '0';
    });
    await settle(page);
    await page.screenshot({ path: path.join(__dirname, '..', '..', 'client', 'public', 'og.png'), clip: { x: 0, y: 0, width: 1200, height: 630 } });
    await context.close();
});
