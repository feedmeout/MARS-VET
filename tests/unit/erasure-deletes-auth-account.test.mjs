/**
 * An erasure purge deletes the learner's Firebase Auth account.
 *
 * Pupils can sign in with e-mail and password or with Google, so the Auth
 * account keeps an e-mail address and a display name after the Firestore
 * documents are purged. scripts/erasure-auth-account.mjs deletes it as the
 * last step of the purge, never a teacher's account, and throws on any error
 * other than "no such user" so the request is not reported done while the
 * account still exists. The first cases run that module against fakes; the
 * last checks that the purge calls it before a request is marked done.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const { deleteAuthAccount } = await import(
    pathToFileURL(resolve(repo, 'scripts/erasure-auth-account.mjs')).href);

function fakes({ teachers = [], deleteError = null } = {}) {
    const deleted = [];
    const auth = {
        async deleteUser(uid) {
            if (deleteError) throw deleteError;
            deleted.push(uid);
        },
    };
    const db = {
        collection(name) {
            assert.equal(name, 'teachers', 'only the teachers collection is consulted');
            return { doc: (id) => ({ get: async () => ({ exists: teachers.includes(id) }) }) };
        },
    };
    return { auth, db, deleted };
}

test('a learner\'s account is deleted', async () => {
    const { auth, db, deleted } = fakes();
    assert.equal(await deleteAuthAccount({ auth, db, authUid: 'pupil-1' }), 'deleted');
    assert.deepEqual(deleted, ['pupil-1']);
});

test('a teacher\'s account is never deleted', async () => {
    const { auth, db, deleted } = fakes({ teachers: ['teacher-1'] });
    assert.equal(await deleteAuthAccount({ auth, db, authUid: 'teacher-1' }), 'kept-teacher');
    assert.deepEqual(deleted, []);
});

test('a request without a uid deletes nothing', async () => {
    const { auth, db, deleted } = fakes();
    for (const authUid of [undefined, null, '']) {
        assert.equal(await deleteAuthAccount({ auth, db, authUid }), 'no-account');
    }
    assert.deepEqual(deleted, []);
});

test('a dry run deletes nothing', async () => {
    const { auth, db, deleted } = fakes();
    assert.equal(await deleteAuthAccount({ auth, db, authUid: 'pupil-1', dryRun: true }), 'would-delete');
    assert.deepEqual(deleted, []);
});

test('an account that is already gone counts as erased', async () => {
    const err = Object.assign(new Error('no user'), { code: 'auth/user-not-found' });
    const { auth, db } = fakes({ deleteError: err });
    assert.equal(await deleteAuthAccount({ auth, db, authUid: 'pupil-1' }), 'not-found');
});

test('any other failure is thrown, not reported as erased', async () => {
    const err = Object.assign(new Error('caller lacks permission'), { code: 'auth/insufficient-permission' });
    const { auth, db } = fakes({ deleteError: err });
    await assert.rejects(deleteAuthAccount({ auth, db, authUid: 'pupil-1' }), /lacks permission/);
});

test('the purge deletes the account before it marks a request done', () => {
    const src = readFileSync(resolve(repo, 'scripts/process-deletion-requests.mjs'), 'utf8');
    assert.match(src, /import \{ deleteAuthAccount \} from '\.\/erasure-auth-account\.mjs';/);
    const purge = src.slice(src.indexOf('async function purgeExpired'), src.indexOf('// ---- TEAMS REDACTION'));
    const call = purge.indexOf('await deleteAuthAccount(');
    const done = purge.indexOf("status: 'done'");
    assert.ok(call !== -1 && done !== -1 && call < done,
        'deleteAuthAccount must run inside purgeExpired, before the request is marked done');
});
