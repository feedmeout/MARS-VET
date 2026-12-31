/**
 * Two writes the rules refused, so two features never worked.
 *
 * ── Team Undo never retracted the shared truth ──────────────────────────────
 *
 * A team submits a location's report; within the 30-second window a teammate
 * taps Undo. SessionLock.undoSubmission deletes the pendingSubmissions doc,
 * every device runs _retractTeamSubmission, and the LOCAL markers clear — the
 * students are told "Your team withdrew the last report — the scenario is open
 * again". The shared half never lands:
 *
 *     teamDrafts/{key}.set({ submitted:false, wordCount:0,
 *                            retractedAt, updatedAt }, { merge:true })
 *
 * isValidTeamDraft() locks the key set with hasOnly() over sixteen names, and
 * `retractedAt` is not one of them. For a merge, request.resource.data is the
 * MERGED document, so the rule sees the new key and denies — the repo's own
 * rules test pins that semantics (an `evilField` merge onto an existing draft
 * must fail). The finalized doc therefore keeps submitted:true and its
 * original wordCount, LeaderboardSystem.primeTeamSubmissionTruth keeps
 * counting the withdrawn report's words in the team's standing, and
 * _fetchTeamCompletionTruth still reports the location as submitted on every
 * teammate's completion summary. The students are told it was withdrawn and
 * the research record says it was not.
 *
 * `retractedAt` is the right field to keep, not to drop: without it nothing
 * distinguishes "withdrawn" from "never submitted" in the record.
 *
 * ── The revision-phase marker could never be written ────────────────────────
 *
 * mcSyncRevisionForClass writes classSessions/revision_<classId> with
 * { sessionId, classId, className, state:'revision', startTime } — and no
 * teacherId. The create rule is
 * `isTeacher() && request.resource.data.teacherId == request.auth.uid`, and a
 * direct read of an absent map key raises in CEL, which denies. set(merge) on
 * a document that does not exist IS a create, so the doc never appears and the
 * update branch — which does tolerate a missing teacherId — is never reachable
 * either. The marker could not be written for any class, on any retry.
 *
 * What that costs: the student shell subscribes to classSessions for its
 * classId and opens revision mode on `state === 'revision'`. That branch never
 * fired, so after the six-week course, with no live session running, the whole
 * class sat on "Waiting for your teacher" for the entire revision phase with
 * nothing on either screen explaining why. The only trace was a console.warn.
 *
 * The adjacent update and delete clauses already use the safe
 * .get('teacherId', null) idiom, so the direct access in create is deliberate:
 * a classSessions doc is supposed to name its owner. The writer was the thing
 * that was wrong, and it now stamps one like the live-session writer does.
 *
 * A later change: the CLIENT no longer publishes the marker. Reviewing the
 * change showed that switching on a feature with no production history broke
 * four things, two of them study-design decisions still open; see
 * tests/unit/revision-marker-stays-off.test.mjs. The cases below still
 * test the RULE, which is unchanged and correct: whenever the publish is
 * switched back on, an owned marker must be accepted and an unowned one
 * refused. They assert what the server permits, not what the client sends.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    initializeTestEnvironment,
    assertFails,
    assertSucceeds,
} from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc } from 'firebase/firestore';
import { strict as assert } from 'node:assert';

const here = dirname(fileURLToPath(import.meta.url));
const RULES_PATH = resolve(here, '..', '..', 'firestore.rules');
const APP = readFileSync(resolve(here, '..', '..', 'ar-app/app.js'), 'utf8');

let testEnv;
before(async () => {
    testEnv = await initializeTestEnvironment({
        projectId: 'demo-test',
        firestore: { rules: readFileSync(RULES_PATH, 'utf8'), host: '127.0.0.1', port: 8080 },
    });
});
after(async () => { if (testEnv) await testEnv.cleanup(); });
beforeEach(async () => { await testEnv.clearFirestore(); });

// A confirmed address, as firestore.rules verifiedPerson requires for a
// roster match since e-mail verification.
const student = (uid = 'stud-1') =>
    testEnv.authenticatedContext(uid, { email: uid + '@school.gr', email_verified: true }).firestore();

async function teacher(uid = 'teach-1') {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `teachers/${uid}`), { activated: true });
    });
    return testEnv.authenticatedContext(uid).firestore();
}

// ── Team Undo ───────────────────────────────────────────────────────────────

const DRAFT_KEY = 'teamDrafts/T001__hvac-refrigeration-01__loc0';

async function seedSubmitted() {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        // The team exists, with the student on its roster: a T### with no
        // team doc is a deleted team, and its leftovers are closed.
        await setDoc(doc(ctx.firestore(), 'teams/T001'), { id: 'T001', roster: ['stud-1@school.gr'], members: [] });
        await setDoc(doc(ctx.firestore(), DRAFT_KEY), {
            teamId: 'T001', scenarioId: 'hvac-refrigeration-01', locationIndex: 0,
            text: 'the report', role: 'recorder', updatedAt: 1,
            submitted: true, wordCount: 42, integrationScore: 3,
            submittedByRole: 'recorder', submittedAt: 1,
        });
    });
}

/** Exactly the payload _retractTeamSubmission sends, as student() stud-1. */
const RETRACTION = () => ({
    submitted: false, wordCount: 0, retractedAt: Date.now(), updatedAt: Date.now(),
    writerUid: 'stud-1',
});

