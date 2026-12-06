/**
 * A student may read their own team's grades, and nobody else's.
 *
 * gradingDecisions was teacher-only, and student-progress.html explained why
 * its grades panel was permanently empty: "it cannot simply be repointed at
 * gradingDecisions, where team grades actually live: firestore.rules keeps
 * that collection teacher-only, and opening it to students is a
 * research-consent question about publishing grades, not a wiring fix."
 *
 * That question is decided — students see their grades once a weekly class
 * is complete — so the rule is the wiring, scoped through the same
 * anchor /teams already trusts: the roster, matched against the caller's
 * verified token email.
 *
 * The cases that matter are the negative ones. A grade carries a numeric mark
 * and a teacher's written feedback about a named team's work; leaking one to
 * the wrong class is worse than showing none at all.
 *
 * Run via:  cd tests && npm run test:rules
 *
 * Or against a running emulator, from the repo root:
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 \
 *     node --test --test-concurrency=1 tests/firestore-rules/*.test.mjs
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
import { doc, setDoc, getDoc, getDocs, collection, query, where } from 'firebase/firestore';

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
beforeEach(async () => { await testEnv.clearFirestore(); });

const MINE = 'team_mine';
const THEIRS = 'team_theirs';
const ME = 'pupil@school.gr';
const CLASSMATE = 'other@school.gr';

/** Two teams with distinct rosters, and one graded report each. */
async function seed({ teamIdOnMine = MINE } = {}) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, `teams/${MINE}`), {
            name: 'Team A', roster: [ME], createdBy: 'teacher', classId: 'C01',
        });
        await setDoc(doc(db, `teams/${THEIRS}`), {
            name: 'Team B', roster: [CLASSMATE], createdBy: 'teacher', classId: 'C01',
        });
        await setDoc(doc(db, 'gradingDecisions/evt_mine'), {
            graded: true, grade: 85, feedback: 'Clear sequence, good handover.',
            team: 'Team A', scenarioId: 'hvac-refrigeration-01', locationIndex: 0,
            gradedBy: 'teacher@school.gr', teacherUid: 'teach-1', teamId: teamIdOnMine,
        });
        await setDoc(doc(db, 'gradingDecisions/evt_theirs'), {
            graded: true, grade: 42, feedback: 'Missing the pressure readings.',
            team: 'Team B', scenarioId: 'hvac-refrigeration-01', locationIndex: 0,
            gradedBy: 'teacher@school.gr', teacherUid: 'teach-1', teamId: THEIRS,
        });
    });
}

function student(email = ME) {
    return testEnv.authenticatedContext('uid-' + email, { email, email_verified: true })
        .firestore();
}

async function teacher(uid = 'teach-1') {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `teachers/${uid}`), { activated: true });
    });
    return testEnv.authenticatedContext(uid).firestore();
}

// ── the behaviour the decision requires ─────────────────────────────────────

test('a student can read their own team\'s grade', async () => {
    await seed();
    await assertSucceeds(getDoc(doc(student(), 'gradingDecisions/evt_mine')));
});

test('and can run the scoped query the page actually issues', async () => {
    await seed();
    await assertSucceeds(getDocs(query(
        collection(student(), 'gradingDecisions'), where('teamId', '==', MINE))));
});

test('the grading teacher still reads both teams\' grades', async () => {
    // Was "a teacher still reads everything", over an unfiltered list. A
    // teacher now reads the decisions stamped with their own uid, through the
    // scoped query the hub and the analytics dashboard issue — see
    // grading-teacher-scope.test.mjs.
    await seed();
    const t = await teacher();
    const snap = await assertSucceeds(getDocs(query(
        collection(t, 'gradingDecisions'), where('teacherUid', '==', 'teach-1'))));
    assert.deepEqual(snap.docs.map((d) => d.id).sort(), ['evt_mine', 'evt_theirs']);
});

