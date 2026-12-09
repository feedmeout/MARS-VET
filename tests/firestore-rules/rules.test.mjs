/**
 * Firestore rules unit tests.
 *
 * Exercises the security boundaries declared in `firestore.rules` against the
 * Firebase emulator. Run via:
 *
 *   cd tests && npm run test:rules
 *
 * which boots the firestore emulator, runs `node --test` against rules.test.mjs,
 * and tears the emulator down on exit.
 *
 * Each `test()` block asserts ONE security invariant. Names are intentionally
 * verbose so a CI failure pinpoints what regressed.
 */

import { test, before, after, beforeEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    initializeTestEnvironment,
    assertFails,
    assertSucceeds,
} from '@firebase/rules-unit-testing';
import {
    doc,
    setDoc,
    getDoc,
    getDocs,
    updateDoc,
    deleteDoc,
    collection,
    addDoc,
    writeBatch,
    query,
    where,
    orderBy,
    limit,
    serverTimestamp,
    deleteField,
} from 'firebase/firestore';

const here = dirname(fileURLToPath(import.meta.url));
const RULES_PATH = resolve(here, '..', '..', 'firestore.rules');
const PROJECT_ID = 'demo-test';

let testEnv;

before(async () => {
    testEnv = await initializeTestEnvironment({
        projectId: PROJECT_ID,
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

function unauth() {
    return testEnv.unauthenticatedContext().firestore();
}
function authed(uid = 'test-user') {
    return testEnv.authenticatedContext(uid).firestore();
}

// An ANONYMOUS session, which is what every student in the app holds.
//
// `authed()` above does NOT model a student: the emulator stamps its token
// with a non-anonymous sign_in_provider, so a rule that distinguishes the two
// passes `authed()` either way. Several rules were written as though
// `request.auth != null` meant "a staff member", and without anonymous() a
// test for that class of bug passes against the unfixed rule.
function anonymous(uid = 'anon-student') {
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
function authedEmail(uid, email, { emailVerified = true } = {}) {
    return testEnv.authenticatedContext(uid, { email, email_verified: emailVerified }).firestore();
}

// A token carrying an email the provider never proved ownership of — what
// Email/Password sign-up hands out, since nothing in the project calls
// sendEmailVerification.
function authedUnverifiedEmail(uid, email) {
    return authedEmail(uid, email, { emailVerified: false });
}
// The designated admin is the account holding the `admin` custom claim
// (isDesignatedAdmin), which only the Admin SDK sets. Its e-mail is any
// address: the tests below give accounts without the claim the same one, to
// show that the address decides nothing.
const ADMIN_EMAIL = 'owner@example.org';
function designatedAdmin(uid) {
    return testEnv.authenticatedContext(uid, { email: ADMIN_EMAIL, email_verified: true, admin: true }).firestore();
}

// Seed a teacher doc (rules-disabled) so isTeacher()/isExistingAdmin() resolve.
// Defaults to an ACTIVATED teacher — the realistic state for a teacher who can
// act, and what the hardened isTeacher() now requires. A test that needs a
// pending / pre-activation teacher passes { activated: false } explicitly.
async function seedTeacher(uid, data = {}) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `teachers/${uid}`), { activated: true, ...data });
    });
}

// A rostered student: an e-mail account on the team's teacher-written roster,
// the only way the app places a student on a team (roster auto-placement).
// Team collaboration reads and writes are roster-checked (firestore.rules
// onTeamRoster), so the old `unauth()` teammate no longer models anyone.
const ROSTER_EMAIL = 'teammate@school.gr';
function teammate(uid = 'teammate-uid', email = ROSTER_EMAIL) {
    return authedEmail(uid, email);
}
// Someone signed in with a real e-mail who is NOT on the team's roster.
function outsider(uid = 'outsider-uid') {
    return authedEmail(uid, 'outsider@school.gr');
}
async function seedTeam(teamId, roster = [ROSTER_EMAIL], extra = {}) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `teams/${teamId}`), { id: teamId, roster, members: [], ...extra });
    });
}

// =====================================================================
// secureSettings — the teacher activation PIN hash MUST NOT leak
// =====================================================================

test('secureSettings: unauth client CANNOT read teacherActivation hash', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'secureSettings/teacherActivation'),
            { pinHash: 'abc123' });
    });
    await assertFails(getDoc(doc(unauth(), 'secureSettings/teacherActivation')));
});

test('secureSettings: a NON-ANONYMOUS account can neither read nor write it', async () => {
    // The PIN is checked IN THE RULES now (the teachers/{uid} activation
    // request carries a proof the rule recomputes from this doc), so no
    // browser needs the hash. Serving it to every real credential let anyone
    // who registered an account reverse a numeric PIN offline.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'secureSettings/teacherActivation'),
            { pinHash: 'abc123' });
    });
    await assertFails(getDoc(doc(authed('alice'), 'secureSettings/teacherActivation')));
    await assertFails(setDoc(doc(authed('alice'), 'secureSettings/teacherActivation'),
        { pinHash: 'tampered' }));
    await seedTeacher('admin-pin', { isAdmin: true });
    await assertSucceeds(getDoc(doc(authed('admin-pin'), 'secureSettings/teacherActivation')));
});

test('an ANONYMOUS student CANNOT read the activation PIN hash', async () => {
    // The finding. The old rule was `request.auth != null` with a comment
    // claiming it kept hashes out of "unauth'd network traffic" — but the hash
    // was served to every signed-in device in the school, and a numeric PIN's
    // SHA-256 is reversed in seconds.
    //
    // "every student signs in anonymously", as the comment here used to say,
    // is FALSE: a rostered student holds a real email/password or Google
    // credential, so the isNonAnonymousAccount() narrowing did not actually move the
    // cohort out. The test is still a real boundary (an anonymous session must
    // never read it), but it was never the one that covered the students.
    // student-readable-secrets.test.mjs models the student the study has.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'secureSettings/teacherActivation'),
            { pinHash: 'abc123' });
    });
    await assertFails(getDoc(doc(anonymous(), 'secureSettings/teacherActivation')));
});

test('an anonymous student cannot write it either', async () => {
    await assertFails(setDoc(doc(anonymous(), 'secureSettings/teacherActivation'),
        { pinHash: 'tampered' }));
});

test('the PIN was never what activated a teacher', async () => {
    // Stated so the severity is not overstated, and pinned so it stays true.
    // teachers/{uid} already refuses a self-granted `activated`, so knowing the
    // PIN buys an activation REQUEST, not activation. The leak is disclosure
    // plus a social-engineering vector, not privilege escalation.
    await assertFails(setDoc(doc(authed('self-promoter'), 'teachers/self-promoter'),
        { activated: true, email: 'x@example.com' }));
});

test('secureSettings: admin teacher CAN write', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teachers/admin-uid'),
            { isAdmin: true });
    });
    await assertSucceeds(setDoc(doc(authed('admin-uid'), 'secureSettings/teacherActivation'),
        { pinHash: 'newhash' }));
});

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

// =====================================================================
// client_errors — write-only for triage, immutable, size-capped
// =====================================================================

test('client_errors: a signed-in (anonymous) client CAN create a small valid error doc; no sign-in is refused', async () => {
    const report = {
        message: 'TypeError: x is null',
        stack: '...',
        url: 'https://ar-vet.web.app/scene-viewer.html',
        userAgent: 'Mozilla/5.0',
        timestamp: serverTimestamp(),
        sessionId: 'abc123',
        language: 'en',
        errorType: 'unhandled-error',
        appVersion: '5a7ca59',
    };
    await assertSucceeds(addDoc(collection(anonymous('stu-1'), 'client_errors'), report));
    // js/error-reporting.js buffers a report until its page has a user.
    await assertFails(addDoc(collection(unauth(), 'client_errors'), report));
    // The timestamp is a server time or a short ISO string, nothing else.
    await assertSucceeds(addDoc(collection(anonymous('stu-1'), 'client_errors'),
        { ...report, timestamp: '2026-11-20T10:00:00.000Z' }));
    await assertFails(addDoc(collection(anonymous('stu-1'), 'client_errors'),
        { ...report, timestamp: 'x'.repeat(5000) }));
    await assertFails(addDoc(collection(anonymous('stu-1'), 'client_errors'),
        { ...report, timestamp: { padding: 'x'.repeat(5000) } }));
});

test('client_errors: unauth client CANNOT include extra/unexpected fields', async () => {
    await assertFails(addDoc(collection(anonymous('stu-1'), 'client_errors'), {
        message: 'Trying to inject',
        evilField: 'pwn',
    }));
});

test('client_errors: unauth client CANNOT read other clients\' errors', async () => {
    let errId;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'client_errors'),
            { message: 'seeded' });
        errId = ref.id;
    });
    await assertFails(getDoc(doc(unauth(), `client_errors/${errId}`)));
});

test('client_errors: error log is immutable — no updates or deletes', async () => {
    let errId;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'client_errors'),
            { message: 'seeded' });
        errId = ref.id;
    });
    await assertFails(updateDoc(
        doc(authed('researcher'), `client_errors/${errId}`),
        { message: 'redacted' }
    ));
    await assertFails(deleteDoc(
        doc(authed('researcher'), `client_errors/${errId}`)
    ));
});

test('client_errors: oversized stack (>8KB) is rejected', async () => {
    const huge = 'A'.repeat(9000);
    await assertFails(addDoc(collection(anonymous('stu-1'), 'client_errors'), {
        message: 'small',
        stack: huge,
    }));
});

test('client_errors: oversized message (>2KB) is rejected', async () => {
    const huge = 'A'.repeat(3000);
    await assertFails(addDoc(collection(anonymous('stu-1'), 'client_errors'), {
        message: huge,
    }));
});

// =====================================================================
// paper_micro_surveys — in-session quick feedback, written by a signed-in
// caller (the kiosk signs in anonymously first: js/kiosk-auth.js).
// Validates the FIXED 7-field shape the survey component writes
// (components/paper-micro-survey.js) — key-locked + string size caps.
// =====================================================================

// Mirrors the exact literal built in paper-micro-survey.js
function validMicroSurvey(overrides = {}) {
    return {
        id: `micro_${Date.now()}_abc123`,
        stationId: 'station-3',
        studentId: 'P-98765',
        timestamp: '2026-06-02T20:00:00.000Z',
        selfSharedInfo: true,
        speakingAmount: 2,
        teamDiscussed: false,
        ...overrides,
    };
}

test('paper_micro_surveys: an anonymous kiosk session CAN create a valid survey response', async () => {
    await assertSucceeds(addDoc(collection(anonymous(), 'paper_micro_surveys'), validMicroSurvey()));
});

test('paper_micro_surveys: an unauthenticated create is refused', async () => {
    // Kiosk sign-in step two. paper-survey.html signs in before it writes
    // (js/kiosk-auth.js), so a write with no sign-in comes from outside the app.
    await assertFails(addDoc(collection(unauth(), 'paper_micro_surveys'), validMicroSurvey()));
    await assertFails(setDoc(doc(unauth(), 'paper_micro_surveys/micro_unauth'),
        validMicroSurvey({ id: 'micro_unauth', teacherUid: 'teacher-survey' })));
});

test('paper_micro_surveys: a subset of the fixed fields is still accepted (optional fields may be omitted)', async () => {
    // hasOnly permits a subset — e.g. stationId/studentId omitted when undefined.
    await assertSucceeds(addDoc(collection(anonymous(), 'paper_micro_surveys'), {
        id: 'micro_1_x',
        timestamp: '2026-06-02T20:00:00.000Z',
        selfSharedInfo: false,
        speakingAmount: 1,
        teamDiscussed: true,
    }));
});

test('paper_micro_surveys: each answer is the type and range the form produces', async () => {
    // Two yes/no answers and a 1–5 rating (radio buttons 1..5, required).
    // Any value of any size passed before.
    for (const bad of [{ speakingAmount: 0 }, { speakingAmount: 6 }, { speakingAmount: '3' },
        { speakingAmount: 2.5 }, { selfSharedInfo: 'yes' }, { teamDiscussed: 'x'.repeat(5000) }]) {
        await assertFails(addDoc(collection(anonymous(), 'paper_micro_surveys'), validMicroSurvey(bad)), JSON.stringify(bad).slice(0, 60));
    }
});

test('paper_micro_surveys: extra/unexpected fields are rejected', async () => {
    await assertFails(addDoc(collection(anonymous(), 'paper_micro_surveys'),
        validMicroSurvey({ evilField: 'pwn' })));
});

test('paper_micro_surveys: oversized studentId rejected', async () => {
    await assertFails(addDoc(collection(anonymous(), 'paper_micro_surveys'),
        validMicroSurvey({ studentId: 'A'.repeat(300) })));
});

test('paper_micro_surveys: oversized timestamp rejected', async () => {
    await assertFails(addDoc(collection(anonymous(), 'paper_micro_surveys'),
        validMicroSurvey({ timestamp: 'A'.repeat(100) })));
});

test('paper_micro_surveys: only the owning teacher may read survey responses', async () => {
    // The second assertion here used to be assertSucceeds for
    // authed('researcher') — an arbitrary signed-in uid with no teacher doc.
    // Since every student signs in anonymously, that made the whole cohort's
    // responses readable by any of them.
    //
    // Updated for per-teacher isolation (owner decision, 30 October 2026): the
    // last assertion used to let ANY activated teacher read an unstamped
    // response. The response now carries its teacher's uid and only that
    // teacher (or an admin) reads it; an unstamped one is admin-only. The
    // full matrix is in survey-teacher-scope.test.mjs.
    let id, legacy;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'paper_micro_surveys'),
            validMicroSurvey({ teacherUid: 'teacher-survey' }));
        id = ref.id;
        legacy = (await addDoc(collection(ctx.firestore(), 'paper_micro_surveys'),
            validMicroSurvey())).id;
    });
    await assertFails(getDoc(doc(unauth(), `paper_micro_surveys/${id}`)));
    await assertFails(getDoc(doc(authed('researcher'), `paper_micro_surveys/${id}`)));
    await seedTeacher('teacher-survey');
    await assertSucceeds(getDoc(doc(authed('teacher-survey'), `paper_micro_surveys/${id}`)));
    await assertFails(getDoc(doc(authed('teacher-survey'), `paper_micro_surveys/${legacy}`)));
});

// =====================================================================
// questionnaires — the T1/T2/T3 psychometric waves written by
// research-questionnaire.html (both study arms, signed in, anonymous
// included: js/kiosk-auth.js).
// Key-locked to the dataset variable codes + wave whitelist + size caps.
// =====================================================================

// Mirrors the literal research-questionnaire.html builds for a T2 wave.
function validQuestionnaire(overrides = {}) {
    const doc = {
        id: `q_T2_S014_${Date.now()}`,
        timepoint: 'T2',
        studentId: 'S014',
        classId: 'B2',
        timestamp: '2026-07-12T09:00:00.000Z',
        manip_asymmetry: 4, manip_sharing: 5, manip_role_clarity: 3,
        icl_1: 4, icl_2: 3, ecl_1: 2, ecl_2: 2, ecl_3: 1, gcl_1: 6, gcl_2: 5,
    };
    for (let i = 1; i <= 8; i++) doc[`sflcas_${i}`] = 3;
    for (let i = 1; i <= 5; i++) { doc[`wtc_meaning_${i}`] = 4; doc[`wtc_form_${i}`] = 4; }
    return { ...doc, ...overrides };
}

test('questionnaires: an anonymous student CAN create a valid T2 wave', async () => {
    await assertSucceeds(addDoc(collection(anonymous(), 'questionnaires'), validQuestionnaire()));
});

test('questionnaires: an unauthenticated create, or retry, is refused', async () => {
    // Kiosk sign-in step two. research-questionnaire.html signs in before it
    // writes (js/kiosk-auth.js), so a write with no sign-in comes from outside
    // the app. The retry is an update, and it needs the sign-in too.
    const q = validQuestionnaire();
    await assertFails(setDoc(doc(unauth(), 'questionnaires', q.id), q));
    await assertSucceeds(setDoc(doc(anonymous(), 'questionnaires', q.id), q));
    await assertFails(setDoc(doc(unauth(), 'questionnaires', q.id), q));
});

test('questionnaires: T1 wave with demographics is accepted', async () => {
    const t1 = validQuestionnaire({ timepoint: 'T1', age: 16, gender: 'female', l1: 'greek',
        years_english: 8, prior_ar_experience: 0, prior_vr_experience: 1 });
    delete t1.icl_1; delete t1.icl_2; delete t1.ecl_1; delete t1.ecl_2; delete t1.ecl_3;
    delete t1.gcl_1; delete t1.gcl_2;
    delete t1.manip_asymmetry; delete t1.manip_sharing; delete t1.manip_role_clarity;
    await assertSucceeds(addDoc(collection(anonymous(), 'questionnaires'), t1));
});

test('questionnaires: unknown wave value is rejected', async () => {
    await assertFails(addDoc(collection(anonymous(), 'questionnaires'),
        validQuestionnaire({ timepoint: 'T9' })));
});

test('questionnaires: an account-tagged response (classId + condition) is accepted', async () => {
    await assertSucceeds(addDoc(collection(anonymous(), 'questionnaires'),
        validQuestionnaire({ classId: 'C01', condition: 'PAPER_ASYMMETRIC' })));
});

test('questionnaires: extra/unexpected fields are rejected', async () => {
    await assertFails(addDoc(collection(anonymous(), 'questionnaires'),
        validQuestionnaire({ evilField: 'pwn' })));
});

// ── The client's own idempotent retry must be allowed ──────────────
//
// research-questionnaire.html writes with a DETERMINISTIC doc id and .set(),
// deliberately, so a timed-out write that actually landed is re-set rather
// than filed twice. Create-only rules denied that retry forever, and the
// caller treats only 'timeout' as a network failure — so permission-denied
// left the wave unlocked, the app kept offering a form the student had already
// completed, and re-answering minted a NEW id (it carries Date.now()) that
// landed as a genuine create. Two contradictory rows for one participant at
// one timepoint, with no dedupe anywhere in the export.

test('questionnaires: the same student may re-set their OWN wave (idempotent retry)', async () => {
    const q = validQuestionnaire();
    const ref = doc(anonymous(), 'questionnaires', q.id);
    await assertSucceeds(setDoc(ref, q));
    await assertSucceeds(setDoc(ref, q));          // the retry the client makes
});

test('questionnaires: a retry may correct its own answers', async () => {
    // The retry re-sends the whole document, so a legitimate edit of the same
    // wave by the same student is the same operation.
    const q = validQuestionnaire();
    const ref = doc(anonymous(), 'questionnaires', q.id);
    await assertSucceeds(setDoc(ref, q));
    await assertSucceeds(setDoc(ref, validQuestionnaire({ id: q.id, sflcas_1: 5 })));
});

test('questionnaires: an update may NOT move the row to another student', async () => {
    // Identity-pinned: allowing update must not become a way to overwrite
    // someone else's psychometrics.
    const q = validQuestionnaire();
    const ref = doc(anonymous(), 'questionnaires', q.id);
    await assertSucceeds(setDoc(ref, q));
    await assertFails(setDoc(ref, validQuestionnaire({ id: q.id, studentId: 'S999' })));
});

test('questionnaires: an update may NOT move the row to another wave', async () => {
    const q = validQuestionnaire();
    const ref = doc(anonymous(), 'questionnaires', q.id);
    await assertSucceeds(setDoc(ref, q));
    await assertFails(setDoc(ref, validQuestionnaire({ id: q.id, timepoint: 'T3' })));
});

test('questionnaires: an update may NOT rewrite the document id field', async () => {
    const q = validQuestionnaire();
    const ref = doc(anonymous(), 'questionnaires', q.id);
    await assertSucceeds(setDoc(ref, q));
    await assertFails(setDoc(ref, validQuestionnaire({ id: 'q_T2_S014_999' })));
});

test('questionnaires: an update is validated as strictly as a create', async () => {
    // The shared validator is the point — an update must not be a back door
    // around the key allowlist or the wave whitelist.
    const q = validQuestionnaire();
    const ref = doc(anonymous(), 'questionnaires', q.id);
    await assertSucceeds(setDoc(ref, q));
    await assertFails(setDoc(ref, validQuestionnaire({ id: q.id, evilField: 'pwn' })));
    await assertFails(setDoc(ref, validQuestionnaire({ id: q.id, studentId: 'A'.repeat(300) })));
});

test('questionnaires: oversized studentId rejected', async () => {
    await assertFails(addDoc(collection(anonymous(), 'questionnaires'),
        validQuestionnaire({ studentId: 'A'.repeat(300) })));
});

// =====================================================================
// The research response collections are teacher-read-only.
//
// All six used `allow read: if request.auth != null`. Every student signs in
// anonymously, so that was effectively public: one console query returned the
// whole cohort's age, gender, L1, years_english and S-FLCAS / WTC /
// cognitive-load scores, keyed by a pseudonym that joins across all of them.
//
// `create` stays open to every signed-in session on purpose — anonymous
// students and the kiosk pages (signed in anonymously) have to be able to
// submit. Only reading the cohort back is privileged.
// =====================================================================

const RESEARCH_COLLECTIONS = [
    'questionnaires', 'paper_micro_surveys', 'consents',
    'pretest_surveys', 'posttest_surveys', 'diagnosticResults',
];

// Seed one doc per collection with rules disabled, so the read tests below
// have a real target regardless of each collection's create-shape rules.
async function seedResearchDocs() {
    const ids = {};
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        for (const coll of RESEARCH_COLLECTIONS) {
            const ref = await addDoc(collection(ctx.firestore(), coll),
                { studentId: 'S001', pseudonym: 'P-12345', score: 42 });
            ids[coll] = ref.id;
        }
    });
    return ids;
}

test('an anonymous client cannot read any research response', async () => {
    const ids = await seedResearchDocs();
    for (const coll of RESEARCH_COLLECTIONS) {
        await assertFails(getDoc(doc(unauth(), `${coll}/${ids[coll]}`)));
    }
});

test('a signed-in non-teacher cannot read or enumerate them', async () => {
    // Here is the finding: every student IS a signed-in non-teacher.
    // `read` covers `list`, so the enumeration check matters as much as the
    // per-doc one — that is the query that dumps the cohort.
    const ids = await seedResearchDocs();
    for (const coll of RESEARCH_COLLECTIONS) {
        await assertFails(getDoc(doc(authed('student-uid'), `${coll}/${ids[coll]}`)));
        await assertFails(getDocs(collection(authed('student-uid'), coll)));
    }
});

test('a teacher can still read and list them', async () => {
    // hub.html and analytics/research-analytics-export.js both read the docs as
    // a teacher; locking reads down must not break the research export.
    //
    // Updated for per-teacher isolation (owner decision, 30 October 2026):
    // questionnaires and paper_micro_surveys are no longer readable by every
    // teacher. Their readers now list on where('teacherUid','==',uid), so the
    // teacher reads and lists her OWN stamped answers there, and an unscoped
    // list is refused. The old assertion (an unscoped get and list of an
    // unstamped doc by any teacher) pinned the behaviour the decision replaces.
    // survey-teacher-scope.test.mjs holds the full matrix.
    const ids = await seedResearchDocs();
    await seedTeacher('teacher-research');
    const OWNER_SCOPED = ['questionnaires', 'paper_micro_surveys'];
    for (const coll of RESEARCH_COLLECTIONS.filter((c) => !OWNER_SCOPED.includes(c))) {
        await assertSucceeds(getDoc(doc(authed('teacher-research'), `${coll}/${ids[coll]}`)));
        await assertSucceeds(getDocs(collection(authed('teacher-research'), coll)));
    }
    for (const coll of OWNER_SCOPED) {
        let own;
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            own = (await addDoc(collection(ctx.firestore(), coll),
                { studentId: 'S001', score: 42, teacherUid: 'teacher-research' })).id;
        });
        await assertSucceeds(getDoc(doc(authed('teacher-research'), `${coll}/${own}`)));
        await assertSucceeds(getDocs(query(collection(authed('teacher-research'), coll),
            where('teacherUid', '==', 'teacher-research'))));
        await assertFails(getDocs(collection(authed('teacher-research'), coll)));
    }
});

