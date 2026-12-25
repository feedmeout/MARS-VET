/**
 * A wipe that promises to keep the owner does not delete them, and says so
 * when an account stayed behind.
 *
 * With --keep-admin and no account holding the admin claim, the wipe deleted
 * every account, the owner's with them, and reported "Wipe complete". An admin
 * made in the hub holds no claim. An account the server refused to delete was
 * reported as a finished wipe too.
 *
 * Fails against the unmodified tree: the file does not load (no
 * deleteAccounts); against the tree with that function alone, 1 of 3.
 * Passes with the fix: 3 of 3.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authTargets, deleteAccounts } from '../../scripts/wipe-firebase.mjs';

test('--keep-admin refuses when no account holds the admin claim', () => {
    const users = [{ uid: 'owner' }, { uid: 't1', customClaims: { admin: false } }];
    assert.throws(() => authTargets(users, { keepAdmin: true }), /No account holds the admin claim/);
    assert.deepEqual(authTargets(users), { uids: ['owner', 't1'], kept: 0 }, 'without the flag every account goes, as asked');
});

test('a project with no accounts left can be wiped again', () => {
    assert.deepEqual(authTargets([], { keepAdmin: true }), { uids: [], kept: 0 });
});

test('accounts the server did not delete are counted over every batch', async () => {
    const uids = Array.from({ length: 1001 }, (_, i) => 'u' + i);
    const calls = [];
    const auth = { async deleteUsers(batch) {
        calls.push(batch.length);
        return { successCount: batch.length - 1, failureCount: 1, errors: [{ index: 0, error: new Error('refused') }] };
    } };
    const { log, warn } = console;
    console.log = console.warn = () => {};
    try { assert.equal(await deleteAccounts(auth, uids), 2); } finally { Object.assign(console, { log, warn }); }
    assert.deepEqual(calls, [1000, 1]);
});

// The "Wipe live data" workflow runs in a public repository, where anyone can read the log.
// Fails against the unmodified tree, which printed the uid and the server's own words.
test('an account that was not deleted is counted in the log, never named', async () => {
    const auth = { async deleteUsers() {
        const error = Object.assign(new Error('no permission for uid-of-a-student'), { code: 'auth/insufficient-permission' });
        return { successCount: 0, failureCount: 1, errors: [{ index: 0, error }] };
    } };
    const { log, warn } = console;
    const said = [];
    console.log = console.warn = (...words) => said.push(words.join(' '));
    try { await deleteAccounts(auth, ['uid-of-a-student']); } finally { Object.assign(console, { log, warn }); }
    assert.ok(!said.join('\n').includes('uid-of-a-student'), said.join('\n'));
    assert.ok(said.join('\n').includes('auth/insufficient-permission'), 'the reason is still told');
});
