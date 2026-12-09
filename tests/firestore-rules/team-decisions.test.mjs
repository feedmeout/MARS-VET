/**
 * Firestore rules: `teamDecisions`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
    doc,
    setDoc,
    getDoc,
    getDocs,
    deleteDoc,
    collection,
    query,
    where,
} from 'firebase/firestore';
import {
    useRulesTestEnv,
    testEnv,
    unauth,
    authed,
    teammate,
    outsider,
    seedTeam,
} from './helpers.mjs';

useRulesTestEnv('demo-rules-team-decisions');

// =====================================================================
// teamDecisions — the Decision Point recorder gate's shared team-answer
// doc (decision-system.js). Teammates merge advisory `suggestions.<role>`
// picks in; the holder of the Recorder's seat (the Recorder, or the teammate
// it passed to, js/recorder-seat.js) merges the
// official `optionId` + `submittedByRole` on top, and every teammate's
// onSnapshot mirrors it. Both client writes use set(..., {merge:true})
// with silent .catch(() => {}), so a rules regression kills the whole
// real-time sync without any visible error — CI must pin the contract.
// Same anonymous-friendly, key-locked + size-capped defense as teamDrafts.
// =====================================================================

const TDEC_ID = 'T025__tourism-01__loc0__dp1';

// Base fields every teamDecisions write carries (decision-system.js
// _publishSuggestion / _publishOfficialAnswer).
function validDecisionBase(overrides = {}) {
    return {
        teamId: 'T025',
        scenarioId: 'tourism-01',
        locationIndex: 0,
        decisionId: 'dp1',
        updatedAt: Date.now(),
        ...overrides,
    };
}

async function seedDecision(data) {
    await seedTeam('T025');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `teamDecisions/${TDEC_ID}`),
            data || validDecisionBase({ suggestions: { navigator: 'opt2' } }));
    });
}

test('teamDecisions: a rostered teammate CAN merge an advisory suggestion (create path)', async () => {
    // Exact _publishSuggestion shape: base fields + suggestions.<role>.
    await seedTeam('T025');
    await assertSucceeds(setDoc(doc(teammate(), `teamDecisions/${TDEC_ID}`),
        validDecisionBase({ suggestions: { navigator: 'opt2' } }), { merge: true }));
    // Any client could cast or rewrite another team's vote; not any more.
    await assertFails(setDoc(doc(unauth(), `teamDecisions/${TDEC_ID}`),
        validDecisionBase({ suggestions: { critic: 'opt3' } }), { merge: true }));
    await assertFails(setDoc(doc(outsider(), `teamDecisions/${TDEC_ID}`),
        validDecisionBase({ suggestions: { critic: 'opt3' } }), { merge: true }));
});

test('teamDecisions: a second teammate\'s suggestion merges into the existing map (update path)', async () => {
    await seedDecision();
    // The critic's pick must land WITHOUT clobbering the navigator's — the
    // rules validate the MERGED result, which must still pass the key lock.
    await assertSucceeds(setDoc(doc(teammate('critic-uid'), `teamDecisions/${TDEC_ID}`),
        validDecisionBase({ suggestions: { critic: 'opt1' } }), { merge: true }));
});

test('teamDecisions: the Recorder CAN merge the official answer on top of suggestions', async () => {
    await seedDecision(validDecisionBase({
        suggestions: { navigator: 'opt2', critic: 'opt1' },
    }));
    // Exact _publishOfficialAnswer shape: base fields + optionId + submittedByRole.
    await assertSucceeds(setDoc(doc(teammate(), `teamDecisions/${TDEC_ID}`),
        validDecisionBase({ optionId: 'opt1', submittedByRole: 'recorder' }), { merge: true }));
});

test('teamDecisions: the seat\'s heir (submittedByRole=critic) is accepted too', async () => {
    await seedTeam('T025');
    await assertSucceeds(setDoc(doc(teammate(), `teamDecisions/${TDEC_ID}`),
        validDecisionBase({ optionId: 'opt3', submittedByRole: 'critic' }), { merge: true }));
});

test('teamDecisions: fallback-channel / noteam-style doc ids are accepted', async () => {
    // The doc id is deterministic but the rules must not care about its shape
    // (mirrors the teamDrafts contract). A channel with no team doc has no
    // roster to check.
    await assertSucceeds(setDoc(doc(teammate(), 'teamDecisions/code_MARS-ABCD-T1__hvac-refrigeration-01__loc1__dp2'),
        validDecisionBase({
            teamId: 'code_MARS-ABCD-T1',
            scenarioId: 'hvac-refrigeration-01',
            locationIndex: 1,
            decisionId: 'dp2',
            suggestions: { narrator: 'opt1' },
        }), { merge: true }));
});

test('teamDecisions: extra/unexpected field is rejected (create and update)', async () => {
    await assertFails(setDoc(doc(unauth(), `teamDecisions/${TDEC_ID}`),
        validDecisionBase({ suggestions: { navigator: 'opt2' }, evilField: 'pwn' }), { merge: true }));
    await seedDecision();
    // Merged-result validation: a junk key sneaked in via merge must fail too.
    await assertFails(setDoc(doc(unauth(), `teamDecisions/${TDEC_ID}`),
        { evilField: 'pwn' }, { merge: true }));
});

test('teamDecisions: oversized teamId / scenarioId / decisionId are rejected', async () => {
    await assertFails(setDoc(doc(unauth(), `teamDecisions/${TDEC_ID}`),
        validDecisionBase({ teamId: 'A'.repeat(300), suggestions: { navigator: 'opt2' } }), { merge: true }));
    await assertFails(setDoc(doc(unauth(), `teamDecisions/${TDEC_ID}`),
        validDecisionBase({ scenarioId: 'A'.repeat(300), suggestions: { navigator: 'opt2' } }), { merge: true }));
    await assertFails(setDoc(doc(unauth(), `teamDecisions/${TDEC_ID}`),
        validDecisionBase({ decisionId: 'A'.repeat(300), suggestions: { navigator: 'opt2' } }), { merge: true }));
});

test('teamDecisions: oversized optionId / submittedByRole are rejected', async () => {
    await assertFails(setDoc(doc(unauth(), `teamDecisions/${TDEC_ID}`),
        validDecisionBase({ optionId: 'A'.repeat(300), submittedByRole: 'recorder' }), { merge: true }));
    await assertFails(setDoc(doc(unauth(), `teamDecisions/${TDEC_ID}`),
        validDecisionBase({ optionId: 'opt1', submittedByRole: 'A'.repeat(100) }), { merge: true }));
});

test('teamDecisions: TEAM-readable (teammates mirror the answer via onSnapshot)', async () => {
    await seedDecision();
    await assertSucceeds(getDoc(doc(teammate(), `teamDecisions/${TDEC_ID}`)));
    await assertFails(getDoc(doc(unauth(), `teamDecisions/${TDEC_ID}`)));
    await assertFails(getDoc(doc(outsider(), `teamDecisions/${TDEC_ID}`)));
});

test('teamDecisions: the completion-summary team-history query is permitted', async () => {
    // app.js _fetchTeamCompletionTruth counts the TEAM's answered decisions
    // (including ones the local device only mirrored) via
    // where(teamId ==).where(scenarioId ==) — the rules must allow the list.
    await seedDecision(validDecisionBase({ optionId: 'opt1', submittedByRole: 'recorder' }));
    await assertSucceeds(getDocs(query(
        collection(teammate(), 'teamDecisions'),
        where('teamId', '==', 'T025'),
        where('scenarioId', '==', 'tourism-01')
    )));
    // The same query from off the roster, or with no team filter, is refused.
    await assertFails(getDocs(query(collection(outsider(), 'teamDecisions'),
        where('teamId', '==', 'T025'), where('scenarioId', '==', 'tourism-01'))));
    await assertFails(getDocs(query(collection(teammate(), 'teamDecisions'),
        where('scenarioId', '==', 'tourism-01'))));
});

test('teamDecisions: the team\'s answer is written once; suggestions may still merge after it', async () => {
    // Owner's decision of 7 Dec 2026 (the Recorder's seat): two senders must
    // never overwrite each other's answer.
    await seedDecision(validDecisionBase({ optionId: 'opt1', submittedByRole: 'recorder', suggestions: { navigator: 'opt2' } }));
    await assertFails(setDoc(doc(teammate(), `teamDecisions/${TDEC_ID}`),
        validDecisionBase({ optionId: 'opt3', submittedByRole: 'critic' }), { merge: true }));
    await assertFails(setDoc(doc(teammate(), `teamDecisions/${TDEC_ID}`),
        validDecisionBase({ optionId: 'opt1', submittedByRole: 'critic' }), { merge: true }));
    // The same answer again (a retry) and a late suggestion are fine.
    await assertSucceeds(setDoc(doc(teammate(), `teamDecisions/${TDEC_ID}`),
        validDecisionBase({ optionId: 'opt1', submittedByRole: 'recorder' }), { merge: true }));
    await assertSucceeds(setDoc(doc(teammate('critic-uid'), `teamDecisions/${TDEC_ID}`),
        validDecisionBase({ suggestions: { critic: 'opt2' } }), { merge: true }));
});

test('teamDecisions: delete is CLOSED — same reasoning as teamDrafts', async () => {
    // The old comment credited the sandbox reset; that reset
    // clears `classSessions` and has never touched teamDecisions.
    await seedDecision();
    await assertFails(deleteDoc(doc(unauth(), `teamDecisions/${TDEC_ID}`)));
    await assertFails(deleteDoc(doc(authed('any-student'), `teamDecisions/${TDEC_ID}`)));
});