test('the survey collections with no client writer take no client write at all', async () => {
    // Nothing in ar-app writes consents, pretest_surveys, posttest_surveys or
    // diagnosticResults (pre/post are export FILE names, filled from
    // questionnaires). Create was open to every signed-in session, anonymous
    // included, so it only ever admitted forged rows.
    // (questionnaires and paper_micro_surveys have strict create shapes
    // covered by their own tests above.)
    for (const coll of ['consents', 'pretest_surveys', 'posttest_surveys', 'diagnosticResults', 'team_metrics']) {
        await assertFails(addDoc(collection(authed('anon-student'), coll),
            { studentId: 'S001', pseudonym: 'P-12345', score: 42 }));
        await assertFails(addDoc(collection(anonymous('anon-student'), coll),
            { studentId: 'S001', pseudonym: 'P-12345', score: 42 }));
        await assertFails(addDoc(collection(unauth(), coll),
            { studentId: 'S001', pseudonym: 'P-12345', score: 42 }));
    }
    // team_metrics was readable by every session too; it is teacher-only now.
    await assertFails(getDocs(collection(anonymous('anon-student'), 'team_metrics')));
});

// =====================================================================
// paperProgress — teacher-entered per-student paper-class log. Carries
// real student names, so BOTH directions are teacher-gated.
// =====================================================================

test('paperProgress: unauth client CANNOT write the progress log', async () => {
    await assertFails(setDoc(doc(unauth(), 'paperProgress/C01'), {
        classId: 'C01', students: ['Maria'], weeks: {}
    }));
});

test('paperProgress: authed NON-teacher CANNOT read or write', async () => {
    await assertFails(setDoc(doc(authed('student-1'), 'paperProgress/C01'), {
        classId: 'C01', students: ['Maria'], weeks: {}
    }));
    await assertFails(getDoc(doc(authed('student-1'), 'paperProgress/C01')));
});

test('questionnaires: only the owning teacher may read questionnaire responses', async () => {
    // As with paper_micro_surveys, the second assertion used to be
    // assertSucceeds for an arbitrary signed-in uid — which is every student.
    //
    // Updated for per-teacher isolation (owner decision, 30 October 2026): any
    // activated teacher used to read an unstamped response; now only the
    // stamped teacher (or an admin) does, and an unstamped one is admin-only.
    let id, legacy;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'questionnaires'),
            validQuestionnaire({ teacherUid: 'teacher-quest' }));
        id = ref.id;
        legacy = (await addDoc(collection(ctx.firestore(), 'questionnaires'),
            validQuestionnaire())).id;
    });
    await assertFails(getDoc(doc(unauth(), `questionnaires/${id}`)));
    await assertFails(getDoc(doc(authed('researcher'), `questionnaires/${id}`)));
    await seedTeacher('teacher-quest');
    await assertSucceeds(getDoc(doc(authed('teacher-quest'), `questionnaires/${id}`)));
    await assertFails(getDoc(doc(authed('teacher-quest'), `questionnaires/${legacy}`)));
});

// =====================================================================
// deletionRequests — GDPR right-to-erasure queue
// =====================================================================

test('deletionRequests: authed client CAN file a valid pending request', async () => {
    await assertSucceeds(addDoc(collection(authed('learner-uid'), 'deletionRequests'), {
        pseudonym: 'P-12345',
        authUid: 'learner-uid',
        requestedAt: serverTimestamp(),
        requestedAtIso: '2026-04-29T20:00:00Z',
        status: 'pending',
        source: 'client-revoke-consent',
    }));
});

test('deletionRequests: a request CANNOT name another account', async () => {
    // The cascade erases students/{authUid}: a real name and e-mail. The rule
    // used to accept any authUid, so any signed-in script could erase any
    // learner's profile by uid.
    await assertFails(addDoc(collection(authed('attacker-uid'), 'deletionRequests'), {
        pseudonym: 'S001',
        authUid: 'victim-uid',
        requestedAt: serverTimestamp(),
        requestedAtIso: '2026-04-29T20:00:00Z',
        status: 'pending',
        source: 'client-revoke-consent',
    }));
});

test('deletionRequests: UNAUTHENTICATED client CANNOT file a request (auth required)', async () => {
    // The cascade deletes by pseudonym and rules cannot prove pseudonym
    // ownership, so an anonymous client must not be able to trigger erasure of
    // an arbitrary learner. Requiring auth ties the request to a session.
    await assertFails(addDoc(collection(unauth(), 'deletionRequests'), {
        pseudonym: 'P-VICTIM',
        requestedAt: serverTimestamp(),
        requestedAtIso: '2026-04-29T20:00:00Z',
        status: 'pending',
        source: 'client-revoke-consent',
    }));
});

test('deletionRequests: status MUST start as pending — non-pending creates rejected', async () => {
    await assertFails(addDoc(collection(authed('learner-uid'), 'deletionRequests'), {
        pseudonym: 'P-12345',
        status: 'done', // attacker pre-marks as done to skip processing
        source: 'evil',
    }));
});

test('deletionRequests: extra fields rejected', async () => {
    await assertFails(addDoc(collection(authed('learner-uid'), 'deletionRequests'), {
        pseudonym: 'P-12345',
        status: 'pending',
        evilField: 'pwn',
    }));
});

test('deletionRequests: oversized pseudonym rejected', async () => {
    await assertFails(addDoc(collection(authed('learner-uid'), 'deletionRequests'), {
        pseudonym: 'A'.repeat(300),
        status: 'pending',
    }));
});

// ---------------------------------------------------------------------
// strUnder — a size cap must not reject the null our own clients write.
//
// `data.get(f, '').size() < max` reads as "cap the field", but the default
// only applies when the key is ABSENT. A key present with value null returns
// null, and `.size()` on null is an EVALUATION ERROR — which denies the whole
// write. Not a size violation; a hard PERMISSION_DENIED on a legitimate
// payload.
//
// Two live paths were being refused, and both fail silently-ish in a way that
// looks like anything except a rules problem.
// ---------------------------------------------------------------------

test('deletionRequests: a uid-only request (pseudonym null) is ACCEPTED', async () => {
    // app.js iterates `ids.length ? ids : [null]` on purpose — "never file
    // NOTHING: if the id space is unreadable, the uid is still better than an
    // unfiled request". The rule refused exactly that payload, so the GDPR
    // erasure path a withdrawing learner triggers was denied every time, fell
    // into the local retry queue, and was re-sent with the same shape for ever.
    await assertSucceeds(addDoc(collection(authed('learner-uid'), 'deletionRequests'), {
        pseudonym: null,
        authUid: 'learner-uid',
        requestedAt: serverTimestamp(),
        requestedAtIso: '2026-07-27T00:00:00Z',
        status: 'pending',
        source: 'client-revoke-consent',
    }));
});

test('deletionRequests: a pseudonym-only request (authUid null) is ACCEPTED', async () => {
    // The other half: app.js reads currentUser?.uid at capture time and files
    // `authUid: authUid || null`. ensureAuthForWrite() signs in afterwards, so
    // `request.auth != null` holds while the FIELD is still null.
    await assertSucceeds(addDoc(collection(authed('learner-uid'), 'deletionRequests'), {
        pseudonym: 'S001',
        authUid: null,
        requestedAt: serverTimestamp(),
        requestedAtIso: '2026-07-27T00:00:00Z',
        status: 'pending',
        source: 'client-revoke-consent',
    }));
});

test('deletionRequests: null does not smuggle past the size cap', async () => {
    // Tolerating null must not tolerate an oversized string beside it.
    await assertFails(addDoc(collection(authed('learner-uid'), 'deletionRequests'), {
        pseudonym: null,
        authUid: 'A'.repeat(300),
        requestedAt: serverTimestamp(),
        requestedAtIso: '2026-07-27T00:00:00Z',
        status: 'pending',
        source: 'client-revoke-consent',
    }));
});

test('deletionRequests: a non-string, non-null identifier is still refused', async () => {
    // strUnder tolerates null specifically. A number or a list still reaches
    // .size(), still errors, still denies — which is the desired outcome.
    await assertFails(addDoc(collection(authed('learner-uid'), 'deletionRequests'), {
        pseudonym: 12345,
        authUid: 'learner-uid',
        requestedAt: serverTimestamp(),
        requestedAtIso: '2026-07-27T00:00:00Z',
        status: 'pending',
        source: 'client-revoke-consent',
    }));
});

test('help-requests: the "Need help?" payload with null optionals is ACCEPTED', async () => {
    // index.html writes teamCode/classId/role as `x || null`, above a comment
    // claiming "Size-checked string fields are always strings — never null."
    // Three of the six are exactly that. A student not yet in a live class
    // session (no classId) or without a claimed role could not reach their
    // teacher at all — the button reported "Send failed" and retrying failed
    // identically.
    await assertSucceeds(addDoc(collection(authed('student-uid'), 'help-requests'), {
        teamId: 'team_a',
        teamCode: null,
        classCode: '',
        classId: null,
        studentId: 'S001',
        role: null,
        note: { en: 'stuck on step 3', el: '' },
        createdAt: '2026-07-27T00:00:00Z',
        resolved: false,
    }));
});

test('help-requests: the free-text note is still capped', async () => {
    await assertFails(addDoc(collection(authed('student-uid'), 'help-requests'), {
        teamId: 'team_a',
        teamCode: null,
        classCode: '',
        classId: null,
        studentId: 'S001',
        role: null,
        note: { en: 'A'.repeat(2000), el: '' },
        createdAt: '2026-07-27T00:00:00Z',
        resolved: false,
    }));
});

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
    // The exact shape the old rule allowed: a complete, valid document whose
    // incoming status is 'pending'. It replaces the submitted report.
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
    // mutator; its old presence in the branch was half of the final→pending
    // rewrite bypass (see the ask-revise test below).
    const id = await seedSubmission({ ...finalisedSubmission(), status: 'pending' });
    await assertSucceeds(updateDoc(doc(teammate(), `pendingSubmissions/${id}`),
        { status: 'final', finalizedAt: serverTimestamp(), finalizedBy: 'recorder' }));
    // Once final, the clock field may no longer move.
    await assertFails(updateDoc(doc(teammate(), `pendingSubmissions/${id}`),
        { pendingUntilMs: 99 }));
});

test('week-lock: a FINALISED submission cannot be deleted either', async () => {
    // The test used to assert the opposite — "a final doc can still be
    // DELETED, that is how undo works" — and pinned the hole open. The undo
    // never needed it: undoSubmission refuses anything not 'pending'
    // ('already-final') before it deletes, and the 30-second strip is gone by
    // the time a doc is final. What the open delete did allow was the
    // two-step rewrite the update branch refuses in one step: delete the
    // final doc, then create a fresh 'pending' one at the same deterministic
    // id, which the create rule accepts because the doc no longer exists.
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
    // seat. The key set here is hasOnly, so adding that field to the client
    // payload WITHOUT the matching rule change would have denied every pending
    // submission in the study — the write is the submit.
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
    // rule must not start rejecting a client that has not been updated.
    await assertSucceeds(setDoc(doc(teammate(), `pendingSubmissions/${SUB_ID}`), base));
    await clear();
    // Same defence-in-depth as its neighbours — a client cannot use a
    // free-text field as an injection point.
    await assertFails(setDoc(doc(teammate(), `pendingSubmissions/${SUB_ID}`),
        { ...base, submittedByRole: 'A'.repeat(100) }));
});

test('deletionRequests: unauth client CANNOT read pending queue', async () => {
    let id;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'deletionRequests'),
            { pseudonym: 'P-12345', status: 'pending' });
        id = ref.id;
    });
    await assertFails(getDoc(doc(unauth(), `deletionRequests/${id}`)));
});

test('deletionRequests: unauth client CANNOT mutate status', async () => {
    let id;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'deletionRequests'),
            { pseudonym: 'P-12345', status: 'pending' });
        id = ref.id;
    });
    await assertFails(updateDoc(
        doc(unauth(), `deletionRequests/${id}`),
        { status: 'done' }
    ));
});

test('deletionRequests: an authed client CANNOT flip status to done', async () => {
    // Here is the finding. The rule used to allow any signed-in caller to
    // write `status`, with a comment claiming only the processor could.
    // Pre-marking a request `done` makes markPending() (which selects
    // status == 'pending') skip it forever, so the learner's erasure never
    // runs — a denial-of-erasure any anonymous student could mount.
    let id;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'deletionRequests'),
            { pseudonym: 'P-12345', status: 'pending' });
        id = ref.id;
    });
    await assertFails(updateDoc(
        doc(authed('attacker'), `deletionRequests/${id}`),
        { status: 'done', processedBy: 'cloud-function' }
    ));
});

// Review: the processor acts only on requests an admin approved, because no
// rule can prove a filer owns the pseudonym (S### ids are sequential). The one
// client update allowed is an admin's decision on a pending request.
async function seedRequest(data) {
    let id;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'deletionRequests'), data);
        id = ref.id;
    });
    return id;
}

test('deletionRequests: an admin CAN approve or reject a pending request', async () => {
    await seedTeacher('admin-1', { isAdmin: true });
    for (const status of ['approved', 'rejected']) {
        const id = await seedRequest({ pseudonym: 'S001', status: 'pending' });
        await assertSucceeds(updateDoc(doc(authed('admin-1'), `deletionRequests/${id}`),
            { status, reviewedBy: 'admin-1', reviewedAt: serverTimestamp() }));
    }
});

test('deletionRequests: a non-admin CANNOT approve, not even an activated teacher', async () => {
    await seedTeacher('teacher-1', { activated: true });
    const id = await seedRequest({ pseudonym: 'S001', status: 'pending' });
    for (const who of ['teacher-1', 'learner-uid']) {
        await assertFails(updateDoc(doc(authed(who), `deletionRequests/${id}`),
            { status: 'approved', reviewedBy: who, reviewedAt: serverTimestamp() }));
    }
});

test('deletionRequests: the review stamps the reviewer and the server time, and changes nothing else', async () => {
    await seedTeacher('admin-1', { isAdmin: true });
    const id = await seedRequest({ pseudonym: 'S001', authUid: null, status: 'pending' });
    const ref = doc(authed('admin-1'), `deletionRequests/${id}`);
    // Another reviewer's name, a client clock, no stamp, or an edited pseudonym.
    await assertFails(updateDoc(ref, { status: 'approved', reviewedBy: 'someone-else', reviewedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { status: 'approved', reviewedBy: 'admin-1', reviewedAt: new Date('2026-01-01') }));
    await assertFails(updateDoc(ref, { status: 'approved' }));
    await assertFails(updateDoc(ref, { status: 'approved', reviewedBy: 'admin-1', reviewedAt: serverTimestamp(), pseudonym: 'S002' }));
    // Only approved or rejected.
    await assertFails(updateDoc(ref, { status: 'done', reviewedBy: 'admin-1', reviewedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { status: 'marked', reviewedBy: 'admin-1', reviewedAt: serverTimestamp() }));
});

test('deletionRequests: only a PENDING request can be reviewed', async () => {
    await seedTeacher('admin-1', { isAdmin: true });
    for (const status of ['approved', 'rejected', 'marked', 'done', 'cancelled', 'failed']) {
        const id = await seedRequest({ pseudonym: 'S001', status });
        await assertFails(updateDoc(doc(authed('admin-1'), `deletionRequests/${id}`),
            { status: status === 'approved' ? 'rejected' : 'approved', reviewedBy: 'admin-1', reviewedAt: serverTimestamp() }));
    }
});

test('deletionRequests: not even an admin may move a request to done via a client', async () => {
    // The real processor is the Admin SDK, which bypasses rules entirely.
    let id;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'deletionRequests'),
            { pseudonym: 'P-12345', status: 'pending' });
        id = ref.id;
    });
    await seedTeacher('admin-1', { isAdmin: true });
    await assertFails(updateDoc(
        doc(authed('admin-1'), `deletionRequests/${id}`),
        { status: 'done' }
    ));
});

test('deletionRequests: stranding a marked request is blocked too', async () => {
    // purgeExpiredErasures selects status == 'marked'. Flipping a marked
    // request to anything else leaves its data tagged _erasurePending and
    // never purged — hidden from the app but retained indefinitely.
    let id;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'deletionRequests'),
            { pseudonym: 'P-12345', status: 'marked' });
        id = ref.id;
    });
    await assertFails(updateDoc(
        doc(authed('attacker'), `deletionRequests/${id}`),
        { status: 'failed' }
    ));
});

test('deletionRequests: an authed non-admin CANNOT read a request', async () => {
    // The queue pairs pseudonym with authUid, so a readable queue is a
    // re-identification table for the cohort.
    let id;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'deletionRequests'),
            { pseudonym: 'P-12345', authUid: 'learner-uid', status: 'pending' });
        id = ref.id;
    });
    await assertFails(getDoc(doc(authed('learner-uid'), `deletionRequests/${id}`)));
});

test('deletionRequests: an authed non-admin CANNOT enumerate the queue', async () => {
    // `read` covers `list`; a per-doc denial alone would still leak the set.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await addDoc(collection(ctx.firestore(), 'deletionRequests'),
            { pseudonym: 'P-12345', authUid: 'learner-uid', status: 'pending' });
    });
    await assertFails(getDocs(collection(authed('learner-uid'), 'deletionRequests')));
});

test('deletionRequests: an admin CAN still read for compliance review', async () => {
    let id;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'deletionRequests'),
            { pseudonym: 'P-12345', status: 'pending' });
        id = ref.id;
    });
    await seedTeacher('admin-2', { isAdmin: true });
    await assertSucceeds(getDoc(doc(authed('admin-2'), `deletionRequests/${id}`)));
});

test('deletionRequests: deletes are forbidden — immutable audit trail', async () => {
    let id;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'deletionRequests'),
            { pseudonym: 'P-12345', status: 'pending' });
        id = ref.id;
    });
    await assertFails(deleteDoc(doc(authed('admin'), `deletionRequests/${id}`)));
});

// =====================================================================
// erasureAudit — processor-only write, admin-only read. The audit is the log
// that makes a malicious erasure request recoverable during the grace
// window, so no client may forge or tamper with it.
// =====================================================================

test('erasureAudit: no client may write (only the Admin-SDK processor does)', async () => {
    await assertFails(setDoc(doc(authed('learner-uid'), 'erasureAudit/req-1'),
        { requestId: 'req-1', status: 'marked' }));
    await seedTeacher('teacher-1', { activated: true });
    await assertFails(setDoc(doc(authed('teacher-1'), 'erasureAudit/req-1'),
        { requestId: 'req-1', status: 'marked' }));
});

test('erasureAudit: non-admin cannot read; admin can read', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'erasureAudit/req-1'),
            { requestId: 'req-1', pseudonym: 'P-12345', status: 'marked' });
        await setDoc(doc(ctx.firestore(), 'teachers/admin-uid'), { isAdmin: true });
    });
    await assertFails(getDoc(doc(authed('learner-uid'), 'erasureAudit/req-1')));
    await assertSucceeds(getDoc(doc(authed('admin-uid'), 'erasureAudit/req-1')));
});

// =====================================================================
// users — auth required to read, only self can write own doc
// =====================================================================

test('users: unauth client CANNOT read user profiles', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'users/alice'),
            { email: 'alice@example.com' });
    });
    await assertFails(getDoc(doc(unauth(), 'users/alice')));
});

test('users: a user CANNOT overwrite another user\'s profile', async () => {
    await assertFails(setDoc(
        doc(authed('alice'), 'users/bob'),
        { hijacked: true }
    ));
});

test('users: a user CAN write their own profile', async () => {
    await assertSucceeds(setDoc(
        doc(authed('alice'), 'users/alice'),
        { displayName: 'Alice' }
    ));
});

// =====================================================================
// sessions / events — research data, anonymous-friendly create, auth read
// =====================================================================

test('sessions: a signed-in session creates one; no sign-in, or a foreign userId, is refused', async () => {
    // The student app writes behind its sign-in gate, and a write refused
    // before sign-in is queued and replayed (firebase-service.js), so
    // requiring auth loses nothing. The old `create: if true` took any shape
    // from anyone.
    await assertSucceeds(setDoc(doc(anonymous('stu-1'), 'sessions/sess-001'),
        { teamId: 'team-1', startTime: '2026-11-20T09:00:00.000Z', savedAt: serverTimestamp(), userId: 'stu-1' }));
    await assertFails(setDoc(doc(unauth(), 'sessions/sess-002'),
        { teamId: 'team-1', startTime: '2026-11-20T09:00:00.000Z' }));
    // userId names the writer: it cannot be someone else.
    await assertFails(setDoc(doc(anonymous('stu-1'), 'sessions/sess-003'),
        { teamId: 'team-1', userId: 'someone-else' }));
    // Field sizes are held.
    await assertFails(setDoc(doc(anonymous('stu-1'), 'sessions/sess-004'),
        { teamId: 'team-1', teamName: 'x'.repeat(5000) }));
});

test('sessions: unauth read denied', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'sessions/sess-001'),
            { teamId: 'team-1' });
    });
    await assertFails(getDoc(doc(unauth(), 'sessions/sess-001')));
});

test('events: a signed-in session posts an event-shaped doc; anything else is refused', async () => {
    // The hub's condition_assigned event carries a server timestamp; the
    // student stream an ISO string. Both stay valid.
    await assertSucceeds(addDoc(collection(anonymous('stu-1'), 'events'), {
        eventType: 'scenario_started', timestamp: serverTimestamp(), userId: 'stu-1',
    }));
    await assertSucceeds(addDoc(collection(anonymous('stu-1'), 'events'), {
        eventId: 'evt_1_abc', sessionId: 'sess_1', participantId: 'S001', teacherUid: null,
        classSessionId: null, teamId: 'T001', eventType: 'location_visit',
        timestamp: '2026-11-19T09:00:00.000Z', data: { locationIndex: 2 }, userId: 'stu-1',
        savedAt: serverTimestamp(),
    }));
    // No sign-in; no event type; script in the event type (the dashboard
    // rendered it); a foreign userId; an over-long id.
    await assertFails(addDoc(collection(unauth(), 'events'), { eventType: 'scenario_started' }));
    await assertFails(addDoc(collection(anonymous('stu-1'), 'events'), { type: 'scenario_started' }));
    await assertFails(addDoc(collection(anonymous('stu-1'), 'events'),
        { eventType: '<img src=x onerror=alert(1)>' }));
    await assertFails(addDoc(collection(anonymous('stu-1'), 'events'),
        { eventType: 'location_visit', userId: 'someone-else' }));
    await assertFails(addDoc(collection(anonymous('stu-1'), 'events'),
        { eventType: 'location_visit', participantId: 'S'.repeat(200) }));
});

test('events: unauth read denied', async () => {
    let id;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'events'),
            { type: 'seeded' });
        id = ref.id;
    });
    await assertFails(getDoc(doc(unauth(), `events/${id}`)));
});

// =====================================================================
// sessions / events — SERVER-SIDE PER-TEACHER ISOLATION.
// Every session/event is stamped with the owning teacher's uid
// (`teacherUid`, resolved from the classSessions doc at class-join time).
// A teacher reads only their own stamp; admins read everything; legacy
// docs without the stamp are admin-only. Anonymous students keep full
// create ability but gain NO read access — not to their own class's
// data, and especially not to other classes'.
// =====================================================================

const TEACHER_A = 'teacher-a-uid';
const TEACHER_B = 'teacher-b-uid';

