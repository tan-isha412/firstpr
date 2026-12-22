// Sign-in (what FirstPR keeps from GitHub) and logging out.
const { useDatabase, makeUser, cookieFor, github } = require('./helpers');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../app');
const User = require('../models/User');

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

describe('logging out', () =>
{
    test('the first sign-in goes straight through, the one after a logout shows the account picker', async () =>
    {
        const first = await request(app).get('/api/auth/github').expect(302);
        assert.equal(new URL(first.headers.location).searchParams.get('prompt'), null);

        const out = await request(app).post('/api/auth/logout').set('Cookie', cookieFor(await makeUser())).expect(200);
        const pick = String(out.headers['set-cookie']).match(/pick_account=1/);
        assert.ok(pick, 'logout leaves a note to pick the account next time');

        const next = await request(app).get('/api/auth/github').set('Cookie', 'pick_account=1').expect(302);
        assert.equal(new URL(next.headers.location).searchParams.get('prompt'), 'select_account');
        assert.match(String(next.headers['set-cookie']), /pick_account=;/, 'used once');
    });

    test('there is no way to delete an account from the app', async () =>
    {
        await request(app).delete('/api/auth/me').set('Cookie', cookieFor(await makeUser())).expect(404);
    });
});
