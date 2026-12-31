/**
 * Firestore rules: `teamDrafts`.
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
    updateDoc,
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
    anonymous,
    authedEmail,
    ROSTER_EMAIL,
    teammate,
    outsider,
    seedTeam,
} from './helpers.mjs';

useRulesTestEnv('demo-rules-team-drafts');

// =====================================================================
// teamDrafts — the Recorder's LIVE in-progress text, broadcast on every
// (debounced) keystroke so teammates watch it in real time (app.js
// _publishDraft / _subscribeTeamDraft). Same anonymous-friendly,
// key-locked + size-capped defense as pendingSubmissions. Every client
// path here is exercised: the whole feature dies silently if a rules
// regression rejects the write, so CI must pin the contract.
// =====================================================================

const TD_ID = 'T025__tourism-01__loc0';

// Mirrors the exact literal in app.js _publishDraft: the 6 live fields plus
// writerUid, the account the write goes out as (teammate() below).
function validDraft(overrides = {}) {
    return {
        teamId: 'T025',
        scenarioId: 'tourism-01',
        locationIndex: 0,
        text: 'The guest reported that the air conditioning was not working.',
        role: 'recorder',
        updatedAt: Date.now(),
        writerUid: 'teammate-uid',
        ...overrides,
    };
}

async function seedDraft(overrides = {}) {
    await seedTeam('T025');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `teamDrafts/${TD_ID}`), validDraft(overrides));
    });
}

test('teamDrafts: a signed-in Recorder CAN create the exact draft doc', async () => {
    await seedTeam('T025');   // a T### team always has its doc; a missing one was deleted
    await assertSucceeds(setDoc(doc(teammate(), `teamDrafts/${TD_ID}`), validDraft()));
    // Not signed out, nor from an anonymous session: only e-mail and Google
    // students are ever on a team.
    await assertFails(setDoc(doc(unauth(), `teamDrafts/${TD_ID}`), validDraft()));
    await assertFails(setDoc(doc(anonymous('anon-x'), `teamDrafts/${TD_ID}`),
        validDraft({ writerUid: 'anon-x' })));
});

test('teamDrafts: a signed-in Recorder CAN keep overwriting the draft while typing (update path)', async () => {
    await seedDraft();
    await assertSucceeds(setDoc(doc(teammate(), `teamDrafts/${TD_ID}`),
        validDraft({ text: 'The guest reported that the AC was broken and the room was hot.', updatedAt: Date.now() + 1 })));
});

// The live draft is bound to the team without a roster read per keystroke:
// creating it, or taking it over from another writer, needs the roster; the
// same writer carrying on is proved by the writerUid already stored.
test('teamDrafts: a stranger who knows the team id cannot write its live draft', async () => {
    await seedTeam('T025');
    // Create.
    await assertFails(setDoc(doc(outsider(), `teamDrafts/${TD_ID}`), validDraft({ writerUid: 'outsider-uid' })));
    // Overwrite the Recorder's draft.
    await seedDraft();
    await assertFails(setDoc(doc(outsider(), `teamDrafts/${TD_ID}`),
        validDraft({ writerUid: 'outsider-uid', text: 'vandalised' })));
    await assertFails(setDoc(doc(outsider(), `teamDrafts/${TD_ID}`),
        { writerUid: 'outsider-uid', text: 'vandalised' }, { merge: true }));
    // A draft from before writerUid existed is no easier to take.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const { writerUid, ...legacy } = validDraft();
        await setDoc(doc(ctx.firestore(), `teamDrafts/${TD_ID}`), legacy);
    });
    await assertFails(setDoc(doc(outsider(), `teamDrafts/${TD_ID}`),
        validDraft({ writerUid: 'outsider-uid', text: 'vandalised' })));
    // And the roster member can still take that legacy draft over.
    await assertSucceeds(setDoc(doc(teammate(), `teamDrafts/${TD_ID}`), validDraft()));
});

test('teamDrafts: writerUid must be the caller — nobody writes as the Recorder', async () => {
    await seedDraft();
    await assertFails(setDoc(doc(outsider(), `teamDrafts/${TD_ID}`),
        validDraft({ writerUid: 'teammate-uid', text: 'vandalised' })));
    // Leaving it out is no way round: the field is required to equal the caller.
    const { writerUid, ...noWriter } = validDraft();
    await assertFails(setDoc(doc(teammate(), `teamDrafts/${TD_ID}`), noWriter));
});

test('teamDrafts: a teammate on the roster CAN take over the draft (role rotation)', async () => {
    await seedTeam('T025', [ROSTER_EMAIL, 'second@school.gr']);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `teamDrafts/${TD_ID}`), validDraft());
    });
    const second = authedEmail('second-uid', 'second@school.gr');
    await assertSucceeds(setDoc(doc(second, `teamDrafts/${TD_ID}`),
        validDraft({ writerUid: 'second-uid', text: 'the new Recorder writes' })));
    // A teammate's Undo is a merge as themselves (app.js _retractTeamSubmission).
    await assertSucceeds(setDoc(doc(teammate(), `teamDrafts/${TD_ID}`),
        { submitted: false, wordCount: 0, retractedAt: Date.now(), updatedAt: Date.now(), writerUid: 'teammate-uid' },
        { merge: true }));
});

test('a former Recorder reconnecting cannot undo the new writer’s work', async () => {
    const email = 'second@school.gr';
    await seedTeam('T025', [ROSTER_EMAIL, email]);
    const path = 'teamDrafts/' + TD_ID;
    const former = doc(teammate(), path);
    const next = doc(authedEmail('second-uid', email), path);
    const heir = { role: 'critic', writerUid: 'second-uid', text: 'shared work' };
    await assertSucceeds(setDoc(former, validDraft()));
    await testEnv.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), 'teamSeats/T025__tourism-01'),
        { seats: { '0': { role: 'critic' } } }));
    await assertSucceeds(setDoc(next, validDraft(heir)));
    await assertFails(setDoc(former, validDraft({ text: 'earlier offline' })));
    await assertSucceeds(setDoc(next, validFinalizedDraft({ ...heir, submittedByRole: 'critic' })));
    await assertFails(setDoc(former, validDraft({ text: 'earlier offline' })));
    await assertSucceeds(setDoc(former, { submitted: false, wordCount: 0, writerUid: 'teammate-uid' }, { merge: true }));
    await assertFails(setDoc(former, validDraft({ text: 'still queued' })));
});

// The report is accepted by pendingSubmissions (currentReportWriter); its draft,
// which the summaries and the standings read, has to follow it.
test('the draft of a report the Recorder had sent takes the place of the teammate’s', async () => {
    const email = 'second@school.gr';
    await seedTeam('T025', [ROSTER_EMAIL, email]);
    const former = doc(teammate(), 'teamDrafts/' + TD_ID);
    const next = doc(authedEmail('second-uid', email), 'teamDrafts/' + TD_ID);
    const heir = { role: 'critic', writerUid: 'second-uid', text: 'an older draft', sessionId: 'S1' };
    const put = (path, data) => testEnv.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), path), data));
    await put('teamSeats/T025__tourism-01__S1', { seats: { '0': { role: 'critic' } } });
    await assertSucceeds(setDoc(next, validDraft(heir)));
    const sent = validFinalizedDraft({ sessionId: 'S1' });
    await assertFails(setDoc(former, sent));                             // no report of theirs is there
    await put('pendingSubmissions/' + TD_ID, { teamId: 'T025', status: 'final', submittedByRole: 'critic' });
    await assertFails(setDoc(former, sent));                             // the teammate's is
    await put('pendingSubmissions/' + TD_ID, { teamId: 'T025', status: 'pending', submittedByRole: 'recorder' });
    await assertFails(setDoc(former, validDraft({ sessionId: 'S1' })));  // what they had typed before
    await assertSucceeds(setDoc(former, sent));
    await assertFails(setDoc(next, validDraft(heir)));                   // a phone that was slow to hear of it
    // Handed in by the lesson's end from the teammate's phone, it gives way too.
    await put('teamDrafts/' + TD_ID, validFinalizedDraft({ ...heir, submittedByRole: 'critic' }));
    await assertSucceeds(setDoc(former, sent));
});

test('a repeated lesson has its own writing seat', async () => {
    const email = 'second@school.gr';
    await seedTeam('T025', [ROSTER_EMAIL, email]);
    const path = 'teamDrafts/' + TD_ID;
    const recorder = doc(teammate(), path);
    const next = doc(authedEmail('second-uid', email), path);
    const heir = { role: 'critic', writerUid: 'second-uid' };
    const seat = lesson => testEnv.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), 'teamSeats/T025__tourism-01__' + lesson),
        { seats: { '0': { role: 'critic' } } }));
    await assertSucceeds(setDoc(recorder, validDraft({ sessionId: 'S1' })));
    await assertFails(setDoc(next, validDraft({ ...heir, sessionId: 'S1' })));
    await seat('S1');
    await assertSucceeds(setDoc(next, validDraft({ ...heir, sessionId: 'S1' })));
    await assertFails(setDoc(recorder, validDraft({ sessionId: 'S1', text: 'earlier offline' })));
    // The next lesson starts with the Recorder again, and has its own handover.
    await assertSucceeds(setDoc(recorder, validDraft({ sessionId: 'S2' })));
    await assertFails(setDoc(next, validDraft({ ...heir, sessionId: 'S2' })));
    await seat('S2');
    await assertSucceeds(setDoc(next, validDraft({ ...heir, sessionId: 'S2' })));
    await assertFails(setDoc(next, validDraft({ ...heir, sessionId: 'x'.repeat(200) })));
});

test('teamDrafts: the same writer carrying on is not re-checked against the roster', async () => {
    // The quota trade, pinned: once the stored writerUid is theirs, a writer
    // removed from the roster mid-session keeps typing until a teammate takes
    // over. What this buys is no rules read per keystroke burst.
    await seedDraft();
    await seedTeam('T025', ['someone-else@school.gr']);
    await assertSucceeds(setDoc(doc(teammate(), `teamDrafts/${TD_ID}`),
        validDraft({ text: 'still typing', updatedAt: Date.now() + 1 })));
    // But they could not have created it, or taken it over, off the roster.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `teamDrafts/${TD_ID}`), validDraft({ writerUid: 'someone-else-uid' }));
    });
    await assertFails(setDoc(doc(teammate(), `teamDrafts/${TD_ID}`), validDraft({ text: 'taking over' })));
});

test('teamDrafts: the teamId in the data must be the doc id\'s', async () => {
    await assertFails(setDoc(doc(teammate(), 'teamDrafts/T999__tourism-01__loc0'), validDraft()));
});

test('teamDrafts: fallback-channel doc ids (code_… / noteam) are accepted too', async () => {
    // When a device has no cached team id, writer + watchers converge on the
    // team-code (or noteam) channel — the rules must not care about the id shape.
    await assertSucceeds(setDoc(doc(teammate(), 'teamDrafts/code_MARS-ABCD-T1__tourism-01__loc0'),
        validDraft({ teamId: 'code_MARS-ABCD-T1' })));
    await assertSucceeds(setDoc(doc(teammate(), 'teamDrafts/noteam__hvac-refrigeration-01__loc1'),
        validDraft({ teamId: 'noteam', scenarioId: 'hvac-refrigeration-01', locationIndex: 1 })));
    // A channel with no team doc has no roster to check: its watchers read it.
    await assertSucceeds(getDoc(doc(teammate(), 'teamDrafts/code_MARS-ABCD-T1__tourism-01__loc0')));
});

test('teamDrafts: extra/unexpected field is rejected (create and update)', async () => {
    await assertFails(setDoc(doc(teammate(), `teamDrafts/${TD_ID}`),
        validDraft({ evilField: 'pwn' })));
    await seedDraft();
    await assertFails(updateDoc(doc(teammate(), `teamDrafts/${TD_ID}`),
        { evilField: 'pwn' }));
});

test('teamDrafts: oversized text (>50KB) is rejected', async () => {
    await assertFails(setDoc(doc(teammate(), `teamDrafts/${TD_ID}`),
        validDraft({ text: 'A'.repeat(60000) })));
});

test('teamDrafts: oversized teamId / scenarioId are rejected', async () => {
    await assertFails(setDoc(doc(teammate(), `teamDrafts/${TD_ID}`),
        validDraft({ teamId: 'A'.repeat(300) })));
    await assertFails(setDoc(doc(teammate(), `teamDrafts/${TD_ID}`),
        validDraft({ scenarioId: 'A'.repeat(300) })));
});

test('teamDrafts: TEAM-readable (teammates subscribe via onSnapshot)', async () => {
    // It was world-readable: every team's report text, to anyone.
    await seedDraft();
    await assertSucceeds(getDoc(doc(teammate(), `teamDrafts/${TD_ID}`)));
    await assertSucceeds(getDocs(query(collection(teammate(), 'teamDrafts'), where('teamId', '==', 'T025'))));
    // A watcher listens before the Recorder's first broadcast: by id, so
    // the doc's absence is no obstacle.
    await assertSucceeds(getDoc(doc(teammate(), 'teamDrafts/T025__tourism-01__loc5')));
    await assertFails(getDoc(doc(unauth(), `teamDrafts/${TD_ID}`)));
    await assertFails(getDoc(doc(outsider(), `teamDrafts/${TD_ID}`)));
    await assertFails(getDocs(collection(anonymous('anon-x'), 'teamDrafts')));
});

test('teamDrafts: delete is CLOSED — it was a destructive verb with no user', async () => {
    // What may destroy a team's live draft is worth pinning. No path in the
    // client deletes a teamDraft (there is no "re-entry clears a stale draft"
    // flow), so `allow delete: if true` would let any anonymous client erase
    // any team's in-progress work, and the shape validator could not stop it:
    // a delete has no incoming document.
    await seedDraft();
    await assertFails(deleteDoc(doc(unauth(), `teamDrafts/${TD_ID}`)));
    await assertFails(deleteDoc(doc(authed('any-student'), `teamDrafts/${TD_ID}`)));
});

// ── finalized (submitted) shape — app.js _finalizeTeamDraft ───────────────
// On a successful submission the acting writer overwrites the live doc with
// submitted:true + the final text + integration/word-count/tile mirrors, so
// every teammate's completion summary can render the TEAM's submitted work.

// Mirrors the exact finalize payload in app.js _finalizeTeamDraft.
function validFinalizedDraft(overrides = {}) {
    return validDraft({
        text: 'Inspection complete: the door gasket is worn and must be replaced this week.',
        updatedAt: Date.now(),
        submitted: true,
        wordCount: 13,
        integrationScore: 0.75,
        submittedByRole: 'recorder',
        submittedAt: Date.now(),
        teamMetrics: {
            interdependenceScore: 40,
            integrationScore: 75,
            totalSharingEvents: 3,
            totalContributions: 5,
        },
        ...overrides,
    });
}

test('teamDrafts: a signed-in writer CAN finalize the submitted doc over the live draft', async () => {
    await seedDraft();
    await assertSucceeds(setDoc(doc(teammate(), `teamDrafts/${TD_ID}`), validFinalizedDraft()));
});

test('teamDrafts: finalize as a CREATE works too (no prior live draft)', async () => {
    await seedTeam('T025');
    await assertSucceeds(setDoc(doc(teammate(), `teamDrafts/${TD_ID}`), validFinalizedDraft()));
});

test('teamDrafts: finalize without teamMetrics is accepted (CASES disabled path)', async () => {
    await seedTeam('T025');
    const { teamMetrics, ...noMetrics } = validFinalizedDraft();
    await assertSucceeds(setDoc(doc(teammate(), `teamDrafts/${TD_ID}`), noMetrics));
});

test('teamDrafts: finalize with a null integrationScore is accepted (no scorer ran)', async () => {
    await seedTeam('T025');
    await assertSucceeds(setDoc(doc(teammate(), `teamDrafts/${TD_ID}`),
        validFinalizedDraft({ integrationScore: null })));
});

test('teamDrafts: junk key inside teamMetrics is rejected (map is key-locked)', async () => {
    await assertFails(setDoc(doc(unauth(), `teamDrafts/${TD_ID}`),
        validFinalizedDraft({ teamMetrics: { interdependenceScore: 40, evil: 'pwn' } })));
});

test('teamDrafts: non-map teamMetrics is rejected', async () => {
    await assertFails(setDoc(doc(teammate(), `teamDrafts/${TD_ID}`),
        validFinalizedDraft({ teamMetrics: 'pwn' })));
});

test('teamDrafts: extra top-level field on the finalize payload is rejected', async () => {
    await assertFails(setDoc(doc(teammate(), `teamDrafts/${TD_ID}`),
        validFinalizedDraft({ evilField: 'pwn' })));
});

test('teamDrafts: oversized submittedByRole is rejected', async () => {
    await assertFails(setDoc(doc(teammate(), `teamDrafts/${TD_ID}`),
        validFinalizedDraft({ submittedByRole: 'R'.repeat(100) })));
});

test('teamDrafts: the finalized doc is readable by the team (completion summary one-shot get)', async () => {
    await seedTeam('T025');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `teamDrafts/${TD_ID}`), validFinalizedDraft());
    });
    await assertSucceeds(getDoc(doc(teammate(), `teamDrafts/${TD_ID}`)));
    await assertFails(getDoc(doc(unauth(), `teamDrafts/${TD_ID}`)));
    await assertFails(getDoc(doc(outsider(), `teamDrafts/${TD_ID}`)));
});
