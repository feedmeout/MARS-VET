/**
 * ADVERSARIAL rules pass — the attacker's side of the boundary.
 *
 * The per-collection files beside this one assert the invariants the rules
 * were WRITTEN to hold. They were written alongside them, by the same
 * reasoning, so they largely confirm what their author already believed. The adversarial pass starts from the other
 * end: given an anonymous student token — which is what every learner in the
 * study holds — what can actually be reached?
 *
 * The targets are chosen by what it would cost to lose, in a study with
 * minors: free-text a student wrote, consent records, another teacher's class,
 * and the admin bootstrap.
 *
 * Where an attack SUCCEEDS and that is known and accepted, the test says so
 * and names the decision — silence would read as "nobody tried".
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test, before, after, beforeEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    initializeTestEnvironment, assertFails, assertSucceeds,
} from '@firebase/rules-unit-testing';
import {
    doc, setDoc, getDoc, getDocs, updateDoc, deleteDoc,
    collection, query, where, limit, serverTimestamp,
} from 'firebase/firestore';

const here = dirname(fileURLToPath(import.meta.url));
const RULES_PATH = resolve(here, '..', '..', 'firestore.rules');
const PROJECT_ID = 'demo-adversarial';

let testEnv;

before(async () => {
    testEnv = await initializeTestEnvironment({
        projectId: PROJECT_ID,
        firestore: { rules: readFileSync(RULES_PATH, 'utf8'), host: '127.0.0.1', port: 8080 },
    });
});
after(async () => { if (testEnv) await testEnv.cleanup(); });
beforeEach(async () => { await testEnv.clearFirestore(); });

/** What every student in the study actually holds. */
const student = (uid = 'attacker') => testEnv.authenticatedContext(uid, {
    firebase: { sign_in_provider: 'anonymous' },
}).firestore();
const stranger = () => testEnv.unauthenticatedContext().firestore();
// A real e-mail account that is NOT on the team's roster: what anyone can
// mint, since e-mail sign-up is open.
const signedUpStranger = () => testEnv.authenticatedContext('signed-up', {
    email: 'nobody@example.org', email_verified: false,
}).firestore();
const teacher = (uid) => testEnv.authenticatedContext(uid).firestore();

async function seed(path, data) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), path), data);
    });
}

// ---------------------------------------------------------------------------
// The thing the study cannot afford to lose: what a student wrote.
// ---------------------------------------------------------------------------

test('ATTACK: read another student\'s help-request note', async () => {
    // Free text a student types when they are stuck. The note WAS world-readable,
    // and the fix shipped during an Actions outage that stopped
    // it deploying for six hours.
    await seed('help-requests/victim', {
        studentId: 'victim', classCode: 'C01', note: { en: 'i think i broke it' },
    });
    await assertFails(getDoc(doc(student(), 'help-requests/victim')));
    await assertFails(getDoc(doc(stranger(), 'help-requests/victim')));
    // And the listing form the attention queue itself uses.
    await assertFails(getDocs(query(collection(student(), 'help-requests'),
        where('classCode', '==', 'C01'), limit(50))));
});

test('ATTACK: read the consent register', async () => {
    // Who consented, and to what. In a study with minors the register is the
    // record that must not leak.
    await seed('consents/victim', { studentId: 'victim', consented: true });
    await assertFails(getDoc(doc(student(), 'consents/victim')));
    await assertFails(getDocs(query(collection(stranger(), 'consents'), limit(50))));
});

test('ATTACK: read questionnaire responses', async () => {
    await seed('questionnaires/r1', { studentId: 'victim', answers: { q1: 'x' } });
    await assertFails(getDoc(doc(student(), 'questionnaires/r1')));
    await assertFails(getDocs(query(collection(student(), 'questionnaires'), limit(50))));
});

test('ATTACK: enumerate the student roster', async () => {
    await seed('students/victim', { pseudonym: 'Falcon-12', classCode: 'C01' });
    await assertFails(getDocs(query(collection(student(), 'students'), limit(50))));
    await assertFails(getDocs(query(collection(stranger(), 'students'), limit(50))));
});

test('ATTACK: read someone else\'s graded work', async () => {
    await seed('gradingDecisions/e1', { grade: 'B', feedback: 'see me' });
    await assertFails(getDoc(doc(student(), 'gradingDecisions/e1')));
    await assertFails(getDoc(doc(stranger(), 'gradingDecisions/e1')));
});

// ---------------------------------------------------------------------------
// Escalation.
// ---------------------------------------------------------------------------

test('ATTACK: make myself a teacher', async () => {
    await assertFails(setDoc(doc(student(), 'teachers/attacker'), { activated: true }));
});

