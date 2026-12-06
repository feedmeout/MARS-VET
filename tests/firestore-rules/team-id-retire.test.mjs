/**
 * The rules side of retiring a deleted team's T###.
 *
 * When a teacher deletes a team that had members, TeamManager.deleteTeam
 * marks `pseudonymised_ids/team_T###` `{retired: true, retiredAt}` through
 * PseudonymisedIds.retireTeamId, and TeamManager.syncTeamCounterFromCloud
 * reads `where('retired', '==', true)` so the mint counter never goes below
 * the highest retired number (the team's events, sessions and drafts are
 * still keyed on it). No rule changed for the fix; the cases pin the existing
 * rules the fix depends on:
 *
 *   - a teacher may UPDATE a registry doc with any field (`allow update: if
 *     isTeacher() || …`), so the mark is an update;
 *   - the create allowlist (pseudonymMapValueIsOpaque) has no `retired`, so a
 *     missing doc is registered in the minted shape first, then marked;
 *   - a student may touch only the timestamps, so no student device can set
 *     or clear the mark, while its consent-time re-sync of the same doc
 *     (persistAllMappingsToFirestore's merge set) still lands;
 *   - the census query is a `list`, which is teacher-only.
 *
 * Run via:  cd tests && npm run test:rules
 */
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeTestEnvironment, assertFails, assertSucceeds }
    from '@firebase/rules-unit-testing';
import {
    doc, setDoc, updateDoc, getDocs, collection, query, where, deleteField,
} from 'firebase/firestore';

const here = dirname(fileURLToPath(import.meta.url));
const RULES = readFileSync(resolve(here, '..', '..', 'firestore.rules'), 'utf8');

const TEACHER = 'retire-teacher';
const PATH = 'pseudonymised_ids/team_T004';
// What mintTeamId's _syncToFirebase writes.
const MINTED = { entityType: 'team', internalId: 'T004', pseudoId: 'T004', assignedAt: '2026-10-30T08:00:00.000Z' };
const MARK = { retired: true, retiredAt: '2026-10-30T12:00:00.000Z' };

let env;
before(async () => {
    env = await initializeTestEnvironment({
        projectId: 'demo-team-id-retire',
        firestore: { rules: RULES, host: '127.0.0.1', port: 8080 },
    });
});
after(async () => { if (env) await env.cleanup(); });
beforeEach(async () => {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `teachers/${TEACHER}`), { activated: true });
    });
});

const teacher = () => env.authenticatedContext(TEACHER).firestore();
// Every student device holds an anonymous session.
const student = () => env.authenticatedContext('retire-student', {
    firebase: { sign_in_provider: 'anonymous' },
}).firestore();
const seed = (data) => env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), PATH), data);
});

test('a teacher can mark a minted team id retired, as an update', async () => {
    await seed(MINTED);
    await assertSucceeds(updateDoc(doc(teacher(), PATH), MARK));
});

test('the mark cannot ride in on a create, so a missing doc is registered first', async () => {
    await assertFails(setDoc(doc(teacher(), PATH), { ...MINTED, ...MARK }));
    await assertSucceeds(setDoc(doc(teacher(), PATH), MINTED, { merge: true }));
    await assertSucceeds(updateDoc(doc(teacher(), PATH), MARK));
});

test('a student can neither set nor clear the mark', async () => {
    await seed(MINTED);
    await assertFails(updateDoc(doc(student(), PATH), MARK));
    await seed({ ...MINTED, ...MARK });
    await assertFails(updateDoc(doc(student(), PATH), { retired: false }));
    await assertFails(updateDoc(doc(student(), PATH), { retired: deleteField() }));
});

test("a student device's consent-time re-sync of a retired doc still lands", async () => {
    await seed({ ...MINTED, ...MARK });
    await assertSucceeds(setDoc(doc(student(), PATH),
        { ...MINTED, assignedAt: '2026-10-31T08:00:00.000Z' }, { merge: true }));
});

test('the census query is teacher-only', async () => {
    await seed({ ...MINTED, ...MARK });
    const census = (db) => getDocs(query(collection(db, 'pseudonymised_ids'), where('retired', '==', true)));
    await assertSucceeds(census(teacher()));
    await assertFails(census(student()));
});

// A deleted team's work stays behind under its id (TeamManager.deleteTeam
// removes the team doc, not its drafts, decisions or reports). onTeamRoster
// read "no /teams doc" as a legacy channel open to any signed-in person, so
// once a T### team was deleted, any e-mail account could read its final
// reports and drafts and write new ones. Every current team has a doc, so a
// missing T### is a deleted team, and its leftovers stay closed. The legacy
// channel shapes ('code_…', old 'team_<ts>_<rand>') keep their behaviour.
const stranger = () => env.authenticatedContext('stranger-uid', {
    email: 'stranger@example.com', email_verified: true,
}).firestore();
const DRAFT = (teamId) => ({
    teamId, scenarioId: 'tourism-01', locationIndex: 0, role: 'recorder',
    text: 'Leftover draft text.', updatedAt: 1795000000000, writerUid: 'stranger-uid',
});

test("a deleted T### team's leftover work does not open to any account", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'teamDrafts/T007__tourism-01__loc0'), DRAFT('T007'));
        await setDoc(doc(db, 'pendingSubmissions/T007__tourism-01__loc0'), {
            teamId: 'T007', scenarioId: 'tourism-01', locationIndex: 0, status: 'final',
            responseText: 'A finished report.',
        });
    });   // no teams/T007: the team was deleted
    await assertFails(getDocs(query(collection(stranger(), 'pendingSubmissions'), where('teamId', '==', 'T007'))));
    await assertFails(getDocs(query(collection(stranger(), 'teamDrafts'), where('teamId', '==', 'T007'))));
    await assertFails(setDoc(doc(stranger(), 'teamDrafts/T007__tourism-01__loc1'),
        { ...DRAFT('T007'), locationIndex: 1 }));
    // A legacy channel with no team doc is still open to a signed-in person.
    await assertSucceeds(setDoc(doc(stranger(), 'teamDrafts/code_MARS-ABCD-T1__tourism-01__loc0'),
        DRAFT('code_MARS-ABCD-T1')));
});
