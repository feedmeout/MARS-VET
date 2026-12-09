/**
 * Help-requests update/delete are teacher-only, as the block always
 * claimed.
 *
 * The /help-requests block in firestore.rules described its write side as
 * "auth-only delete/update for teachers", but the grant was
 * `allow update, delete: if request.auth != null` — and every student in
 * the study holds an anonymous session, so that predicate is true for the
 * whole cohort. Any student who learned a help-request doc id (a shared
 * tablet, a console log, the dashboard's snapshot) could delete another
 * team's request or flip `resolved` / rewrite `note` so the teacher never saw
 * it. The audit's emulator probe showed exactly that: an anonymous-provider
 * context with a different uid succeeded at both deleteDoc and updateDoc on
 * a seeded request, and no rules test asserted otherwise.
 *
 * The only client that ever updates or deletes a help request is the
 * attention queue's mark-handled action (teacher-dashboard/attention-queue.js),
 * which runs as a signed-in teacher — the same isTeacher() the read rule
 * already demands before the card can be seen at all. So the grant is now
 * isTeacher(), and the emulator suites carry the negative case.
 *
 * NOT changed: create stays open to the anonymous student client — that is
 * the "Need help?" write itself, key-locked and size-capped earlier.
 *
 * Fails against the unmodified tree: cases 1, 2, 3 and 4 (4 of 5).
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

const RULES = read('firestore.rules');

/** The /help-requests match block plus the comment that introduces it. */
function helpRequestsBlock() {
    const at = RULES.indexOf('match /help-requests/{requestId} {');
    assert.notEqual(at, -1, 'the /help-requests block is gone');
    const intro = RULES.lastIndexOf('// Help requests (teacher attention queue).', at);
    assert.notEqual(intro, -1, 'the block\'s introductory comment is gone');
    const next = RULES.indexOf('\n    match /', at + 1);
    return RULES.slice(intro, next === -1 ? RULES.length : next);
}

test('case 1: update and delete are the class teacher\'s (or an admin\'s)', () => {
    // ownsResponseOrAdmin(): an activated teacher whose uid the request is
    // stamped with, or an admin. It was isTeacher(), every teacher.
    const block = helpRequestsBlock();
    assert.match(block, /allow update, delete: if ownsResponseOrAdmin\(\);/,
        'update/delete must be teacher-only — request.auth != null is every student');
});

test('case 2: the anonymous-cohort grant is gone', () => {
    const block = helpRequestsBlock();
    assert.ok(!/allow update, delete: if request\.auth != null/.test(block),
        'the old grant let any anonymous student dismiss another team\'s request');
});

test('case 3: the block comment no longer describes a gate the rule did not have', () => {
    const block = helpRequestsBlock();
    assert.ok(!/auth-only delete\/update for teachers/.test(block),
        '"auth-only … for teachers" was the claim the grant contradicted');
    assert.match(block, /teacher-only delete\/update/);
});

test('case 4: the emulator suites carry the student-cannot-dismiss case', () => {
    const rules = read('tests/firestore-rules/help-requests.test.mjs');
    const adversarial = read('tests/firestore-rules/adversarial.test.mjs');
    assert.match(rules, /help-requests: another STUDENT cannot delete or resolve it/);
    assert.match(rules, /help-requests: the teacher attention queue CAN mark one handled/);
    assert.match(adversarial, /ATTACK: dismiss or rewrite another team\\?'s help request/);
});

test('case 5: the only client writer still fits the tightened rule', () => {
    // The student side only ever .add()s; the delete lives in the attention
    // queue, which runs as a teacher on hub.html / the dashboard.
    const queue = read('ar-app/teacher-dashboard/attention-queue.js');
    const index = read('ar-app/index.html');
    assert.match(queue, /collection\('help-requests'\)\.doc\(meta\.requestId\)\.delete\(\)/);
    assert.match(index, /collection\('help-requests'\)\.add\(doc\)/);
    assert.ok(!/collection\('help-requests'\)[^\n]*\.(update|delete|set)\(/.test(index),
        'index.html must not have grown a student-side update/delete path');
});
