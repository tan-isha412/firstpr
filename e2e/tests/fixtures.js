// Every test starts from the same data: a signed-in student (onboarded) and a new user (not onboarded).
const base = require('@playwright/test');

const API = 'http://localhost:5099';

exports.test = base.test.extend({
    tokens: [async ({ request }, use) =>
    {
        const res = await request.post(`${API}/__e2e/reset`);
        base.expect(res.ok()).toBeTruthy();
        await use(await res.json());
    }, { auto: true }],
    // signIn('student' | 'newbie') puts that user's sign-in cookie in the browser
    signIn: async ({ context, tokens }, use) =>
    {
        await use(async (who) => context.addCookies([{ name: 'token', value: tokens[who], url: 'http://localhost:5174', httpOnly: true, sameSite: 'Lax' }]));
    },
});
exports.expect = base.expect;
