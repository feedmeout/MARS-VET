/**
 * Shared set-up for the Firestore rules tests in this folder, one file per
 * collection: an emulator test environment per file, cleared before each
 * test, and the account and seeding helpers the cases use.
 *
 * Each `test()` block asserts ONE security invariant. Names are
 * intentionally verbose so a CI failure pinpoints what regressed.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc } from 'firebase/firestore';

const here = dirname(fileURLToPath(import.meta.url));
const RULES_PATH = resolve(here, '..', '..', 'firestore.rules');

export let testEnv;

// Boots the emulator test environment for the calling file under its own
// project id, and clears the database before each of its tests.
export function useRulesTestEnv(projectId) {
    before(async () => {
        testEnv = await initializeTestEnvironment({
            projectId,
            firestore: {
                rules: readFileSync(RULES_PATH, 'utf8'),
                host: '127.0.0.1',
                port: 8080,
            },
        });
    });

    after(async () => {
        if (testEnv) await testEnv.cleanup();
    });

    beforeEach(async () => {
        await testEnv.clearFirestore();
    });
}

export function unauth() {
    return testEnv.unauthenticatedContext().firestore();
}
export function authed(uid = 'test-user') {
    return testEnv.authenticatedContext(uid).firestore();
}

// An ANONYMOUS session, which is what every student in the app holds.
//
// `authed()` above does NOT model a student: the emulator stamps its token
// with a non-anonymous sign_in_provider, so a rule that distinguishes the two
// passes `authed()` either way. Several rules were written as though
// `request.auth != null` meant "a staff member", and without anonymous() a
// test for that class of bug passes against the unfixed rule.
export function anonymous(uid = 'anon-student') {
    return testEnv.authenticatedContext(uid, {
        firebase: { sign_in_provider: 'anonymous' },
    }).firestore();
}
// Authenticated client carrying an email claim in its auth token, as a
// Google / email-password sign-in would.
//
// email_verified defaults to TRUE because that is what a real Google-federated
// token carries. The helper previously omitted the claim entirely, which
// under-modelled the token. See authedUnverifiedEmail below for an address
// the provider never proved.
export function authedEmail(uid, email, { emailVerified = true } = {}) {
    return testEnv.authenticatedContext(uid, { email, email_verified: emailVerified }).firestore();
}

// A token carrying an email the provider never proved ownership of — what
// Email/Password sign-up hands out, since nothing in the project calls
// sendEmailVerification.
export function authedUnverifiedEmail(uid, email) {
    return authedEmail(uid, email, { emailVerified: false });
}
// The designated admin is the account holding the `admin` custom claim
// (isDesignatedAdmin), which only the Admin SDK sets. Its e-mail is any
// address: the tests below give accounts without the claim the same one, to
// show that the address decides nothing.
export const ADMIN_EMAIL = 'owner@example.org';
export function designatedAdmin(uid) {
    return testEnv.authenticatedContext(uid, { email: ADMIN_EMAIL, email_verified: true, admin: true }).firestore();
}

// Seed a teacher doc (rules-disabled) so isTeacher()/isExistingAdmin() resolve.
// Defaults to an ACTIVATED teacher — the realistic state for a teacher who can
// act, and what the hardened isTeacher() now requires. A test that needs a
// pending / pre-activation teacher passes { activated: false } explicitly.
export async function seedTeacher(uid, data = {}) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `teachers/${uid}`), { activated: true, ...data });
    });
}

// A rostered student: an e-mail account on the team's teacher-written roster,
// the only way the app places a student on a team (roster auto-placement).
// Team collaboration reads and writes are roster-checked (firestore.rules
// onTeamRoster), so the old `unauth()` teammate no longer models anyone.
export const ROSTER_EMAIL = 'teammate@school.gr';
export function teammate(uid = 'teammate-uid', email = ROSTER_EMAIL) {
    return authedEmail(uid, email);
}
// Someone signed in with a real e-mail who is NOT on the team's roster.
export function outsider(uid = 'outsider-uid') {
    return authedEmail(uid, 'outsider@school.gr');
}
export async function seedTeam(teamId, roster = [ROSTER_EMAIL], extra = {}) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `teams/${teamId}`), { id: teamId, roster, members: [], ...extra });
    });
}

// Two teachers' stamped sessions and events and a legacy unstamped pair,
// for the per-teacher isolation cases in sessions.test.mjs and
// events.test.mjs.
export const TEACHER_A = 'teacher-a-uid';
export const TEACHER_B = 'teacher-b-uid';

export async function seedIsolationFixtures() {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, `teachers/${TEACHER_A}`), { activated: true });
        await setDoc(doc(db, `teachers/${TEACHER_B}`), { activated: true });
        await setDoc(doc(db, 'teachers/admin-uid'), { isAdmin: true });
        await setDoc(doc(db, 'sessions/sess-a'),
            { teamName: 'Team Alpha', teacherUid: TEACHER_A, startTime: '2026-06-01T10:00:00Z' });
        await setDoc(doc(db, 'sessions/sess-b'),
            { teamName: 'Team Beta', teacherUid: TEACHER_B, startTime: '2026-06-01T11:00:00Z' });
        await setDoc(doc(db, 'sessions/sess-legacy'),
            { teamName: 'Team Legacy', startTime: '2025-01-01T10:00:00Z' }); // pre-stamping doc
        await setDoc(doc(db, 'events/evt-a'),
            { eventType: 'session_start', sessionId: 'sess-a', teacherUid: TEACHER_A, timestamp: '2026-06-01T10:00:01Z' });
        await setDoc(doc(db, 'events/evt-b'),
            { eventType: 'session_start', sessionId: 'sess-b', teacherUid: TEACHER_B, timestamp: '2026-06-01T11:00:01Z' });
        await setDoc(doc(db, 'events/evt-legacy'),
            { eventType: 'session_start', sessionId: 'sess-legacy', timestamp: '2025-01-01T10:00:01Z' });
    });
}
