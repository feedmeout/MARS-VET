/**
 * Teacher accounts, the pupils a teacher may list, and team ownership.
 *
 *   - a teacher profile is made only by a real account whose e-mail the
 *     sign-in provider has verified, and holds that sign-in e-mail; a new
 *     access request needs the same, and a changed e-mail must be the
 *     verified sign-in one, so the admin's approval list shows the verified
 *     address. Teachers activated before the check keep their other
 *     self-writes;
 *   - a pupil nobody has claimed yet is listable (and readable, removable
 *     and tombstoned) by a teacher only while seen in the last 30 days,
 *     which is what the hub's team-building needs; lastSeen is the server's
 *     clock;
 *   - a new team carries its creator's uid; a legacy team without an owner
 *     is changed only by the teacher whose class it sits in, or the admin.
 *
 * Each payload is the one the app sends: teacher-login.html
 * (requestActivation, handleGoogleLogin), hub.html (pseudonym stamps,
 * MCStudentQuery), student-login.html (the students upsert) and
 * js/team-manager.js (createTeam, syncToFirebase, the refresh's claim).
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import {
    initializeTestEnvironment,
    assertFails,
    assertSucceeds,
} from '@firebase/rules-unit-testing';
import {
    doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, query, where,
    serverTimestamp, Timestamp, writeBatch,
} from 'firebase/firestore';

const here = dirname(fileURLToPath(import.meta.url));
const RULES_PATH = resolve(here, '..', '..', 'firestore.rules');

const sha256 = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
const PIN = '48151623';
// teacher-login.html activationProofFor(pin, uid).
const proofFor = (uid) => sha256(sha256(PIN) + ':' + uid);
const DAY = 24 * 60 * 60 * 1000;
const ago = (days) => Timestamp.fromMillis(Date.now() - days * DAY);

let testEnv;

before(async () => {
    testEnv = await initializeTestEnvironment({
        projectId: 'demo-teacher-gating',
        firestore: { rules: readFileSync(RULES_PATH, 'utf8'), host: '127.0.0.1', port: 8080 },
    });
});
after(async () => { if (testEnv) await testEnv.cleanup(); });
beforeEach(async () => {
    await testEnv.clearFirestore();
    await seed({
        'secureSettings/teacherActivation': { pinHash: sha256(PIN) },
        'teachers/t1': { name: 'T', email: 't1@school.gr', uid: 't1', activated: true },
        'teachers/t2': { name: 'U', email: 't2@school.gr', uid: 't2', activated: true },
        'teachers/admin-uid': { name: 'A', email: 'a@school.gr', uid: 'admin-uid', activated: true, isAdmin: true },
        // hub.html saveClasses: the teacher's class list, with each class's id.
        'teacherClasses/t1': { ownerUid: 't1', updatedAt: '2026-12-01T09:00:00.000Z', classes: [
            { name: 'Default Class', isDefault: true, specId: 'C00', ownerUid: 't1' },
            { name: 'B1 Mechanics', week: 2, specId: 'C03', ownerUid: 't1' },
        ] },
        'teacherClasses/t2': { ownerUid: 't2', updatedAt: '2026-12-01T09:00:00.000Z', classes: [
            { name: 'Default Class', isDefault: true, specId: 'C00', ownerUid: 't2' },
            { name: 'A2 Welding', week: 1, specId: 'C01', ownerUid: 't2' },
        ] },
        // Legacy teams written before owner stamping, in t1's class C03.
        'teams/T009': { id: 'T009', name: 'Falcons', code: 'MARS-K7P2', classId: 'C03', createdBy: 'teacher',
            roster: ['p1@school.gr'], members: [], isActive: true },
        'teams/T010': { id: 'T010', name: 'Owls', code: 'MARS-Q4R8', classId: 'C03',
            roster: [], members: [], isActive: true },
        'teams/T020': { id: 'T020', name: 'Hawks', code: 'MARS-Z2X5', classId: 'C01', createdBy: 't2',
            roster: [], members: [], isActive: true },
    });
});

async function seed(docs) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        for (const [path, data] of Object.entries(docs)) await setDoc(doc(ctx.firestore(), path), data);
    });
}
async function stored(path) {
    let data = null;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const snap = await getDoc(doc(ctx.firestore(), path));
        data = snap.exists() ? snap.data() : null;
    });
    return data;
}

const anon = (uid) => testEnv.authenticatedContext(uid, { firebase: { sign_in_provider: 'anonymous' } }).firestore();
const password = (uid, email, verified) => testEnv.authenticatedContext(uid, {
    email, email_verified: verified, firebase: { sign_in_provider: 'password' },
}).firestore();
const google = (uid, email) => testEnv.authenticatedContext(uid, {
    email, email_verified: true, name: 'Maria P', firebase: { sign_in_provider: 'google.com' },
}).firestore();
const teacher = (uid) => testEnv.authenticatedContext(uid, { email: `${uid}@school.gr`, email_verified: true }).firestore();

// teacher-login.html requestActivation(), after handlePinSubmit's profile.
const accessRequest = (email, uid, extra = {}) => ({
    name: 'Maria P', email,
    activationRequested: true,
    activationRequestedAt: serverTimestamp(),
    activationProof: proofFor(uid),
    role: 'teacher',
    ...extra,
});

// ── Teacher profiles ────────────────────────────────────────────────────────

test('an anonymous session cannot make a teacher profile or ask for access', async () => {
    const db = anon('anon-1');
    await assertFails(setDoc(doc(db, 'teachers/anon-1'),
        { name: 'Anyone', email: '', uid: 'anon-1', activated: false, createdAt: serverTimestamp() }));
    await assertFails(setDoc(doc(db, 'teachers/anon-1'), accessRequest('', 'anon-1'), { merge: true }));
});

test('an e-mail account with an unverified address cannot make a profile or ask for access', async () => {
    const db = password('new-1', 'new1@school.gr', false);
    // The registration write teacher-login.html sent before it asked for the link.
    await assertFails(setDoc(doc(db, 'teachers/new-1'),
        { name: 'Maria P', email: 'new1@school.gr', uid: 'new-1', activated: false, createdAt: serverTimestamp() }));
    // The right PIN does not make up for it.
    await assertFails(setDoc(doc(db, 'teachers/new-1'), accessRequest('new1@school.gr', 'new-1'), { merge: true }));
    assertNoDoc(await stored('teachers/new-1'));
});

function assertNoDoc(d) {
    if (d !== null) throw new Error('expected no document, found ' + JSON.stringify(Object.keys(d)));
}

test('a verified e-mail account asks for access under its sign-in e-mail', async () => {
    const db = password('new-2', 'new2@school.gr', true);
    await assertSucceeds(setDoc(doc(db, 'teachers/new-2'), accessRequest('new2@school.gr', 'new-2'), { merge: true }));
    const d = await stored('teachers/new-2');
    if (d.email !== 'new2@school.gr' || d.activationRequested !== true || d.activated === true) {
        throw new Error('the pending request carries the sign-in e-mail and stays inactive');
    }
});

test('a profile or request under any other e-mail is refused', async () => {
    const db = password('new-3', 'new3@school.gr', true);
    await assertFails(setDoc(doc(db, 'teachers/new-3'), accessRequest('head@school.gr', 'new-3'), { merge: true }));
    await assertFails(setDoc(doc(db, 'teachers/new-3'),
        { name: 'Maria P', uid: 'new-3', createdAt: serverTimestamp() }), 'no e-mail at all');
    // An older registration stored the address as typed; the request
    // replaces it with the sign-in one, and must.
    await seed({ 'teachers/new-3': { name: 'Maria P', email: 'New3@School.gr', uid: 'new-3', activated: false } });
    await assertFails(setDoc(doc(db, 'teachers/new-3'),
        { activationRequested: true, activationRequestedAt: serverTimestamp(), activationProof: proofFor('new-3'), role: 'teacher' },
        { merge: true }));
    await assertSucceeds(setDoc(doc(db, 'teachers/new-3'), accessRequest('new3@school.gr', 'new-3'), { merge: true }));
});

test('a waiting requester cannot change the e-mail the admin will see', async () => {
    await seed({ 'teachers/new-4': { name: 'Maria P', email: 'new4@school.gr', activationRequested: true, activated: false } });
    const db = password('new-4', 'new4@school.gr', true);
    await assertFails(updateDoc(doc(db, 'teachers/new-4'), { email: 'head@school.gr' }));
    // The name is theirs to type, which is why the list labels it as typed.
    await assertSucceeds(updateDoc(doc(db, 'teachers/new-4'), { name: 'Head of Department' }));
});

test('Google sign-in saves the profile, new or returning', async () => {
    const db = google('g-1', 'maria.p@school.gr');
    // handleGoogleLogin's merge.
    const profile = () => ({ name: 'Maria P', email: 'maria.p@school.gr', uid: 'g-1', createdAt: serverTimestamp() });
    await assertSucceeds(setDoc(doc(db, 'teachers/g-1'), profile(), { merge: true }));
    await assertSucceeds(setDoc(doc(db, 'teachers/g-1'), profile(), { merge: true }));
    await assertSucceeds(setDoc(doc(db, 'teachers/g-1'), accessRequest('maria.p@school.gr', 'g-1'), { merge: true }));
});

test('a teacher activated before the check keeps the hub\'s self-writes', async () => {
    // An e-mail account that was never sent a link, approved long ago.
    await seed({ 'teachers/old-1': { name: 'Old', email: 'old1@school.gr', uid: 'old-1', activated: true } });
    const db = password('old-1', 'old1@school.gr', false);
    // hub.html gateEnsureTeacherPseudonym and hubEditSchool.
    await assertSucceeds(setDoc(doc(db, 'teachers/old-1'), { pseudonymousTeacherId: 'TCH4' }, { merge: true }));
    await assertSucceeds(setDoc(doc(db, 'teachers/old-1'), { school: 'Technical School', pseudonymousSchoolId: 'SCH2' }, { merge: true }));
    await assertSucceeds(getDoc(doc(db, 'teachers/old-1')));
    // A changed e-mail needs the verified sign-in one, even here.
    await assertFails(updateDoc(doc(db, 'teachers/old-1'), { email: 'old1-new@school.gr' }));
});

test('the admin still approves and dismisses requests', async () => {
    await seed({
        'teachers/new-5': { name: 'Maria P', email: 'new5@school.gr', activationRequested: true, activated: false },
        'teachers/new-6': { name: 'Nikos K', email: 'new6@school.gr', activationRequested: true, activated: false },
    });
    const db = teacher('admin-uid');
    await assertSucceeds(getDocs(query(collection(db, 'teachers'), where('activationRequested', '==', true))));
    await assertSucceeds(updateDoc(doc(db, 'teachers/new-5'),
        { activated: true, activationRequested: false, activatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(db, 'teachers/new-6'), { activationRequested: false }));
    // And a teacher who is not one cannot list them.
    await assertFails(getDocs(query(collection(teacher('t1'), 'teachers'), where('activationRequested', '==', true))));
});

// ── Pupils nobody has claimed yet ───────────────────────────────────────────

const pupil = (uid, extra) => ({ uid, name: 'Pupil ' + uid, email: `${uid}@pupils.gr`, role: 'student', ...extra });

async function seedPupils() {
    await seed({
        'students/p-new': pupil('p-new', { teacherUids: [], lastSeen: ago(2), createdAt: ago(2) }),
        'students/p-old': pupil('p-old', { teacherUids: [], lastSeen: ago(40), createdAt: ago(60) }),
        'students/p-none': pupil('p-none', { teacherUids: [] }),
        'students/p-mine': pupil('p-mine', { teacherUids: ['t1'], lastSeen: ago(90) }),
        'students/p-theirs': pupil('p-theirs', { teacherUids: ['t2'], lastSeen: ago(1) }),
    });
}

// hub.html MCStudentQuery._queries.
const mineQuery = (db, uid) => query(collection(db, 'students'), where('teacherUids', 'array-contains', uid));
const unclaimedQuery = (db, days) => query(collection(db, 'students'), where('teacherUids', '==', []),
    where('lastSeen', '>=', new Date(Date.now() - days * DAY)));

test('the hub lists its own pupils and the unclaimed ones seen lately', async () => {
    await seedPupils();
    const db = teacher('t1');
    const mine = await assertSucceeds(getDocs(mineQuery(db, 't1')));
    const unclaimed = await assertSucceeds(getDocs(unclaimedQuery(db, 14)));
    const ids = [...mine.docs, ...unclaimed.docs].map((d) => d.id).sort().join(',');
    if (ids !== 'p-mine,p-new') throw new Error('expected p-mine,p-new, got ' + ids);
});

test('every unclaimed pupil, or ones not seen for a month, cannot be listed', async () => {
    await seedPupils();
    const db = teacher('t1');
    await assertFails(getDocs(query(collection(db, 'students'), where('teacherUids', '==', []))));
    await assertFails(getDocs(unclaimedQuery(db, 31)));
    await assertFails(getDocs(collection(db, 'students')));
});

test('a teacher reads and removes an unclaimed pupil only while recently seen', async () => {
    await seedPupils();
    const db = teacher('t1');
    await assertSucceeds(getDoc(doc(db, 'students/p-new')));
    await assertSucceeds(getDoc(doc(db, 'students/p-mine')));
    await assertFails(getDoc(doc(db, 'students/p-old')));
    await assertFails(getDoc(doc(db, 'students/p-none')));
    await assertFails(getDoc(doc(db, 'students/p-theirs')));
    await assertFails(deleteDoc(doc(db, 'students/p-old')));
    await assertSucceeds(deleteDoc(doc(db, 'students/p-new')));
    await assertSucceeds(getDoc(doc(teacher('admin-uid'), 'students/p-old')));
});

test('the hub\'s Remove tombstones only a pupil the teacher may remove', async () => {
    await seedPupils();
    const db = teacher('t1');
    // hub.html's Remove batch: the tombstone, then the students delete.
    const remove = (uid) => {
        const batch = writeBatch(db);
        batch.set(doc(db, `deletedStudents/${uid}`),
            { uid, email: `${uid}@pupils.gr`, name: 'Pupil ' + uid, deletedAt: serverTimestamp(), deletedBy: 't1' }, { merge: true });
        batch.delete(doc(db, `students/${uid}`));
        return batch.commit();
    };
    await assertSucceeds(remove('p-new'));
    await assertSucceeds(remove('p-mine'));
    // A tombstone alone signs the pupil out for good: not for one the
    // teacher cannot see.
    await assertFails(remove('p-old'));
    await assertFails(setDoc(doc(db, 'deletedStudents/p-old'), { uid: 'p-old', deletedBy: 't1' }, { merge: true }));
    await assertFails(setDoc(doc(db, 'deletedStudents/p-none'), { uid: 'p-none', deletedBy: 't1' }, { merge: true }));
    await assertSucceeds(setDoc(doc(teacher('admin-uid'), 'deletedStudents/p-old'), { uid: 'p-old', deletedBy: 'admin-uid' }, { merge: true }));
});

test('a pupil\'s lastSeen is the server\'s clock', async () => {
    const db = password('p-7', 'p-7@pupils.gr', true);
    // student-login.html's upsert on every sign-in.
    const upsert = { email: 'p-7@pupils.gr', uid: 'p-7', role: 'student', lastSeen: serverTimestamp(), name: 'Pupil p-7', teacherUids: [] };
    await assertSucceeds(setDoc(doc(db, 'students/p-7'), upsert, { merge: true }));
    // The registration write, which leaves lastSeen alone.
    await assertSucceeds(setDoc(doc(db, 'students/p-7'),
        { name: 'Pupil p-7', email: 'p-7@pupils.gr', uid: 'p-7', createdAt: serverTimestamp(), role: 'student' }, { merge: true }));
    // A date of the pupil's choosing would keep them listable for ever.
    await assertFails(setDoc(doc(db, 'students/p-7'),
        { ...upsert, lastSeen: Timestamp.fromMillis(Date.now() + 365 * DAY) }, { merge: true }));
    await assertFails(setDoc(doc(db, 'students/p-7'), { ...upsert, lastSeen: '2030-01-01T00:00:00.000Z' }, { merge: true }));
});

// ── Teams ───────────────────────────────────────────────────────────────────

// js/team-manager.js createTeam, as syncToFirebase sends it (merge).
const newTeam = (id, createdBy, classId = 'C03') => ({
    id, name: 'Ravens', code: 'MARS-H3N6', classId, condition: 'AR_ASYMMETRIC',
    createdAt: '2026-12-09T10:00:00.000Z', createdBy,
    maxSize: null, isConfigured: false, roster: [], members: [], captainId: null, isFull: false, isActive: true,
});

test('a new team carries its creator\'s uid', async () => {
    const db = teacher('t1');
    await assertSucceeds(setDoc(doc(db, 'teams/T011'), newTeam('T011', 't1'), { merge: true }));
    await assertFails(setDoc(doc(db, 'teams/T012'), newTeam('T012', 'teacher'), { merge: true }));
    const { createdBy, ...noOwner } = newTeam('T013', 't1');
    await assertFails(setDoc(doc(db, 'teams/T013'), noOwner, { merge: true }));
    await assertFails(setDoc(doc(db, 'teams/T014'), newTeam('T014', 't2'), { merge: true }));
    await assertFails(setDoc(doc(anon('anon-1'), 'teams/T015'), newTeam('T015', 'anon-1'), { merge: true }));
});

test('the teacher whose class a legacy team is in takes and changes it', async () => {
    const db = teacher('t1');
    // syncToFirebase claims it on its next write...
    const legacy = (await stored('teams/T009'));
    await assertSucceeds(setDoc(doc(db, 'teams/T009'), { ...legacy, name: 'Falcons A', createdBy: 't1' }, { merge: true }));
    // ...and the refresh claims one with no owner field at all.
    await assertSucceeds(updateDoc(doc(db, 'teams/T010'), { createdBy: 't1' }));
    if ((await stored('teams/T009')).createdBy !== 't1' || (await stored('teams/T010')).createdBy !== 't1') {
        throw new Error('both legacy teams are t1\'s now');
    }
});

test('a teacher without the class cannot change, take or delete a legacy team', async () => {
    const db = teacher('t2');
    await assertFails(updateDoc(doc(db, 'teams/T009'), { name: 'Mine now' }));
    await assertFails(updateDoc(doc(db, 'teams/T009'), { createdBy: 't2' }));
    await assertFails(updateDoc(doc(db, 'teams/T010'), { roster: ['someone@school.gr'] }));
    await assertFails(deleteDoc(doc(db, 'teams/T010')));
    // Nor can a teacher with no class list at all.
    await seed({ 'teachers/t3': { name: 'V', email: 't3@school.gr', uid: 't3', activated: true } });
    await assertFails(updateDoc(doc(teacher('t3'), 'teams/T009'), { isActive: false }));
});

test('the admin changes and deletes a legacy team', async () => {
    const db = teacher('admin-uid');
    await assertSucceeds(updateDoc(doc(db, 'teams/T009'), { isActive: false }));
    await assertSucceeds(deleteDoc(doc(db, 'teams/T010')));
});

test('the class owner deletes a legacy team, and owned teams stay their owner\'s', async () => {
    await assertSucceeds(deleteDoc(doc(teacher('t1'), 'teams/T010')));
    await assertFails(updateDoc(doc(teacher('t1'), 'teams/T020'), { name: 'Not yours' }));
    await assertFails(deleteDoc(doc(teacher('t1'), 'teams/T020')));
    await assertSucceeds(updateDoc(doc(teacher('t2'), 'teams/T020'), { name: 'Hawks B' }));
});

test('the class is found anywhere in the first 30 entries of the list', async () => {
    const classes = Array.from({ length: 29 }, (_, i) => ({ name: 'Class ' + i, specId: 'C' + String(i + 10).padStart(2, '0') }));
    await seed({
        'teachers/t4': { name: 'W', email: 't4@school.gr', uid: 't4', activated: true },
        'teacherClasses/t4': { ownerUid: 't4', classes: [...classes, { name: 'Last', specId: 'C03' }] },
        'teachers/t5': { name: 'X', email: 't5@school.gr', uid: 't5', activated: true },
        'teacherClasses/t5': { ownerUid: 't5', classes: [...classes, { name: 'One more', specId: 'C99' }, { name: 'Last', specId: 'C03' }] },
    });
    await assertSucceeds(updateDoc(doc(teacher('t4'), 'teams/T009'), { isActive: false }));
    await assertFails(updateDoc(doc(teacher('t5'), 'teams/T009'), { isActive: true }));
});
