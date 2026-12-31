/**
 * A student pays one document for a look at the team's work: the team's.
 *
 * Every document that a rule looks up counts as a read against the daily
 * limit, once for each listener a phone opens. The rules asked first whether
 * the student is staff, which looks for teachers/{uid}, a doc no student has,
 * and then for the team's roster: two reads for each of the ten or so
 * listeners of a page, a tenth of all that a lesson reads. The roster is now
 * asked first (onRosterVerified), and who may read stays the same.
 *
 * The count shows at the limit of twenty looked-up documents for one request:
 * a query over twenty teams of the student's own passes only when nothing but
 * the teams is looked up.
 *   1. it passes for twenty teams, in each collection that a team lists, and is
 *      refused at twenty-one;
 *   2. a role claim and a share look up the team alone: twenty of them in one
 *      batch, the limit of a batch, pass;
 *   3. nobody new comes in: not an outsider, nor the address unverified;
 *   4. and nobody is shut out: a teacher with nine teams, whose e-mail was
 *      never verified; a student grandfathered in; an admin's whole list.
 *
 * Fails against the unmodified tree: cases 1 and 2.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, getDocs, collection, query, where, writeBatch, Timestamp } from 'firebase/firestore';
import { useRulesTestEnv, testEnv, teammate, outsider, authedUnverifiedEmail, ROSTER_EMAIL, seedTeacher } from './helpers.mjs';

useRulesTestEnv('demo-rules-team-read-cost');

const LISTED = ['teamDrafts', 'teamDecisions', 'pendingSubmissions', 'roleRotationHistory', 'teamShares', 'hints', 'nudges'];
const T = (n) => `T${String(n).padStart(3, '0')}`;
const teams = (n) => Array.from({ length: n }, (_, i) => T(i + 1));
const list = (db, coll, ids) => getDocs(query(collection(db, coll), where('teamId', 'in', ids)));

async function seed(n, extra = {}) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        for (const id of teams(n)) {
            await setDoc(doc(db, `teams/${id}`), { id, roster: [ROSTER_EMAIL], members: [], ...extra });
            for (const coll of LISTED) await setDoc(doc(db, `${coll}/${id}__s__loc0`), { teamId: id });
        }
    });
}

test('case 1: a query over twenty teams of the student\'s own looks up the twenty teams and nothing else', async () => {
    await seed(21);
    for (const coll of LISTED) {
        await assertSucceeds(list(teammate(), coll, teams(20)));
        await assertFails(list(teammate(), coll, teams(21)));
    }
});

test('case 2: a role claim and a share look up the team alone', async () => {
    await seed(20);
    for (const [coll, change] of [['roleRotationHistory', { roles: { critic: 'S001' } }], ['teamShares', { shares: { critic: { by: 'S001' } } }]]) {
        const db = teammate();
        const batch = writeBatch(db);
        for (const id of teams(20)) batch.update(doc(db, `${coll}/${id}__s__loc0`), change);
        await assertSucceeds(batch.commit());
    }
});

test('case 3: nobody new comes in', async () => {
    await seed(1);
    for (const db of [outsider(), authedUnverifiedEmail('copycat', ROSTER_EMAIL)]) {
        for (const coll of LISTED) {
            await assertFails(list(db, coll, teams(1)));
            await assertFails(getDoc(doc(db, `${coll}/T001__s__loc0`)));
        }
        await assertFails(getDoc(doc(db, 'teamSeats/T001__s')));
    }
    await assertSucceeds(getDoc(doc(teammate(), 'teamSeats/T001__s')));
});

test('case 4: and nobody is shut out', async () => {
    await seed(9, { createdBy: 'old-teacher' });
    await seedTeacher('old-teacher');
    await seedTeacher('admin-1', { isAdmin: true });
    await testEnv.withSecurityRulesDisabled((ctx) =>
        setDoc(doc(ctx.firestore(), 'students/early'), { createdAt: Timestamp.fromMillis(Date.UTC(2026, 9, 1)) }));
    for (const coll of LISTED) {
        await assertSucceeds(list(authedUnverifiedEmail('old-teacher', 'old@school.gr'), coll, teams(9)));
        await assertSucceeds(list(authedUnverifiedEmail('early', ROSTER_EMAIL), coll, teams(1)));
        await assertSucceeds(getDocs(collection(testEnv.authenticatedContext('admin-1', { email: 'a@school.gr', email_verified: true }).firestore(), coll)));
    }
});
