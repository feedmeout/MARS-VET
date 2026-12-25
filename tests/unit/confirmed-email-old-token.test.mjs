/**
 * A student who has confirmed their e-mail is let in to their team at once, on a page opened after the confirmation too.
 *
 * firestore.rules (verifiedPerson) read the confirmation from the sign-in token, which keeps the value it was minted
 * with for up to an hour. When a page opens, Firebase reloads the account, so user.emailVerified is true there while the
 * token still says false. The retry after a refused team read (app.js _refreshVerifiedToken) stopped at
 * user.emailVerified and never asked for a new token: a student who registered, opened the link in the e-mail and went
 * on from there read "Your teacher will add you to a team." for the rest of the hour, with the team already formed.
 *
 * Seen on 2026-12-25 with the real Firebase Auth SDK and a stand-in for its server: page load, account true, token false.
 *
 * Old code: 2 of 4 fail (the page opened after the confirmation, and the renewal that failed once). New code: 4 pass.
 *
 * Run via:  cd tests && node --test unit/confirmed-email-old-token.test.mjs
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource } from './source.mjs';

const APP = appSource();

/** The method with a signed-in student; `server` is whether the address is confirmed there. */
function student({ account, token, server = true, renewalFails = 0 }) {
    const calls = [];
    const user = {
        email: 'kid@school.example', isAnonymous: false, emailVerified: account,
        reload: async () => { calls.push('reload'); user.emailVerified = server; },
        getIdTokenResult: async () => ({ claims: { email_verified: token } }),
        getIdToken: async (force) => {
            calls.push(force ? 'renew' : 'read');
            if (renewalFails-- > 0) throw new Error('auth/network-request-failed');
            token = server;
        },
    };
    const start = APP.indexOf('    async _refreshVerifiedToken() {');
    assert.notEqual(start, -1);
    const body = APP.slice(start, APP.indexOf('\n    }\n', start) + 6);
    const app = new Function('firebase', `return { ${body} };`)({ auth: () => ({ currentUser: user }) });
    return { refresh: () => app._refreshVerifiedToken(), calls, tokenSays: () => token };
}

test('a page opened after the confirmation renews the token', async () => {
    const s = student({ account: true, token: false });
    await s.refresh();
    assert.deepEqual(s.calls, ['renew']);
    assert.equal(s.tokenSays(), true);
});

test('a page open since before the confirmation reloads the account first', async () => {
    const s = student({ account: false, token: false });
    await s.refresh();
    assert.deepEqual(s.calls, ['reload', 'renew']);
    assert.equal(s.tokenSays(), true);
});

test('a renewal that failed is made on the next retry', async () => {
    const s = student({ account: false, token: false, renewalFails: 1 });
    await s.refresh();
    assert.equal(s.tokenSays(), false);
    await s.refresh();
    assert.equal(s.tokenSays(), true);
});

test('nothing is renewed for a token that is confirmed, nor for an address that is not', async () => {
    const confirmed = student({ account: true, token: true });
    await confirmed.refresh();
    assert.deepEqual(confirmed.calls, []);
    const not = student({ account: false, token: false, server: false });
    await not.refresh();
    assert.deepEqual(not.calls, ['reload']);
});