test('ATTACK: make myself an ADMIN', async () => {
    await seed('teachers/attacker', { activated: true });
    await assertFails(updateDoc(doc(student(), 'teachers/attacker'), { isAdmin: true }));
    await assertFails(updateDoc(doc(teacher('attacker'), 'teachers/attacker'), { isAdmin: true }));
});

test('ATTACK: read the secure settings (admin PIN and friends)', async () => {
    await seed('secureSettings/adminPin', { value: '1234' });
    await assertFails(getDoc(doc(student(), 'secureSettings/adminPin')));
    await assertFails(getDoc(doc(stranger(), 'secureSettings/adminPin')));
});

test('ATTACK: rewrite the condition assignments (breaks the experiment)', async () => {
    // Which arm each student is in. A student flipping an assignment corrupts the
    // between-condition comparison the whole study exists to make.
    await seed('settings/conditionAssignments', { 'stu-1': 'AR_ASYMMETRIC' });
    await assertFails(updateDoc(doc(student(), 'settings/conditionAssignments'),
        { 'stu-1': 'CONTROL' }));
    await assertFails(getDoc(doc(student(), 'settings/conditionAssignments')));
});

test('ATTACK: steal ownership of a session doc', async () => {
    // sessions allows anonymous create (ingest) but the ownership stamp is
    // write-once — otherwise an attacker re-stamps another class's session
    // with its own uid and can then read it.
    await seed('sessions/s1', { teacherUid: 'real-teacher', scenarioId: 'hvac-refrigeration-01' });
    await assertFails(updateDoc(doc(student(), 'sessions/s1'), { teacherUid: 'attacker' }));
    await assertFails(updateDoc(doc(teacher('attacker'), 'sessions/s1'), { teacherUid: 'attacker' }));
    await assertFails(getDoc(doc(teacher('attacker'), 'sessions/s1')));
});

test('ATTACK: end another teacher\'s live class', async () => {
    // The hub's sweep once silently ended a different teacher's in-progress
    // session, locking that class out of a timed writing task.
    await seed('teachers/teacher-b', { activated: true });
    await seed('classSessions/cs1', { teacherId: 'teacher-a', status: 'active' });
    await assertFails(updateDoc(doc(teacher('teacher-b'), 'classSessions/cs1'), { status: 'ended' }));
    await assertFails(deleteDoc(doc(teacher('teacher-b'), 'classSessions/cs1')));
});

test('ATTACK: delete the erasure audit trail', async () => {
    // The record proving a withdrawal was honoured.
    await seed('erasureAudit/a1', { requestId: 'r1', collections: ['events'] });
    await assertFails(deleteDoc(doc(student(), 'erasureAudit/a1')));
    await assertFails(getDoc(doc(student(), 'erasureAudit/a1')));
    await seed('teachers/t1', { activated: true });
    await assertFails(deleteDoc(doc(teacher('t1'), 'erasureAudit/a1')));
});

test('ATTACK: mark someone else\'s erasure request done without erasing', async () => {
    await seed('deletionRequests/r1', { studentId: 'victim', status: 'pending' });
    await assertFails(updateDoc(doc(student(), 'deletionRequests/r1'), { status: 'done' }));
    await assertFails(getDoc(doc(student(), 'deletionRequests/r1')));
});

test('ATTACK: read another teacher\'s event stream', async () => {
    await seed('events/e1', { teacherUid: 'teacher-a', eventType: 'writing_submission' });
    await assertFails(getDoc(doc(teacher('teacher-b'), 'events/e1')));
    await assertFails(getDoc(doc(student(), 'events/e1')));
});

// ---------------------------------------------------------------------------
// Unbounded writes — the cheap way to make a project expensive.
// ---------------------------------------------------------------------------

test('ATTACK: write an enormous help-request note', async () => {
    // `note` is free text on a collection any anonymous client may
    // write to, and it was the only unbounded field.
    const huge = 'A'.repeat(20000);
    await assertFails(setDoc(doc(student(), 'help-requests/spam'), {
        studentId: 'a', teamId: 't', classCode: 'C01', note: { en: huge },
    }));
});

test('ATTACK: smuggle extra fields into a help request', async () => {
    await assertFails(setDoc(doc(student(), 'help-requests/spam2'), {
        studentId: 'a', teamId: 't', classCode: 'C01', note: { en: 'hi' },
        resolved: true, isAdmin: true, arbitrary: 'x'.repeat(5000),
    }));
});