async function seedIsolationFixtures() {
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

test('sessions isolation: teacher A CAN read their own stamped session', async () => {
    await seedIsolationFixtures();
    await assertSucceeds(getDoc(doc(authed(TEACHER_A), 'sessions/sess-a')));
});

test('sessions isolation: teacher A CANNOT read teacher B\'s session', async () => {
    await seedIsolationFixtures();
    await assertFails(getDoc(doc(authed(TEACHER_A), 'sessions/sess-b')));
});

test('sessions isolation: anonymous-authed student CANNOT read any session (even own class\'s)', async () => {
    await seedIsolationFixtures();
    // Students sign in anonymously, so `request.auth != null` holds for them —
    // the owner check is what keeps them out.
    await assertFails(getDoc(doc(authed('anon-student-uid'), 'sessions/sess-a')));
});

test('sessions isolation: admin CAN read any teacher\'s session', async () => {
    await seedIsolationFixtures();
    await assertSucceeds(getDoc(doc(authed('admin-uid'), 'sessions/sess-a')));
    await assertSucceeds(getDoc(doc(authed('admin-uid'), 'sessions/sess-b')));
});

test('sessions isolation: legacy doc without teacherUid is ADMIN-ONLY', async () => {
    await seedIsolationFixtures();
    await assertFails(getDoc(doc(authed(TEACHER_A), 'sessions/sess-legacy')));
    await assertSucceeds(getDoc(doc(authed('admin-uid'), 'sessions/sess-legacy')));
});

test('sessions isolation: teacher\'s scoped LIST query (where teacherUid==self) succeeds', async () => {
    await seedIsolationFixtures();
    // The exact query shape the LA dashboard / hub run for non-admins.
    const snap = await assertSucceeds(getDocs(query(
        collection(authed(TEACHER_A), 'sessions'),
        where('teacherUid', '==', TEACHER_A),
        orderBy('startTime', 'desc')
    )));
    assert.equal(snap.size, 1);
    assert.equal(snap.docs[0].id, 'sess-a');
});

test('sessions isolation: UNSCOPED list query by a non-admin teacher is denied', async () => {
    await seedIsolationFixtures();
    await assertFails(getDocs(collection(authed(TEACHER_A), 'sessions')));
});

test('sessions isolation: student cannot list-query ANOTHER teacher\'s stamp', async () => {
    await seedIsolationFixtures();
    await assertFails(getDocs(query(
        collection(authed('anon-student-uid'), 'sessions'),
        where('teacherUid', '==', TEACHER_A)
    )));
});

test('sessions isolation: admin CAN run the unscoped list query', async () => {
    await seedIsolationFixtures();
    const snap = await assertSucceeds(getDocs(collection(authed('admin-uid'), 'sessions')));
    assert.equal(snap.size, 3);
});

test('sessions isolation: anonymous student CAN still create a stamped session', async () => {
    await assertSucceeds(setDoc(doc(anonymous('stu-1'), 'sessions/sess-new'), {
        teamName: 'Team Gamma',
        teacherUid: TEACHER_A,
        startTime: '2026-06-02T09:00:00Z',
        userId: 'stu-1',
    }));
});

test('sessions isolation: anonymous student CAN still create an UNstamped session (teacherUid null)', async () => {
    await assertSucceeds(setDoc(doc(anonymous('stu-1'), 'sessions/sess-solo'), {
        teamName: 'Solo Practice',
        teacherUid: null,
        startTime: '2026-06-02T09:00:00Z',
        userId: 'stu-1',
    }));
});

test('sessions isolation: update keeping the same stamp is allowed (saveSession overwrite)', async () => {
    await seedIsolationFixtures();
    await assertSucceeds(setDoc(doc(anonymous('stu-1'), 'sessions/sess-a'), {
        teamName: 'Team Alpha',
        teacherUid: TEACHER_A,
        startTime: '2026-06-01T10:00:00Z',
        endTime: '2026-06-01T10:40:00Z',
    }));
});

test('sessions isolation: update CHANGING the stamp is denied (no re-stamping another class\'s data)', async () => {
    await seedIsolationFixtures();
    await assertFails(updateDoc(doc(authed(TEACHER_B), 'sessions/sess-a'),
        { teacherUid: TEACHER_B }));
});

test('sessions isolation: a missing stamp may be backfilled once (legacy doc claimed by later saves)', async () => {
    await seedIsolationFixtures();
    await assertSucceeds(updateDoc(doc(anonymous('stu-1'), 'sessions/sess-legacy'),
        { teacherUid: TEACHER_A }));
});

test('sessions isolation: merge update NOT touching the stamp is allowed (condition sync path)', async () => {
    await seedIsolationFixtures();
    await assertSucceeds(setDoc(doc(anonymous('stu-1'), 'sessions/sess-a'),
        { condition: 'AR_ASYMMETRIC' }, { merge: true }));
    // Signed out, it is refused; condition-system.js now signs in first.
    await assertFails(setDoc(doc(unauth(), 'sessions/sess-a'),
        { condition: 'AR_ASYMMETRIC' }, { merge: true }));
});

test('events isolation: teacher A CAN read own event, CANNOT read teacher B\'s', async () => {
    await seedIsolationFixtures();
    await assertSucceeds(getDoc(doc(authed(TEACHER_A), 'events/evt-a')));
    await assertFails(getDoc(doc(authed(TEACHER_A), 'events/evt-b')));
});

test('events isolation: anonymous-authed student CANNOT read events', async () => {
    await seedIsolationFixtures();
    await assertFails(getDoc(doc(authed('anon-student-uid'), 'events/evt-a')));
});

test('events isolation: admin CAN read all; legacy event is admin-only', async () => {
    await seedIsolationFixtures();
    await assertSucceeds(getDoc(doc(authed('admin-uid'), 'events/evt-b')));
    await assertFails(getDoc(doc(authed(TEACHER_A), 'events/evt-legacy')));
    await assertSucceeds(getDoc(doc(authed('admin-uid'), 'events/evt-legacy')));
});

test('events isolation: teacher\'s scoped per-session LIST query succeeds', async () => {
    await seedIsolationFixtures();
    // The exact getEventsForSession shape for non-admins.
    const snap = await assertSucceeds(getDocs(query(
        collection(authed(TEACHER_A), 'events'),
        where('teacherUid', '==', TEACHER_A),
        where('sessionId', '==', 'sess-a'),
        orderBy('timestamp', 'asc')
    )));
    assert.equal(snap.size, 1);
});

test('events isolation: UNSCOPED events list by non-admin teacher is denied; admin OK', async () => {
    await seedIsolationFixtures();
    await assertFails(getDocs(collection(authed(TEACHER_A), 'events')));
    await assertSucceeds(getDocs(collection(authed('admin-uid'), 'events')));
});

test('events isolation: anonymous create still allowed (stamped and unstamped)', async () => {
    await assertSucceeds(addDoc(collection(anonymous('stu-1'), 'events'), {
        eventType: 'location_visit',
        sessionId: 'sess-x',
        teacherUid: TEACHER_A,
        timestamp: '2026-06-02T09:05:00Z',
        userId: 'stu-1',
    }));
    await assertSucceeds(addDoc(collection(anonymous('stu-1'), 'events'), {
        eventType: 'location_visit',
        sessionId: 'sess-x',
        teacherUid: null,
        timestamp: '2026-06-02T09:06:00Z',
        userId: 'stu-1',
    }));
});

test('events isolation: the event log stays immutable — updates denied for everyone', async () => {
    await seedIsolationFixtures();
    await assertFails(updateDoc(doc(unauth(), 'events/evt-a'), { eventType: 'tampered' }));
    await assertFails(updateDoc(doc(authed(TEACHER_A), 'events/evt-a'), { teacherUid: TEACHER_B }));
    await assertFails(updateDoc(doc(authed('admin-uid'), 'events/evt-a'), { eventType: 'tampered' }));
});

// The event stream is APPEND-ONLY for every client: "The behavioural
// telemetry is held as an immutable event stream ... an append-only stream
// can be audited and replayed." An admin delete backed the LA Dashboard's
// Clear Data until the stream became append-only; now no client deletes an
// event, admins included. The right to erasure runs through the Admin SDK
// processor, which rules do not govern.
test('events: append-only — no client deletes an event, the admins included', async () => {
    await seedIsolationFixtures();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        // The designated admin, signed in with the admin claim, isAdmin set.
        await setDoc(doc(ctx.firestore(), 'teachers/designated-admin'), { activated: true, isAdmin: true });
    });
    await assertFails(deleteDoc(doc(unauth(), 'events/evt-a')));
    await assertFails(deleteDoc(doc(authed('anon-student-uid'), 'events/evt-a')));
    // The owning teacher.
    await assertFails(deleteDoc(doc(authed(TEACHER_A), 'events/evt-a')));
    // An admin teacher (isAdmin), on a stamped and on an unstamped event.
    await assertFails(deleteDoc(doc(authed('admin-uid'), 'events/evt-a')));
    await assertFails(deleteDoc(doc(authed('admin-uid'), 'events/evt-legacy')));
    // The designated admin (the claim).
    await assertFails(deleteDoc(doc(designatedAdmin('designated-admin'), 'events/evt-b')));
    // A batch is no way round it.
    const db = authed('admin-uid');
    const batch = writeBatch(db);
    batch.delete(doc(db, 'events/evt-a'));
    batch.delete(doc(db, 'events/evt-b'));
    await assertFails(batch.commit());
    // The stream still takes new events, and the admin still reads them all.
    await assertSucceeds(addDoc(collection(anonymous('stu-1'), 'events'), {
        eventType: 'hint_usage', sessionId: 'sess-x', teacherUid: TEACHER_A, timestamp: '2026-06-02T09:07:00Z',
        userId: 'stu-1',
    }));
    await assertSucceeds(getDoc(doc(authed('admin-uid'), 'events/evt-a')));
    // Overwriting an event with set() is an update: denied too.
    await assertFails(setDoc(doc(authed('admin-uid'), 'events/evt-a'), { eventType: 'replaced' }));
});

// The student join path (session-join.js) and the MARS-1234 verification
// sandbox depend on anonymous-authed students querying classSessions by
// classCode and watching the doc by id (session-resume.js). The isolation
// change must NOT break either path.

test('classSessions: anonymous-authed student CAN still resolve a class code (sandbox MARS-1234 join preserved)', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'classSessions/session_123'), {
            classCode: 'MARS-1234',
            className: 'Default Class',
            teacherId: TEACHER_A,
            state: 'active',
        });
    });
    const snap = await assertSucceeds(getDocs(query(
        collection(authed('anon-student-uid'), 'classSessions'),
        where('classCode', '==', 'MARS-1234')
    )));
    assert.equal(snap.size, 1);
    assert.equal(snap.docs[0].data().teacherId, TEACHER_A);
    // session-resume.js watches the doc by id after joining.
    await assertSucceeds(getDoc(doc(authed('anon-student-uid'), 'classSessions/session_123')));
});

// =====================================================================
// teacherClasses — per-teacher class lists (replaces the single-tenant
// global settings/classes doc). Owner-or-admin write; public read so the
// (possibly unauthenticated) student app can resolve its class week.
// =====================================================================

test('teacherClasses: a teacher CAN write their own class list', async () => {
    await seedTeacher(TEACHER_A, { activated: true });
    await assertSucceeds(setDoc(doc(authed(TEACHER_A), `teacherClasses/${TEACHER_A}`), {
        classes: [{ name: 'B2 Tourism', week: 3, specId: 'C01', ownerUid: TEACHER_A }],
        ownerUid: TEACHER_A,
    }));
});

test('teacherClasses: teacher A CANNOT write teacher B\'s class list (the old clobber)', async () => {
    await seedTeacher(TEACHER_A, { activated: true });
    await seedTeacher(TEACHER_B, { activated: true });
    await assertFails(setDoc(doc(authed(TEACHER_A), `teacherClasses/${TEACHER_B}`), {
        classes: [],
    }));
});

test('teacherClasses: authed NON-teacher (student) CANNOT write even their own-named doc', async () => {
    await assertFails(setDoc(doc(authed('anon-student-uid'), 'teacherClasses/anon-student-uid'), {
        classes: [{ name: 'Fake', week: 99 }],
    }));
});

test('teacherClasses: admin CAN repair any teacher\'s list', async () => {
    await seedTeacher('admin-uid', { isAdmin: true });
    await seedTeacher(TEACHER_B, { activated: true });
    await assertSucceeds(setDoc(doc(authed('admin-uid'), `teacherClasses/${TEACHER_B}`), {
        classes: [],
    }));
});

test('teacherClasses: public read — unauthenticated student app can resolve class weeks', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `teacherClasses/${TEACHER_A}`), {
            classes: [{ name: 'B2 Tourism', week: 3, specId: 'C01' }],
        });
    });
    await assertSucceeds(getDoc(doc(unauth(), `teacherClasses/${TEACHER_A}`)));
    await assertSucceeds(getDocs(collection(unauth(), 'teacherClasses')));
});

// No client deletes a session, admins included (owner decision, 30 October
// 2026). An earlier rule was `request.auth != null` — any authenticated user
// could delete every document in sessions or events — and a later one let
// admins delete. The right to erasure runs on the Admin SDK, outside the
// rules. (events allows no client delete either: see "events: append-only".)

test('sessions: unauth client CANNOT delete', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'sessions/sess-del'),
            { teamId: 'team-1' });
    });
    await assertFails(deleteDoc(doc(unauth(), 'sessions/sess-del')));
});

test('sessions: authed non-admin teacher CANNOT delete', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'sessions/sess-del'),
            { teamId: 'team-1' });
        // teacher exists but is NOT admin
        await setDoc(doc(ctx.firestore(), 'teachers/regular-uid'),
            { isAdmin: false });
    });
    await assertFails(deleteDoc(doc(authed('regular-uid'), 'sessions/sess-del')));
});

test('sessions: authed user with NO teachers doc CANNOT delete', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'sessions/sess-del'),
            { teamId: 'team-1' });
    });
    await assertFails(deleteDoc(doc(authed('orphan-uid'), 'sessions/sess-del')));
});

test('sessions: admin teacher CANNOT delete either', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'sessions/sess-del'),
            { teamId: 'team-1' });
        await setDoc(doc(ctx.firestore(), 'teachers/admin-uid'),
            { isAdmin: true });
    });
    await assertFails(deleteDoc(doc(authed('admin-uid'), 'sessions/sess-del')));
});

test('sessions: a batch delete by the admin is denied as a whole', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'sessions/sess-b1'), { teamId: 'team-1' });
        await setDoc(doc(ctx.firestore(), 'sessions/sess-b2'), { teamId: 'team-1' });
        await setDoc(doc(ctx.firestore(), 'teachers/admin-uid'), { isAdmin: true });
    });
    const db = authed('admin-uid');
    const batch = writeBatch(db);
    batch.delete(doc(db, 'sessions/sess-b1'));
    batch.delete(doc(db, 'sessions/sess-b2'));
    await assertFails(batch.commit());
});

// =====================================================================
// isDesignatedAdmin() once trusted an e-mail address.
//
// The rule was `request.auth.token.email == '<admin address>'`, at first with
// no email_verified and no provider check. Email/Password sign-up is enabled,
// so anyone could register the admin address and get a token carrying it.
// That token created /teachers/{attackerUid} with isAdmin:true through the
// create branch — after which isExistingAdmin() was true PERMANENTLY from the
// persisted doc. The impersonation only had to succeed once.
//
// Now the rule checks the `admin` custom claim, which only the Admin SDK sets
// (scripts/set-admin-claim.mjs). An account without it gains nothing,
// whatever address it carries, verified or not.
// =====================================================================

test('an UNVERIFIED token with the admin\'s address cannot bootstrap itself as admin', async () => {
    // The whole attack in one assertion.
    await assertFails(setDoc(doc(authedUnverifiedEmail('imposter', ADMIN_EMAIL), 'teachers/imposter'),
        { email: ADMIN_EMAIL, isAdmin: true, activated: true }));
    // A verified one without the claim gains nothing either: the address
    // decides nothing now.
    await assertFails(setDoc(doc(authedEmail('imposter-v', ADMIN_EMAIL), 'teachers/imposter-v'),
        { email: ADMIN_EMAIL, isAdmin: true, activated: true }));
});

test('a token with the admin\'s address but no claim cannot self-activate', async () => {
    // The PIN gate is skipped for the designated admin, so activation is the
    // other half of the bypass.
    await assertFails(setDoc(doc(authedUnverifiedEmail('imposter2', ADMIN_EMAIL), 'teachers/imposter2'),
        { email: ADMIN_EMAIL, activated: true }));
    await assertFails(setDoc(doc(authedEmail('imposter2v', ADMIN_EMAIL), 'teachers/imposter2v'),
        { email: ADMIN_EMAIL, activated: true }));
});

test('a token with the admin\'s address but no claim cannot write the PIN hash', async () => {
    await assertFails(setDoc(doc(authedUnverifiedEmail('imposter3', ADMIN_EMAIL), 'secureSettings/teacherActivation'),
        { pinHash: 'attacker-chosen' }));
    await assertFails(setDoc(doc(authedEmail('imposter3v', ADMIN_EMAIL), 'secureSettings/teacherActivation'),
        { pinHash: 'attacker-chosen' }));
});

test('the designated admin (the claim) still bootstraps normally', async () => {
    // The lockout risk the change has to avoid.
    await assertSucceeds(setDoc(doc(designatedAdmin('real-admin'), 'teachers/real-admin'),
        { email: ADMIN_EMAIL, isAdmin: true, activated: true }));
});

test('an already-promoted admin is unaffected by the claim', async () => {
    // isExistingAdmin() reads the persisted doc and never looks at the token
    // email, so tightening the bootstrap cannot strand an existing admin —
    // which is why the fix is safe to ship without console access.
    await seedTeacher('promoted-admin', { isAdmin: true });
    // An unstamped session is admin-only to read, so the read proves the
    // admin standing (no client may delete a session any more).
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'sessions/sess-260'), { teamId: 't' });
    });
    await assertSucceeds(getDoc(doc(authed('promoted-admin'), 'sessions/sess-260')));
});

test('a verified NON-admin email gains nothing', async () => {
    // Verification is not the claim.
    await assertFails(setDoc(doc(authedEmail('other', 'someone@school.gr'), 'teachers/other'),
        { email: 'someone@school.gr', isAdmin: true, activated: true }));
});

// =====================================================================
// A REVOKED teacher must actually lose everything.
//
// revokeTeacher() used to clear only `activated`, which is the field the
// roster query reads. Every privilege keys off `isAdmin`, so the revoked
// account kept the PIN hash, admin deletes and teacher approval — and could
// write activated:true back to its own doc through the teachers block's
// `allow update: if isExistingAdmin();` branch.
//
// The tests below pin the post-fix state { activated:false, isAdmin:false }. The
// pre-fix state { activated:false, isAdmin:true } is indistinguishable from
// an active admin to every one of the rules involved, which is the whole point.
// =====================================================================

// A teacher doc exactly as revokeTeacher() now leaves it.
async function seedRevoked(uid) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `teachers/${uid}`), {
            activated: false,
            activationRequested: false,
            isAdmin: false,
            revokedAt: '2026-07-25T00:00:00Z',
        });
    });
}

test('a revoked teacher CANNOT write the PIN hash', async () => {
    await seedRevoked('revoked-uid');
    await assertFails(setDoc(doc(authed('revoked-uid'), 'secureSettings/teacherActivation'),
        { pinHash: 'attacker-chosen' }));
});

test('a revoked teacher CANNOT delete sessions or events', async () => {
    await seedRevoked('revoked-uid');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'sessions/sess-25'), { teamId: 'team-1' });
        await setDoc(doc(ctx.firestore(), 'events/evt-25'), { type: 'seeded' });
    });
    await assertFails(deleteDoc(doc(authed('revoked-uid'), 'sessions/sess-25')));
    await assertFails(deleteDoc(doc(authed('revoked-uid'), 'events/evt-25')));
});

test('a revoked teacher CANNOT re-activate itself', async () => {
    // The escalation that made revocation cosmetic: with isAdmin still true
    // the update passed isExistingAdmin() and the account un-revoked itself.
    await seedRevoked('revoked-uid');
    await assertFails(updateDoc(doc(authed('revoked-uid'), 'teachers/revoked-uid'),
        { activated: true }));
});

test('a revoked teacher CANNOT re-grant itself isAdmin', async () => {
    await seedRevoked('revoked-uid');
    await assertFails(updateDoc(doc(authed('revoked-uid'), 'teachers/revoked-uid'),
        { isAdmin: true }));
});

test('a revoked teacher CANNOT read the teacher roster', async () => {
    await seedRevoked('revoked-uid');
    await assertFails(getDocs(collection(authed('revoked-uid'), 'teachers')));
});

test('WHY the flag must be cleared — a revoked admin un-revokes itself', async () => {
    // The pre-fix state: revokeTeacher cleared `activated` but left isAdmin.
    // The test asserts the rules CANNOT save us — an account in that state passes
    // isExistingAdmin() and writes activated:true straight back. The rule is
    // correct (admins legitimately edit teacher docs), so the only fix is for
    // revocation to stop the account being an admin at all.
    //
    // If the test ever starts FAILING, the teachers rule has changed and the
    // client-side fix may no longer be the right shape.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teachers/stale-admin'), {
            activated: false, activationRequested: false, isAdmin: true,
            revokedAt: '2026-07-25T00:00:00Z',
        });
    });
    await assertSucceeds(updateDoc(doc(authed('stale-admin'), 'teachers/stale-admin'),
        { activated: true }));
});

test('an active admin can still revoke someone', async () => {
    // The fix must not break revocation itself — the admin writes isAdmin:false
    // onto ANOTHER teacher's doc through the isExistingAdmin() branch.
    await seedTeacher('admin-25', { isAdmin: true });
    await seedTeacher('victim-25', { activated: true });
    await assertSucceeds(updateDoc(doc(authed('admin-25'), 'teachers/victim-25'),
        { activated: false, activationRequested: false, isAdmin: false }));
});

test('the designated admin can still bootstrap', async () => {
    // isDesignatedAdmin() is the token's claim, not a doc field, so the
    // console can never be locked out by revoking every admin.
    await assertSucceeds(setDoc(doc(designatedAdmin('designated-25'), 'teachers/designated-25'),
        { email: ADMIN_EMAIL, isAdmin: true, activated: true }));
});

test('events: unauth client CANNOT delete', async () => {
    let id;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'events'),
            { type: 'seeded' });
        id = ref.id;
    });
    await assertFails(deleteDoc(doc(unauth(), `events/${id}`)));
});

test('events: authed non-admin teacher CANNOT delete (admin gate)', async () => {
    let id;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'events'),
            { type: 'seeded' });
        id = ref.id;
        await setDoc(doc(ctx.firestore(), 'teachers/regular-uid'),
            { isAdmin: false });
    });
    await assertFails(deleteDoc(doc(authed('regular-uid'), `events/${id}`)));
});

// Was "admin teacher CAN delete (Clear Data path)". The manuscript's
// append-only stream replaces it: no client deletes an event, admins included
// (see "events: append-only" above).
test('events: admin teacher CANNOT delete either (append-only)', async () => {
    let id;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'events'),
            { type: 'seeded' });
        id = ref.id;
        await setDoc(doc(ctx.firestore(), 'teachers/admin-uid'),
            { isAdmin: true });
    });
    await assertFails(deleteDoc(doc(authed('admin-uid'), `events/${id}`)));
});

// =====================================================================
// help-requests — teacher attention queue
// Anonymous students raise help requests; teachers read + resolve them.
// =====================================================================

test('help-requests: a signed-in (anonymous) student CAN create a valid help-request; no sign-in is refused', async () => {
    const request = {
        teamId: 'team-1',
        teamCode: 'MARS-ABCD-T1',
        classCode: 'MARS-ABCD',
        classId: 'C01',
        studentId: 'S001',
        role: 'Narrator',
        note: { en: 'cannot open AR', el: '' },
        createdAt: '2026-05-27T10:00:00Z',
        resolved: false,
    };
    await assertSucceeds(addDoc(collection(anonymous('stu-1'), 'help-requests'), request));
    // index.html studentRequestHelp signs a signed-out student in first.
    await assertFails(addDoc(collection(unauth(), 'help-requests'), request));
});

test('help-requests: unauth client CANNOT include extra/unexpected fields', async () => {
    await assertFails(addDoc(collection(anonymous('stu-1'), 'help-requests'), {
        teamId: 'team-1',
        note: { en: 'hi' },
        evilField: 'pwn',
    }));
});

