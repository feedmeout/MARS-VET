/**
 * The hub says it enables no IndexedDB persistence; it loads a script
 * that asks for it.
 *
 * The fix added <script src="analytics/firebase-service.js"> to hub.html so the
 * teacher leaderboard could read real standings. That script's constructor
 * runs init() whenever Firebase is configured, and init() awaits
 * db.enablePersistence({ synchronizeTabs: true }) on the shared Firestore
 * instance — so every production hub load DOES request persistence. Whether
 * it takes is a race: the SDK rejects it (failed-precondition) once any read
 * has started Firestore, and the sign-in gate's teachers read runs in an
 * asynchronous auth callback that may land either side of the script tag.
 *
 * Three hub comments and one test header built reasoning on the opposite
 * claim ("no page in the hub enables IndexedDB persistence"). The change
 * corrects the two in the grading/leaderboard region of the file — the
 * timeout rationale on the team-grade commit, and the script-tag note,
 * which now records the side effect — and pins the premise so the claim
 * cannot quietly return. The gate comment near the top of the file, the
 * subject-save timeout note, the hub.subj.err.saveTimeout copy and the
 * teacher-gate-consistency test header carried the same claim; the fix corrected
 * those (hub-persistence-comments-consistent.test.mjs pins them).
 *
 * DELIBERATELY NOT DONE: no behaviour change. Neither forcing persistence
 * off for the hub nor guaranteeing it on is decided here; the corrected
 * comments say that the bounded writes report instead of assuming either.
 *
 * Fails against the unmodified tree: 2 of 3.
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
const HUB = read('ar-app/hub.html');
const FS = read('ar-app/analytics/firebase-service.js');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

test('the premise — the hub loads a script that enables persistence', () => {
    assert.match(HUB, /<script src="analytics\/firebase-service\.js"><\/script>/);
    const fs = code(FS);
    // The constructor keeps init()'s promise (resolveTeacherScope waits on it).
    assert.match(fs, /if \(window\.IS_FIREBASE_CONFIGURED\) \{\s*(?:this\._initPromise = )?this\.init\(\);/, 'the constructor self-initialises');
    assert.match(fs, /await this\.db\.enablePersistence\(\{ synchronizeTabs: true \}\)/, 'and init asks for persistence');
});

test('the team-grade commit no longer reasons from "no persistence"', () => {
    const at = HUB.indexOf('async function gradeTeamReport(');
    assert.notEqual(at, -1, 'gradeTeamReport moved — re-point this test');
    const commitAt = HUB.indexOf('await hubWithTimeout(batch.commit(), HUB_SAVE_TIMEOUT_MS);', at);
    assert.notEqual(commitAt, -1, 'the bounded commit is gone');
    const rationale = HUB.slice(at, commitAt);
    assert.ok(!/no page in the hub enables IndexedDB/.test(rationale),
        'the comment still claims the hub enables no persistence');
    assert.match(rationale, /enablePersistence|IndexedDB persistence/, 'it should say what the page actually does');
    assert.match(rationale, /may live only in/, 'and not overclaim the other way either');
});

test('the script-tag note records the side effect', () => {
    const at = HUB.indexOf('<script src="analytics/firebase-service.js"></script>');
    const note = HUB.slice(HUB.lastIndexOf('<!--', at), at);
    assert.match(note, /enablePersistence\(\{ synchronizeTabs: true \}\)/,
        'the script-tag note describes the read-path fix but not the persistence request it brings');
    assert.match(note, /failed-precondition/, 'and that it can lose the ordering race');
});
