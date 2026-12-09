/**
 * Firestore rules: `teamShares`.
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
    collection,
    deleteField,
} from 'firebase/firestore';
import {
    useRulesTestEnv,
    testEnv,
    authed,
    anonymous,
    seedTeacher,
    teammate,
    outsider,
    seedTeam,
} from './helpers.mjs';

useRulesTestEnv('demo-rules-team-shares');

// ---------------------------------------------------------------------------
// teamShares. The rule's own comment promised "a share, once recorded,
// can't be retracted by a student". It only checked changedKeys(), and MapDiff
// counts a REMOVED key as removed rather than changed, so a delete passed.
// There was no coverage here at all before the teamShares row.
// ---------------------------------------------------------------------------

// As app.js writes it: {teamId, scenarioId, locationIndex, updatedAt, shares}.
const SHARES_DOC = { teamId: 'T1', scenarioId: 'scen', locationIndex: 0,
    shares: { recorder: { at: 1, by: 'r' }, critic: { at: 2, by: 'c' } } };

test('teamShares: a student CAN add their own share (the legitimate write)', async () => {
    await seedTeam('T1');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teamShares/T1_scen_loc0'), SHARES_DOC);
    });
    // The real client merges an addition; addedKeys only.
    await assertSucceeds(updateDoc(doc(teammate('student-x'), 'teamShares/T1_scen_loc0'),
        { 'shares.navigator': { at: 3, by: 'n' } }));
    await assertSucceeds(getDoc(doc(teammate('student-x'), 'teamShares/T1_scen_loc0')));
    // Not from off the team, and not read by any session: read and create
    // were open to every session, anonymous included.
    await assertFails(updateDoc(doc(outsider(), 'teamShares/T1_scen_loc0'),
        { 'shares.narrator': { at: 4, by: 'x' } }));
    await assertFails(getDoc(doc(anonymous('anon-x'), 'teamShares/T1_scen_loc0')));
    await assertFails(getDocs(collection(anonymous('anon-x'), 'teamShares')));
    // A first share creates the doc, under the `__` id app.js builds. (The
    // seeded old-format doc above stays updatable.)
    await assertSucceeds(setDoc(doc(teammate('student-x'), 'teamShares/T1__scen__loc1'),
        { teamId: 'T1', scenarioId: 'scen', locationIndex: 1, shares: { navigator: { at: 5, by: 'n' } } },
        { merge: true }));
    await assertFails(setDoc(doc(teammate('student-x'), 'teamShares/T1_scen_loc2'),
        { teamId: 'T1', scenarioId: 'scen', locationIndex: 2, shares: { navigator: { at: 5, by: 'n' } } },
        { merge: true }), 'no new single-underscore ids');
});

test('teamShares: a stranger cannot plant a look-alike doc under a fake legacy channel', async () => {
    // The old create took `T005_hvac-01_loc0` with teamId 'T005_hvac-01': not
    // a T### id and no team doc, so onTeamRoster passed it as a legacy
    // channel, and T005's devices then read that doc as their own.
    await seedTeam('T005');
    const stranger = testEnv.authenticatedContext('eve', { email: 'eve@x.gr', email_verified: true }).firestore();
    await assertFails(setDoc(doc(stranger, 'teamShares/T005_hvac-01_loc0'),
        { teamId: 'T005_hvac-01', scenarioId: 'hvac-01', locationIndex: 0, shares: { navigator: { by: 'S9' } } }));
    await assertFails(setDoc(doc(stranger, 'teamShares/T005__hvac-01__loc0'),
        { teamId: 'T005_hvac-01', scenarioId: 'hvac-01', locationIndex: 0, shares: { navigator: { by: 'S9' } } }));
    await assertFails(setDoc(doc(stranger, 'teamShares/T005__hvac-01__loc0'),
        { teamId: 'T005', scenarioId: 'hvac-01', locationIndex: 0, shares: { navigator: { by: 'S9' } } }),
        'and the real team id needs its roster');
});

test('teamShares: a student CANNOT remove another team\'s recorded share', async () => {
    // The attack, exactly as reported: removedKeys={recorder}, changedKeys={}.
    // The attack PASSED before the fix and re-greyed the victim's Story Timeline.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teamShares/T1_scen_loc0'), SHARES_DOC);
    });
    await assertFails(updateDoc(doc(authed('attacker'), 'teamShares/T1_scen_loc0'),
        { 'shares.recorder': deleteField() }));
});

test('teamShares: nor wipe the whole shares map', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teamShares/T1_scen_loc0'), SHARES_DOC);
    });
    await assertFails(updateDoc(doc(authed('attacker'), 'teamShares/T1_scen_loc0'),
        { shares: {} }));
});

test('teamShares: nor overwrite an existing share in place', async () => {
    // changedKeys() already caught the overwrite; pinned so the added removedKeys
    // check cannot be mistaken for the whole guard.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teamShares/T1_scen_loc0'), SHARES_DOC);
    });
    await assertFails(updateDoc(doc(authed('attacker'), 'teamShares/T1_scen_loc0'),
        { 'shares.recorder': { at: 99, by: 'forged' } }));
});

test('teamShares: a teacher CAN still correct the map', async () => {
    // The teacher branch is deliberately unrestricted; removing it would strand
    // a genuinely wrong share with no way to fix it.
    await seedTeacher('teacher-1', { activated: true });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teamShares/T1_scen_loc0'), SHARES_DOC);
    });
    await assertSucceeds(updateDoc(doc(authed('teacher-1'), 'teamShares/T1_scen_loc0'),
        { 'shares.recorder': deleteField() }));
});
