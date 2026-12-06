/**
 * Revoking a teacher left `isAdmin: true`.
 *
 * revokeTeacher() wrote { activated:false, activationRequested:false,
 * revokedAt } and never touched isAdmin. But every server-side privilege is
 * keyed off that flag, not off `activated`:
 *
 *   isTeacher()        activated == true || isAdmin == true
 *   isExistingAdmin()  isAdmin == true
 *
 * So the revoked account kept the teacher PIN hash (secureSettings), admin
 * deletes on sessions/events, and teacher approval. Worse, firestore.rules
 * ends the teachers block with `allow update: if isExistingAdmin();` — so it
 * could write `activated: true` straight back to its own doc and un-revoke
 * itself. All revocation actually did was remove it from the roster, which
 * queries activated == true.
 *
 * The rules are correct as written: an admin legitimately may edit any teacher
 * doc. The bug is that revocation never stopped the account being an admin, so
 * the fix is at the write site.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

// The revokeTeacher() update payload, extracted from source.
function revokePayload() {
    const src = read('ar-app/hub.html');
    const at = src.indexOf('async function revokeTeacher(');
    assert.notEqual(at, -1, 'revokeTeacher must still exist');
    const updateAt = src.indexOf(".collection('teachers').doc(teacherId).update({", at);
    assert.notEqual(updateAt, -1, 'revokeTeacher must still write the teacher doc');
    return src.slice(updateAt, src.indexOf('});', updateAt));
}

test('revoking clears isAdmin, not just activated', () => {
    const payload = revokePayload();
    assert.match(payload, /isAdmin:\s*false/,
        'revocation must clear the flag that actually grants privilege');
    assert.match(payload, /activated:\s*false/,
        'revocation must still clear activated');
});

test('the other revocation fields survive', () => {
    // activationRequested:false keeps a revoked teacher out of the "Pending
    // approval" list; revokedAt is the audit trail. Neither should be lost
    // while adding the isAdmin clear.
    const payload = revokePayload();
    assert.match(payload, /activationRequested:\s*false/,
        'a revoked teacher must not reappear as a fresh request');
    assert.match(payload, /revokedAt:/, 'the revocation timestamp must survive');
});

test('both privilege predicates still key off isAdmin', () => {
    // If either predicate is ever rewritten, the reason revocation must clear
    // isAdmin changes — and the fix would need revisiting.
    const rules = read('firestore.rules');
    const isTeacher = rules.slice(rules.indexOf('function isTeacher()'),
                                  rules.indexOf('function isExistingAdmin()'));
    assert.match(isTeacher, /isAdmin/,
        'isTeacher() grants on isAdmin, which is why revocation must clear it');
    const isAdmin = rules.slice(rules.indexOf('function isExistingAdmin()'),
                                rules.indexOf('function isDesignatedAdmin()'));
    assert.match(isAdmin, /isAdmin.*==\s*true/s,
        'isExistingAdmin() is purely isAdmin == true');
});

test('the admin-update branch that enables self-reactivation still exists', () => {
    // The escalation path is `allow update: if isExistingAdmin();`, which lets
    // an admin write any teacher doc INCLUDING THEIR OWN, so a revoked account
    // that kept isAdmin could set activated:true again. The rule is correct —
    // admins do need to edit teacher docs — which is exactly why the client
    // must not leave a revoked account holding the flag.
    const rules = read('firestore.rules');
    const teachers = rules.slice(rules.indexOf('match /teachers/{teacherId}'),
                                 rules.indexOf('match /students/'));
    assert.match(teachers, /allow update: if isExistingAdmin\(\);/,
        'the admin-update branch is what revocation has to close by clearing isAdmin');
});

test('the designated-admin re-stamp is left alone', () => {
    // hub.html re-stamps isAdmin:true for the designated admin email on load.
    // That is intended (it is how the console can never be locked out) and the
    // plan explicitly says not to touch it. Revoking yourself is separately
    // blocked in revokeTeacher.
    const src = read('ar-app/hub.html');
    assert.match(src, /if \(isAdmin && !doc\.data\(\)\.isAdmin\)/,
        'the designated-admin bootstrap must survive');
    assert.match(src, /You can't revoke your own admin access/,
        'self-revocation must still be refused');
});
