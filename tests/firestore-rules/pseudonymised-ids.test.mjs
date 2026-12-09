/**
 * Firestore rules: `pseudonymised_ids`, `pseudonymised_ids_meta` and `studentIdClaims`.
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
    writeBatch,
    serverTimestamp,
} from 'firebase/firestore';
import { useRulesTestEnv, testEnv, unauth, authed, anonymous, seedTeacher } from './helpers.mjs';

useRulesTestEnv('demo-rules-pseudonymised-ids');

// =====================================================================
// pseudonymised_ids — signed-in create only, mutation gated further
// =====================================================================

test('pseudonymised_ids: create requires a signed-in caller', async () => {
    // GUARANTEE CORRECTED. The test (and the old rule comment) claimed a
    // student reserving their own S### "is unauthenticated at that moment".
    // The client disproves it: reserveStudentId returns null unless
    // ensureAuth yields a user, every mapping writer calls ensureAuth first
    // (pseudonymised-ids.js), and the reservation transaction's counter
    // update in pseudonymised_ids_meta always required auth anyway — so an
    // unauthenticated create could never complete the documented flow. The
    // open create served nothing but out-of-app drive-bys and is closed;
    // the shape lock below is unchanged.
    const shape = { entityType: 'student', internalId: 'S001', pseudoId: 'S001',
        assignedAt: '2026-07-27T00:00:00Z' };
    await assertFails(setDoc(
        doc(unauth(),
            'pseudonymised_ids/student_S001'), shape));
    // A student id is reserved with the account's claim on it (see
    // reserveBatch below).
    await assertSucceeds(reserveBatch(authed('anon-student'), 'anon-student', 'S001', { reservation: shape }));
});

test('pseudonymised_ids: unauth client CANNOT update an existing mapping', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'pseudonymised_ids/learner-001'),
            { pseudonym: 'P001' });
    });
    await assertFails(updateDoc(
        doc(unauth(), 'pseudonymised_ids/learner-001'),
        { pseudonym: 'TAMPERED' }
    ));
});

test('pseudonymised_ids: unauth client CANNOT delete an existing mapping', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'pseudonymised_ids/learner-001'),
            { pseudonym: 'P001' });
    });
    await assertFails(deleteDoc(doc(unauth(), 'pseudonymised_ids/learner-001')));
});

test('pseudonymised_ids: unauth client CANNOT read mappings', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'pseudonymised_ids/learner-001'),
            { pseudonym: 'P001' });
    });
    await assertFails(getDoc(doc(unauth(), 'pseudonymised_ids/learner-001')));
});

// The pseudonym map is a reverse lookup table, so `list` (the query
// that dumps it) is teacher-only, while single-doc `get` stays open because
// reserveStudentId's transaction probes for a free S### with tx.get().

test('a signed-in student CANNOT enumerate the pseudonym map', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'pseudonymised_ids/student_S001'),
            { entityType: 'student', internalId: 'S001', pseudoId: 'S001' });
    });
    await assertFails(getDocs(collection(authed('student-uid'), 'pseudonymised_ids')));
    await assertFails(getDocs(collection(unauth(), 'pseudonymised_ids')));
});

test('a teacher CAN still enumerate it', async () => {
    await seedTeacher('teacher-map');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'pseudonymised_ids/student_S001'),
            { entityType: 'student', internalId: 'S001', pseudoId: 'S001' });
    });
    await assertSucceeds(getDocs(collection(authed('teacher-map'), 'pseudonymised_ids')));
});

test('regression guard: ID reservation can still probe a single doc', async () => {
    // reserveStudentId does tx.get(pseudonymised_ids/student_S###) to find a
    // free slot. If that get were denied, EVERY new student's reservation
    // would fail — no S###, no correctly-keyed research data. Locking `read`
    // wholesale instead of `list` would have done exactly that.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'pseudonymised_ids/student_S001'),
            { entityType: 'student', internalId: 'S001', pseudoId: 'S001' });
    });
    await assertSucceeds(getDoc(doc(authed('student-uid'), 'pseudonymised_ids/student_S001')));
    // The counter the probe falls back to must stay readable too.
    await assertSucceeds(getDoc(doc(authed('student-uid'), 'pseudonymised_ids_meta/studentCounter')));
});

test('a name- or email-shaped internalId is rejected on create', async () => {
    // Defence against a stale client build that still sends the raw value.
    await assertFails(setDoc(doc(authed('anon-student'), 'pseudonymised_ids/student_S010'),
        { entityType: 'student', internalId: 'Maria Papadopoulou', pseudoId: 'S010' }));
    await assertFails(setDoc(doc(authed('anon-student'), 'pseudonymised_ids/teacher_TCH1'),
        { entityType: 'teacher', internalId: 'head.of.year@school.gr', pseudoId: 'TCH1' }));
});

test('opaque internalIds still create fine (ingest must not break)', async () => {
    // All legitimate shapes are token-like. The client always signs in
    // (anonymously at minimum) before reserving, so the authed context here
    // models the real writer.
    for (const internalId of ['S011', 'S011-k3f9x2q', 'k_1f4a9c22', 'T001']) {
        const data = { entityType: 'student', internalId, pseudoId: 'S011' };
        // student_S011 is a student-id reservation, so it goes with its claim.
        await assertSucceeds(internalId === 'S011'
            ? reserveBatch(authed('anon-student'), 'anon-student', 'S011', { reservation: data })
            : setDoc(doc(authed('anon-student'), `pseudonymised_ids/student_${internalId}`), data));
    }
});

// ---------------------------------------------------------------------
// The opacity guard was fail-OPEN in three ways.
//
// It matters because `get` is open to any signed-in client (the id
// reservation needs it) and the doc ids are `student_S001`, `student_S002`,
// … — enumerable one at a time, without the `list` that closed. The
// guard IS the control that makes an open `get` safe.
//
// All three were confirmed against the emulator by writing the payload and
// watching it SUCCEED before the guard was rewritten.
// ---------------------------------------------------------------------

test('a non-string internalId no longer skips the check', async () => {
    // `!(x is string) || …` meant anything that was not a string was waved
    // through — so the identifying data just had to not be a bare string.
    await assertFails(setDoc(doc(authed('anon-student'), 'pseudonymised_ids/student_S900'), {
        entityType: 'student', pseudoId: 'S900',
        internalId: { name: 'Maria Papadopoulou', email: 'm@school.gr' },
    }));
    await assertFails(setDoc(doc(authed('anon-student'), 'pseudonymised_ids/student_S901'), {
        entityType: 'student', pseudoId: 'S901',
        internalId: ['maria@school.gr'],
    }));
    await assertFails(setDoc(doc(authed('anon-student'), 'pseudonymised_ids/student_S902'), {
        entityType: 'student', pseudoId: 'S902', internalId: 12345,
    }));
});

test('PII can no longer ride along in an extra key', async () => {
    // There was no key allowlist, and the guard only ever looked at
    // internalId — so a perfectly opaque internalId next to `realName` passed.
    await assertFails(setDoc(doc(authed('anon-student'), 'pseudonymised_ids/student_S903'), {
        entityType: 'student', internalId: 'S903', pseudoId: 'S903',
        realName: 'Maria Papadopoulou', email: 'm@school.gr',
    }));
});

test('a single-token surname is refused', async () => {
    // The content test was `.matches('.*[ @].*')` — no space, no @. A Greek
    // surname has neither.
    for (const v of ['Papadopoulou', 'Maria', 'ΠΑΠΑΔΟΠΟΥΛΟΥ', 'maria.p']) {
        await assertFails(setDoc(doc(authed('anon-student'), 'pseudonymised_ids/student_S904'),
            { entityType: 'student', internalId: v, pseudoId: 'S904' }));
    }
});

test('an opaque token with a name glued on is refused', async () => {
    // matches() must be a FULL match, not a search. If it were a search,
    // every one of the values would pass by containing a legal token.
    for (const v of ['Maria S001', 'S001 Maria', 'S001@school.gr', 'xS001']) {
        await assertFails(setDoc(doc(authed('anon-student'), 'pseudonymised_ids/student_S905'),
            { entityType: 'student', internalId: v, pseudoId: 'S905' }));
    }
});

test('pseudoId is held to the same shape as internalId', async () => {
    // It is the other identifier in the doc and was never checked at all.
    await assertFails(setDoc(doc(authed('anon-student'), 'pseudonymised_ids/student_S906'),
        { entityType: 'student', internalId: 'S906', pseudoId: 'Maria Papadopoulou' }));
});

test('entityType is one of the five the client writes', async () => {
    await assertFails(setDoc(doc(authed('anon-student'), 'pseudonymised_ids/student_S907'),
        { entityType: 'Maria Papadopoulou', internalId: 'S907', pseudoId: 'S907' }));
});

test('every shape the client CAN mint is still accepted', async () => {
    // The premise, and the thing that would break a whole cohort if the
    // allowlist were wrong. The cases are exactly what pseudonymised-ids.js
    // produces: five spec formats, the provisional id, and the local digest.
    const cases = [
        ['student',   'S001',          'S001'],
        ['student',   'S001-k3f9x2q',  'S001-k3f9x2q'],
        ['student',   'k_1f4a9c22',    'S002'],
        ['team',      'T001',          'T001'],
        ['classroom', 'C01',           'C01'],
        ['school',    'SCH1',          'SCH1'],
        ['teacher',   'TCH1',          'TCH1'],
        // A counter past its JS padding must not become a denied write.
        ['student',   'S1000',         'S1000'],
    ];
    for (const [i, [entityType, internalId, pseudoId]] of cases.entries()) {
        // One account per case: an account holds one student id. A TCH# or
        // SCH# is reserved by the hub, as an activated teacher.
        const uid = `anon-student-${i}`;
        if (['teacher', 'school'].includes(entityType)) await seedTeacher(uid);
        const data = { entityType, internalId, pseudoId, assignedAt: '2026-07-27T00:00:00Z' };
        await assertSucceeds(entityType === 'student' && /^S\d{3}$/.test(pseudoId)
            ? reserveBatch(authed(uid), uid, pseudoId, { reservation: data })
            : setDoc(doc(authed(uid), `pseudonymised_ids/${entityType}_${pseudoId}`), data));
    }
});

test('pseudonymised_ids: teacher_ and school_ ids are a teacher\'s to create, and the id names its type', async () => {
    // hub.html gateEnsureTeacherPseudonym reserves TCH# / SCH# after the
    // teacher is activated. A student could create them before, so a cohort
    // of student accounts could squat every TCH slot the hub probes.
    for (const [entityType, id] of [['teacher', 'TCH2'], ['school', 'SCH2']]) {
        const data = { entityType, internalId: id, pseudoId: id, assignedAt: '2026-11-20T00:00:00Z' };
        await assertFails(setDoc(doc(anonymous('stu-9'), `pseudonymised_ids/${entityType}_${id}`), data));
    }
    // An entityType the id does not name is refused: `team_T009` as a teacher.
    await seedTeacher('teacher-7');
    await assertFails(setDoc(doc(authed('teacher-7'), 'pseudonymised_ids/team_TCH3'),
        { entityType: 'teacher', internalId: 'TCH3', pseudoId: 'TCH3' }));
    // A student's consent-time resync may still touch one it holds: assignedAt only.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'pseudonymised_ids/teacher_TCH4'),
            { entityType: 'teacher', internalId: 'TCH4', pseudoId: 'TCH4', assignedAt: '2026-11-01T00:00:00Z' });
    });
    await assertSucceeds(setDoc(doc(anonymous('stu-9'), 'pseudonymised_ids/teacher_TCH4'),
        { entityType: 'teacher', internalId: 'TCH4', pseudoId: 'TCH4', assignedAt: '2026-11-20T00:00:00Z' }, { merge: true }));
    // ...and the times it may change are short strings, not a megabyte.
    await assertFails(setDoc(doc(anonymous('stu-9'), 'pseudonymised_ids/teacher_TCH4'),
        { assignedAt: 'x'.repeat(5000) }, { merge: true }));
});

test('pseudonymised_ids: authed teacher CAN update / delete mappings', async () => {
    await seedTeacher('teacher-1');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'pseudonymised_ids/learner-001'),
            { pseudonym: 'P001' });
    });
    await assertSucceeds(updateDoc(
        doc(authed('teacher-1'), 'pseudonymised_ids/learner-001'),
        { pseudonym: 'P001-corrected' }
    ));
    await assertSucceeds(deleteDoc(
        doc(authed('teacher-1'), 'pseudonymised_ids/learner-001')
    ));
});

// =====================================================================
// Student-ID reservation contract (cross-device S### collision fix)
//
// PseudonymisedIds.reserveStudentId allocates final S### ids in a
// transaction: create the `pseudonymised_ids/student_S###` mapping doc
// (the reservation — create-once wins the number) and bump the shared
// `pseudonymised_ids_meta/studentCounter` FORWARD. The tests below pin the
// server-side half of that contract.
// =====================================================================

const RESERVATION = {
    entityType: 'student',
    internalId: 'S001-k3f9x2q',   // the device's provisional id
    pseudoId: 'S001',
    assignedAt: '2026-07-03T10:00:00.000Z',
};

// One reservation, the way reserveStudentId (pseudonymised-ids.js
// _claimStudentSlot) writes it: the student_S### doc, the account's claim on
// it, and optionally the counter, in ONE batch. The rules check each write
// against the others, so none of the three is accepted on its own.
function reserveBatch(db, uid, pid, { counterNext = null, reservation = null } = {}) {
    const b = writeBatch(db);
    b.set(doc(db, `pseudonymised_ids/student_${pid}`), reservation ||
        { entityType: 'student', internalId: pid, pseudoId: pid, assignedAt: '2026-07-03T10:00:00.000Z' });
    b.set(doc(db, `studentIdClaims/${uid}`), { pseudoId: pid, claimedAt: serverTimestamp() });
    if (counterNext !== null) {
        b.set(doc(db, 'pseudonymised_ids_meta/studentCounter'),
            { next: counterNext, updatedAt: '2026-07-03T10:00:00.000Z' }, { merge: true });
    }
    return b.commit();
}
const seedCounter = (next) => testEnv.withSecurityRulesDisabled((ctx) =>
    setDoc(doc(ctx.firestore(), 'pseudonymised_ids_meta/studentCounter'), { next }));

test('reservation: authed (anonymous-student) client CAN create a student_S### reservation doc', async () => {
    await assertSucceeds(reserveBatch(authed('student-anon-1'), 'student-anon-1', 'S001', { reservation: RESERVATION }));
});

// ── One student id per account (studentIdClaims) ─────────────────────────
// A single signed-in client used to be able to create student_S001..S500 in
// a loop and leave every later student on a provisional id.

test('reservation: a student_S### doc without the account\'s claim is refused', async () => {
    await assertFails(setDoc(doc(authed('student-anon-1'), 'pseudonymised_ids/student_S001'), RESERVATION));
});

test('reservation: one account reserves ONE id — a second is refused', async () => {
    const db = authed('student-anon-1');
    await assertSucceeds(reserveBatch(db, 'student-anon-1', 'S001'));
    await assertFails(reserveBatch(db, 'student-anon-1', 'S002'));
    // Nor can the account take a second id without a fresh claim.
    await assertFails(setDoc(doc(db, 'pseudonymised_ids/student_S003'),
        { entityType: 'student', internalId: 'S003', pseudoId: 'S003' }));
});

test('reservation: a claim must name the id reserved with it', async () => {
    const db = authed('student-anon-1');
    const b = writeBatch(db);
    b.set(doc(db, 'pseudonymised_ids/student_S001'), { entityType: 'student', internalId: 'S001', pseudoId: 'S001' });
    b.set(doc(db, 'studentIdClaims/student-anon-1'), { pseudoId: 'S002', claimedAt: serverTimestamp() });
    await assertFails(b.commit());
});

test('studentIdClaims: a claim alone, or on an id someone already holds, is refused', async () => {
    // Alone: no reservation created with it.
    await assertFails(setDoc(doc(authed('student-anon-1'), 'studentIdClaims/student-anon-1'),
        { pseudoId: 'S001', claimedAt: serverTimestamp() }));
    // On a taken id: that would hand another student's pseudonym to this
    // account (and, through erasure, the right to have it erased).
    await testEnv.withSecurityRulesDisabled((ctx) =>
        setDoc(doc(ctx.firestore(), 'pseudonymised_ids/student_S005'), { entityType: 'student', internalId: 'S005', pseudoId: 'S005' }));
    await assertFails(setDoc(doc(authed('student-anon-1'), 'studentIdClaims/student-anon-1'),
        { pseudoId: 'S005', claimedAt: serverTimestamp() }));
});

test('studentIdClaims: only for oneself, with the server\'s time, and never rewritten', async () => {
    const db = authed('student-anon-1');
    const b = writeBatch(db);
    b.set(doc(db, 'pseudonymised_ids/student_S001'), { entityType: 'student', internalId: 'S001', pseudoId: 'S001' });
    b.set(doc(db, 'studentIdClaims/someone-else'), { pseudoId: 'S001', claimedAt: serverTimestamp() });
    await assertFails(b.commit());
    const b2 = writeBatch(db);
    b2.set(doc(db, 'pseudonymised_ids/student_S001'), { entityType: 'student', internalId: 'S001', pseudoId: 'S001' });
    b2.set(doc(db, 'studentIdClaims/student-anon-1'), { pseudoId: 'S001', claimedAt: '2020-01-01' });
    await assertFails(b2.commit());
    await assertSucceeds(reserveBatch(db, 'student-anon-1', 'S001'));
    await assertFails(setDoc(doc(db, 'studentIdClaims/student-anon-1'), { pseudoId: 'S009', claimedAt: serverTimestamp() }));
    await assertFails(deleteDoc(doc(db, 'studentIdClaims/student-anon-1')));
});

test('studentIdClaims: the owner reads it back (second device); other students cannot', async () => {
    await assertSucceeds(reserveBatch(authed('student-anon-1'), 'student-anon-1', 'S001'));
    await assertSucceeds(getDoc(doc(authed('student-anon-1'), 'studentIdClaims/student-anon-1')));
    // Before one exists, the transaction's read still succeeds.
    await assertSucceeds(getDoc(doc(authed('student-anon-2'), 'studentIdClaims/student-anon-2')));
    // It links an account to a pseudonym.
    await assertFails(getDoc(doc(authed('student-anon-2'), 'studentIdClaims/student-anon-1')));
    await assertFails(getDocs(collection(authed('student-anon-2'), 'studentIdClaims')));
    await seedTeacher('plain-teacher');
    await assertFails(getDoc(doc(authed('plain-teacher'), 'studentIdClaims/student-anon-1')));
});

test('reservation: a student CANNOT steal an existing reservation (identity fields immutable)', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'pseudonymised_ids/student_S001'), RESERVATION);
    });
    // Overwrite with a DIFFERENT device's internalId — the exact write a
    // colliding old client (or a hostile one) would attempt.
    await assertFails(setDoc(
        doc(authed('student-anon-2'), 'pseudonymised_ids/student_S001'),
        { ...RESERVATION, internalId: 'S001-other-device' },
        { merge: true }
    ));
    // Remapping the pseudoId itself must fail too.
    await assertFails(updateDoc(
        doc(authed('student-anon-2'), 'pseudonymised_ids/student_S001'),
        { pseudoId: 'S002' }
    ));
});

test('reservation: idempotent re-sync (identical values, fresh assignedAt) IS allowed for students', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'pseudonymised_ids/student_S001'), RESERVATION);
    });
    // persistAllMappingsToFirestore re-writes the same mapping with a new
    // timestamp — only assignedAt is an affected key, so it must pass.
    await assertSucceeds(setDoc(
        doc(authed('student-anon-1'), 'pseudonymised_ids/student_S001'),
        { ...RESERVATION, assignedAt: '2026-07-03T11:00:00.000Z' },
        { merge: true }
    ));
});

test('reservation: a student CANNOT delete a reservation doc; a teacher CAN', async () => {
    await seedTeacher('teacher-1');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'pseudonymised_ids/student_S001'), RESERVATION);
    });
    await assertFails(deleteDoc(doc(authed('student-anon-1'), 'pseudonymised_ids/student_S001')));
    await assertSucceeds(deleteDoc(doc(authed('teacher-1'), 'pseudonymised_ids/student_S001')));
});

test('studentCounter: the first reservation CAN create it, at the claimed id + 1', async () => {
    await assertSucceeds(reserveBatch(authed('student-anon-1'), 'student-anon-1', 'S001', { counterNext: 2 }));
});

test('studentCounter: an unauth client CANNOT create it, however well-formed', async () => {
    // The create rule bounded `next` but never asked who was writing, so a
    // stranger's first write of {next: 501} would have sent every reservation
    // straight to the heal path before any student had signed in. Every
    // client writer signs in first (reserveStudentId, persistAllMappings-
    // ToFirestore), so requiring auth on create costs nothing.
    await assertFails(setDoc(
        doc(unauth(), 'pseudonymised_ids_meta/studentCounter'),
        { next: 501 }
    ));
});

test('pseudonymised_ids_meta: an unauth client CANNOT plant `latest` or any other doc', async () => {
    await assertFails(setDoc(
        doc(unauth(), 'pseudonymised_ids_meta/latest'),
        { updatedAt: '2026-07-03T10:00:00.000Z', counts: { students: 999, teams: 0, classrooms: 0 } }
    ));
    await assertFails(setDoc(
        doc(unauth(), 'pseudonymised_ids_meta/anything'),
        { junk: 'x'.repeat(1000) }
    ));
});

test('studentCounter: creation with a malformed next (string / < 1) is rejected', async () => {
    await assertFails(reserveBatch(authed('student-anon-1'), 'student-anon-1', 'S001', { counterNext: 'two' }));
    await assertFails(reserveBatch(authed('student-anon-1'), 'student-anon-1', 'S001', { counterNext: 0 }));
});

test('studentCounter: students may only move the counter FORWARD, and only with a reservation', async () => {
    await seedCounter(5);
    // The reservation transaction's write: claim S005, counter to 6.
    await assertSucceeds(reserveBatch(authed('student-anon-1'), 'student-anon-1', 'S005', { counterNext: 6 }));
    // Moving it with no reservation, the old one-write attack: denied.
    await assertFails(setDoc(doc(authed('student-anon-2'), 'pseudonymised_ids_meta/studentCounter'),
        { next: 7 }, { merge: true }));
    // Rewind — would resurrect already-reserved numbers — denied.
    await assertFails(reserveBatch(authed('student-anon-3'), 'student-anon-3', 'S002', { counterNext: 3 }));
    // Not the claimed id + 1 — denied.
    await assertFails(reserveBatch(authed('student-anon-4'), 'student-anon-4', 'S006', { counterNext: 9 }));
    // Non-int — denied.
    await assertFails(reserveBatch(authed('student-anon-5'), 'student-anon-5', 'S006', { counterNext: 'seven' }));
});

test('studentCounter: a jump past the probe window or the id space is rejected', async () => {
    // reserveStudentId probes 40 slots past the hint (RESERVE_PROBES). One
    // write of {next: 501} used to send every client back to S001..S040, and
    // a cohort past S040 then got no id at all; {next: 100000} bricked it.
    await seedCounter(5);
    await assertFails(reserveBatch(authed('student-anon-1'), 'student-anon-1', 'S005', { counterNext: 100000 }));
    await assertFails(reserveBatch(authed('student-anon-2'), 'student-anon-2', 'S500', { counterNext: 501 }));
    await assertFails(reserveBatch(authed('student-anon-3'), 'student-anon-3', 'S045', { counterNext: 46 }));
    // The last slot of the window is fine.
    await assertSucceeds(reserveBatch(authed('student-anon-4'), 'student-anon-4', 'S044', { counterNext: 45 }));
});

test('studentCounter: 501 is the resting value once S500 is reserved; 502 is not', async () => {
    await seedCounter(480);
    await assertSucceeds(reserveBatch(authed('student-anon-1'), 'student-anon-1', 'S500', { counterNext: 501 }));
    await seedCounter(480);
    await assertFails(reserveBatch(authed('student-anon-2'), 'student-anon-2', 'S501', { counterNext: 502 }));
});

test('studentCounter: a hostile FIRST write is capped too', async () => {
    // No counter yet: the first reservation starts it, from the bottom.
    await assertFails(reserveBatch(authed('student-anon-1'), 'student-anon-1', 'S450', { counterNext: 451 }));
    await assertFails(reserveBatch(authed('student-anon-2'), 'student-anon-2', 'S001', { counterNext: 100000 }));
    await assertSucceeds(reserveBatch(authed('student-anon-3'), 'student-anon-3', 'S001', { counterNext: 2 }));
});

test('studentCounter: an already-poisoned counter can be HEALED back into range', async () => {
    // Deletes are teacher-only, so without the heal a counter poisoned before the
    // cap shipped would stay poisoned until a teacher noticed. Safe because
    // the reservation is the `student_S###` doc, which the transaction probes
    // before claiming a number. The client heals it to just past the
    // frontier it finds (pseudonymised-ids.js _studentFrontier).
    await seedCounter(100000);
    await assertSucceeds(reserveBatch(authed('student-anon-1'), 'student-anon-1', 'S061', { counterNext: 62 }));
});

test('studentCounter: the heal does NOT open a rewind on a healthy counter', async () => {
    // Forward-only is the property the counter has always had; a rewind from
    // a usable value would make old clients re-mint reserved numbers.
    await seedCounter(400);
    await assertFails(reserveBatch(authed('student-anon-1'), 'student-anon-1', 'S001', { counterNext: 2 }));
    // Even at the very top of the usable range.
    await seedCounter(500);
    await assertFails(reserveBatch(authed('student-anon-2'), 'student-anon-2', 'S001', { counterNext: 2 }));
});

test('studentCounter: a teacher may still move it forward without a claim (the seed path)', async () => {
    // reserveStudentId seeds a teacher's probe from the reservation docs,
    // which can start past the window; the rules let a teacher do that.
    await seedTeacher('teacher-1');
    await seedCounter(5);
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'pseudonymised_ids_meta/studentCounter'),
        { next: 120 }, { merge: true }));
});

test('studentCounter: unauth client CANNOT update; students CANNOT delete; teacher CAN delete', async () => {
    await seedTeacher('teacher-1');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'pseudonymised_ids_meta/studentCounter'),
            { next: 5 });
    });
    await assertFails(setDoc(
        doc(unauth(), 'pseudonymised_ids_meta/studentCounter'),
        { next: 6 }, { merge: true }
    ));
    await assertFails(deleteDoc(doc(authed('student-anon-1'), 'pseudonymised_ids_meta/studentCounter')));
    await assertSucceeds(deleteDoc(doc(authed('teacher-1'), 'pseudonymised_ids_meta/studentCounter')));
});

test('pseudonymised_ids_meta: the consent-time `latest` snapshot stays writable by authed students', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'pseudonymised_ids_meta/latest'),
            { updatedAt: '2026-07-03T09:00:00.000Z', counts: { students: 1, teams: 0, classrooms: 0 } });
    });
    await assertSucceeds(setDoc(
        doc(authed('student-anon-1'), 'pseudonymised_ids_meta/latest'),
        { updatedAt: '2026-07-03T10:00:00.000Z', counts: { students: 2, teams: 1, classrooms: 1 } },
        { merge: true }
    ));
});

test('pseudonymised_ids: a paper-arm P### is accepted', async () => {
    // The paper kiosks never load the central S### reservation (it runs
    // through FirebaseService), so they minted from a device-local counter — which is
    // how a kiosk's S001 and an AR student's S001 became two different
    // children with one code. Paper students are P### now, and the P### rule is
    // the half that lets that write land at all.
    await assertSucceeds(setDoc(doc(anonymous(), 'pseudonymised_ids/student_P001'),
        { entityType: 'student', internalId: 'P001', pseudoId: 'P001' }));
});

test('pseudonymised_ids: widening the allowlist did not open it', async () => {
    // The allowlist exists to keep real identities out of the collection
    // One more SHAPE must not become one more shape of anything.
    for (const bad of ['Maria Papadopoulou', 'P', 'PABC', 'Pmaria', 'P12',
                       'm@school.gr', 'P001; DROP']) {
        await assertFails(setDoc(doc(anonymous(), 'pseudonymised_ids/student_bad'),
            { entityType: 'student', internalId: bad, pseudoId: bad }));
    }
});

// ─────────────────────────────────────────────────────────────────────────
// /pseudonymised_ids must accept the pseudonym the KIOSKS mint.
//
// The fix replaced the paper arm's device-local P### counter (every fresh tablet
// re-minted P001) with a pseudonym derived from the identity hash:
// `'P_' + internalId.slice(2)` of a `k_<hex8>` key. That half shipped without
// its rules half, so _syncToFirebase was denied for every canonical paper
// identity — and the failure is a console.warn inside a catch, on an
// unauthenticated kiosk nobody is watching.
// ─────────────────────────────────────────────────────────────────────────

test('pseudonymised_ids: a kiosk can write its P_<hex8> pseudonym', async () => {
    await assertSucceeds(setDoc(doc(authed('kiosk-anon'), 'pseudonymised_ids/student_P_1a2b3c4d'), {
        entityType: 'student',
        internalId: 'k_1a2b3c4d',
        pseudoId: 'P_1a2b3c4d',
        assignedAt: '2026-08-17T09:00:00.000Z',
    }));
});

test('pseudonymised_ids: the counter-minted P### still writes', async () => {
    // The older shape stays valid — students already holding one keep it.
    await assertSucceeds(setDoc(doc(authed('kiosk-anon'), 'pseudonymised_ids/student_P004'), {
        entityType: 'student',
        internalId: 'P004',
        pseudoId: 'P004',
        assignedAt: '2026-08-17T09:00:00.000Z',
    }));
});

test('pseudonymised_ids: the widened pattern is not a way in for a name', async () => {
    // Fixed-width lowercase hex, so it cannot absorb identifying text.
    for (const bad of ['P_maria', 'P_1A2B3C4D', 'P_1a2b3c', 'P_1a2b3c4d5', 'P_']) {
        await assertFails(setDoc(doc(authed('kiosk-anon'), 'pseudonymised_ids/student_x'), {
            entityType: 'student',
            internalId: 'k_1a2b3c4d',
            pseudoId: bad,
            assignedAt: '2026-08-17T09:00:00.000Z',
        }), `${bad} must be refused`);
    }
});