// ── the cases that matter more ──────────────────────────────────────────────

test('a student CANNOT read another team\'s grade', async () => {
    await seed();
    await assertFails(getDoc(doc(student(), 'gradingDecisions/evt_theirs')));
});

test('nor query for it', async () => {
    await seed();
    await assertFails(getDocs(query(
        collection(student(), 'gradingDecisions'), where('teamId', '==', THEIRS))));
});

test('nor list the whole collection', async () => {
    // An unscoped list would hand a student every grade in the deployment —
    // marks and written feedback for teams they have nothing to do with.
    await seed();
    await assertFails(getDocs(collection(student(), 'gradingDecisions')));
});

test('a student not on ANY team reads nothing', async () => {
    await seed();
    const stranger = testEnv
        .authenticatedContext('uid-stranger', { email: 'stranger@school.gr', email_verified: true })
        .firestore();
    await assertFails(getDoc(doc(stranger, 'gradingDecisions/evt_mine')));
});

test('an anonymous session reads nothing', async () => {
    // Anonymous tokens carry no email claim, so the roster test cannot pass —
    // asserted rather than assumed, because that is the premise the /teams
    // rule rests on too.
    await seed();
    const anon = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(anon, 'gradingDecisions/evt_mine')));
});

test('students still cannot WRITE a grade', async () => {
    await seed();
    await assertFails(setDoc(doc(student(), 'gradingDecisions/evt_mine'),
        { graded: true, grade: 100, feedback: 'perfect', teamId: MINE }));
});

// ── the shapes that would otherwise deny everything ─────────────────────────

test('a legacy decision with no teamId denies only itself', async () => {
    // teamId arrived with a later fix; older docs have none. get() on
    // /teams/null is an EVALUATION error, which denies the whole read rather
    // than that one document — so the presence guard has to come first, and
    // the student's other grades must still be readable.
    await seed();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'gradingDecisions/evt_legacy'), {
            graded: true, grade: 70, feedback: 'from before teamId existed',
            team: 'Team A', gradedBy: 'teacher@school.gr',
        });
    });
    await assertFails(getDoc(doc(student(), 'gradingDecisions/evt_legacy')));
    await assertSucceeds(getDoc(doc(student(), 'gradingDecisions/evt_mine')));
});

test('a grade whose team was deleted denies only itself', async () => {
    // Same reasoning as the legacy case: exists() before get(), or one
    // deleted team takes the student's whole grades panel down with it.
    await seed({ teamIdOnMine: 'team_deleted_long_ago' });
    await assertFails(getDoc(doc(student(), 'gradingDecisions/evt_mine')));
});

test('an unverified email resolves through the roster only as it does on /teams', async () => {
    // The two rules must agree about who a student is. /teams tightened: a
    // roster match needs a PROVED address (verifiedPerson: verified by Google
    // or the link, or an account from before verification existed), because
    // e-mail sign-up is open and anyone could register a rostered address
    // first. This rule did not move with it, so such an account still read
    // the team's grades and the teacher's feedback.
    await seed();
    const unverified = testEnv
        .authenticatedContext('uid-unverified', { email: ME, email_verified: false })
        .firestore();
    await assertFails(getDoc(doc(unverified, 'gradingDecisions/evt_mine')));
    await assertFails(getDocs(query(collection(unverified, 'gradingDecisions'), where('teamId', '==', MINE))));
    // A grandfathered account still reads its grades, exactly as it reads its team.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'students/uid-legacy'), {
            uid: 'uid-legacy', role: 'student', email: ME, createdAt: new Date('2026-10-01T09:00:00Z'),
        });
    });
    const legacy = testEnv.authenticatedContext('uid-legacy', { email: ME, email_verified: false }).firestore();
    await assertSucceeds(getDoc(doc(legacy, 'gradingDecisions/evt_mine')));
    await assertSucceeds(getDoc(doc(legacy, `teams/${MINE}`)));
});