test('ATTACK: dismiss or rewrite another team\'s help request', async () => {
    // update/delete were `request.auth != null` — true for every anonymous
    // student — so a stuck team's card could be made to vanish from the
    // teacher's attention queue by anyone holding the doc id.
    await seed('help-requests/victim', {
        studentId: 'S001', teamId: 'team-1', classCode: 'C1',
        note: { en: 'we cannot open the AR scene', el: '' }, resolved: false,
    });
    await assertFails(deleteDoc(doc(student(), 'help-requests/victim')));
    await assertFails(updateDoc(doc(student(), 'help-requests/victim'), { resolved: true }));
    await assertFails(updateDoc(doc(student(), 'help-requests/victim'),
        { note: { en: 'all good', el: '' } }));
    await assertFails(deleteDoc(doc(stranger(), 'help-requests/victim')));
});

test('ATTACK: a stranger plants pseudonymised_ids_meta docs before any student signs in', async () => {
    // create had bounds on `next` but no auth clause, so a first write of
    // {next: 501} from nobody would have sent every reservation to the heal
    // path, and any doc id at all could be dropped into a collection every
    // student device reads.
    await assertFails(setDoc(doc(stranger(), 'pseudonymised_ids_meta/studentCounter'), { next: 501 }));
    await assertFails(setDoc(doc(stranger(), 'pseudonymised_ids_meta/latest'), { counts: { students: 999 } }));
    await assertFails(setDoc(doc(stranger(), 'pseudonymised_ids_meta/junk'), { a: 'x'.repeat(5000) }));
});

// ---------------------------------------------------------------------------
// KNOWN-OPEN. Named, not hidden.
// ---------------------------------------------------------------------------

test('CLOSED: in-progress team writing is readable by the team only', async () => {
    // It was KNOWN-OPEN, on the premise that "students are anonymous, so no
    // rule can bind a write to a team". The premise was out of date: only
    // e-mail and Google students are ever placed on a team (roster
    // auto-placement), and the roster on /teams is teacher-written. Reads now
    // need the caller's token e-mail on that roster (onTeamRoster), and list
    // queries must name the team.
    await seed('teams/other-team', { id: 'other-team', roster: ['member@school.gr'], members: [] });
    await seed('teamDrafts/other-team__s1__loc0', { teamId: 'other-team', text: 'our half-written report' });
    await assertFails(getDoc(doc(stranger(), 'teamDrafts/other-team__s1__loc0')));
    await assertFails(getDoc(doc(student(), 'teamDrafts/other-team__s1__loc0')));
    await assertFails(getDoc(doc(signedUpStranger(), 'teamDrafts/other-team__s1__loc0')));
    await assertFails(getDocs(collection(signedUpStranger(), 'teamDrafts')));
});

// ---------------------------------------------------------------------------
// The DESTRUCTIVE half — closed.
// ---------------------------------------------------------------------------

test('ATTACK: destroy another team\'s in-progress work', async () => {
    // The finding reads as unfixable: cross-team writes cannot be bound to
    // a team because students are anonymous. That is true of create/update —
    // and it was never true of DELETE on teamDrafts and teamDecisions. Both were
    // `allow delete: if true`, so any client, authenticated or not, could erase
    // any team's work outright. A delete carries no incoming document, so the
    // shape validators guarding create/update never applied to it.
    //
    // The rules claimed delete was open "so a re-entry can clear a stale
    // draft". No such caller exists: no path in the client deletes either
    // collection. It was a destructive verb with no user.
    for (const [path, seedDoc] of [
        ['teamDrafts/d9', { teamId: 'other-team', text: 'our half-written report' }],
        ['teamDecisions/x9', { teamId: 'other-team', choice: 'A' }],
    ]) {
        await seed(path, seedDoc);
        await assertFails(deleteDoc(doc(stranger(), path)));
        await assertFails(deleteDoc(doc(student(), path)));
    }
});

test('pendingSubmissions delete stays open to the TEAM on a pending doc — it is the undo, not a hole', async () => {
    // THE CORRECTION THAT MATTERS. pendingSubmissions looked identical to the two
    // above and was closed with them; the existing suite caught it. A
    // `.delete()` grep misses it because `session-lock.js` `undoSubmission()`
    // deletes inside a TRANSACTION (`tx.delete(ref)`), which is how the
    // 30-second undo strip works. Closing it would make a mis-submission
    // permanent for a student.
    //
    // Open to the team, that is, not to anyone: the id is predictable, so a
    // stranger could take any team's submission back.
    await seed('teams/other-team', { id: 'other-team', roster: ['member@school.gr'], members: [] });
    const path = 'pendingSubmissions/other-team__s1__loc9';
    await seed(path, { teamId: 'other-team', responseText: 'draft', status: 'pending' });
    await assertFails(deleteDoc(doc(stranger(), path)));
    await assertFails(deleteDoc(doc(student(), path)));
    await assertFails(deleteDoc(doc(signedUpStranger(), path)));
    // An account that merely CLAIMS the rostered address is not the member:
    // e-mail sign-up is open, so anyone can register it unverified.
    const claimant = testEnv.authenticatedContext('claimant', { email: 'member@school.gr' }).firestore();
    await assertFails(deleteDoc(doc(claimant, path)));
    const member = testEnv.authenticatedContext('member', { email: 'member@school.gr', email_verified: true }).firestore();
    await assertSucceeds(deleteDoc(doc(member, path)));
});

