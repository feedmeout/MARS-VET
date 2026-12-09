/**
 * Firestore rules: `teachers`.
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
    authed,
    anonymous,
    authedEmail,
    authedUnverifiedEmail,
    ADMIN_EMAIL,
    designatedAdmin,
    seedTeacher,
} from './helpers.mjs';

useRulesTestEnv('demo-rules-teachers');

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