// The help-requests read case used to assert the OPPOSITE: that an unauth client
// CAN read, justified as "teacher hub may be unauth in dev". That justification
// is contradicted by the same consumer's own siblings — attention-queue.js also
// reads `events` and `client_errors`, and BOTH already require auth, so a
// dashboard that could not authenticate would fail before it ever reached help
// requests. The carve-out bought nothing and left every student's free-text
// note world-readable. Intent deliberately changed, not a harness fix.
//
// isTeacher(), NOT `request.auth != null`: students sign in ANONYMOUSLY, so
// auth != null is true for every one of them and would not have closed the hole at
// all — the same weakness that keeps cross-team writes unfixable in rules.
// The request carries its class's teacher (index.html stamps teacherUid from
// the class session), and only that teacher or an admin reads it.
async function seedHelpRequest(extra = { teacherUid: 'teacher-1' }) {
    let id;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'help-requests'),
            { teamId: 'team-1', classCode: 'C1', note: { en: 'I am stuck on the valve' }, ...extra });
        id = ref.id;
    });
    return id;
}

test('help-requests: an unauth client CANNOT read a student note', async () => {
    const id = await seedHelpRequest();
    await assertFails(getDoc(doc(unauth(), `help-requests/${id}`)));
});

test('help-requests: another STUDENT cannot read it either', async () => {
    // The case that matters. Students are anonymously authenticated, so any
    // rule weaker than isTeacher() leaves the read open.
    const id = await seedHelpRequest();
    await assertFails(getDoc(doc(authed('some-student'), `help-requests/${id}`)));
});

test('help-requests: nor list the collection to harvest them', async () => {
    await seedHelpRequest();
    await assertFails(getDocs(collection(authed('some-student'), 'help-requests')));
});

test('help-requests: the teacher attention queue CAN still read them', async () => {
    // The one legitimate consumer: a where('classCode','==',…) listener, now
    // also where('teacherUid','==', uid).
    await seedTeacher('teacher-1', { activated: true });
    const id = await seedHelpRequest();
    await assertSucceeds(getDoc(doc(authed('teacher-1'), `help-requests/${id}`)));
    await assertSucceeds(getDocs(query(collection(authed('teacher-1'), 'help-requests'),
        where('classCode', '==', 'C1'), where('teacherUid', '==', 'teacher-1'))));
});

test('help-requests: another class\'s teacher cannot read or resolve them; an unstamped one is admin-only', async () => {
    // Any activated teacher used to list every class's notes.
    await seedTeacher('teacher-1', { activated: true });
    await seedTeacher('teacher-2', { activated: true });
    await seedTeacher('admin-1', { activated: true, isAdmin: true });
    const id = await seedHelpRequest();
    await assertFails(getDoc(doc(authed('teacher-2'), `help-requests/${id}`)));
    await assertFails(getDocs(query(collection(authed('teacher-2'), 'help-requests'),
        where('classCode', '==', 'C1'))));
    await assertFails(deleteDoc(doc(authed('teacher-2'), `help-requests/${id}`)));
    const old = await seedHelpRequest({});
    await assertFails(getDoc(doc(authed('teacher-1'), `help-requests/${old}`)));
    await assertSucceeds(getDoc(doc(authed('admin-1'), `help-requests/${old}`)));
    // The stamp is a short string, like the surveys'.
    await assertFails(addDoc(collection(anonymous('stu-1'), 'help-requests'), {
        teamId: 'team-1', classCode: 'C1', studentId: 'S001', note: { en: 'help', el: '' },
        createdAt: '2026-11-20T10:00:00Z', resolved: false, teacherUid: 'x'.repeat(500) }));
    await assertSucceeds(addDoc(collection(anonymous('stu-1'), 'help-requests'), {
        teamId: 'team-1', classCode: 'C1', studentId: 'S001', note: { en: 'help', el: '' },
        createdAt: '2026-11-20T10:00:00Z', resolved: false, teacherUid: 'teacher-1' }));
});

// update/delete were `request.auth != null`, which the block's own comment
// described as "for teachers" — but every student holds an anonymous session,
// so any student who learned a doc id could dismiss or rewrite another team's
// request before the teacher saw it. The only legitimate writer is the
// attention queue's mark-handled delete, which runs as a teacher, so
// isTeacher() costs the client nothing.
test('help-requests: another STUDENT cannot delete or resolve it', async () => {
    const id = await seedHelpRequest();
    await assertFails(deleteDoc(doc(anonymous('some-student'), `help-requests/${id}`)));
    await assertFails(updateDoc(doc(anonymous('some-student'), `help-requests/${id}`),
        { resolved: true }));
    await assertFails(updateDoc(doc(anonymous('some-student'), `help-requests/${id}`),
        { note: { en: 'never mind', el: '' } }));
});

test('help-requests: the teacher attention queue CAN mark one handled', async () => {
    await seedTeacher('teacher-1', { activated: true });
    const deleted = await seedHelpRequest();
    await assertSucceeds(deleteDoc(doc(authed('teacher-1'), `help-requests/${deleted}`)));
    const flipped = await seedHelpRequest();
    await assertSucceeds(updateDoc(doc(authed('teacher-1'), `help-requests/${flipped}`),
        { resolved: true }));
});

// =====================================================================
// /users. `read: if request.auth != null` is not a boundary here:
// every student signs in anonymously, so it was true for every session in the
// building. Preventive rather than a live leak — nothing writes the
// collection (createUserProfile / getUserProfile / updateRoleHistory have no
// callers) — but the rule was wrong and would have leaked the moment they
// were wired up.
// =====================================================================

test('users: an anonymous session CANNOT read another user\'s profile', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'users/student-a'), {
            currentRole: 'navigator', currentTeam: 'Team Alpha',
        });
    });
    await assertFails(getDoc(doc(authed('student-b'), 'users/student-a')));
});

test('users: an unauthenticated client cannot read either', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'users/student-a'), { currentRole: 'critic' });
    });
    await assertFails(getDoc(doc(unauth(), 'users/student-a')));
});

test('users: a user CAN still read their own profile', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'users/student-a'), { currentRole: 'navigator' });
    });
    await assertSucceeds(getDoc(doc(authed('student-a'), 'users/student-a')));
});

test('users: a teacher CAN read any profile', async () => {
    // Kept open for the console, matching how every other privileged read in
    // the file is scoped. isTeacher() requires an ACTIVATED /teachers doc —
    // a bare authed('teacher-1') is not one, which is the whole point of that
    // helper and worth exercising here rather than assuming.
    await seedTeacher('teacher-users-86', { activated: true });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'users/student-a'), { currentRole: 'navigator' });
    });
    await assertSucceeds(getDoc(doc(authed('teacher-users-86'), 'users/student-a')));
});

test('users: a self-minted teachers doc does NOT unlock other profiles', async () => {
    // isTeacher() gates on ACTIVATION, not existence, because any anonymous
    // session can create its own teachers/{uid}. Pinned here so the new read
    // rule inherits that property rather than quietly widening it.
    await assertFails(getDoc(doc(authed('pretend-teacher'), 'users/student-a')));
});

test('users: writes are still self-only', async () => {
    // Unchanged by the fix, pinned so tightening the read did not loosen
    // anything else.
    await assertSucceeds(setDoc(doc(authed('student-a'), 'users/student-a'),
        { currentRole: 'recorder' }));
    await assertFails(setDoc(doc(authed('student-b'), 'users/student-a'),
        { currentRole: 'recorder' }));
});

// The caps covered three of the nine allowed fields and skipped the one
// that matters: `note` is free text a student types, on a collection any
// anonymous client may write to. Everything else is an id or a flag with a
// natural length; the note was the only unbounded input.
test('help-requests: an oversized note is rejected', async () => {
    await assertFails(addDoc(collection(anonymous('stu-1'), 'help-requests'), {
        teamId: 'team-1',
        classCode: 'MARS-ABCD',
        studentId: 'S001',
        note: { en: 'x'.repeat(1024), el: '' },
        createdAt: '2026-05-27T10:00:00Z',
        resolved: false,
    }));
});

test('help-requests: the Greek side of the note is capped too', async () => {
    // A Greek student fills `el` and leaves `en` empty (index.html builds it
    // that way), so capping only `en` would have left the real payload path
    // wide open for exactly the users the app is built for.
    await assertFails(addDoc(collection(anonymous('stu-1'), 'help-requests'), {
        teamId: 'team-1',
        classCode: 'MARS-ABCD',
        studentId: 'S001',
        note: { en: '', el: 'Χ'.repeat(1024) },
        createdAt: '2026-05-27T10:00:00Z',
        resolved: false,
    }));
});

test('help-requests: a normal-length note in either language still works', async () => {
    // The cap must not cost a real help request. 1024 characters is far above
    // anything a student types mid-lesson.
    await assertSucceeds(addDoc(collection(anonymous('stu-1'), 'help-requests'), {
        teamId: 'team-1',
        classCode: 'MARS-ABCD',
        studentId: 'S001',
        note: { en: '', el: 'Δεν καταλαβαίνω την ερώτηση για τον συμπυκνωτή — τι πρέπει να γράψουμε;' },
        createdAt: '2026-05-27T10:00:00Z',
        resolved: false,
    }));
});

test('help-requests: the other free-ish fields are capped as well', async () => {
    await assertFails(addDoc(collection(anonymous('stu-1'), 'help-requests'), {
        teamId: 'team-1',
        role: 'r'.repeat(64),
        note: { en: 'help', el: '' },
        createdAt: '2026-05-27T10:00:00Z',
    }));
});

// The four largest client_errors fields were capped and the remaining
// short identifiers were not. Not a plausible attack on their own, but
// "the big ones are capped" is not a bound on the document.
test('client_errors: the short identifier fields are capped', async () => {
    for (const [field, value] of [
        ['sessionId', 's'.repeat(128)],
        ['language', 'e'.repeat(16)],
        ['errorType', 'e'.repeat(64)],
        ['appVersion', 'v'.repeat(64)],
    ]) {
        await assertFails(addDoc(collection(anonymous('stu-1'), 'client_errors'), {
            message: 'TypeError', stack: '...', url: 'https://x/y', userAgent: 'UA',
            timestamp: '2026-05-27T10:00:00Z',
            sessionId: 'abc', language: 'en', errorType: 'unhandled-error', appVersion: '1',
            [field]: value,
        }));
    }
});

test('client_errors: a serverTimestamp is still accepted', async () => {
    // The cap that was NOT added, and why. .size() on a Timestamp is an
    // evaluation error, so capping `timestamp` denies the write outright — an
    // earlier version of the rule did exactly that and broke every report
    // using serverTimestamp. Pinned so it is not "completed" later.
    await assertSucceeds(addDoc(collection(anonymous('stu-1'), 'client_errors'), {
        message: 'TypeError', stack: '...', url: 'https://x/y', userAgent: 'UA',
        timestamp: serverTimestamp(),
        sessionId: 'abc', language: 'en', errorType: 'unhandled-error', appVersion: '1',
    }));
});

test('help-requests: a serverTimestamp createdAt is still accepted', async () => {
    await assertSucceeds(addDoc(collection(anonymous('stu-1'), 'help-requests'), {
        teamId: 'team-1',
        classCode: 'MARS-ABCD',
        studentId: 'S001',
        note: { en: 'help', el: '' },
        createdAt: serverTimestamp(),
        resolved: false,
    }));
});

test('help-requests: only authed teachers may delete (mark resolved)', async () => {
    // update/delete are gated by isTeacher() (a real, activated /teachers doc),
    // not by a bare signed-in uid — so the teacher has to exist, exactly as the
    // hints/nudges cases below seed theirs.
    await seedTeacher('teacher-1', { activated: true });
    let id;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const ref = await addDoc(collection(ctx.firestore(), 'help-requests'),
            { teamId: 'team-1', note: { en: 'help' }, teacherUid: 'teacher-1' });
        id = ref.id;
    });
    await assertFails(deleteDoc(doc(unauth(), `help-requests/${id}`)));
    await assertSucceeds(deleteDoc(doc(authed('teacher-1'), `help-requests/${id}`)));
});

// =====================================================================
// hints / nudges / messages / interventions — teacher → student push
// channels written ONLY by the orchestration dashboard, which now runs under
// the teacher's REAL session (dashboard.js no longer signs in anonymously).
// Writes are gated to real teachers (a /teachers doc); an authed-but-anonymous
// student must NOT be able to forge a hint/nudge/message/intervention.
// Reads stay public/auth so the anonymous student app keeps consuming them.
// =====================================================================

test('hints: unauth client CANNOT write', async () => {
    await assertFails(setDoc(
        doc(unauth(), 'hints/team-1__123'),
        { teamId: 'team-1', text: 'try again' }
    ));
});

test('hints: authed NON-teacher (student) CANNOT write', async () => {
    await assertFails(setDoc(
        doc(authed('student-uid'), 'hints/team-1__123'),
        { teamId: 'team-1', text: 'try again' }
    ));
});

test('hints: real teacher CAN write, a signed-in student of a legacy channel CAN read, nobody signed out', async () => {
    // `team-1` has no team doc: a legacy channel, so any signed-in session
    // of it reads (channelMember). `read: if true` let anyone read them.
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(setDoc(
        doc(authed('teacher-1'), 'hints/team-1__123'),
        { teamId: 'team-1', text: 'try again' }
    ));
    await assertSucceeds(getDoc(doc(anonymous('stu-1'), 'hints/team-1__123')));
    await assertFails(getDoc(doc(unauth(), 'hints/team-1__123')));
});

test('hints, nudges and interventions: a T### team\'s own teacher and roster only', async () => {
    // Any activated teacher pushed messages to any team; any client read
    // every team's hints.
    await seedTeacher('teacher-1', { activated: true });
    await seedTeacher('teacher-2', { activated: true });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teams/T007'),
            { createdBy: 'teacher-1', roster: ['ana@school.gr'] });
        await setDoc(doc(ctx.firestore(), 'teams/T008'),
            { createdBy: 'teacher', roster: [] });
    });
    const t1 = authed('teacher-1');
    const t2 = authed('teacher-2');
    await assertSucceeds(setDoc(doc(t1, 'hints/T007__1'), { teamId: 'T007', text: 'look again' }));
    await assertFails(setDoc(doc(t2, 'hints/T007__2'), { teamId: 'T007', text: 'not your team' }));
    await assertFails(addDoc(collection(t2, 'nudges'), { teamId: 'T007', text: 'x' }));
    await assertFails(addDoc(collection(t2, 'interventions'), { teamId: 'T007', kind: 'scaffolding-reset' }));
    await assertSucceeds(addDoc(collection(t1, 'interventions'), { teamId: 'T007', kind: 'scaffolding-reset' }));
    // A legacy-owned ('teacher') team is still any teacher's, as /teams keeps it.
    await assertSucceeds(addDoc(collection(t2, 'nudges'), { teamId: 'T008', text: 'x' }));
    const rostered = testEnv.authenticatedContext('ana', { email: 'ana@school.gr', email_verified: true }).firestore();
    const stranger = testEnv.authenticatedContext('bob', { email: 'bob@school.gr', email_verified: true }).firestore();
    await assertSucceeds(getDocs(query(collection(rostered, 'hints'), where('teamId', '==', 'T007'))));
    await assertFails(getDocs(query(collection(stranger, 'hints'), where('teamId', '==', 'T007'))));
    await assertFails(getDocs(query(collection(t2, 'hints'), where('teamId', '==', 'T007'))));
    await assertSucceeds(getDocs(query(collection(t1, 'hints'), where('teamId', '==', 'T007'))));
    await assertFails(getDocs(collection(anonymous('stu-1'), 'hints')), 'no harvesting');
});

test('nudges: unauth + authed-non-teacher CANNOT create, real teacher CAN', async () => {
    await assertFails(addDoc(collection(unauth(), 'nudges'),
        { teamId: 'team-1', text: 'keep going' }));
    await assertFails(addDoc(collection(authed('student-uid'), 'nudges'),
        { teamId: 'team-1', text: 'keep going' }));
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(addDoc(collection(authed('teacher-1'), 'nudges'),
        { teamId: 'team-1', text: 'keep going' }));
});

test('messages: retired collection falls through to default deny for everyone', async () => {
    // The dashboard now delivers group messages via `hints`; the old
    // `messages` collection has no rules block, so nothing may touch it.
    await assertFails(addDoc(collection(authed('student-uid'), 'messages'),
        { groupId: 'team-1', text: 'from teacher' }));
    await seedTeacher('teacher-1', { activated: true });
    await assertFails(addDoc(collection(authed('teacher-1'), 'messages'),
        { groupId: 'team-1', text: 'from teacher' }));
    await assertFails(getDocs(collection(authed('teacher-1'), 'messages')));
});

// interventions: public read so the (possibly unauthenticated) student app
// consumes them; real-teacher create only.

test('interventions: anonymous student client CAN read', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'interventions/i1'),
            { teamId: 'team-1', kind: 'scaffolding-bump', delta: 1 });
    });
    await assertSucceeds(getDoc(doc(unauth(), 'interventions/i1')));
});

test('interventions: unauth + authed-non-teacher CANNOT create, real teacher CAN', async () => {
    await assertFails(addDoc(collection(unauth(), 'interventions'),
        { teamId: 'team-1', kind: 'scaffolding-bump', delta: 1 }));
    await assertFails(addDoc(collection(authed('student-uid'), 'interventions'),
        { teamId: 'team-1', kind: 'scaffolding-bump', delta: 1 }));
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(addDoc(collection(authed('teacher-1'), 'interventions'),
        { teamId: 'team-1', kind: 'scaffolding-bump', delta: 1 }));
});

// =====================================================================
// sessionControl — RETIRED legacy collection (js/session-lock.js's old
// 6-char-code session model, consolidated onto classSessions). Its match
// block was removed from firestore.rules, so it must fall through to the
// default deny for everyone: the old rule's world-read / any-auth-write
// must NOT quietly come back.
// =====================================================================

test('sessionControl (retired): reads and writes fall through to default deny', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'sessionControl/legacy-1'),
            { code: 'ABC123', state: 'active' });
    });
    await assertFails(getDoc(doc(unauth(), 'sessionControl/legacy-1')));
    await assertFails(getDoc(doc(authed('student-uid'), 'sessionControl/legacy-1')));
    await assertFails(setDoc(doc(authed('student-uid'), 'sessionControl/new-1'),
        { code: 'ZZZ999', state: 'active' }));
    await seedTeacher('teacher-1', { activated: true });
    await assertFails(setDoc(doc(authed('teacher-1'), 'sessionControl/new-2'),
        { code: 'ZZZ998', state: 'active' }));
});

// =====================================================================
// learnerProfiles — CEFR learner model, keyed by (masked) email.
// Read was once public; it MUST be auth-gated so identity-linked
// assessment data never leaks to unauthenticated clients.
// =====================================================================

test('learnerProfiles: unauth client CANNOT read a profile', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'learnerProfiles/jane_doe@school_gr'),
            { cefrLevel: 'B1', levelHistory: [] });
    });
    await assertFails(getDoc(doc(unauth(), 'learnerProfiles/jane_doe@school_gr')));
});

test('learnerProfiles: AB — an anonymous STUDENT cannot read a profile', async () => {
    // The finding. `allow read: if request.auth != null` was true for the whole
    // cohort, because every student signs in anonymously. The
    // existing pair of tests above and below covered unauth and teacher and
    // left the case in between — which was the only one that was open.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'learnerProfiles/jane_doe@school_gr'),
            { cefrLevel: 'B1' });
    });
    await assertFails(getDoc(doc(anonymous(), 'learnerProfiles/jane_doe@school_gr')));
});

test('learnerProfiles: AB — and cannot LIST them, which is where the emails are', async () => {
    // `read` grants list, and the doc ids ARE sanitised email addresses — so a
    // listing yields student emails without reading a single field.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'learnerProfiles/jane_doe@school_gr'),
            { cefrLevel: 'B1' });
    });
    await assertFails(getDocs(collection(anonymous(), 'learnerProfiles')));
    await assertFails(getDocs(collection(authed('some-signed-in-uid'), 'learnerProfiles')));
});

test('learnerProfiles: authed teacher CAN read a profile', async () => {
    // The test is named "authed TEACHER" and never made them one. It
    // passed anyway, because the old rule asked only `request.auth != null`,
    // so any signed-in client satisfied it. Seeding the teacher record is what
    // the name always claimed, and it is now what the rule actually requires.
    await seedTeacher('teacher-1');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'learnerProfiles/jane_doe@school_gr'),
            { cefrLevel: 'B1', levelHistory: [] });
    });
    await assertSucceeds(getDoc(doc(authed('teacher-1'), 'learnerProfiles/jane_doe@school_gr')));
});

test('learnerProfiles: unauth client CANNOT write a profile', async () => {
    await assertFails(setDoc(
        doc(unauth(), 'learnerProfiles/jane_doe@school_gr'),
        { cefrLevel: 'C2' }
    ));
});

// =====================================================================
// customScenarios — teacher-authored scenario overrides the student app
// overlays at load. Read MUST stay open (anonymous/guest students read
// them); write MUST be restricted to authenticated teachers so a student
// cannot overwrite scenario content.
// =====================================================================

test('customScenarios: anonymous student CAN read overrides', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'customScenarios/tourism_02'),
            { id: 'tourism_02', locations: [] });
    });
    await assertSucceeds(getDoc(doc(unauth(), 'customScenarios/tourism_02')));
});

test('customScenarios: authed NON-teacher CANNOT write', async () => {
    // 'student-uid' is authenticated but has no /teachers doc.
    await assertFails(setDoc(doc(authed('student-uid'), 'customScenarios/tourism_02'),
        { id: 'tourism_02', locations: [] }));
});

test('customScenarios: teacher CAN write a copy stamped with their OWN ownerUid', async () => {
    await seedTeacher('teacher-uid', { activated: true });
    await assertSucceeds(setDoc(doc(authed('teacher-uid'), 'customScenarios/teacher-uid__tourism_02'),
        { id: 'tourism_02', ownerUid: 'teacher-uid', locations: [] }));
});

test('customScenarios: teacher CANNOT write a doc stamped with ANOTHER uid (no global override)', async () => {
    await seedTeacher('teacher-uid', { activated: true });
    // ownerUid spoof — would let one teacher's edit land in another's overlay.
    await assertFails(setDoc(doc(authed('teacher-uid'), 'customScenarios/other__tourism_02'),
        { id: 'tourism_02', ownerUid: 'other-teacher', locations: [] }));
});

test('customScenarios: teacher CANNOT write a doc with NO ownerUid (legacy global clobber)', async () => {
    await seedTeacher('teacher-uid', { activated: true });
    await assertFails(setDoc(doc(authed('teacher-uid'), 'customScenarios/tourism_02'),
        { id: 'tourism_02', locations: [] }));
});

test('customScenarios: teacher CANNOT overwrite ANOTHER teacher\'s copy', async () => {
    await seedTeacher('teacher-a', { activated: true });
    await seedTeacher('teacher-b', { activated: true });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'customScenarios/teacher-a__tourism_02'),
            { id: 'tourism_02', ownerUid: 'teacher-a', locations: [] });
    });
    // teacher-b tries to take over teacher-a's copy.
    await assertFails(setDoc(doc(authed('teacher-b'), 'customScenarios/teacher-a__tourism_02'),
        { id: 'tourism_02', ownerUid: 'teacher-b', locations: [{ hacked: true }] }));
});

test('customScenarios: teacher CAN update + delete their OWN copy', async () => {
    await seedTeacher('teacher-uid', { activated: true });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'customScenarios/teacher-uid__tourism_02'),
            { id: 'tourism_02', ownerUid: 'teacher-uid', locations: [] });
    });
    await assertSucceeds(updateDoc(doc(authed('teacher-uid'), 'customScenarios/teacher-uid__tourism_02'),
        { locations: [{ edited: true }] }));
    await assertSucceeds(deleteDoc(doc(authed('teacher-uid'), 'customScenarios/teacher-uid__tourism_02')));
});

