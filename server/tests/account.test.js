// Sign-in (what FirstPR keeps from GitHub) and deleting an account.
const { useDatabase, makeUser, cookieFor, github } = require('./helpers');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../app');
const User = require('../models/User');
const Issue = require('../models/Issue');
const Contribution = require('../models/Contribution');
const UsageHold = require('../models/UsageHold');
const { today } = require('../services/quotaService');

useDatabase();

// Runs the GitHub callback the way the browser does after GitHub sends the user back.
async function signIn()
{
    const res = await request(app).get('/api/auth/github/callback?code=fake-code&state=s1')
        .set('Cookie', 'oauth_state=s1').expect(302);
    assert.match(String(res.headers['set-cookie']), /token=[^;]+;/);
    return User.findOne({ githubID: String(github.profile.id) });
}
const usersCollection = () => mongoose.connection.db.collection('users');

describe('sign-in', () =>
{
    test('asks GitHub for the public profile only (no scopes)', async () =>
    {
        const res = await request(app).get('/api/auth/github').expect(302);
        const url = new URL(res.headers.location);
        assert.equal(url.hostname, 'github.com');
        assert.equal(url.searchParams.get('scope'), null);
    });

    test('keeps id, username and avatar, never the email', async () =>
    {
        const user = await signIn();
        assert.equal(user.userName, 'octo-tester');
        const raw = await usersCollection().findOne({ _id: user._id });
        assert.equal(raw.email, undefined);
    });

    test('removes an email that an older version saved', async () =>
    {
        await usersCollection().updateOne({ githubID: String(github.profile.id) }, { $set: { email: 'old@example.com' } });
        const user = await signIn();
        const raw = await usersCollection().findOne({ _id: user._id });
        assert.equal(raw.email, undefined);
    });
});

describe('deleting an account', () =>
{
    test('needs a login', async () =>
    {
        await request(app).delete('/api/auth/me').expect(401);
    });

    test('removes the user and their saved issues, and signs them out', async () =>
    {
        const user = await makeUser({ aiUsage: { day: today(), count: 7 } });
        const other = await makeUser();
        const issue = await Issue.create({ githubIssueID: 'del-1', repo: 'acme/widgets', number: 1, title: 'T', url: 'https://github.com/acme/widgets/issues/1' });
        await Contribution.create({ user: user._id, issue: issue._id, chat: [{ role: 'user', text: 'hi' }] });
        await Contribution.create({ user: other._id, issue: issue._id });

        const res = await request(app).delete('/api/auth/me').set('Cookie', cookieFor(user)).expect(204);
        assert.match(String(res.headers['set-cookie']), /token=;/);
        assert.equal(await User.findById(user._id), null);
        assert.equal(await Contribution.countDocuments({ user: user._id }), 0);
        assert.equal(await Contribution.countDocuments({ user: other._id }), 1, "other users' data stays");
        assert.ok(await Issue.findById(issue._id), 'the shared issue stays');
        await request(app).get('/api/auth/me').set('Cookie', cookieFor(user)).expect(401);
    });

    test("signing in again the same day doesn't reset the AI limit", async () =>
    {
        const githubID = String(github.profile.id);
        await User.deleteOne({ githubID });
        const user = await makeUser({ githubID, userName: 'octo-tester', aiUsage: { day: today(), count: 12 } });
        await request(app).delete('/api/auth/me').set('Cookie', cookieFor(user)).expect(204);
        assert.equal((await UsageHold.findOne({ githubID })).count, 12);

        const again = await signIn();
        assert.deepEqual({ day: again.aiUsage.day, count: again.aiUsage.count }, { day: today(), count: 12 });
        assert.equal(await UsageHold.countDocuments({ githubID }), 0, 'the hold is used up');
    });

    test('keeps no hold when no AI was used today', async () =>
    {
        const user = await makeUser({ aiUsage: { day: '2020-01-01', count: 30 } });
        await request(app).delete('/api/auth/me').set('Cookie', cookieFor(user)).expect(204);
        assert.equal(await UsageHold.countDocuments({ githubID: user.githubID }), 0);
    });
});