test('a delayed retraction cannot withdraw a resubmission or its word count', async () => {
    await seedSubmitted();
    const draft = doc(student(), DRAFT_KEY);
    await assertSucceeds(setDoc(draft, RETRACTION(), { merge: true }));
    const next = { submitted: true, wordCount: 5, text: 'second report with more words', writerUid: 'stud-1' };
    for (const status of ['pending', 'final']) {
        await testEnv.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(),
            DRAFT_KEY.replace('teamDrafts/', 'pendingSubmissions/')), { status, version: 2 }));
        await assertSucceeds(setDoc(draft, next, { merge: true }));
        await assertFails(setDoc(draft, RETRACTION(), { merge: true }));
        await assertFails(setDoc(draft, { teamId: 'T001', text: 'old draft', writerUid: 'stud-1' }));
        assert.equal((await getDoc(draft)).data().wordCount, 5);
    }
});

test('a teammate CAN retract the shared submission', async () => {
    await seedSubmitted();
    await assertSucceeds(setDoc(doc(student(), DRAFT_KEY), RETRACTION(), { merge: true }));
});

test('and the record then says withdrawn, not still submitted', async () => {
    await seedSubmitted();
    await setDoc(doc(student(), DRAFT_KEY), RETRACTION(), { merge: true });
    // withSecurityRulesDisabled resolves void — capture, do not return.
    let after_ = null;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        after_ = (await getDoc(doc(ctx.firestore(), DRAFT_KEY))).data();
    });
    assert.ok(after_, 'the draft doc vanished');
    assert.equal(after_.submitted, false, 'the standing would still count this report');
    assert.equal(after_.wordCount, 0, 'and still count its words');
    assert.ok(typeof after_.retractedAt === 'number',
        'withdrawn must be distinguishable from never-submitted');
});

test('the key lock is still a lock — junk is still refused', async () => {
    // The fix adds ONE name. It must not have opened the door.
    await seedSubmitted();
    await assertFails(setDoc(doc(student(), DRAFT_KEY),
        { evilField: 'pwn' }, { merge: true }));
    await assertFails(setDoc(doc(student(), DRAFT_KEY),
        { submitted: false, retractedAtt: Date.now() }, { merge: true }));
});

test('the client still sends the field the rule now allows', async () => {
    // If the write ever drops retractedAt, the rules allowance is dead weight
    // and "withdrawn" becomes indistinguishable from "never submitted" again.
    const at = APP.indexOf('retractedAt:');
    assert.notEqual(at, -1, 'app.js no longer stamps a retraction time');
    // The whole write, up to the handler of its failure. It is sent in one of
    // two ways: in a transaction when the Undo comes late, plainly otherwise.
    const end = APP.indexOf('taken.catch(', at);
    assert.notEqual(end, -1, 'app.js no longer sends the retraction as `taken`');
    const around = APP.slice(Math.max(0, at - 600), end);
    assert.match(around, /submitted: false/);
    assert.match(around, /wordCount: 0/);
    assert.equal(around.match(/takenBack, \{ merge: true \}/g)?.length, 2,
        'both ways merge into the record');
    // And it writes as the teammate who tapped Undo: the merged doc would
    // otherwise keep the Recorder's writerUid, which the rules refuse.
    assert.match(around, /writerUid: this\._draftWriterUid\(\)/);
});

// ── the revision-phase marker ───────────────────────────────────────────────

test('a teacher CAN publish the revision marker for their class', async () => {
    const t = await teacher();
    await assertSucceeds(setDoc(doc(t, 'classSessions/revision_C01'), {
        sessionId: 'revision_C01', classId: 'C01', className: 'B1',
        state: 'revision', startTime: new Date().toISOString(),
        teacherId: 'teach-1',
    }, { merge: true }));
});

test('and re-publishing it is still fine', async () => {
    // mcSyncRevisionForClass runs on every class-mode paint, not once.
    const t = await teacher();
    const ref = doc(t, 'classSessions/revision_C01');
    const payload = {
        sessionId: 'revision_C01', classId: 'C01', className: 'B1',
        state: 'revision', startTime: new Date().toISOString(), teacherId: 'teach-1',
    };
    await assertSucceeds(setDoc(ref, payload, { merge: true }));
    await assertSucceeds(setDoc(ref, payload, { merge: true }));
});

test('an unowned marker is still refused — the rule did not move', async () => {
    // The writer was wrong, not the rule. A classSessions doc must name its
    // owner, or the ownership checks on update/delete have nothing to check.
    const t = await teacher();
    await assertFails(setDoc(doc(t, 'classSessions/revision_C01'), {
        sessionId: 'revision_C01', classId: 'C01', className: 'B1',
        state: 'revision', startTime: new Date().toISOString(),
    }, { merge: true }));
});

test('and one stamped for somebody else is refused', async () => {
    const t = await teacher();
    await assertFails(setDoc(doc(t, 'classSessions/revision_C01'), {
        sessionId: 'revision_C01', classId: 'C01', className: 'B1',
        state: 'revision', startTime: new Date().toISOString(),
        teacherId: 'some-other-teacher',
    }, { merge: true }));
});