test('customScenarios: teacher CANNOT delete another teacher\'s copy', async () => {
    await seedTeacher('teacher-a', { activated: true });
    await seedTeacher('teacher-b', { activated: true });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'customScenarios/teacher-a__tourism_02'),
            { id: 'tourism_02', ownerUid: 'teacher-a', locations: [] });
    });
    await assertFails(deleteDoc(doc(authed('teacher-b'), 'customScenarios/teacher-a__tourism_02')));
});

// =====================================================================
// assets — owner-stamped index for teacher Storage uploads. Read open
// (URLs are public), write/own restricted to the owning teacher.
// =====================================================================

test('assets: anonymous student CAN read an asset record', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'assets/uuid-1'),
            { id: 'uuid-1', ownerUid: 'teacher-a', url: 'https://x/y.png' });
    });
    await assertSucceeds(getDoc(doc(unauth(), 'assets/uuid-1')));
});

test('assets: teacher CAN create a record stamped with their OWN uid', async () => {
    await seedTeacher('teacher-a', { activated: true });
    await assertSucceeds(setDoc(doc(authed('teacher-a'), 'assets/uuid-1'),
        { id: 'uuid-1', ownerUid: 'teacher-a', url: 'https://x/y.png' }));
});

test('assets: teacher CANNOT create a record stamped with ANOTHER uid', async () => {
    await seedTeacher('teacher-a', { activated: true });
    await assertFails(setDoc(doc(authed('teacher-a'), 'assets/uuid-1'),
        { id: 'uuid-1', ownerUid: 'someone-else', url: 'https://x/y.png' }));
});

test('assets: authed non-teacher (student) CANNOT create a record', async () => {
    await assertFails(setDoc(doc(authed('student-uid'), 'assets/uuid-1'),
        { id: 'uuid-1', ownerUid: 'student-uid', url: 'https://x/y.png' }));
});

test('assets: teacher CANNOT delete another teacher\'s record', async () => {
    await seedTeacher('teacher-a', { activated: true });
    await seedTeacher('teacher-b', { activated: true });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'assets/uuid-1'),
            { id: 'uuid-1', ownerUid: 'teacher-a', url: 'https://x/y.png' });
    });
    await assertFails(deleteDoc(doc(authed('teacher-b'), 'assets/uuid-1')));
});

// =====================================================================
// subjects — teacher-created specializations registry (low-code authoring
// model, Phase 1). Read MUST stay open: the student app builds its subject
// picker from the collection before sign-in. Write is teacher-only with a
// field-shape gate, and the two built-in ids are reserved (they are
// code-seeded in js/subjects-registry.js so a Firestore doc must never
// shadow them).
// =====================================================================

const VALID_SUBJECT = {
    name: { en: 'Automotive Service', el: 'Συντήρηση Αυτοκινήτων' },
    shortCode: 'AUTO',
    trackColor: '#0D5DC1',
    createdBy: 'teacher-uid',
    active: true,
};

test('subjects: anonymous student CAN read the registry', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'subjects/subj-automotive'), VALID_SUBJECT);
    });
    await assertSucceeds(getDoc(doc(unauth(), 'subjects/subj-automotive')));
});

test('subjects: authed NON-teacher CANNOT create a subject', async () => {
    await assertFails(setDoc(doc(authed('student-uid'), 'subjects/subj-automotive'),
        VALID_SUBJECT));
});

test('subjects: authed teacher CAN create a well-formed subject', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teachers/teacher-uid'), { activated: true });
    });
    await assertSucceeds(setDoc(doc(authed('teacher-uid'), 'subjects/subj-automotive'),
        VALID_SUBJECT));
});

test('subjects: teacher CANNOT shadow a built-in subject id', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teachers/teacher-uid'), { activated: true });
    });
    await assertFails(setDoc(doc(authed('teacher-uid'), 'subjects/hvac-refrigeration'),
        VALID_SUBJECT));
    await assertFails(setDoc(doc(authed('teacher-uid'), 'subjects/tourism'),
        VALID_SUBJECT));
});

test('subjects: malformed docs are rejected (shape gate)', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teachers/teacher-uid'), { activated: true });
    });
    // Missing Greek name — the student picker is bilingual by contract.
    await assertFails(setDoc(doc(authed('teacher-uid'), 'subjects/subj-bad-1'),
        { ...VALID_SUBJECT, name: { en: 'No Greek' } }));
    // shortCode too long for the scenario-card tag.
    await assertFails(setDoc(doc(authed('teacher-uid'), 'subjects/subj-bad-2'),
        { ...VALID_SUBJECT, shortCode: 'TOOLONGCODE' }));
    // trackColor not a hex color.
    await assertFails(setDoc(doc(authed('teacher-uid'), 'subjects/subj-bad-3'),
        { ...VALID_SUBJECT, trackColor: 'red' }));
});

test('subjects: teacher CAN delete a custom subject but NOT a built-in id', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teachers/teacher-uid'), { activated: true });
        await setDoc(doc(ctx.firestore(), 'subjects/subj-automotive'), VALID_SUBJECT);
    });
    await assertSucceeds(deleteDoc(doc(authed('teacher-uid'), 'subjects/subj-automotive')));
    await assertFails(deleteDoc(doc(authed('teacher-uid'), 'subjects/tourism')));
});

// =====================================================================
// customScenes — teacher-authored illustrated observation scenes (photo
// + role-gated hotspots). Read open (students load scenes pre-auth);
// write teacher-only with a shape gate; the embedded data-URL image is
// size-capped so a doc can't approach Firestore's 1 MiB limit.
// =====================================================================

const VALID_SCENE = {
    subjectId: 'subj-automotive',
    scenarioId: 'custom-brake-inspection-bay',
    locationId: 'loc_1',
    image: 'data:image/jpeg;base64,/9j/tiny',
    hotspots: [
        { n: 1, x: 25, y: 40, label: { en: 'Brake disc', el: 'Δίσκος φρένου' } },
    ],
    createdBy: 'teacher-uid',
};

test('customScenes: anonymous student CAN read scenes', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'customScenes/cs__custom-brake__loc_1'), VALID_SCENE);
    });
    await assertSucceeds(getDoc(doc(unauth(), 'customScenes/cs__custom-brake__loc_1')));
});

test('customScenes: authed NON-teacher CANNOT write a scene', async () => {
    await assertFails(setDoc(doc(authed('student-uid'), 'customScenes/cs__x__loc_1'),
        VALID_SCENE));
});

test('customScenes: teacher CAN write a well-formed scene and delete it', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teachers/teacher-uid'), { activated: true });
    });
    // Owner-keyed id. `cs__x__loc_1` was the pre-fix global shape and is
    // no longer writable by anyone; the Scene Builder has no path that mints it.
    const own = 'customScenes/cs__teacher-uid__x__loc_1';
    await assertSucceeds(setDoc(doc(authed('teacher-uid'), own), VALID_SCENE));
    await assertSucceeds(deleteDoc(doc(authed('teacher-uid'), own)));
});

test('customScenes: oversized image and hotspot overflow are rejected', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teachers/teacher-uid'), { activated: true });
    });
    // Owner-keyed ids, deliberately. Under the pre-fix global ids the
    // two writes would now be refused for the WRONG reason (unowned id), and
    // the size and count caps the test exists to prove would never be
    // reached: a vacuous pass that looks identical to a real one.
    await assertSucceeds(setDoc(doc(authed('teacher-uid'), 'customScenes/cs__teacher-uid__big__loc_1'),
        VALID_SCENE), 'control: the id itself must be acceptable');
    // Image string at/over the 400k-char cap (≈300 KB binary) must fail.
    await assertFails(setDoc(doc(authed('teacher-uid'), 'customScenes/cs__teacher-uid__big__loc_1'),
        { ...VALID_SCENE, image: 'x'.repeat(400000) }));
    // More than 8 hotspots must fail.
    const tooMany = Array.from({ length: 9 }, (_, i) => ({ n: i + 1, x: 10, y: 10 }));
    await assertFails(setDoc(doc(authed('teacher-uid'), 'customScenes/cs__teacher-uid__many__loc_1'),
        { ...VALID_SCENE, hotspots: tooMany }));
});

// =====================================================================
// teachers — self-service profile writes, but admin is NOT self-grantable.
// The pre-fix rule (`create, update: if auth.uid == teacherId`) had no field
// restriction, so any registered teacher could write { isAdmin: true } to
// their own doc and unlock admin-only ops (research-data deletion,
// secureSettings). Admin is now bootstrapped from the verified token email.
// =====================================================================

test('teachers: a teacher CAN create/update their own profile (no admin, no self-activation)', async () => {
    // A teacher owns their profile — registration + the activation REQUEST are
    // self-writes — but may NOT self-set activated:true (that is now an admin
    // action; self-activation was the self-grant hole). See the teacher-trust
    // tests for the activation lock itself. The profile is made by a
    // verified account under its sign-in e-mail (teacher-gating.test.mjs).
    await assertSucceeds(setDoc(doc(authedEmail('teacher-1', 'a@school.gr'), 'teachers/teacher-1'),
        { name: 'Maria', email: 'a@school.gr', activated: false, role: 'teacher' }));
    // The activation REQUEST needs the PIN, as a proof the rule checks
    // (teacher-activation-pin.test.mjs holds that flow). Without one it is
    // refused: the request used to need no PIN at all.
    await assertFails(setDoc(doc(authedEmail('teacher-1', 'a@school.gr'), 'teachers/teacher-1'),
        { name: 'Maria', email: 'a@school.gr', activated: false, activationRequested: true, role: 'teacher' }));
});

test('teachers: a teacher CANNOT self-grant admin', async () => {
    await assertFails(setDoc(doc(authedEmail('teacher-1', 'a@school.gr'), 'teachers/teacher-1'),
        { name: 'Maria', isAdmin: true }));
});

test('teachers: a teacher CANNOT write another teacher\'s doc', async () => {
    await assertFails(setDoc(doc(authed('teacher-1'), 'teachers/teacher-2'),
        { name: 'NotMine' }));
});

test('teachers: the designated admin (the claim) CAN bootstrap its own admin flag', async () => {
    await assertSucceeds(setDoc(doc(designatedAdmin('admin-uid'), 'teachers/admin-uid'),
        { name: 'Admin', email: ADMIN_EMAIL, isAdmin: true }, { merge: true }));
});

test('teachers: an account without the claim CANNOT self-grant admin, whatever its token e-mail', async () => {
    await assertFails(setDoc(doc(authedEmail('imposter', 'imposter@evil.com'), 'teachers/imposter'),
        { email: 'imposter@evil.com', isAdmin: true }));
    await assertFails(setDoc(doc(authedEmail('imposter-2', ADMIN_EMAIL), 'teachers/imposter-2'),
        { email: ADMIN_EMAIL, isAdmin: true }));
});

test('teachers: an existing admin CAN promote another teacher', async () => {
    await seedTeacher('admin-uid', { isAdmin: true });
    await seedTeacher('teacher-2', { isAdmin: false });
    await assertSucceeds(updateDoc(doc(authed('admin-uid'), 'teachers/teacher-2'),
        { isAdmin: true }));
});

// READ boundary (self-or-admin). The pre-fix rule (`read: if request.auth
// != null`) let any authed account — including the anonymous session every
// student opens — read every teacher doc, exposing all teacher emails to a
// trivial collection query. `get` is now self-or-admin, `list` admin-only.

test('teachers: a teacher CAN read (get) their OWN doc', async () => {
    await seedTeacher('teacher-1', { activated: true, email: 'a@school.gr' });
    await assertSucceeds(getDoc(doc(authed('teacher-1'), 'teachers/teacher-1')));
});

test('teachers: a teacher CANNOT read (get) another teacher\'s doc', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await seedTeacher('teacher-2', { activated: true, email: 'secret@school.gr' });
    await assertFails(getDoc(doc(authed('teacher-1'), 'teachers/teacher-2')));
});

test('teachers: an anonymous student CANNOT read a teacher doc (email leak)', async () => {
    await seedTeacher('teacher-2', { activated: true, email: 'secret@school.gr' });
    await assertFails(getDoc(doc(authed('anon-student'), 'teachers/teacher-2')));
});

test('teachers: a non-admin CANNOT list/enumerate the teacher roster', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await seedTeacher('teacher-2', { activated: true, email: 'secret@school.gr' });
    await assertFails(getDocs(query(collection(authed('teacher-1'), 'teachers'),
        where('activated', '==', true))));
});

test('teachers: an anonymous student CANNOT list/enumerate the teacher roster', async () => {
    await seedTeacher('teacher-2', { activated: true, email: 'secret@school.gr' });
    await assertFails(getDocs(query(collection(authed('anon-student'), 'teachers'),
        where('activated', '==', true))));
});

test('teachers: a verified admin CAN list the teacher roster', async () => {
    await seedTeacher('admin-uid', { isAdmin: true, activated: true });
    await seedTeacher('teacher-2', { activated: true, email: 'secret@school.gr' });
    await assertSucceeds(getDocs(query(collection(authed('admin-uid'), 'teachers'),
        where('activated', '==', true))));
});

test('teachers: a verified admin CAN read (get) any teacher doc', async () => {
    await seedTeacher('admin-uid', { isAdmin: true });
    await seedTeacher('teacher-2', { activated: true, email: 'secret@school.gr' });
    await assertSucceeds(getDoc(doc(authed('admin-uid'), 'teachers/teacher-2')));
});

// =====================================================================
// classSessions — class-level scenario/timer/lock state. Written ONLY by
// the authenticated teacher console; students only read. Gated to real
// teachers so an anonymous student can't rewrite a class's session state.
// =====================================================================

test('classSessions: authed non-teacher (student) CANNOT write', async () => {
    await assertFails(setDoc(doc(authed('student-uid'), 'classSessions/sess-1'),
        { classCode: 'MARS-ABCD', locked: true }));
});

test('classSessions: real teacher CAN write, any authed client CAN read', async () => {
    await seedTeacher('teacher-1', { activated: true });
    // The doc must now claim its author. The hub has always written
    // teacherId; the fixture simply did not, and the rule that stops one
    // teacher ending another's live class requires it.
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'classSessions/sess-1'),
        { classCode: 'MARS-ABCD', locked: false, teacherId: 'teacher-1' }));
    await assertSucceeds(getDoc(doc(authed('student-uid'), 'classSessions/sess-1')));
});

// A LIST must name what it is looking for: it returned every teacher's class
// sessions, join codes included, to any signed-in (anonymous) account.
async function seedClassSessions() {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'classSessions/a1'), { classCode: 'MARS-AAAA', classId: 'C01', className: 'HVAC 1', teacherId: 'teacher-a', state: 'active' });
        await setDoc(doc(db, 'classSessions/b1'), { classCode: 'MARS-BBBB', classId: 'C01', className: 'Tourism', teacherId: 'teacher-b', state: 'active' });
        await setDoc(doc(db, 'classSessions/a0'), { classCode: 'MARS-AAA0', classId: 'C00', className: 'Default Class', teacherId: 'teacher-a', state: 'active' });
    });
}

test('classSessions: a student cannot list every class session', async () => {
    await seedClassSessions();
    await assertFails(getDocs(collection(authed('student-uid'), 'classSessions')));
    // Class ids are C01, C02, ... on every teacher's device: by id alone is everyone's.
    await assertFails(getDocs(query(collection(authed('student-uid'), 'classSessions'), where('classId', '==', 'C01'))));
    // Nor every teacher's sandbox.
    await assertFails(getDocs(query(collection(authed('student-uid'), 'classSessions'), where('className', '==', 'Default Class'))));
    // Nor signed out.
    await assertFails(getDocs(query(collection(unauth(), 'classSessions'), where('classCode', '==', 'MARS-AAAA'))));
});

test('classSessions: the student app\'s three queries still work', async () => {
    await seedClassSessions();
    const db = authed('student-uid');
    // Joining by the code the teacher hands out (session-join.js).
    const byCode = await assertSucceeds(getDocs(query(collection(db, 'classSessions'), where('classCode', '==', 'MARS-AAAA'), limit(1))));
    assert.equal(byCode.size, 1);
    // Following the live session of the team's teacher (app.js _subscribeLiveSession).
    const byClass = await assertSucceeds(getDocs(query(collection(db, 'classSessions'),
        where('classId', '==', 'C01'), where('teacherId', '==', 'teacher-a'))));
    assert.deepEqual(byClass.docs.map((d) => d.id), ['a1']);
    const sandbox = await assertSucceeds(getDocs(query(collection(db, 'classSessions'),
        where('className', '==', 'Default Class'), where('teacherId', '==', 'teacher-a'))));
    assert.deepEqual(sandbox.docs.map((d) => d.id), ['a0']);
});

test('classSessions: a teacher lists their own sessions; an admin lists any', async () => {
    await seedClassSessions();
    await seedTeacher('teacher-a');
    await assertSucceeds(getDocs(query(collection(authed('teacher-a'), 'classSessions'),
        where('teacherId', '==', 'teacher-a'), where('state', 'in', ['active', 'locked']))));
    await assertFails(getDocs(query(collection(authed('teacher-a'), 'classSessions'),
        where('teacherId', '==', 'teacher-b'), where('state', 'in', ['active', 'locked']))));
    await assertFails(getDocs(collection(authed('teacher-a'), 'classSessions')));
    await testEnv.withSecurityRulesDisabled((ctx) =>
        setDoc(doc(ctx.firestore(), 'teachers/admin-uid'), { activated: true, isAdmin: true }));
    await assertSucceeds(getDocs(collection(authed('admin-uid'), 'classSessions')));
});

// classSessions ownership. The hub's prior-session sweep used to end
// any ACTIVE session sharing a classId, and classroom pseudo-ids are
// allocated DEVICE-LOCALLY, so two teachers' first classes are both C01. The
// client sweep is scoped by teacherId now; the rules tested below are the
// database-level backstop, so even a mis-scoped query is rejected.

test('classSessions: a teacher CANNOT create a session claiming another teacher', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await assertFails(setDoc(doc(authed('teacher-1'), 'classSessions/sess-forge'),
        { classCode: 'MARS-ABCD', teacherId: 'teacher-2' }));
});

test('classSessions: a teacher CANNOT end another teacher\'s live session', async () => {
    // The finding, at the database.
    await seedTeacher('teacher-1', { activated: true });
    await seedTeacher('teacher-2', { activated: true });
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'classSessions/sess-a'),
        { classCode: 'MARS-ABCD', classId: 'C01', state: 'ACTIVE', teacherId: 'teacher-1' }));
    await assertFails(updateDoc(doc(authed('teacher-2'), 'classSessions/sess-a'),
        { state: 'ENDED', endedReason: 'superseded' }));
});

test('classSessions: the owner CAN end their own session', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'classSessions/sess-own'),
        { classCode: 'MARS-ABCD', classId: 'C01', state: 'ACTIVE', teacherId: 'teacher-1' }));
    await assertSucceeds(updateDoc(doc(authed('teacher-1'), 'classSessions/sess-own'),
        { state: 'ENDED', endedReason: 'superseded' }));
});

test('classSessions: ownership cannot be reassigned to a third party', async () => {
    // Otherwise a teacher takes the session over in one write and ends it in
    // the next.
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'classSessions/sess-own2'),
        { classCode: 'MARS-ABCD', state: 'ACTIVE', teacherId: 'teacher-1' }));
    await assertFails(updateDoc(doc(authed('teacher-1'), 'classSessions/sess-own2'),
        { teacherId: 'teacher-3' }));
});

test('classSessions: a teacher CANNOT delete another teacher\'s session', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await seedTeacher('teacher-2', { activated: true });
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'classSessions/sess-del'),
        { classCode: 'MARS-ABCD', state: 'ACTIVE', teacherId: 'teacher-1' }));
    await assertFails(deleteDoc(doc(authed('teacher-2'), 'classSessions/sess-del')));
});

test('classSessions: a legacy doc with no teacherId stays writable', async () => {
    // Deliberate. The field has been written since the collection existed, so
    // the escape covers hand-made fixtures rather than real sessions — and refusing
    // them would strand a class nobody could end.
    await seedTeacher('teacher-1', { activated: true });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'classSessions/sess-legacy'),
            { classCode: 'MARS-OLD', state: 'ACTIVE' });
    });
    await assertSucceeds(updateDoc(doc(authed('teacher-1'), 'classSessions/sess-legacy'),
        { state: 'ENDED' }));
});

// =====================================================================
// gradingDecisions — teacher overlay on writing-submission events.
// Gated to real teachers: the previous `auth != null` let any anonymous
// student write their own grade.
// =====================================================================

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

test('gradingDecisions: authed non-teacher (student) CANNOT write', async () => {
    await assertFails(setDoc(doc(authed('student-uid'), 'gradingDecisions/evt-1'),
        { score: 100, gradedBy: 'me' }));
});

test('gradingDecisions: real teacher CAN write', async () => {
    // Stamped with their own uid, as the hub writes it: create requires it.
    // The ownership matrix is in grading-teacher-scope.test.mjs.
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'gradingDecisions/evt-1'),
        { score: 8, gradedBy: 'teacher-1', teacherUid: 'teacher-1' }));
});

test('an anonymous student CANNOT read anyone\'s grades', async () => {
    // The finding. Read was `request.auth != null`, which is world-readable in
    // practice — every student device could pull every team's grades, the
    // teacher's free-text feedback, and the rubric decisions behind them.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'gradingDecisions/evt-1'),
            { score: 3, feedback: 'Weak collaboration from the whole team.' });
    });
    await assertFails(getDoc(doc(anonymous(), 'gradingDecisions/evt-1')));
});

test('a non-teacher account cannot read them either', async () => {
    // `request.auth != null` would not have closed the leak — the students ARE
    // authenticated. Neither would "not anonymous": a signed-up account that
    // no admin has approved is not staff.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'gradingDecisions/evt-1'), { score: 3 });
    });
    await assertFails(getDoc(doc(authed('random-account'), 'gradingDecisions/evt-1')));
});

test('a real teacher CAN still read them', async () => {
    // The half that must not break: hub.html and the analytics dashboard are
    // the teacher readers, and both are teacher surfaces. A teacher reads the
    // decisions stamped with their own uid.
    await seedTeacher('teacher-1', { activated: true });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'gradingDecisions/evt-1'),
            { score: 8, teacherUid: 'teacher-1' });
    });
    await assertSucceeds(getDoc(doc(authed('teacher-1'), 'gradingDecisions/evt-1')));
});

test('an UNACTIVATED teacher cannot read them', async () => {
    // isTeacher() requires activation. A registered-but-unapproved account is
    // exactly the state the activation PIN exists to gate. Stamped with their
    // own uid, so activation is the only thing that refuses it.
    await seedTeacher('pending-teacher', { activated: false });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'gradingDecisions/evt-1'),
            { score: 8, teacherUid: 'pending-teacher' });
    });
    await assertFails(getDoc(doc(authed('pending-teacher'), 'gradingDecisions/evt-1')));
});

// =====================================================================
// settings / aggregates / session_flags — teacher-console-only writes.
// All three are written only from hub.html (the student app never writes them);
// `settings` is world-readable app config, so an anonymous student write
// would poison config / research-condition assignment for the whole cohort.
// EXCEPTION: settings/conditionAssignments (the research-arm pin, which
// also carries the assigning teacher's email) is teacher-only readable —
// students learn their arm exclusively via their team doc.
// =====================================================================

test('settings: world-readable (general config), but authed non-teacher (student) CANNOT write', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'settings/classes'), { classes: [] });
    });
    await assertSucceeds(getDoc(doc(unauth(), 'settings/classes')));
    await assertFails(setDoc(doc(authed('student-uid'), 'settings/conditionAssignments'),
        { assignments: { teamA: 'evil' } }));
});

test('settings/conditionAssignments: the research-arm pin is teacher-only readable', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'settings/conditionAssignments'),
            { assignments: { 'Class A': { condition: 'PAPER_ASYMMETRIC' } }, updatedBy: 'teacher@school.gr' });
    });
    await assertFails(getDoc(doc(unauth(), 'settings/conditionAssignments')));
    await assertFails(getDoc(doc(authed('student-uid'), 'settings/conditionAssignments')));
    await assertSucceeds(getDoc(doc(authed('teacher-1'), 'settings/conditionAssignments')));
});

