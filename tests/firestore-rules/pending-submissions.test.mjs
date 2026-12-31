/**
 * Firestore rules: `pendingSubmissions`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
    doc,
    setDoc,
    getDoc,
    getDocs,
    updateDoc,
    deleteDoc,
    collection,
    addDoc,
    query,
    where,
    serverTimestamp,
} from 'firebase/firestore';
import {
    useRulesTestEnv,
    testEnv,
    unauth,
    authed,
    anonymous,
    seedTeacher,
    teammate,
    outsider,
    seedTeam,
} from './helpers.mjs';

useRulesTestEnv('demo-rules-pending-submissions');

// ---------------------------------------------------------------------
// The week-lock, on the server.
//
// The rule the study runs on: once a week is formally
// complete, revision only — no new entries and no edits. The app said so
// twice on the client (the scenario picker refuses to re-start a completed
// scenario, and session-lock's undoSubmission refuses a final doc with
// 'already-final') and the server enforced it nowhere: the update rule
// checked only the INCOMING status, so a doc already at 'final' could be
// overwritten by a fresh valid doc at 'pending'.
// ---------------------------------------------------------------------

const finalisedSubmission = () => ({
    teamId: 'team_a', recorderStudentId: 'S001', scenarioId: 's1', locationIndex: 0,
    responseText: 'the team submitted report', userText: 'x', wordCount: 4,
    timeSpentSec: 60, vocabUsed: [], recordedAt: serverTimestamp(),
    pendingUntilMs: 1, status: 'final', version: 1,
});
// The deterministic id session-lock.js writes: {teamId}__{scenarioId}__loc{N}.
// The rules check the doc id's team against the data's, and the caller
// against that team's roster.
const SUB_ID = 'team_a__s1__loc0';
async function seedSubmission(data) {
    await seedTeam('team_a');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `pendingSubmissions/${SUB_ID}`), data);
    });
    return SUB_ID;
}

test('week-lock: a FINALISED submission cannot be rewritten', async () => {
    let id;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'pendingSubmissions'),
            finalisedSubmission());
        id = ref.id;
    });
    // A complete, valid document whose incoming status is 'pending' must be
    // refused: it would replace the submitted report.
    await assertFails(setDoc(doc(authed('any-student'), `pendingSubmissions/${id}`),
        { ...finalisedSubmission(), responseText: 'overwritten', status: 'pending' }));
});

test('week-lock: a PENDING submission can still be resubmitted', async () => {
    // Undo-then-resubmit is a real flow and must not be collateral damage.
    const id = await seedSubmission({ ...finalisedSubmission(), status: 'pending' });
    await assertSucceeds(setDoc(doc(teammate(), `pendingSubmissions/${id}`),
        { ...finalisedSubmission(), responseText: 'revised', status: 'pending' }));
});

test('week-lock: finalising still works; the clock no longer moves post-create', async () => {
    // The control-field branch serves exactly one client flow — the commit
    // transaction's {status, finalizedAt, finalizedBy} — and must land on
    // 'final'. pendingUntilMs is written once at create and has no client
    // mutator; keeping it out of the branch closes half of the final→pending
    // rewrite bypass (see the ask-revise test below).
    const id = await seedSubmission({ ...finalisedSubmission(), status: 'pending' });
    await assertSucceeds(updateDoc(doc(teammate(), `pendingSubmissions/${id}`),
        { status: 'final', finalizedAt: serverTimestamp(), finalizedBy: 'recorder' }));
    // Once final, the clock field may no longer move.
    await assertFails(updateDoc(doc(teammate(), `pendingSubmissions/${id}`),
        { pendingUntilMs: 99 }));
});

test('week-lock: a FINALISED submission cannot be deleted either', async () => {
    // Undo does not need to delete a final doc: undoSubmission refuses
    // anything not 'pending' ('already-final') before it deletes, and the
    // 30-second strip is gone by the time a doc is final. An open delete would
    // allow the two-step rewrite the update branch refuses in one step: delete
    // the final doc, then create a fresh 'pending' one at the same
    // deterministic id, which the create rule accepts because the doc no
    // longer exists.
    let id;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'pendingSubmissions'),
            finalisedSubmission());
        id = ref.id;
    });
    await assertFails(deleteDoc(doc(authed('any-student'), `pendingSubmissions/${id}`)));
    // …so the recreate half meets an existing final doc, and the update
    // branch's week-lock refuses it.
    await assertFails(setDoc(doc(authed('any-student'), `pendingSubmissions/${id}`),
        { ...finalisedSubmission(), responseText: 'overwritten', status: 'pending' }));
    let kept = null;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        kept = (await getDoc(doc(ctx.firestore(), `pendingSubmissions/${id}`))).data();
    });
    assert.equal(kept && kept.status, 'final', 'the finalised report must still exist');
    assert.equal(kept.responseText, 'the team submitted report');
});

test('week-lock: a PENDING submission can still be deleted — that is the undo', async () => {
    // undoSubmission's transaction deletes the doc while it is 'pending', and
    // the local-fallback strip's plain delete does the same. Closing the
    // final case must not take a student's undo away.
    const id = await seedSubmission({ ...finalisedSubmission(), status: 'pending' });
    // Not by someone off the team's roster, though: the id is predictable.
    await assertFails(deleteDoc(doc(outsider(), `pendingSubmissions/${id}`)));
    await assertFails(deleteDoc(doc(anonymous('anon-x'), `pendingSubmissions/${id}`)));
    await assertSucceeds(deleteDoc(doc(teammate(), `pendingSubmissions/${id}`)));
});

test('week-lock: deleting a submission that was never written is still a no-op', async () => {
    // The local-fallback Undo deletes the deterministic id whether or not the
    // write behind it landed — after a 'refused' submit (consent withdrawn, a
    // set() the rules denied) there is nothing there. That delete must keep
    // succeeding, so that a permission-denied on it means one thing only: the
    // doc was final.
    await assertSucceeds(deleteDoc(doc(authed('any-student'), 'pendingSubmissions/never__written__loc0')));
    await assertSucceeds(deleteDoc(doc(unauth(), 'pendingSubmissions/never__written__loc0')));
});

test('pendingSubmissions: recorderStudentId is capped again, and null still passes', async () => {
    // The cap was DROPPED to dodge the same hazard — correctness bought by
    // giving up the size limit. strUnder keeps both.
    const base = {
        teamId: 'team_a', scenarioId: 's1', locationIndex: 0,
        responseText: 'x', userText: 'x', wordCount: 1, timeSpentSec: 1,
        vocabUsed: [], recordedAt: serverTimestamp(), pendingUntilMs: 1,
        status: 'pending', version: 1,
    };
    await seedTeam('team_a');
    await assertSucceeds(setDoc(doc(teammate(), `pendingSubmissions/${SUB_ID}`),
        { ...base, recorderStudentId: null }));
    await testEnv.withSecurityRulesDisabled((ctx) => deleteDoc(doc(ctx.firestore(), `pendingSubmissions/${SUB_ID}`)));
    await assertFails(setDoc(doc(teammate(), `pendingSubmissions/${SUB_ID}`),
        { ...base, recorderStudentId: 'A'.repeat(300) }));
});

test('pendingSubmissions accepts submittedByRole, and caps it', async () => {
    // The undo strip needs to know WHICH ROLE submitted, so every teammate's
    // screen can say the same true thing instead of each reading its own
    // seat. The key set here is hasOnly, so a client payload field WITHOUT a
    // matching rule change would deny every pending submission in the study —
    // the write is the submit.
    const base = {
        teamId: 'team_a', recorderStudentId: 'S001', scenarioId: 's1', locationIndex: 0,
        responseText: 'x', userText: 'x', wordCount: 1, timeSpentSec: 1,
        vocabUsed: [], recordedAt: serverTimestamp(), pendingUntilMs: 1,
        status: 'pending', version: 1,
    };
    await seedTeam('team_a');
    const clear = () => testEnv.withSecurityRulesDisabled((ctx) =>
        deleteDoc(doc(ctx.firestore(), `pendingSubmissions/${SUB_ID}`)));
    await assertSucceeds(setDoc(doc(teammate(), `pendingSubmissions/${SUB_ID}`),
        { ...base, submittedByRole: 'navigator' }));
    await clear();
    // Null is the honest value for a device that does not know its seat.
    await assertSucceeds(setDoc(doc(teammate(), `pendingSubmissions/${SUB_ID}`),
        { ...base, submittedByRole: null }));
    await clear();
    // Absent stays valid: docs written before the field existed, and the
    // rule must not reject a client that has not been updated.
    await assertSucceeds(setDoc(doc(teammate(), `pendingSubmissions/${SUB_ID}`), base));
    await clear();
    // Same defence-in-depth as its neighbours — a client cannot use a
    // free-text field as an injection point.
    await assertFails(setDoc(doc(teammate(), `pendingSubmissions/${SUB_ID}`),
        { ...base, submittedByRole: 'A'.repeat(100) }));
});

// =====================================================================
// pendingSubmissions — anonymous transactional submit window.
// Key-locked + size-capped create/overwrite; control-field-only updates
// (commit / ask-revise); delete (Undo) open until the doc is final. The
// rules are LIVE in production, so every legitimate client path is asserted
// to still work.
// They are defense-in-depth: the cross-team overwrite/delete risk needs
// App Check (no per-user identity here) and is NOT closed by the rules.
// =====================================================================

const PS_ID = 'team1__sc1__loc0';

// Mirrors the literal in session-lock.js writePendingSubmission, key for key.
function validPending(overrides = {}) {
    return {
        teamId: 'team1',
        recorderStudentId: 'P-123',
        submittedByRole: 'recorder',
        scenarioId: 'sc1',
        locationIndex: 0,
        responseText: 'We recommend draining the abscess and a course of antibiotics.',
        userText: 'draining the abscess and a course of antibiotics',
        wordCount: 10,
        timeSpentSec: 42,
        vocabUsed: ['abscess', 'antibiotics'],
        recordedAt: serverTimestamp(),
        pendingUntilMs: Date.now() + 30000,
        status: 'pending',
        version: 1,
        ...overrides,
    };
}

// Seed an existing doc (rules-disabled) so update/delete tests have a target,
// and the team whose roster the rules check.
async function seedPending(overrides = {}) {
    await seedTeam('team1');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `pendingSubmissions/${PS_ID}`),
            validPending(overrides));
    });
}

// Rewritten on purpose: this report used to be refused, and the older draft
// of the teammate in the seat was handed in in its place.
test('a report sent before a handover is the team’s, until the teammate has sent one', async () => {
    await seedTeam('team1');
    const ref = doc(teammate(), 'pendingSubmissions/' + PS_ID);
    await testEnv.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), 'teamSeats/team1__sc1__lesson1'), {
        seats: { '0': { role: 'critic' }, '1': { role: 'narrator' } }
    }));
    const sent = (more) => validPending({ sessionId: 'lesson1', ...more });
    // The Recorder's phone is back: nothing was sent meanwhile. Its corrected
    // version, sent offline too, follows the first.
    await assertSucceeds(setDoc(ref, sent()));
    await assertSucceeds(setDoc(ref, sent({ version: 2 })));
    // Taken back by the team, and sent by the teammate in the seat: that one stays.
    await assertSucceeds(deleteDoc(ref));
    await assertSucceeds(setDoc(ref, sent({ submittedByRole: 'critic' })));
    await assertFails(setDoc(ref, sent({ version: 3 })));
    await assertSucceeds(updateDoc(ref, { status: 'final', finalizedBy: 'S002' }));
    await assertFails(setDoc(ref, sent({ version: 3 })));
    // Nobody else sends in the teammate's place.
    await assertFails(setDoc(doc(teammate(), 'pendingSubmissions/team1__sc1__loc1'),
        sent({ locationIndex: 1, submittedByRole: 'critic' })));
    await assertSucceeds(setDoc(doc(teammate(), 'pendingSubmissions/team1__sc1__loc1'),
        sent({ locationIndex: 1, submittedByRole: 'navigator' })));
    await assertSucceeds(setDoc(doc(teammate(), 'pendingSubmissions/team1__sc1__loc2'), sent({ locationIndex: 2 })));
    // The next lesson starts with its own seats, and a page from before the lesson was named still sends.
    await testEnv.withSecurityRulesDisabled(ctx => deleteDoc(doc(ctx.firestore(), 'pendingSubmissions/' + PS_ID)));
    await assertSucceeds(setDoc(ref, sent({ sessionId: 'lesson2' })));
    await assertSucceeds(setDoc(ref, validPending({ version: 3 })));
});

test('pendingSubmissions: a rostered Recorder CAN create a valid pending doc', async () => {
    await seedTeam('team1');
    await assertSucceeds(setDoc(doc(teammate(), `pendingSubmissions/${PS_ID}`),
        validPending()));
});

test('pendingSubmissions: no sign-in, an anonymous session, or a non-member is refused', async () => {
    // The id is predictable ({teamId}__{scenario}__loc{N}), and the create was
    // open to any client: anyone could plant or overwrite a team's report.
    await seedTeam('team1');
    await assertFails(setDoc(doc(unauth(), `pendingSubmissions/${PS_ID}`), validPending()));
    await assertFails(setDoc(doc(anonymous('anon-x'), `pendingSubmissions/${PS_ID}`), validPending()));
    await assertFails(setDoc(doc(outsider(), `pendingSubmissions/${PS_ID}`), validPending()));
    // And a member cannot file under another team's id.
    await assertFails(setDoc(doc(teammate(), 'pendingSubmissions/team2__sc1__loc0'), validPending()));
});

test('pendingSubmissions: recorderStudentId may be null (Recorder without a pseudonym yet)', async () => {
    await seedTeam('team1');
    await assertSucceeds(setDoc(doc(teammate(), `pendingSubmissions/${PS_ID}`),
        validPending({ recorderStudentId: null })));
});

test('pendingSubmissions: create with extra/unexpected field is rejected', async () => {
    await seedTeam('team1');
    await assertFails(setDoc(doc(teammate(), `pendingSubmissions/${PS_ID}`),
        validPending({ evilField: 'pwn' })));
});

test('pendingSubmissions: create with status != pending is rejected', async () => {
    await seedTeam('team1');
    await assertFails(setDoc(doc(teammate(), `pendingSubmissions/${PS_ID}`),
        validPending({ status: 'final' })));
});

test('pendingSubmissions: oversized responseText (>50KB) is rejected', async () => {
    await seedTeam('team1');
    await assertFails(setDoc(doc(teammate(), `pendingSubmissions/${PS_ID}`),
        validPending({ responseText: 'A'.repeat(60000) })));
});

test('pendingSubmissions: resubmit overwrite (full valid doc) is allowed', async () => {
    await seedPending();
    await assertSucceeds(setDoc(doc(teammate(), `pendingSubmissions/${PS_ID}`),
        validPending({ responseText: 'Revised answer.', wordCount: 2 })));
});

test('pendingSubmissions: commit flip (status/finalizedAt/finalizedBy) is allowed', async () => {
    await seedPending();
    // Not by a non-member: force-finalizing another team's report is refused.
    await assertFails(updateDoc(doc(outsider(), `pendingSubmissions/${PS_ID}`), {
        status: 'final', finalizedAt: serverTimestamp(), finalizedBy: 'P-123',
    }));
    await assertSucceeds(updateDoc(doc(teammate(), `pendingSubmissions/${PS_ID}`), {
        status: 'final',
        finalizedAt: serverTimestamp(),
        finalizedBy: 'P-123',
    }));
});

test('pendingSubmissions: a final doc cannot be flipped back to pending', async () => {
    // The retired "ask-revise" breadth (status/pendingUntilMs) has no client
    // and would be a week-lock bypass: flip final→pending through the control
    // branch, then rewrite the content through the resubmit branch, which only
    // checks the CURRENT status. Both the two-field flip and a bare status
    // flip are refused; the control branch accepts only a diff that lands on
    // 'final'.
    await seedPending({ status: 'final' });
    await assertFails(updateDoc(doc(unauth(), `pendingSubmissions/${PS_ID}`), {
        status: 'pending',
        pendingUntilMs: Date.now() + 30 * 60 * 1000,
    }));
    await assertFails(updateDoc(doc(unauth(), `pendingSubmissions/${PS_ID}`), {
        status: 'pending',
    }));
});

test('pendingSubmissions: oversized responseText via partial update is rejected', async () => {
    await seedPending();
    // The size cap holds on the update path too: not a control-field-only
    // diff, and the full-overwrite branch's size cap rejects the huge value.
    // (A small content edit on a valid doc remains possible — the deterministic
    // doc id means any client can clobber a team's submission until App Check;
    // the rules only stop junk-key injection and oversized payloads.)
    await assertFails(updateDoc(doc(unauth(), `pendingSubmissions/${PS_ID}`), {
        responseText: 'A'.repeat(60000),
    }));
});

test('pendingSubmissions: update injecting a junk control-ish field is rejected', async () => {
    await seedPending();
    await assertFails(updateDoc(doc(unauth(), `pendingSubmissions/${PS_ID}`), {
        status: 'final',
        evilField: 'pwn',
    }));
});

test('pendingSubmissions: any teammate CAN delete a pending doc (Undo)', async () => {
    await seedPending();
    await assertFails(deleteDoc(doc(outsider(), `pendingSubmissions/${PS_ID}`)));
    await assertSucceeds(deleteDoc(doc(teammate(), `pendingSubmissions/${PS_ID}`)));
});

test('pendingSubmissions: nobody can delete a final doc', async () => {
    // The undo window is over once the commit transaction lands; a delete
    // after that is a destroyed report, not an undo.
    await seedPending({ status: 'final', finalizedAt: serverTimestamp(), finalizedBy: 'P-123' });
    await assertFails(deleteDoc(doc(unauth(), `pendingSubmissions/${PS_ID}`)));
    await assertFails(deleteDoc(doc(anonymous('teammate'), `pendingSubmissions/${PS_ID}`)));
});

test('pendingSubmissions: TEAM-readable (teammates subscribe via onSnapshot)', async () => {
    // It was world-readable: every team's report, to anyone, signed in or not.
    await seedPending();
    await assertSucceeds(getDoc(doc(teammate(), `pendingSubmissions/${PS_ID}`)));
    await assertSucceeds(getDocs(query(collection(teammate(), 'pendingSubmissions'),
        where('teamId', '==', 'team1'))));
    await seedTeacher('teacher-ps');
    await assertSucceeds(getDoc(doc(authed('teacher-ps'), `pendingSubmissions/${PS_ID}`)));
    await assertFails(getDoc(doc(unauth(), `pendingSubmissions/${PS_ID}`)));
    await assertFails(getDoc(doc(anonymous('anon-x'), `pendingSubmissions/${PS_ID}`)));
    await assertFails(getDoc(doc(outsider(), `pendingSubmissions/${PS_ID}`)));
    await assertFails(getDocs(collection(outsider(), 'pendingSubmissions')));
});
