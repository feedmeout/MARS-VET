/**
 * observer_codes: a teacher writes and reads their own paper-arm observer
 * codes, an admin reads and corrects everyone's, and nothing but bounded
 * tallies can be stored.
 *
 * Paper 3: "an observer-coding scheme maps each manual observation to its
 * automatic counterpart". The hub's Grading pane for PAPER classes saves one
 * document per team x station x week (js/observer-codes.js), keyed
 * `{teacherUid}__{classId}__{teamId}__W{week}__S{station}`. The rules mirror
 * the module's key list and bounds; the unit suite
 * (tests/unit/observer-coding.test.mjs) pins the two lists to each other.
 *
 * Cases: the owner's create, read of a missing document, and scoped query;
 * a colleague refused on every path; an admin's read, query, correction and
 * delete; a student refused; and the shape guard — the id must match the
 * body, the stamp must be the caller, no extra key, every tally in range and
 * of its type.
 *
 * Fails against the unmodified tree: 5 of 14 (every success case; the
 * collection had no rule, so every refusal held either way).
 *
 * Run via:  cd tests && npm run test:rules
 *
 * --test-concurrency=1 IS REQUIRED — see the note in
 * student-readable-secrets.test.mjs.
 */

import { test, before, after, beforeEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    initializeTestEnvironment,
    assertFails,
    assertSucceeds,
} from '@firebase/rules-unit-testing';
import {
    doc, setDoc, getDoc, getDocs, deleteDoc, updateDoc, collection, query, where,
} from 'firebase/firestore';

const here = dirname(fileURLToPath(import.meta.url));
const RULES_PATH = resolve(here, '..', '..', 'firestore.rules');

let testEnv;

before(async () => {
    testEnv = await initializeTestEnvironment({
        projectId: 'demo-test',
        firestore: { rules: readFileSync(RULES_PATH, 'utf8'), host: '127.0.0.1', port: 8080 },
    });
});
after(async () => { if (testEnv) await testEnv.cleanup(); });
beforeEach(async () => { await testEnv.clearFirestore(); await seed(); });

const A = 'teacher-a-uid';
const B = 'teacher-b-uid';
const ADMIN = 'admin-uid';

const idOf = (uid, team = 'T001', week = 2, station = 1) => `${uid}__C01__${team}__W${week}__S${station}`;

/** A coded station, as the hub's form saves it. */
const coded = (uid, over = {}) => ({
    teacherUid: uid, classId: 'C01', teamId: 'T001', scenarioId: 'hvac-refrigeration-02',
    week: 2, station: 1, condition: 'PAPER_ASYMMETRIC', coder: 'teacher',
    updatedAt: '2027-01-14T10:00:00.000Z',
    turns_navigator: 4, turns_narrator: 6, turns_recorder: 3, turns_critic: 2,
    shared_navigator: true, shared_narrator: true, shared_recorder: false, shared_critic: true,
    voted_navigator: true, voted_narrator: true, voted_recorder: true, voted_critic: true,
    hints_asked: 1, consensus: true, report_words: 112,
    ...over,
});

async function seed() {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, `teachers/${A}`), { activated: true });
        await setDoc(doc(db, `teachers/${B}`), { activated: true });
        await setDoc(doc(db, `teachers/${ADMIN}`), { activated: true, isAdmin: true });
        await setDoc(doc(db, `observer_codes/${idOf(B, 'T002')}`), coded(B, { teamId: 'T002' }));
    });
}

const as = (uid) => testEnv.authenticatedContext(uid).firestore();
const codes = (db) => collection(db, 'observer_codes');

test('the owner saves a coded station under the id the hub derives', async () => {
    await assertSucceeds(setDoc(doc(as(A), `observer_codes/${idOf(A)}`), coded(A)));
    // Re-saving in place (the form's Save on an existing station).
    await assertSucceeds(setDoc(doc(as(A), `observer_codes/${idOf(A)}`), coded(A, { report_words: 120 })));
});

test('a station not coded yet reads as missing, not as an error', async () => {
    const snap = await assertSucceeds(getDoc(doc(as(A), `observer_codes/${idOf(A, 'T009')}`)));
    assert.equal(snap.exists(), false);
});

test('blank codes are left out: only the key fields are required', async () => {
    const keysOnly = { teacherUid: A, classId: 'C01', teamId: 'T001', week: 2, station: 1,
        coder: 'observer', updatedAt: '2027-01-14T10:00:00.000Z' };
    await assertSucceeds(setDoc(doc(as(A), `observer_codes/${idOf(A)}`), keysOnly));
});