test('settings: real teacher CAN write', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'settings/conditionAssignments'),
        { assignments: {}, updatedBy: 'teacher-1' }));
});

test('classes (legacy): teacher-only writable, readable by any authed client', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await assertFails(setDoc(doc(authed('student-uid'), 'classes/class-1'),
        { name: 'Poisoned Class' }));
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'classes/class-1'),
        { name: 'Real Class' }));
    await assertSucceeds(getDoc(doc(authed('student-uid'), 'classes/class-1')));
});

test('aggregates: authed non-teacher (student) CANNOT write', async () => {
    await assertFails(setDoc(doc(authed('student-uid'), 'aggregates/global'),
        { totalSessions: 9999 }));
});

test('aggregates: real teacher CAN write', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'aggregates/global'),
        { totalSessions: 12 }));
});

test('session_flags: authed non-teacher (student) CANNOT write', async () => {
    await assertFails(setDoc(doc(authed('student-uid'), 'session_flags/sess-1'),
        { flagged: true }));
});

test('session_flags: real teacher CAN write', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'session_flags/sess-1'),
        { flagged: true, by: 'teacher-1' }));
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
    // Not by a non-member: force-finalizing another team's report was open.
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
    // The retired "ask-revise" breadth (status/pendingUntilMs) was never
    // implemented by any client — and it was a week-lock bypass: flip
    // final→pending through the control branch, then rewrite the content
    // through the resubmit branch, which only checks the CURRENT status.
    // Both the two-field flip and a bare status flip are now refused; the
    // control branch accepts only a diff that lands on 'final'.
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
    // The test used to assert the open delete as intended
    // ("re-entry clears a stale draft"), which is the shape to guard
    // against: a test locking in a vulnerability. Rewritten rather than deleted,
    // because its subject — what may destroy a team's live draft — is still
    // exactly the right thing to pin.
    //
    // No path in the client deletes a teamDraft; the re-entry the old comment
    // described was never implemented. So `allow delete: if true` let any
    // anonymous client erase any team's in-progress work, and the shape
    // validator could not stop it: a delete has no incoming document.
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

// =====================================================================
// teamSeats — the Recorder's seat (js/recorder-seat.js, seam RECORDER-SEAT).
// One record per team and scenario: `firstAt` and each role's last check-in
// are the server's time; a station's seat, `seats.<n>`, is written once by a
// teammate and only when the record shows the Recorder's silence by the
// server's clock (90 s since the Recorder's last check-in, or since
// `firstAt` when the Recorder never checked in).
// =====================================================================

const SEAT_ID = 'T025__tourism-01';
const SEAT_BASE = { teamId: 'T025', scenarioId: 'tourism-01' };
async function seedSeat(data) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `teamSeats/${SEAT_ID}`), { ...SEAT_BASE, ...data });
    });
}
async function ago(seconds) {
    const { Timestamp } = await import('firebase/firestore');
    return Timestamp.fromMillis(Date.now() - seconds * 1000);
}
function seatAt(role, reason) {
    return { role, reason, at: serverTimestamp() };
}

test('teamSeats: a rostered teammate opens the record with the server\'s time, others check in, the team reads it', async () => {
    await seedTeam('T025');
    await assertSucceeds(setDoc(doc(teammate('critic-uid'), `teamSeats/${SEAT_ID}`),
        { ...SEAT_BASE, firstAt: serverTimestamp(), beats: { critic: serverTimestamp() } }));
    await assertSucceeds(setDoc(doc(teammate(), `teamSeats/${SEAT_ID}`),
        { beats: { recorder: serverTimestamp() } }, { merge: true }));
    // Two roles of a paired seat in one write.
    await assertSucceeds(setDoc(doc(teammate('pair-uid'), `teamSeats/${SEAT_ID}`),
        { beats: { navigator: serverTimestamp(), narrator: serverTimestamp() } }, { merge: true }));
    const snap = await getDoc(doc(teammate(), `teamSeats/${SEAT_ID}`));
    assert.deepEqual(Object.keys(snap.data().beats).sort(), ['critic', 'narrator', 'navigator', 'recorder']);
    await assertFails(getDoc(doc(outsider(), `teamSeats/${SEAT_ID}`)));
    await assertFails(getDoc(doc(unauth(), `teamSeats/${SEAT_ID}`)));
});

test('teamSeats: no time of the device\'s own, no unknown role or field, no other team, no change to the record\'s first time', async () => {
    await seedTeam('T025');
    const { Timestamp } = await import('firebase/firestore');
    const ref = (who = teammate()) => doc(who, `teamSeats/${SEAT_ID}`);
    // Opening the record: firstAt and the check-in are the server's time.
    await assertFails(setDoc(ref(), { ...SEAT_BASE, firstAt: Timestamp.fromMillis(Date.now() - 3600 * 1000), beats: { critic: serverTimestamp() } }));
    await assertFails(setDoc(ref(), { ...SEAT_BASE, beats: { critic: serverTimestamp() } }));
    await assertFails(setDoc(ref(), { ...SEAT_BASE, firstAt: serverTimestamp(), beats: { critic: Date.now() } }));
    // No seat can come with the record itself: nobody has been quiet yet.
    await assertFails(setDoc(ref(), { ...SEAT_BASE, firstAt: serverTimestamp(), beats: { critic: serverTimestamp() },
        seats: { 0: seatAt('critic', 'absent') }, newSeat: '0' }));
    await assertSucceeds(setDoc(ref(), { ...SEAT_BASE, firstAt: serverTimestamp(), beats: { critic: serverTimestamp() } }));
    await assertFails(setDoc(ref(), { beats: { recorder: Timestamp.fromMillis(Date.now() + 3600 * 1000) } }, { merge: true }));
    await assertFails(setDoc(ref(), { beats: { teacher: serverTimestamp() } }, { merge: true }));
    await assertFails(setDoc(ref(), { beats: { critic: serverTimestamp() }, evil: 1 }, { merge: true }));
    await assertFails(setDoc(ref(), { firstAt: serverTimestamp() }, { merge: true }));
    await assertFails(setDoc(ref(), { scenarioId: 'hvac-01' }, { merge: true }));
    await assertFails(updateDoc(ref(), { 'beats.critic': deleteField() }));
    // Off the roster, or for another team's record.
    await assertFails(setDoc(ref(outsider()), { beats: { critic: serverTimestamp() } }, { merge: true }));
    await assertFails(setDoc(doc(teammate(), 'teamSeats/T999__tourism-01'),
        { teamId: 'T025', scenarioId: 'tourism-01', firstAt: serverTimestamp(), beats: { critic: serverTimestamp() } }));
});

test('teamSeats: a station\'s seat passes only after the Recorder\'s 90 s of silence, by the server\'s clock', async () => {
    await seedTeam('T025');
    const ref = doc(teammate('critic-uid'), `teamSeats/${SEAT_ID}`);
    // The Recorder checked in 30 s ago: too soon, for any reason.
    await seedSeat({ firstAt: await ago(600), beats: { recorder: await ago(30), critic: await ago(5) } });
    await assertFails(updateDoc(ref, { 'seats.1': seatAt('critic', 'silent'), newSeat: '1' }));
    await assertFails(updateDoc(ref, { 'seats.1': seatAt('critic', 'absent'), newSeat: '1' }));
    // The Recorder never checked in and the scenario opened 30 s ago: too soon.
    await seedSeat({ firstAt: await ago(30), beats: { critic: await ago(5) } });
    await assertFails(updateDoc(ref, { 'seats.0': seatAt('critic', 'absent'), newSeat: '0' }));
    // ... and 120 s ago: the seat passes, as 'absent' only.
    await seedSeat({ firstAt: await ago(120), beats: { critic: await ago(5) } });
    await assertFails(updateDoc(ref, { 'seats.0': seatAt('critic', 'silent'), newSeat: '0' }));
    await assertSucceeds(updateDoc(ref, { 'seats.0': seatAt('critic', 'absent'), newSeat: '0' }));
    // The Recorder quiet for 120 s: 'silent' only.
    await seedSeat({ firstAt: await ago(600), beats: { recorder: await ago(120), critic: await ago(5) } });
    await assertFails(updateDoc(ref, { 'seats.2': seatAt('critic', 'absent'), newSeat: '2' }));
    await assertSucceeds(updateDoc(ref, { 'seats.2': seatAt('critic', 'silent'), newSeat: '2' }));
});

test('teamSeats: a station\'s seat is written once, to a teammate\'s role, at the server\'s time, and never moves', async () => {
    await seedTeam('T025');
    const ref = doc(teammate('critic-uid'), `teamSeats/${SEAT_ID}`);
    await seedSeat({ firstAt: await ago(900), beats: { recorder: await ago(300), critic: await ago(5) } });
    // Never to the Recorder's own role, another reason, a time of the device's own,
    // an unknown key, a station the write does not name, or two stations at once.
    await assertFails(updateDoc(ref, { 'seats.1': seatAt('recorder', 'silent'), newSeat: '1' }));
    await assertFails(updateDoc(ref, { 'seats.1': seatAt('critic', 'bored'), newSeat: '1' }));
    await assertFails(updateDoc(ref, { 'seats.1': { role: 'critic', reason: 'silent', at: Date.now() }, newSeat: '1' }));
    await assertFails(updateDoc(ref, { 'seats.1': { ...seatAt('critic', 'silent'), note: 'x' }, newSeat: '1' }));
    await assertFails(updateDoc(ref, { 'seats.1': seatAt('critic', 'silent') }));
    await assertFails(updateDoc(ref, { 'seats.1': seatAt('critic', 'silent'), newSeat: '2' }));
    await assertFails(updateDoc(ref, { 'seats.1': seatAt('critic', 'silent'), 'seats.2': seatAt('critic', 'silent'), newSeat: '1' }));
    await assertFails(updateDoc(ref, { newSeat: '3' }));
    await assertSucceeds(updateDoc(ref, { 'seats.1': seatAt('critic', 'silent'), newSeat: '1' }));
    // Once in, it stays: not moved, not removed, not written again.
    await assertFails(updateDoc(ref, { 'seats.1': seatAt('narrator', 'silent'), newSeat: '1' }));
    await assertFails(updateDoc(ref, { 'seats.1': deleteField() }));
    await assertFails(updateDoc(ref, { seats: {} }));
    // Check-ins carry on, and the next station's seat can pass too.
    await assertSucceeds(setDoc(doc(teammate(), `teamSeats/${SEAT_ID}`), { beats: { navigator: serverTimestamp() } }, { merge: true }));
    await assertSucceeds(updateDoc(ref, { 'seats.2': seatAt('narrator', 'silent'), newSeat: '2' }));
    const snap = await getDoc(ref);
    assert.deepEqual(Object.keys(snap.data().seats).sort(), ['1', '2']);
    assert.equal(snap.data().seats['1'].role, 'critic');
    // The Recorder back: no seat passes while they check in.
    await assertSucceeds(setDoc(doc(teammate(), `teamSeats/${SEAT_ID}`), { beats: { recorder: serverTimestamp() } }, { merge: true }));
    await assertFails(updateDoc(ref, { 'seats.3': seatAt('critic', 'silent'), newSeat: '3' }));
});

test('teamSeats: delete is the team staff\'s only', async () => {
    await seedTeam('T025');
    await seedSeat({ firstAt: await ago(60), beats: { critic: await ago(5) } });
    await assertFails(deleteDoc(doc(teammate(), `teamSeats/${SEAT_ID}`)));
    await assertFails(deleteDoc(doc(unauth(), `teamSeats/${SEAT_ID}`)));
});

test('teamDecisions: delete is CLOSED — same reasoning as teamDrafts', async () => {
    // The old comment credited the sandbox reset; that reset
    // clears `classSessions` and has never touched teamDecisions.
    await seedDecision();
    await assertFails(deleteDoc(doc(unauth(), `teamDecisions/${TDEC_ID}`)));
    await assertFails(deleteDoc(doc(authed('any-student'), `teamDecisions/${TDEC_ID}`)));
});

// =====================================================================
// Teacher/admin-managed collections that the student app never writes:
// diagnosticQuizzes (templates), learnerProfiles (teacher-set CEFR),
// schools (staff records). Write is gated to real teachers so an anonymous
// student can't poison templates, overwrite a learner's CEFR profile, or
// forge school records. Read behaviour is unchanged.
// =====================================================================

test('diagnosticQuizzes: public read, but authed non-teacher (student) CANNOT write', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'diagnosticQuizzes/q1'), { title: 'A2 check' });
    });
    await assertSucceeds(getDoc(doc(unauth(), 'diagnosticQuizzes/q1'))); // public read
    await assertFails(setDoc(doc(authed('student-uid'), 'diagnosticQuizzes/q1'),
        { title: 'poisoned' }));
});

test('diagnosticQuizzes: real teacher CAN write', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'diagnosticQuizzes/q1'),
        { title: 'A2 check', items: [] }));
});

test('learnerProfiles: authed non-teacher (student) CANNOT overwrite a CEFR profile', async () => {
    await assertFails(setDoc(doc(authed('student-uid'), 'learnerProfiles/a__example.com'),
        { cefrLevel: 'C2' }));
});

test('learnerProfiles: real teacher CAN write a CEFR profile', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'learnerProfiles/a__example.com'),
        { cefrLevel: 'B1', email: 'a@example.com' }));
});

test('schools: authed non-teacher (student) CANNOT write', async () => {
    await assertFails(setDoc(doc(authed('student-uid'), 'schools/sch1'),
        { name: 'Fake School' }));
});

test('schools: real teacher CAN write', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'schools/sch1'),
        { name: 'Demo School' }));
});

// =====================================================================
// roleRotationHistory — weekly role claims. One doc per team+week
// ({teamId}_w{week}) holding a `roles` map (role → studentId), written by
// the student app's claim transaction (app.js _claimRole). Students may
// create claim docs and add/release entries; an EXISTING role's holder must
// never be rewritable by a student — that is the server-side guard behind
// the client-side claim race (two students picking the same role
// simultaneously). Teachers may reassign or delete for corrections.
// =====================================================================

// Seed a claim doc (rules-disabled) with the given roles map.
async function seedRoleClaims(docId, roles) {
    await seedTeam('T001');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `roleRotationHistory/${docId}`),
            { teamId: 'T001', week: 1, roles });
    });
}

test('roleRotationHistory: unauth CANNOT read or write claims', async () => {
    await seedRoleClaims('T001_w1', { navigator: 'S001' });
    await assertFails(getDoc(doc(unauth(), 'roleRotationHistory/T001_w1')));
    await assertFails(setDoc(doc(unauth(), 'roleRotationHistory/T001_w2'),
        { teamId: 'T001', week: 2, roles: { navigator: 'S001' } }));
});

test('roleRotationHistory: a rostered student CAN read and create a week claim doc', async () => {
    await seedTeam('T001');
    // The claim transaction reads the doc before it exists.
    await assertSucceeds(getDoc(doc(teammate('stu-1'), 'roleRotationHistory/T001_w1')));
    await assertSucceeds(setDoc(doc(teammate('stu-1'), 'roleRotationHistory/T001_w1'),
        { teamId: 'T001', week: 1, roles: { navigator: 'S001' } }));
    await assertSucceeds(getDoc(doc(teammate('stu-2'), 'roleRotationHistory/T001_w1')));
    await assertSucceeds(getDocs(query(collection(teammate('stu-2'), 'roleRotationHistory'),
        where('teamId', '==', 'T001'))));
});

test('roleRotationHistory: an anonymous session or a non-member can neither read nor claim', async () => {
    // read and create were `request.auth != null`: any anonymous session could
    // list every team's role → S### map.
    await seedRoleClaims('T001_w1', { navigator: 'S001' });
    await assertFails(getDoc(doc(anonymous('anon-x'), 'roleRotationHistory/T001_w1')));
    await assertFails(getDocs(collection(anonymous('anon-x'), 'roleRotationHistory')));
    await assertFails(getDoc(doc(outsider(), 'roleRotationHistory/T001_w1')));
    await assertFails(setDoc(doc(outsider(), 'roleRotationHistory/T001_w2'),
        { teamId: 'T001', week: 2, roles: { navigator: 'S009' } }));
    // Nor plant a claim doc under another team's id.
    await assertFails(setDoc(doc(teammate(), 'roleRotationHistory/T002_w2'),
        { teamId: 'T001', week: 2, roles: { navigator: 'S001' } }));
});

test('roleRotationHistory: student CAN add a claim for a FREE role to an existing doc', async () => {
    await seedRoleClaims('T001_w1', { navigator: 'S001' });
    await assertSucceeds(updateDoc(doc(teammate('stu-2'), 'roleRotationHistory/T001_w1'),
        { teamId: 'T001', week: 1, roles: { navigator: 'S001', recorder: 'S002' } }));
});

test('roleRotationHistory: student CANNOT overwrite a role a teammate already holds', async () => {
    await seedRoleClaims('T001_w1', { navigator: 'S001' });
    // Reassigning the claimed role to a different holder must be rejected…
    await assertFails(updateDoc(doc(authed('stu-2'), 'roleRotationHistory/T001_w1'),
        { teamId: 'T001', week: 1, roles: { navigator: 'S002' } }));
    // …including via a full-document overwrite (setDoc on an existing doc).
    await assertFails(setDoc(doc(authed('stu-2'), 'roleRotationHistory/T001_w1'),
        { teamId: 'T001', week: 1, roles: { navigator: 'S002' } }));
});

test('roleRotationHistory: student CAN release their own role and claim another (the client claim transaction shape)', async () => {
    await seedRoleClaims('T001_w1', { navigator: 'S002', recorder: 'S001' });
    // S002 switches navigator → narrator: their old entry is REMOVED and a
    // new one ADDED; no existing key changes value, so the write passes.
    await assertSucceeds(updateDoc(doc(teammate('stu-2'), 'roleRotationHistory/T001_w1'),
        { teamId: 'T001', week: 1, roles: { recorder: 'S001', narrator: 'S002' } }));
});

test('roleRotationHistory: student CANNOT delete a claim doc, teacher CAN', async () => {
    await seedRoleClaims('T001_w1', { navigator: 'S001' });
    await assertFails(deleteDoc(doc(authed('stu-1'), 'roleRotationHistory/T001_w1')));
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(deleteDoc(doc(authed('teacher-1'), 'roleRotationHistory/T001_w1')));
});

test('roleRotationHistory: real teacher CAN reassign an existing claim (correction path)', async () => {
    await seedRoleClaims('T001_w1', { navigator: 'S001' });
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(updateDoc(doc(authed('teacher-1'), 'roleRotationHistory/T001_w1'),
        { roles: { navigator: 'S003' } }));
});

// =====================================================================
// teams — the roster is the trust anchor for student auto-placement.
// The student app keeps a LIVE onSnapshot on
//   where('roster', 'array-contains', <own token email>)
// (app.js _armRosterWatch) so the Team Setup screen flips the moment the
// teacher assigns the student. Rules authorise that query because every
// matching doc carries the student's lowercased token email in its roster;
// any broader read would return a doc whose roster lacks it → denied.
// The tests below pin the contract the listener depends on: own-email query
// allowed (with and without the legacy limit(5)), other-email and
// email-less (anonymous) queries denied, teachers read everything.
// =====================================================================

const ROSTERED_EMAIL = 'maria@school.gr';

async function seedTeams() {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'teams/team-1'), {
            id: 'team-1', code: 'MARS-AB12-T1', name: 'Team 1', classId: 'C01',
            roster: [ROSTERED_EMAIL], members: [], captainId: null, isActive: true,
        });
        await setDoc(doc(db, 'teams/team-2'), {
            id: 'team-2', code: 'MARS-AB12-T2', name: 'Team 2', classId: 'C01',
            roster: ['nikos@school.gr'], members: [], captainId: null, isActive: true,
        });
    });
}

test('teams: rostered student CAN run the roster auto-placement query on their OWN email (the live listener shape)', async () => {
    await seedTeams();
    const snap = await assertSucceeds(getDocs(query(
        collection(authedEmail('maria-uid', ROSTERED_EMAIL), 'teams'),
        where('roster', 'array-contains', ROSTERED_EMAIL)
    )));
    assert.equal(snap.size, 1);
    assert.equal(snap.docs[0].id, 'team-1');
});

test('teams: the same own-email query WITH limit(5) (legacy one-shot shape) also succeeds', async () => {
    await seedTeams();
    const snap = await assertSucceeds(getDocs(query(
        collection(authedEmail('maria-uid', ROSTERED_EMAIL), 'teams'),
        where('roster', 'array-contains', ROSTERED_EMAIL),
        limit(5)
    )));
    assert.equal(snap.size, 1);
    assert.equal(snap.docs[0].id, 'team-1');
});

test('teams: a student CANNOT run the roster query on ANOTHER student\'s email', async () => {
    await seedTeams();
    await assertFails(getDocs(query(
        collection(authedEmail('maria-uid', ROSTERED_EMAIL), 'teams'),
        where('roster', 'array-contains', 'nikos@school.gr')
    )));
});

test('teams: an anonymous session (no email token) CANNOT run the roster query', async () => {
    await seedTeams();
    // Students who signed in anonymously carry no token email — the rule's
    // token.email != null check keeps them (and roster scraping) out.
    await assertFails(getDocs(query(
        collection(authed('anon-student-uid'), 'teams'),
        where('roster', 'array-contains', ROSTERED_EMAIL)
    )));
});

test('teams: an unauthenticated client CANNOT run the roster query', async () => {
    await seedTeams();
    await assertFails(getDocs(query(
        collection(unauth(), 'teams'),
        where('roster', 'array-contains', ROSTERED_EMAIL)
    )));
});

test('teams: a rostered student CANNOT enumerate the whole collection', async () => {
    await seedTeams();
    await assertFails(getDocs(collection(authedEmail('maria-uid', ROSTERED_EMAIL), 'teams')));
});

test('teams: a teacher lists their OWN teams and legacy ones, not a colleague\'s', async () => {
    // Any teacher could read every team: names, rosters and e-mails of
    // every class's students, because the T### census read them all.
    await seedTeams();   // two legacy docs with no owner at all
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'teams/T101'), { id: 'T101', name: 'Mine', createdBy: 'teacher-1',
            roster: ['kid@school.gr'], members: [{ id: 'S001', name: 'Maria P.', email: 'kid@school.gr' }] });
        await setDoc(doc(db, 'teams/T102'), { id: 'T102', name: 'Theirs', createdBy: 'teacher-2',
            roster: ['other@school.gr'], members: [{ id: 'S002', name: 'Nikos K.', email: 'other@school.gr' }] });
        await setDoc(doc(db, 'teams/T103'), { id: 'T103', name: 'Legacy', createdBy: 'teacher', roster: [], members: [] });
    });
    await seedTeacher('teacher-1', { activated: true });
    const t = authed('teacher-1');
    await assertFails(getDocs(collection(t, 'teams')));
    const mine = await assertSucceeds(getDocs(query(collection(t, 'teams'), where('createdBy', '==', 'teacher-1'))));
    assert.deepEqual(mine.docs.map((d) => d.id), ['T101']);
    await assertSucceeds(getDocs(query(collection(t, 'teams'), where('createdBy', '==', 'teacher'))));
    await assertFails(getDocs(query(collection(t, 'teams'), where('createdBy', '==', 'teacher-2'))));
    // By id: own, legacy (with no owner at all, too) and a free id; never a colleague's.
    await assertSucceeds(getDoc(doc(t, 'teams/T101')));
    await assertSucceeds(getDoc(doc(t, 'teams/T103')));
    await assertSucceeds(getDoc(doc(t, 'teams/team-1')));
    await assertSucceeds(getDoc(doc(t, 'teams/T999')));
    await assertFails(getDoc(doc(t, 'teams/T102')));
    // An admin reads every team.
    await testEnv.withSecurityRulesDisabled((ctx) =>
        setDoc(doc(ctx.firestore(), 'teachers/admin-uid'), { activated: true, isAdmin: true }));
    await assertSucceeds(getDocs(collection(authed('admin-uid'), 'teams')));
});