test('a rostered address must be PROVED: verified, or an account from before verification existed', async () => {
    // student-login.html now sends a verification link; accounts made before
    // it are grandfathered by their students doc's server createdAt.
    await seed('teams/t-v', { id: 't-v', roster: ['kid@school.gr'], members: [] });
    const unverified = testEnv.authenticatedContext('kid-new', { email: 'kid@school.gr' }).firestore();
    await assertFails(getDoc(doc(unverified, 'teams/t-v')));
    const verified = testEnv.authenticatedContext('kid-v', { email: 'kid@school.gr', email_verified: true }).firestore();
    await assertSucceeds(getDoc(doc(verified, 'teams/t-v')));
    // Grandfathered: registered before the cutoff, never asked to verify.
    await seed('students/kid-old', { uid: 'kid-old', role: 'student', email: 'kid@school.gr',
        createdAt: new Date('2026-10-01T09:00:00Z') });
    const legacy = testEnv.authenticatedContext('kid-old', { email: 'kid@school.gr' }).firestore();
    await assertSucceeds(getDoc(doc(legacy, 'teams/t-v')));
    // And the stamp cannot be forged: a new account may only write createdAt as now.
    await assertFails(setDoc(doc(unverified, 'students/kid-new'), { uid: 'kid-new', role: 'student',
        email: 'kid@school.gr', createdAt: new Date('2026-10-01T09:00:00Z') }));
    await assertSucceeds(setDoc(doc(unverified, 'students/kid-new'), { uid: 'kid-new', role: 'student',
        email: 'kid@school.gr', createdAt: serverTimestamp() }));
    // ...and that stamp, written now, does not grandfather it. The cutoff was
    // once a day after the rules went live, so for those hours any new
    // account's own server stamp passed it.
    await assertFails(getDoc(doc(unverified, 'teams/t-v')));
    // The cutoff is the moment the rule went live (seeded either side of it).
    await seed('students/kid-morning', { uid: 'kid-morning', role: 'student', email: 'kid@school.gr',
        createdAt: new Date('2026-11-19T11:30:00Z') });
    const morning = testEnv.authenticatedContext('kid-morning', { email: 'kid@school.gr' }).firestore();
    await assertSucceeds(getDoc(doc(morning, 'teams/t-v')));
    await seed('students/kid-later', { uid: 'kid-later', role: 'student', email: 'kid@school.gr',
        createdAt: new Date('2026-11-19T12:00:00Z') });
    const later = testEnv.authenticatedContext('kid-later', { email: 'kid@school.gr' }).firestore();
    await assertFails(getDoc(doc(later, 'teams/t-v')));
});

test('ATTACK: delete a FINALISED report, then file a new one in its place', async () => {
    // The undo only ever takes back a 'pending' doc, so the delete grant stops
    // at 'final'. While it did not, deleting a submitted report and creating a
    // fresh 'pending' doc at the same deterministic id rewrote the team's
    // record in two steps — the rewrite the update rule refuses in one.
    const path = 'pendingSubmissions/other-team__s1__loc0';
    await seed(path, { teamId: 'other-team', responseText: 'the submitted report', status: 'final' });
    await assertFails(deleteDoc(doc(stranger(), path)));
    await assertFails(deleteDoc(doc(student(), path)));
});

test('a teacher can still clear a stale draft, so cleanup needs no rules change', async () => {
    await seed('teachers/cleanup-teacher', { activated: true });
    await seed('teamDrafts/d10', { teamId: 't', text: 'stale' });
    await assertSucceeds(deleteDoc(doc(teacher('cleanup-teacher'), 'teamDrafts/d10')));
});

test('CLOSED: and so are pending submissions and team decisions', async () => {
    await seed('teams/other-team', { id: 'other-team', roster: ['member@school.gr'], members: [] });
    await seed('pendingSubmissions/other-team__s1__loc1', { teamId: 'other-team', responseText: 'draft' });
    await seed('teamDecisions/other-team__s1__dp1', { teamId: 'other-team', choice: 'A' });
    for (const db of [stranger(), student(), signedUpStranger()]) {
        await assertFails(getDoc(doc(db, 'pendingSubmissions/other-team__s1__loc1')));
        await assertFails(getDoc(doc(db, 'teamDecisions/other-team__s1__dp1')));
    }
});