test('the owner queries their own codes on the stamp', async () => {
    await setDoc(doc(as(A), `observer_codes/${idOf(A)}`), coded(A));
    const snap = await assertSucceeds(getDocs(query(codes(as(A)), where('teacherUid', '==', A))));
    assert.deepEqual(snap.docs.map((d) => d.id), [idOf(A)]);
});

test('a colleague cannot read, query, overwrite or delete another teacher\'s codes', async () => {
    await assertFails(getDoc(doc(as(A), `observer_codes/${idOf(B, 'T002')}`)));
    await assertFails(getDocs(query(codes(as(A)), where('teacherUid', '==', B))));
    await assertFails(getDocs(codes(as(A))));
    await assertFails(setDoc(doc(as(A), `observer_codes/${idOf(B, 'T002')}`), coded(B, { teamId: 'T002' })));
    await assertFails(updateDoc(doc(as(A), `observer_codes/${idOf(B, 'T002')}`), { report_words: 1 }));
    await assertFails(deleteDoc(doc(as(A), `observer_codes/${idOf(B, 'T002')}`)));
});

test('nor create one stamped with a colleague\'s uid', async () => {
    await assertFails(setDoc(doc(as(A), `observer_codes/${idOf(B)}`), coded(B)));
    await assertFails(setDoc(doc(as(A), `observer_codes/${idOf(A)}`), coded(B)));
});

test('an admin reads, queries, corrects and deletes any teacher\'s codes', async () => {
    await assertSucceeds(getDoc(doc(as(ADMIN), `observer_codes/${idOf(B, 'T002')}`)));
    await assertSucceeds(getDocs(codes(as(ADMIN))));
    await assertSucceeds(updateDoc(doc(as(ADMIN), `observer_codes/${idOf(B, 'T002')}`), { report_words: 99 }));
    await assertSucceeds(deleteDoc(doc(as(ADMIN), `observer_codes/${idOf(B, 'T002')}`)));
});

test('a correction keeps the owner: the stamp cannot be moved', async () => {
    await assertFails(updateDoc(doc(as(ADMIN), `observer_codes/${idOf(B, 'T002')}`), { teacherUid: ADMIN }));
});

test('a student (or any non-teacher) is refused', async () => {
    const anon = testEnv.authenticatedContext('pupil', { firebase: { sign_in_provider: 'anonymous' } }).firestore();
    await assertFails(getDoc(doc(anon, `observer_codes/${idOf(B, 'T002')}`)));
    await assertFails(setDoc(doc(anon, `observer_codes/${idOf('pupil')}`), coded('pupil')));
    await assertFails(getDoc(doc(testEnv.unauthenticatedContext().firestore(), `observer_codes/${idOf(B, 'T002')}`)));
});

test('the id must be the one derived from the body', async () => {
    await assertFails(setDoc(doc(as(A), `observer_codes/${idOf(A, 'T001', 2, 2)}`), coded(A)));
    await assertFails(setDoc(doc(as(A), `observer_codes/${A}__anything`), coded(A)));
});

test('no extra key — no student id, no free-text note', async () => {
    await assertFails(setDoc(doc(as(A), `observer_codes/${idOf(A)}`), coded(A, { studentId: 'S001' })));
    await assertFails(setDoc(doc(as(A), `observer_codes/${idOf(A)}`), coded(A, { note: 'Maria talked most' })));
});

test('every tally in range', async () => {
    for (const over of [{ turns_critic: 100 }, { turns_navigator: -1 }, { hints_asked: 100 },
        { report_words: 5001 }]) {
        await assertFails(setDoc(doc(as(A), `observer_codes/${idOf(A)}`), coded(A, over)), JSON.stringify(over));
    }
    for (const [week, station] of [[13, 1], [2, 0], [2, 7]]) {
        await assertFails(setDoc(doc(as(A), `observer_codes/${idOf(A, 'T001', week, station)}`),
            coded(A, { week, station })), `W${week} S${station}`);
    }
});

test('and of its type', async () => {
    for (const over of [{ turns_recorder: '3' }, { turns_recorder: 2.5 }, { shared_critic: 'yes' },
        { consensus: 1 }, { coder: 'parent' }, { condition: 'paper asym; drop' },
        { scenarioId: 'a b' }, { updatedAt: 'x'.repeat(41) }]) {
        await assertFails(setDoc(doc(as(A), `observer_codes/${idOf(A)}`), coded(A, over)), JSON.stringify(over));
    }
});

test('the key fields are required', async () => {
    for (const k of ['coder', 'updatedAt']) {
        const body = coded(A);
        delete body[k];
        await assertFails(setDoc(doc(as(A), `observer_codes/${idOf(A)}`), body), k);
    }
});