test('teams: the T### census reads the id registry, which holds no names', async () => {
    // team-manager.js syncTeamCounterFromCloud counts pseudonymised_ids
    // team_T### docs instead of every team.
    await seedTeacher('teacher-1', { activated: true });
    await testEnv.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'pseudonymised_ids/team_T102'),
        { entityType: 'team', internalId: 'T102', pseudoId: 'T102' }));
    const reg = await assertSucceeds(getDocs(query(collection(authed('teacher-1'), 'pseudonymised_ids'),
        where('entityType', '==', 'team'))));
    assert.equal(reg.size, 1);
});

test('teams: the teacher roster write (full set merge, the assign path) is allowed for teachers only', async () => {
    await seedTeams();
    await seedTeacher('teacher-1', { activated: true });
    // The seeded team has no owner field; it sits in teacher-1's class C01.
    await testEnv.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'teacherClasses/teacher-1'),
        { ownerUid: 'teacher-1', classes: [{ name: 'B1', specId: 'C01' }] }));
    // TeamManager.syncToFirebase: set(..., { merge: true }) on the team doc.
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'teams/team-1'),
        { roster: [ROSTERED_EMAIL, 'nikos@school.gr'] }, { merge: true }));
    // A student (no teachers doc) must NOT be able to rewrite a roster —
    // it is the auto-placement trust anchor.
    await assertFails(setDoc(doc(authedEmail('maria-uid', ROSTERED_EMAIL), 'teams/team-1'),
        { roster: ['maria@school.gr', 'attacker@evil.com'] }, { merge: true }));
});

// =====================================================================
// students + deletedStudents — the teacher-removal tombstone interlock
// =====================================================================
// A teacher Remove (hub Students tab) batches a deletedStudents/{uid}
// tombstone with the students/{uid} delete. From then on the student's
// still-signed-in session must NOT be able to resurrect its record (the
// login page upserts students/{uid} on every auth-state resolution — the
// bug that made Remove look like a no-op), and the student client must be
// able to read its OWN tombstone to learn it was removed. Restore =
// teacher deletes the tombstone.
// =====================================================================

async function seedTombstone(uid, data = {}) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `deletedStudents/${uid}`), {
            uid, email: 'maria@school.gr', name: 'Maria', ...data,
        });
    });
}

test('students: a student CAN upsert their own record while NOT tombstoned (login-page upsert shape)', async () => {
    await assertSucceeds(setDoc(doc(authedEmail('maria-uid', 'maria@school.gr'), 'students/maria-uid'),
        { name: 'Maria', email: 'maria@school.gr', uid: 'maria-uid', role: 'student' }, { merge: true }));
});

test('students: a TOMBSTONED student CANNOT re-create their record (the resurrection bug)', async () => {
    await seedTombstone('maria-uid');
    await assertFails(setDoc(doc(authedEmail('maria-uid', 'maria@school.gr'), 'students/maria-uid'),
        { name: 'Maria', email: 'maria@school.gr', uid: 'maria-uid', role: 'student' }, { merge: true }));
});

test('students: teacher CAN delete a student record (the Remove path)', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'students/maria-uid'),
            { name: 'Maria', email: 'maria@school.gr', uid: 'maria-uid', teacherUids: [], lastSeen: new Date() });
    });
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(deleteDoc(doc(authed('teacher-1'), 'students/maria-uid')));
});

test('deletedStudents: teacher CAN create and delete a tombstone (Remove / Restore)', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'deletedStudents/maria-uid'),
        { uid: 'maria-uid', email: 'maria@school.gr', name: 'Maria', deletedBy: 'teacher-1' }));
    await assertSucceeds(deleteDoc(doc(authed('teacher-1'), 'deletedStudents/maria-uid')));
});

test('deletedStudents: teacher CAN re-tombstone an already-removed student (set-merge update — stale tab / 2nd teacher)', async () => {
    // hub Remove writes the tombstone with set(...,{merge:true}). Re-removing
    // an already-tombstoned student must be an idempotent UPDATE, not a create
    // the rule rejects — otherwise the whole Remove batch (incl. the students
    // delete) fails. The test pins the update permission the batch depends on.
    // The stale tab is the same teacher's: the students doc is already gone,
    // so the tombstone's own deletedBy decides who may re-write it.
    await seedTombstone('maria-uid', { deletedBy: 'teacher-1' });
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'deletedStudents/maria-uid'),
        { uid: 'maria-uid', email: 'maria@school.gr', name: 'Maria', deletedBy: 'teacher-1' },
        { merge: true }));
    // A second teacher cannot take over another teacher's removal (their hub
    // never lists a student whose doc is gone, so no real flow needs it).
    await seedTeacher('teacher-2', { activated: true });
    await assertFails(setDoc(doc(authed('teacher-2'), 'deletedStudents/maria-uid'),
        { uid: 'maria-uid', deletedBy: 'teacher-2' }, { merge: true }));
});

test('deletedStudents/students: a teacher removes only an owned or unclaimed student, never a teacher', async () => {
    // scripts/purge-auth-accounts.mjs deletes the Auth account behind every
    // tombstone, so a tombstone on a teacher's uid deleted that teacher's login.
    await seedTeacher('teacher-1', { activated: true });
    await seedTeacher('teacher-2', { activated: true });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'students/owned'), { uid: 'owned', teacherUids: ['teacher-1'] });
        await setDoc(doc(db, 'students/unclaimed'), { uid: 'unclaimed', teacherUids: [], lastSeen: new Date() });
        await setDoc(doc(db, 'students/theirs'), { uid: 'theirs', teacherUids: ['teacher-2'] });
    });
    const t1 = authed('teacher-1');
    await assertFails(setDoc(doc(t1, 'deletedStudents/teacher-2'), { uid: 'teacher-2', deletedBy: 'teacher-1' }));
    await assertFails(setDoc(doc(t1, 'deletedStudents/theirs'), { uid: 'theirs', deletedBy: 'teacher-1' }));
    await assertFails(deleteDoc(doc(t1, 'students/theirs')));
    // The hub's Remove batch, on an owned and on an unclaimed student.
    for (const uid of ['owned', 'unclaimed']) {
        const batch = writeBatch(t1);
        batch.set(doc(t1, `deletedStudents/${uid}`), { uid, deletedBy: 'teacher-1' }, { merge: true });
        batch.delete(doc(t1, `students/${uid}`));
        await assertSucceeds(batch.commit());
    }
    // Restore is the remover's; another teacher cannot undo it.
    await assertFails(deleteDoc(doc(authed('teacher-2'), 'deletedStudents/owned')));
    await assertSucceeds(deleteDoc(doc(t1, 'deletedStudents/owned')));
});

// ── A teacher may only write their OWN AR scene ────────────────────
//
// scenarioId and locationId are shipped constants shared by every teacher, so
// the old global id `cs__<scenarioId>__<locationId>` meant two teachers
// authoring the same built-in location wrote ONE document — and the Scene
// Builder saves with a full .set(). One publish silently replaced the other's
// image, hotspots and role gating; one unpublish deleted it.

function validScene(overrides = {}) {
    return {
        subjectId: 'hvac-refrigeration',
        scenarioId: 'week0-ministry-01',
        locationId: 'calibration_office',
        image: 'data:image/jpeg;base64,AAAA',
        hotspots: [],
        // Ownership is a FIELD now, not an id shape. The rule
        // requires the payload to name its author, so the stamp the Scene
        // Builder has always written is what the rules check.
        createdBy: 'teacher-1',
        ...overrides,
    };
}

test('customScenes: a teacher CAN write a scene keyed to their own uid', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await assertSucceeds(setDoc(
        doc(authed('teacher-1'), 'customScenes/cs__teacher-1__week0-ministry-01__calibration_office'),
        validScene()));
});

test('customScenes: a teacher CANNOT overwrite another teacher\'s scene', async () => {
    // The whole finding, as one assertion.
    await seedTeacher('teacher-2', { activated: true });
    await assertFails(setDoc(
        doc(authed('teacher-2'), 'customScenes/cs__teacher-1__week0-ministry-01__calibration_office'),
        validScene()));
});

test('customScenes: nor delete it', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(),
            'customScenes/cs__teacher-1__week0-ministry-01__calibration_office'), validScene());
    });
    await seedTeacher('teacher-2', { activated: true });
    await assertFails(deleteDoc(
        doc(authed('teacher-2'), 'customScenes/cs__teacher-1__week0-ministry-01__calibration_office')));
});

test('customScenes: a pre-fix global scene is removable by its AUTHOR only', async () => {
    // RE-PINNED. The test used to assert that any teacher could write and delete a
    // pre-fix global doc, so that a scene already in a class could still be
    // replaced or removed. The write half was wrong twice over: the Scene
    // Builder has no path that mints a legacy id any more, and permitting one
    // is what the shape test `!sceneId.matches('^cs__[^_]+__[^_]+__.*')` was
    // for — a test that an underscore in a scenario id or a uid defeats
    // outright (see the next case). Removal is the only legitimate legacy
    // operation, and it belongs to the author: the old doc was SHARED, so
    // "any teacher may delete it" is how a colleague's scene disappears.
    const LEGACY = 'customScenes/cs__week0-ministry-01__calibration_office';
    await seedTeacher('teacher-1', { activated: true });
    await seedTeacher('teacher-2', { activated: true });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), LEGACY), validScene({ createdBy: 'teacher-1' }));
    });
    // Nobody re-writes a legacy id, not even its author.
    await assertFails(setDoc(doc(authed('teacher-1'), LEGACY), validScene({ createdBy: 'teacher-1' })));
    // A bystander cannot delete someone else's pre-fix scene...
    await assertFails(deleteDoc(doc(authed('teacher-2'), LEGACY)));
    // ...but the author can still clean up their own.
    await assertSucceeds(deleteDoc(doc(authed('teacher-1'), LEGACY)));
});

test('customScenes: an underscore in the scenario id does not defeat ownership', async () => {
    // The replaced shape test read `!sceneId.matches('^cs__[^_]+__[^_]+__.*')`
    // and was meant to mean "no uid segment". It means "does not decompose into
    // four __-segments whose 2nd and 3rd are underscore-free" — so a scenario
    // id containing an underscore made a fully owner-keyed doc look legacy, and
    // teacher-2 could both write and delete teacher-1's scene. Location ids on
    // the project really do contain underscores (calibration_office).
    const VICTIM = 'customScenes/cs__teacher-1__week0_ministry__loc_1';
    await seedTeacher('teacher-1', { activated: true });
    await seedTeacher('teacher-2', { activated: true });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), VICTIM), validScene({ createdBy: 'teacher-1' }));
    });
    await assertFails(setDoc(doc(authed('teacher-2'), VICTIM), validScene({ createdBy: 'teacher-2' })));
    await assertFails(deleteDoc(doc(authed('teacher-2'), VICTIM)));
});

test('customScenes: an underscore in the OWNER uid does not defeat ownership either', async () => {
    // Same bypass from the other side — and reachable, because resolveOwnerUid
    // also reads the client-writable marsvet-active-class-session.teacherUid.
    const VICTIM = 'customScenes/cs__teacher_one__week0-ministry-01__loc_1';
    await seedTeacher('teacher-2', { activated: true });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), VICTIM), validScene({ createdBy: 'teacher_one' }));
    });
    await assertFails(setDoc(doc(authed('teacher-2'), VICTIM), validScene({ createdBy: 'teacher-2' })));
    await assertFails(deleteDoc(doc(authed('teacher-2'), VICTIM)));
});

test('customScenes: the payload must name its own author', async () => {
    // Ownership is enforced on the FIELD as well as the id, so a doc can never
    // carry a createdBy that disagrees with the id it lives under — that
    // mismatch is exactly what would make the delete rule ambiguous later.
    await seedTeacher('teacher-1', { activated: true });
    await assertFails(setDoc(
        doc(authed('teacher-1'), 'customScenes/cs__teacher-1__week0-ministry-01__calibration_office'),
        validScene({ createdBy: 'teacher-2' })));
    // And a payload with NO createdBy at all. Built by deletion rather than
    // `createdBy: undefined`, which the SDK refuses client-side before the
    // rules ever see it — the assertion would have passed without testing them.
    const anonymousScene = validScene();
    delete anonymousScene.createdBy;
    await assertFails(setDoc(
        doc(authed('teacher-1'), 'customScenes/cs__teacher-1__week0-ministry-01__calibration_office'),
        anonymousScene));
});

test('customScenes: students can still READ any scene', async () => {
    // Read is deliberately open — the student app loads the image and hotspot
    // layer pre-auth, exactly like customScenarios. Ownership governs writes.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(),
            'customScenes/cs__teacher-1__week0-ministry-01__calibration_office'), validScene());
    });
    await assertSucceeds(getDoc(doc(anonymous('student-1'),
        'customScenes/cs__teacher-1__week0-ministry-01__calibration_office')));
});

test('customScenes: the shape gate still applies to an owned write', async () => {
    // Ownership must not become a way past the size and shape limits.
    await seedTeacher('teacher-1', { activated: true });
    await assertFails(setDoc(
        doc(authed('teacher-1'), 'customScenes/cs__teacher-1__week0-ministry-01__calibration_office'),
        validScene({ hotspots: new Array(9).fill({ n: 1 }) })));
});

// ── The tombstone list is scoped to the removing teacher ───────────
//
// The tombstones carry the SAME real names and email addresses that made
// /students teacher-scoped, and the rule was a bare `if isTeacher()` while the
// hub listed them unfiltered. Every teacher's Students -> Removed tab showed
// every other teacher's removed students, with Restore and Purge offered.

test('deletedStudents: a teacher CAN list their own tombstones', async () => {
    await seedTombstone('maria-uid', { deletedBy: 'teacher-1' });
    await seedTeacher('teacher-1', { activated: true });
    const q = query(collection(authed('teacher-1'), 'deletedStudents'),
        where('deletedBy', '==', 'teacher-1'));
    const snap = await assertSucceeds(getDocs(q));
    assert.equal(snap.size, 1);
});

test('deletedStudents: a teacher CANNOT list another teacher\'s tombstones', async () => {
    await seedTombstone('maria-uid', { deletedBy: 'teacher-1' });
    await seedTeacher('teacher-2', { activated: true });
    // Even asking for them by name is refused — rules are not filters, so the
    // whole query fails rather than returning a filtered set.
    const q = query(collection(authed('teacher-2'), 'deletedStudents'),
        where('deletedBy', '==', 'teacher-1'));
    await assertFails(getDocs(q));
});

test('deletedStudents: an UNSCOPED list is refused', async () => {
    // The shape the hub used to issue. It must fail closed now, or the scoping
    // is decorative.
    await seedTombstone('maria-uid', { deletedBy: 'teacher-1' });
    await seedTeacher('teacher-2', { activated: true });
    await assertFails(getDocs(collection(authed('teacher-2'), 'deletedStudents')));
});

test('deletedStudents: a tombstone with no owner is not listable — and cannot exist', async () => {
    // deletedBy has been stamped since the initial commit, so there is no
    // unowned population. Pinned both ways: the rule refuses such a doc, and
    // (below) the writer still always stamps it. Note Firestore cannot match a
    // MISSING field against null, so a "legacy" query could never find one
    // regardless of what the rule allowed.
    await seedTombstone('legacy-uid');            // no deletedBy
    await seedTeacher('teacher-2', { activated: true });
    await assertFails(getDocs(collection(authed('teacher-2'), 'deletedStudents')));
});

test('deletedStudents: the Remove path still stamps deletedBy', async () => {
    // The scoping is only as good as the field it reads. If a future edit drops
    // deletedBy from the write, every new tombstone becomes invisible in the
    // Removed tab — the test is the one that would say so.
    const hub = readFileSync(resolve(here, '..', '..', 'ar-app/hub.html'), 'utf8');
    const at = hub.indexOf("batch.set(db.collection('deletedStudents')");
    assert.ok(at > 0, 'the Remove batch is still there');
    assert.match(hub.slice(at, at + 500), /deletedBy: \(firebase\.auth\(\)\.currentUser \|\| \{\}\)\.uid \|\| null/);
});

test('deletedStudents: the student\'s own get still works — sign-in blocking depends on it', async () => {
    await seedTombstone('maria-uid', { deletedBy: 'teacher-1' });
    await assertSucceeds(getDoc(doc(authedEmail('maria-uid', 'maria@school.gr'),
        'deletedStudents/maria-uid')));
});

test('deletedStudents: a student CAN read their OWN tombstone (how the client learns it was removed)', async () => {
    await seedTombstone('maria-uid');
    const snap = await assertSucceeds(getDoc(doc(authedEmail('maria-uid', 'maria@school.gr'), 'deletedStudents/maria-uid')));
    assert.equal(snap.exists(), true);
});

test('deletedStudents: a student CANNOT read ANOTHER student\'s tombstone or list the collection', async () => {
    await seedTombstone('maria-uid');
    await assertFails(getDoc(doc(authedEmail('nikos-uid', 'nikos@school.gr'), 'deletedStudents/maria-uid')));
    await assertFails(getDocs(collection(authedEmail('nikos-uid', 'nikos@school.gr'), 'deletedStudents')));
});

test('deletedStudents: a student CANNOT create or delete tombstones (no self-unblock, no griefing)', async () => {
    await seedTombstone('maria-uid');
    // The tombstoned student cannot delete their own tombstone…
    await assertFails(deleteDoc(doc(authedEmail('maria-uid', 'maria@school.gr'), 'deletedStudents/maria-uid')));
    // …and no student can tombstone a classmate.
    await assertFails(setDoc(doc(authedEmail('nikos-uid', 'nikos@school.gr'), 'deletedStudents/petros-uid'),
        { uid: 'petros-uid' }));
});

test('deletedStudents: teacher CAN list tombstones (the "Removed students" restore section)', async () => {
    // The test used to list the collection UNSCOPED, which is exactly the
    // hole: the docs carry real names and emails, so every teacher saw every
    // other teacher's removed students. The Removed tab still works, but only
    // for the tombstones the teacher wrote — which is all the Restore and
    // Purge buttons beside them should ever act on.
    await seedTombstone('maria-uid', { deletedBy: 'teacher-1' });
    await seedTeacher('teacher-1', { activated: true });
    const snap = await assertSucceeds(getDocs(query(
        collection(authed('teacher-1'), 'deletedStudents'),
        where('deletedBy', '==', 'teacher-1'))));
    assert.equal(snap.size, 1);
});

test('students: after Restore (tombstone deleted) the student CAN re-create their record (self-heal)', async () => {
    await seedTombstone('maria-uid');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await deleteDoc(doc(ctx.firestore(), 'deletedStudents/maria-uid'));
    });
    await assertSucceeds(setDoc(doc(authedEmail('maria-uid', 'maria@school.gr'), 'students/maria-uid'),
        { name: 'Maria', email: 'maria@school.gr', uid: 'maria-uid', role: 'student' }, { merge: true }));
});

// =====================================================================
// classLeaderboards — teacher-published standings students read back
// =====================================================================
// The student progress page cannot read sessions/events (teacher-scoped),
// so the LA dashboard publishes a compact PII-free standings doc per class
// (LeaderboardSystem.publishClassSnapshots) that the progress page reads —
// unauthenticated, like teamDrafts. Write is teacher-only and key-locked.
// =====================================================================

const SNAPSHOT_DOC = {
    className: 'B2 Tourism',
    teams: [
        { teamId: 'Team Alpha', teamName: 'Team Alpha', compositeScore: 72, rank: 1, sessionCount: 3, breakdown: { wordCount: 80 } },
        { teamId: 'Team Beta', teamName: 'Team Beta', compositeScore: 55, rank: 2, sessionCount: 2, breakdown: { wordCount: 40 } },
    ],
    updatedAt: '2026-07-06T10:00:00.000Z',
    publishedBy: 'teacher-1',
};

test('classLeaderboards: teacher CAN publish a standings snapshot', async () => {
    await seedTeacher('teacher-1', { activated: true });
    // The doc id must carry the publishing teacher's uid. The case used
    // to seed a bare 'B2_Tourism', which the real client never produces:
    // leaderboard-system.js builds `user.uid + '__' + safeClass`. The
    // assertion (a teacher can publish) is unchanged; only the unrealistic id
    // was corrected, so the rule now under test is exercised as it ships.
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'classLeaderboards/teacher-1__B2_Tourism'), SNAPSHOT_DOC));
});

test('classLeaderboards: team entries CAN carry the weights their score used, and the old shape still passes', async () => {
    // publishClassSnapshots records each AR team's scoring weights beside its
    // compositeScore (LeaderboardSystem.weightsRecord). The rule locks only
    // the doc's top-level keys, so the per-team field needs no rule change;
    // the case holds that, and that a snapshot from before the field (and a
    // paper entry, which carries none) is still accepted.
    await seedTeacher('teacher-1', { activated: true });
    const withWeights = {
        ...SNAPSHOT_DOC,
        teams: [
            { ...SNAPSHOT_DOC.teams[0],
              weights: { preset: 'collaboration', wordCount: 25, turnBalance: 30, infoSharing: 30, consensusBonus: 15 } },
            { ...SNAPSHOT_DOC.teams[1],
              weights: { preset: 'default', wordCount: 35, turnBalance: 25, infoSharing: 25, consensusBonus: 15 } },
            { teamId: 'paper-1', teamName: 'Paper Team', compositeScore: 61, rank: 3, provisional: false,
              breakdown: {}, sessionCount: 0, paper: true },
        ],
    };
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'classLeaderboards/teacher-1__B2_Tourism'), withWeights));
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'classLeaderboards/teacher-1__B2_Tourism'), SNAPSHOT_DOC));
});

test('classLeaderboards: a teacher CANNOT publish under another teacher\'s uid', async () => {
    // The finding. The comment claimed "teachers never clobber each other's
    // snapshot", but only publishedBy was pinned — which the caller supplies.
    await seedTeacher('teacher-1', { activated: true });
    await seedTeacher('teacher-2', { activated: true });
    await assertFails(setDoc(doc(authed('teacher-2'), 'classLeaderboards/teacher-1__B2_Tourism'),
        { ...SNAPSHOT_DOC, publishedBy: 'teacher-2' }));
});

test('classLeaderboards: nor blank it by claiming the victim\'s name', async () => {
    // Spoofing publishedBy does not help either, now that the id is bound.
    await seedTeacher('teacher-1', { activated: true });
    await seedTeacher('teacher-2', { activated: true });
    await assertFails(setDoc(doc(authed('teacher-2'), 'classLeaderboards/teacher-1__B2_Tourism'),
        { ...SNAPSHOT_DOC, publishedBy: 'teacher-1' }));
});

test('classLeaderboards: a teacher CANNOT delete another teacher\'s snapshot', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await seedTeacher('teacher-2', { activated: true });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'classLeaderboards/teacher-1__B2_Tourism'), SNAPSHOT_DOC);
    });
    await assertFails(deleteDoc(doc(authed('teacher-2'), 'classLeaderboards/teacher-1__B2_Tourism')));
});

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


test('classLeaderboards: the progress page reads a snapshot BY ID, signed out included', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'classLeaderboards/B2_Tourism'), SNAPSHOT_DOC);
    });
    // The paper arm's progress page reads without signing in; the id
    // ({teacherUid}__{class}) comes from the class link.
    const one = await assertSucceeds(getDoc(doc(unauth(), 'classLeaderboards/B2_Tourism')));
    assert.equal(one.exists(), true);
});

test('classLeaderboards: a signed-in reader lists ONE teacher\'s snapshots; the whole collection only an admin', async () => {
    // It was every teacher's classes, to anyone on the internet.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'classLeaderboards/B2_Tourism'), SNAPSHOT_DOC);
    });
    await assertFails(getDocs(collection(unauth(), 'classLeaderboards')));
    await assertFails(getDocs(collection(authed('student-uid'), 'classLeaderboards')));
    await seedTeacher('teacher-1');
    await assertFails(getDocs(collection(authed('teacher-1'), 'classLeaderboards')));
    // One teacher's: how a student finds a class renamed after they joined.
    const own = await assertSucceeds(getDocs(query(collection(authed('student-uid'), 'classLeaderboards'),
        where('publishedBy', '==', 'teacher-1'))));
    assert.equal(own.size, 1);
    await assertFails(getDocs(query(collection(unauth(), 'classLeaderboards'), where('publishedBy', '==', 'teacher-1'))));
    await testEnv.withSecurityRulesDisabled((ctx) =>
        setDoc(doc(ctx.firestore(), 'teachers/admin-uid'), { activated: true, isAdmin: true }));
    await assertSucceeds(getDocs(collection(authed('admin-uid'), 'classLeaderboards')));
});

