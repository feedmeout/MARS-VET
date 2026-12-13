/**
 * A student registered as "TEST USER" and the teacher's "Logged-in students"
 * roster showed "(no name)" — with the email right there beside it.
 *
 * THE RACE. student-login.html has three writers of students/{uid}:
 *
 *   1. The registration handler: createUserWithEmailAndPassword →
 *      updateProfile({displayName}) → set the doc with the typed name.
 *   2. The auth-state upsert: fires the INSTANT the account is created —
 *      before updateProfile has run, so user.displayName is still null. It
 *      wrote `name: user.displayName || ''`, and because it performs two
 *      reads first (tombstone + owners), it usually landed LAST — merging ''
 *      over the name the registration had just stored.
 *   3. The Google-login write, with the same `displayName || ''` shape.
 *
 * And the registration write was a plain set(), so when the upsert landed
 * FIRST instead, registration wiped the `teacherUids: []` seed — the field
 * the roster's unclaimed-students query matches on — leaving the new
 * student invisible until their next sign-in. Opposite order, different hole.
 *
 * The fix makes every writer order-independent: a name is stamped only when
 * one is actually known (merge leaves the field alone otherwise), and the
 * registration write merges instead of overwriting.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const SRC = readSource(resolve(repo, 'ar-app/student-login.html'), 'utf8');

test('no writer merges an EMPTY name over the students doc', () => {
    // The bug, in one pattern: `name: <anything> || ''` in a students-doc
    // payload. Empty string is a legal merge value, so it silently replaces
    // the real name; the only safe empty name is an absent field.
    assert.doesNotMatch(SRC, /name:\s*(?:user|result\.user)\.displayName\s*\|\|\s*''/,
        "a falsy displayName must OMIT the name field, not write ''");
});

test('the auth-state upsert stamps the name only when one is known', () => {
    const at = SRC.indexOf('if (user.displayName) payload.name = user.displayName;');
    assert.notEqual(at, -1,
        'the upsert must add name conditionally — it fires before registration sets displayName');
});

test('the registration doc write merges instead of overwriting', () => {
    // A plain set() here erases the teacherUids seed when the auth-state
    // upsert wins the race, hiding the student from the roster.
    const reg = SRC.indexOf('// Save student info');
    assert.notEqual(reg, -1, 'the registration write must still exist');
    const write = SRC.slice(reg, SRC.indexOf(');', SRC.indexOf(".set(", reg)) + 2);
    assert.match(write, /\{\s*merge:\s*true\s*\}/,
        'registration must merge so it cannot strip fields the upsert seeded');
});

test('the Google write still records a name when the account has one', () => {
    // The guard must not swing the other way and stop stamping names at all.
    assert.match(SRC, /if \(result\.user\.displayName\) gPayload\.name = result\.user\.displayName;/,
        'a populated Google displayName must still reach the doc');
});