test('classLeaderboards: a student (authed non-teacher) CANNOT publish or tamper', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'classLeaderboards/B2_Tourism'), SNAPSHOT_DOC);
    });
    await assertFails(setDoc(doc(authedEmail('maria-uid', 'maria@school.gr'), 'classLeaderboards/B2_Tourism'),
        { ...SNAPSHOT_DOC, teams: [{ teamId: 'Team Maria', teamName: 'Team Maria', compositeScore: 100, rank: 1 }] }));
    await assertFails(deleteDoc(doc(authedEmail('maria-uid', 'maria@school.gr'), 'classLeaderboards/B2_Tourism')));
});

test('classLeaderboards: junk keys outside the published shape are rejected even for teachers', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await assertFails(setDoc(doc(authed('teacher-1'), 'classLeaderboards/B2_Tourism'),
        { ...SNAPSHOT_DOC, injected: 'nope' }));
});

test('classLeaderboards: teacher CANNOT publish with a spoofed publishedBy (attribution is pinned to caller)', async () => {
    await seedTeacher('teacher-1', { activated: true });
    await assertFails(setDoc(doc(authed('teacher-1'), 'classLeaderboards/teacher-1__B2_Tourism'),
        { ...SNAPSHOT_DOC, publishedBy: 'someone-else' }));
    // …but pinning it to their own uid is fine.
    await assertSucceeds(setDoc(doc(authed('teacher-1'), 'classLeaderboards/teacher-1__B2_Tourism'),
        { ...SNAPSHOT_DOC, publishedBy: 'teacher-1' }));
});

test('classLeaderboards: teacher CAN delete a stale snapshot (Exit Demo / class cleanup / wipe)', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'classLeaderboards/teacher-1__default'), SNAPSHOT_DOC);
    });
    await seedTeacher('teacher-1', { activated: true });
    // The write validators dereference request.resource (null on delete); the
    // split delete rule must still let a teacher remove the doc.
    await assertSucceeds(deleteDoc(doc(authed('teacher-1'), 'classLeaderboards/teacher-1__default')));
});

test('classLeaderboards: an oversized teams array (>200) is rejected', async () => {
    await seedTeacher('teacher-1', { activated: true });
    const big = Array.from({ length: 201 }, (_, i) => ({ teamId: 't' + i, teamName: 't' + i, compositeScore: 1, rank: i + 1 }));
    await assertFails(setDoc(doc(authed('teacher-1'), 'classLeaderboards/teacher-1__big'),
        { className: 'Big', teams: big, updatedAt: '2026-07-06T10:00:00.000Z', publishedBy: 'teacher-1' }));
});

// =====================================================================
// Teacher trust boundary — activation is admin-granted, not self-set
// =====================================================================
// isTeacher() now requires the teachers doc to be activated==true (or an
// admin). Only an admin (designated-email bootstrap or an existing admin
// approving) may set activated:true; a self-minted teacher doc can no
// longer self-activate, which was the self-grant hole (any authed session,
// incl. the anonymous session every student opens, could pass isTeacher()).
// =====================================================================

const ADMIN_UID = 'admin-uid';

test('teacher-trust: a self-minted UNACTIVATED teacher doc does NOT pass isTeacher() (no student PII list)', async () => {
    // An anonymous session can no longer make one at all.
    await assertFails(setDoc(doc(anonymous('attacker-uid'), 'teachers/attacker-uid'),
        { name: 'x', email: 'x@x.gr', activated: false }));
    // A verified account may (a new teacher's own profile), with activated
    // absent or false, but it must NOT grant powers.
    const attacker = authedEmail('attacker-uid', 'x@x.gr');
    await assertSucceeds(setDoc(doc(attacker, 'teachers/attacker-uid'),
        { name: 'x', email: 'x@x.gr', activated: false }));
    // students list is isTeacher()-gated; the unactivated doc must not pass.
    await assertFails(getDocs(collection(attacker, 'students')));
});

test('teacher-trust: a non-admin CANNOT self-write activated:true (the self-grant is closed)', async () => {
    await assertFails(setDoc(doc(authed('attacker-uid'), 'teachers/attacker-uid'),
        { name: 'x', email: 'x@x.gr', activated: true }));
    // And cannot flip it via update either.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teachers/attacker-uid'),
            { name: 'x', email: 'x@x.gr', activated: false, activationRequested: true });
    });
    await assertFails(updateDoc(doc(authed('attacker-uid'), 'teachers/attacker-uid'),
        { activated: true }));
});

test('teacher-trust: a non-admin CAN record an activation REQUEST (activated stays false)', async () => {
    // The pending-approval write the login page performs: non-privileged
    // fields only, activated:false, and the PIN proof the rule checks
    // (teacher-login.html activationProofFor; teacher-activation-pin.test.mjs).
    const { createHash } = await import('node:crypto');
    const sha = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
    await testEnv.withSecurityRulesDisabled((ctx) =>
        setDoc(doc(ctx.firestore(), 'secureSettings/teacherActivation'), { pinHash: sha('20262026') }));
    const request = { name: 'Nikos', email: 'nikos@school.gr', activated: false, activationRequested: true };
    const pending = authedEmail('pending-uid', 'nikos@school.gr');
    await assertFails(setDoc(doc(pending, 'teachers/pending-uid'), request, { merge: true }));
    await assertSucceeds(setDoc(doc(pending, 'teachers/pending-uid'),
        { ...request, activationProof: sha(sha('20262026') + ':pending-uid') },
        { merge: true }));
    // But an unactivated (merely requested) teacher still can't act.
    await assertFails(getDocs(collection(pending, 'students')));
});

test('teacher-trust: the DESIGNATED ADMIN can self-activate (bootstrap)', async () => {
    await assertSucceeds(setDoc(doc(designatedAdmin('boss-uid'), 'teachers/boss-uid'),
        { name: 'Boss', email: ADMIN_EMAIL, activated: true }, { merge: true }));
});

test('teacher-trust: an existing admin CAN approve another teacher (set activated:true on their doc)', async () => {
    await seedTeacher(ADMIN_UID, { isAdmin: true });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teachers/pending-2'),
            { name: 'Maria', email: 'maria@school.gr', activated: false, activationRequested: true });
    });
    // The Admin-tab Approve action: admin updates the pending teacher.
    await assertSucceeds(updateDoc(doc(authed(ADMIN_UID), 'teachers/pending-2'),
        { activated: true }));
});

test('teacher-trust: an already-activated teacher may idempotently re-write activated:true', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teachers/real-uid'),
            { name: 'Real', email: 'real@school.gr', activated: true });
    });
    await assertSucceeds(setDoc(doc(authed('real-uid'), 'teachers/real-uid'),
        { name: 'Real Updated', email: 'real@school.gr', activated: true }, { merge: true }));
});

test('teacher-trust: an ACTIVATED teacher passes isTeacher() (can list their students)', async () => {
    // The test used to prove isTeacher() by listing the WHOLE students
    // collection, i.e. by exercising the exposure that row closed. The
    // question it is really asking is "is the account trusted as a teacher",
    // so it now asks it through the scoped list a teacher is entitled to.
    await seedTeacher('active-uid', { activated: true });
    await assertSucceeds(getDocs(query(collection(authed('active-uid'), 'students'),
        where('teacherUids', 'array-contains', 'active-uid'))));
});

test('teacher-trust: an admin doc without activated still counts as a teacher (admin tooling keeps working)', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teachers/admin-noact'), { isAdmin: true });
    });
    // Scoped, for the same reason as the row above: an admin is still a
    // teacher, and a teacher does not get to enumerate every student.
    await assertSucceeds(getDocs(query(collection(authed('admin-noact'), 'students'),
        where('teacherUids', 'array-contains', 'admin-noact'))));
});

test('teacher-trust: and NEITHER of them may list the collection unscoped', async () => {
    // The other half, stated rather than implied: the two rows above stopped
    // using an unscoped list as their probe because it is no longer allowed,
    // not because it stopped being interesting.
    await seedTeacher('active-uid-2', { activated: true });
    await assertFails(getDocs(collection(authed('active-uid-2'), 'students')));
});

// =====================================================================
// MULTI-TEACHER TENANCY
//
// Class pseudo-ids are minted from a DEVICE-LOCAL counter, so two
// teachers' first classes are both C01 and every sandbox is C00 (the same
// collision the comment records for classSessions). Before the fix
// /teams and /paperProgress were scoped by that colliding id alone, so one
// teacher's hub could rename, re-roster or Delete-All a colleague's teams,
// and both teachers wrote one shared paperProgress doc.
// =====================================================================

test('teams: a teacher CANNOT update or delete a team owned by another teacher', async () => {
    await seedTeacher('teacher-a');
    await seedTeacher('teacher-b');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teams/T001'), {
            id: 'T001', name: 'Team Atlas', code: 'MARS-AAAA',
            classId: 'C01', createdBy: 'teacher-a', isActive: true,
        });
    });
    const b = authed('teacher-b');
    await assertFails(updateDoc(doc(b, 'teams/T001'), { name: 'Hijacked' }));
    await assertFails(deleteDoc(doc(b, 'teams/T001')));
});

test('teams: the OWNING teacher still has full control', async () => {
    await seedTeacher('teacher-a');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teams/T001'), {
            id: 'T001', name: 'Team Atlas', code: 'MARS-AAAA',
            classId: 'C01', createdBy: 'teacher-a', isActive: true,
        });
    });
    const a = authed('teacher-a');
    await assertSucceeds(updateDoc(doc(a, 'teams/T001'), { name: 'Team Atlas II' }));
    await assertSucceeds(deleteDoc(doc(a, 'teams/T001')));
});

test('teams: LEGACY unowned teams stay writable by the teacher whose class they are in', async () => {
    // Docs written before ownership stamping carry 'teacher' or nothing.
    // Locking them would strand every class created before ownership
    // stamping; leaving them to any teacher let one change another's teams.
    // teacher-gating.test.mjs holds the rest (the admin, the claim).
    await seedTeacher('teacher-b');
    await seedTeacher('teacher-c');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teacherClasses/teacher-b'),
            { ownerUid: 'teacher-b', classes: [{ name: 'B1', specId: 'C01' }] });
        await setDoc(doc(ctx.firestore(), 'teams/T002'), {
            id: 'T002', name: 'Legacy Team', classId: 'C01', createdBy: 'teacher',
        });
        await setDoc(doc(ctx.firestore(), 'teams/T003'), {
            id: 'T003', name: 'Older Team', classId: 'C01',
        });
    });
    const b = authed('teacher-b');
    await assertSucceeds(updateDoc(doc(b, 'teams/T002'), { name: 'Adopted' }));
    await assertSucceeds(updateDoc(doc(b, 'teams/T003'), { name: 'Adopted too' }));
    await assertFails(updateDoc(doc(authed('teacher-c'), 'teams/T002'), { name: 'Not my class' }));
});

test('teams: a teacher cannot reassign ownership to someone else', async () => {
    await seedTeacher('teacher-a');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teams/T004'), {
            id: 'T004', classId: 'C01', createdBy: 'teacher-a',
        });
    });
    const a = authed('teacher-a');
    await assertFails(updateDoc(doc(a, 'teams/T004'), { createdBy: 'teacher-b' }));
});

test('teams: a student join still works on another teacher\'s team', async () => {
    // Roster auto-placement is student-side and must not be caught by the
    // teacher ownership gate — it only touches the membership fields. The
    // student is the rostered e-mail account roster placement requires.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teams/T005'), {
            id: 'T005', classId: 'C01', createdBy: 'teacher-a',
            members: [], roster: ['s@test.com'], isActive: true,
        });
    });
    const student = authedEmail('student-1', 's@test.com');
    await assertSucceeds(updateDoc(doc(student, 'teams/T005'), {
        members: [{ id: 'S001', name: 'S001' }], updatedAt: 'now',
    }));
});

test('teams: only a rostered student may change a team\'s members', async () => {
    // The student branch needed only `request.auth != null`, so any anonymous
    // session could rewrite any team's members (names, e-mails), captain and
    // size. The roster is teacher-written.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teams/T006'), {
            id: 'T006', classId: 'C01', createdBy: 'teacher-a',
            members: [{ id: 'S001', name: 'S001' }], roster: ['s@test.com'], isActive: true,
        });
    });
    for (const db of [anonymous('anon-x'), authedEmail('other', 'other@test.com'), unauth()]) {
        await assertFails(updateDoc(doc(db, 'teams/T006'), { members: [], captainId: null, updatedAt: 'x' }));
    }
    // The token e-mail is compared case-insensitively with the lower-cased roster.
    await assertSucceeds(updateDoc(doc(authedEmail('student-1', 'S@Test.com'), 'teams/T006'),
        { captainId: 'S001', updatedAt: 'now' }));
});

test('paperProgress: a teacher CANNOT read or write another teacher\'s owned doc', async () => {
    await seedTeacher('teacher-a');
    await seedTeacher('teacher-b');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'paperProgress/teacher-a__C01'), {
            classId: 'C01', teacherUid: 'teacher-a', students: ['S001'], weeks: {},
        });
    });
    const b = authed('teacher-b');
    await assertFails(getDoc(doc(b, 'paperProgress/teacher-a__C01')));
    await assertFails(setDoc(doc(b, 'paperProgress/teacher-a__C01'), { weeks: {} }));
});

test('paperProgress: the owner reads and writes their own doc', async () => {
    await seedTeacher('teacher-a');
    const a = authed('teacher-a');
    await assertSucceeds(setDoc(doc(a, 'paperProgress/teacher-a__C01'), {
        classId: 'C01', teacherUid: 'teacher-a', students: [], weeks: {},
    }));
    await assertSucceeds(getDoc(doc(a, 'paperProgress/teacher-a__C01')));
});

test('paperProgress: a doc cannot be stamped with someone else\'s teacherUid', async () => {
    await seedTeacher('teacher-a');
    const a = authed('teacher-a');
    await assertFails(setDoc(doc(a, 'paperProgress/teacher-a__C01'), {
        classId: 'C01', teacherUid: 'teacher-b', weeks: {},
    }));
});

test('paperProgress: LEGACY bare-classId docs stay reachable for migration', async () => {
    await seedTeacher('teacher-a');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'paperProgress/C01'), {
            classId: 'C01', students: ['S001'], weeks: {},
        });
    });
    const a = authed('teacher-a');
    await assertSucceeds(getDoc(doc(a, 'paperProgress/C01')));
});

// ─────────────────────────────────────────────────────────────────────────
// /paperProgress QUERIES.
//
// The fix wrote one `allow read` for both verbs, and its condition dereferences
// `docId`. A query has no document id, so `docId` is null and
// `docId.matches(...)` RAISES rather than returning false: every
// paperProgress query was denied, for every teacher, including the ones
// already filtered by owner. Paper teams vanished from the published
// standings and the paper_progress export came out empty — both silently,
// because each caller catches and falls back to an empty list.
//
// Single-document reads kept working the whole time, which is why the owner-keyed
// tests above stayed green.
// ─────────────────────────────────────────────────────────────────────────

const seedPP = async (docId, data) => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'paperProgress/' + docId), data);
    });
};

test('paperProgress: a teacher CAN query their own logs', async () => {
    // The regression, in one assertion.
    await seedTeacher('teacher-a');
    await seedPP('teacher-a__C01', { classId: 'C01', teacherUid: 'teacher-a', weeks: {} });
    const a = authed('teacher-a');
    const snap = await assertSucceeds(getDocs(query(
        collection(a, 'paperProgress'), where('teacherUid', '==', 'teacher-a'))));
    assert.equal(snap.docs.length, 1, 'and the owned doc really comes back');
});

test('paperProgress: two owners, and each query returns only its own', async () => {
    await seedTeacher('teacher-a');
    await seedTeacher('teacher-b');
    await seedPP('teacher-a__C01', { classId: 'C01', teacherUid: 'teacher-a', weeks: {} });
    await seedPP('teacher-b__C01', { classId: 'C01', teacherUid: 'teacher-b', weeks: {} });
    const a = authed('teacher-a');
    const snap = await assertSucceeds(getDocs(query(
        collection(a, 'paperProgress'), where('teacherUid', '==', 'teacher-a'))));
    assert.deepEqual(snap.docs.map((d) => d.id), ['teacher-a__C01']);
});

test('paperProgress: an UNFILTERED query is still refused', async () => {
    // Rules are not filters. The owner clause has to be in the query, or the
    // foreign document in the result set fails the whole read — which is
    // exactly the guard that keeps one teacher out of another's roster.
    await seedTeacher('teacher-a');
    await seedTeacher('teacher-b');
    await seedPP('teacher-b__C01', { classId: 'C01', teacherUid: 'teacher-b', weeks: {} });
    await assertFails(getDocs(collection(authed('teacher-a'), 'paperProgress')));
});

test('paperProgress: a teacher cannot query for someone else\'s logs', async () => {
    await seedTeacher('teacher-a');
    await seedTeacher('teacher-b');
    await seedPP('teacher-b__C01', { classId: 'C01', teacherUid: 'teacher-b', weeks: {} });
    await assertFails(getDocs(query(
        collection(authed('teacher-a'), 'paperProgress'),
        where('teacherUid', '==', 'teacher-b'))));
});

test('paperProgress: a non-teacher cannot query it at all', async () => {
    await seedPP('teacher-a__C01', { classId: 'C01', teacherUid: 'teacher-a', weeks: {} });
    await assertFails(getDocs(query(
        collection(authed('student-1'), 'paperProgress'),
        where('teacherUid', '==', 'teacher-a'))));
    await assertFails(getDocs(query(
        collection(unauth(), 'paperProgress'),
        where('teacherUid', '==', 'teacher-a'))));
});

test('paperProgress: an unstamped legacy doc is not listable, only readable', async () => {
    // Stated so the trade-off is visible rather than discovered: a legacy doc
    // with no teacherUid has no owner to check on a query, so it stays out of
    // query results. It is still reachable by id, which is the path the hub's
    // loader uses to adopt it, and the adoption stamps it.
    await seedTeacher('teacher-a');
    await seedPP('C01', { classId: 'C01', weeks: {} });
    const a = authed('teacher-a');
    await assertSucceeds(getDoc(doc(a, 'paperProgress/C01')));
    const snap = await assertSucceeds(getDocs(query(
        collection(a, 'paperProgress'), where('teacherUid', '==', 'teacher-a'))));
    assert.equal(snap.docs.length, 0);
});

// ─────────────────────────────────────────────────────────────────────────
// /teacherConditions: the class→research-arm pins, per teacher.
//
// The pins decide which cell of the 2x2 a class is in. They used to live only
// in the pinning device's localStorage plus a GLOBAL
// settings/conditionAssignments doc that nothing read back — so on a second
// device the map was empty, the Teams picker unlocked, and teams could be
// minted into the wrong arm. Now a per-teacher doc, so it round-trips.
//
// Read is teacher-only, unlike /teacherClasses: the student app never needs
// the map (a student's arm reaches them through their team document), and
// it is a map of one teacher's entire class list to study arms.
// ─────────────────────────────────────────────────────────────────────────

test('teacherConditions: a teacher reads and writes their own pins', async () => {
    await seedTeacher('teacher-a');
    const a = authed('teacher-a');
    await assertSucceeds(setDoc(doc(a, 'teacherConditions/teacher-a'), {
        assignments: { 'B2 Mechanics': { condition: 'AR_ASYMMETRIC' } },
        ownerUid: 'teacher-a', updatedAt: '2026-08-16T00:00:00.000Z',
    }));
    await assertSucceeds(getDoc(doc(a, 'teacherConditions/teacher-a')));
});

test('teacherConditions: another teacher can neither read nor write them', async () => {
    // The whole point of moving off the global doc.
    await seedTeacher('teacher-a');
    await seedTeacher('teacher-b');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teacherConditions/teacher-a'), {
            assignments: { 'B2': { condition: 'PAPER_SYMMETRIC' } }, ownerUid: 'teacher-a',
        });
    });
    const b = authed('teacher-b');
    await assertFails(getDoc(doc(b, 'teacherConditions/teacher-a')));
    await assertFails(setDoc(doc(b, 'teacherConditions/teacher-a'), { assignments: {} }));
});

test('teacherConditions: a student cannot read the arm map', async () => {
    // Unlike teacherClasses, the arm map is NOT world-readable: a student's own arm
    // reaches them through their team doc, and the map is the research design
    // for a teacher's whole class list.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'teacherConditions/teacher-a'), {
            assignments: { 'B2': { condition: 'AR_SYMMETRIC' } }, ownerUid: 'teacher-a',
        });
    });
    await assertFails(getDoc(doc(authed('student-1'), 'teacherConditions/teacher-a')));
    await assertFails(getDoc(doc(unauth(), 'teacherConditions/teacher-a')));
});

test('teacherConditions: a non-teacher cannot claim a doc of their own', async () => {
    await assertFails(setDoc(doc(authed('student-1'), 'teacherConditions/student-1'), {
        assignments: {}, ownerUid: 'student-1',
    }));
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

// ─────────────────────────────────────────────────────────────────────────
// /conditions is the trial's allocation schedule.
//
// `read` was `request.auth != null`, and read covers LIST. The app signs
// students in anonymously on the session-join path, so any student could pull
// the whole cohort's arm assignments — each doc carries the team's real NAME
// beside its condition. Reads are teacher-only now; `create` stays open
// because the writer is setCondition() on the student device.
// ─────────────────────────────────────────────────────────────────────────

test('conditions: a signed-in student cannot list the arm assignments', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'conditions/c1'), {
            condition: 'AR_ASYMMETRIC', teamName: 'Team Kappa (MARS-4821)',
            setBy: 'teacher', setAt: '2026-08-17T09:00:00.000Z',
        });
    });
    await assertFails(getDocs(collection(authed('student-uid'), 'conditions')));
    await assertFails(getDoc(doc(authed('student-uid'), 'conditions/c1')));
    await assertFails(getDocs(collection(unauth(), 'conditions')));
});

test('conditions: a teacher still reads them', async () => {
    await seedTeacher('teacher-cond');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'conditions/c1'), {
            condition: 'PAPER_SYMMETRIC', teamName: 'Team Mu (MARS-9001)',
        });
    });
    await assertSucceeds(getDocs(collection(authed('teacher-cond'), 'conditions')));
});

test('conditions: the student device can still record its own assignment', async () => {
    // Closing create would lose the record the research export reads. It
    // needs a signed-in session now: condition-system.js signs in through
    // FirebaseService.ensureAuth before writing (and records nothing for a
    // guest, who did not consent), and the app runs behind its sign-in gate.
    await assertSucceeds(addDoc(collection(anonymous('stu-1'), 'conditions'), {
        condition: 'AR_SYMMETRIC', teamName: 'Team Iota', setBy: 'teacher',
        setAt: '2026-08-17T09:00:00.000Z',
    }));
    await assertSucceeds(addDoc(collection(authedEmail('stu-2', 's2@test.com'), 'conditions'), {
        condition: 'PAPER_ASYMMETRIC', setAt: '2026-08-17T09:00:00.000Z', teamName: 'Team Kappa',
        setBy: 'class_assignment', sessionId: null, teamId: 'T001', specialization: 'tourism',
        timestamp: serverTimestamp(),
    }));
    // Signed out, a malformed condition, or an oversized name is refused.
    await assertFails(addDoc(collection(unauth(), 'conditions'), { condition: 'AR_SYMMETRIC' }));
    await assertFails(addDoc(collection(anonymous('stu-1'), 'conditions'), { condition: '<b>x</b>' }));
    await assertFails(addDoc(collection(anonymous('stu-1'), 'conditions'),
        { condition: 'AR_SYMMETRIC', teamName: 'x'.repeat(500) }));
});
