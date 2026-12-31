/**
 * Firestore rules: `deletionRequests`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
    doc,
    getDoc,
    getDocs,
    updateDoc,
    deleteDoc,
    collection,
    addDoc,
    setDoc,
    serverTimestamp,
} from 'firebase/firestore';
import { useRulesTestEnv, testEnv, unauth, authed, seedTeacher } from './helpers.mjs';

useRulesTestEnv('demo-rules-deletion-requests');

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
    // The cascade erases students/{authUid}: a real name and e-mail. A rule
    // that accepted any authUid would let any signed-in script erase any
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
// Two live paths write such a null, and a refusal there fails quietly, in a
// way that looks like anything except a rules problem.
// ---------------------------------------------------------------------

test('deletionRequests: a uid-only request (pseudonym null) is ACCEPTED', async () => {
    // app.js iterates `ids.length ? ids : [null]` on purpose — "never file
    // NOTHING: if the id space is unreadable, the uid is still better than an
    // unfiled request". Refusing exactly that payload would deny the GDPR
    // erasure path a withdrawing learner triggers every time, so it would fall
    // into the local retry queue and be re-sent with the same shape for ever.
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
    // Only the processor may write `status`. Pre-marking a request `done`
    // makes markPending() (which selects status == 'pending') skip it forever,
    // so the learner's erasure would never run — a denial-of-erasure any
    // anonymous student could mount.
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

// Admin review: the processor acts only on requests an admin approved, because no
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

test('deletionRequests: a teacher CAN ask for the answers of a paper code, in their own name', async () => {
    const paper = (over = {}) => ({
        pseudonym: 'P_1f4a9c22',
        authUid: null,
        teacherUid: 'teacher-1',
        requestedAt: serverTimestamp(),
        requestedAtIso: '2026-12-31T20:00:00Z',
        status: 'pending',
        source: 'hub-paper-answers',
        ...over,
    });
    const file = (uid, data) => addDoc(collection(authed(uid), 'deletionRequests'), data);
    await seedTeacher('teacher-1');
    await seedTeacher('teacher-2');
    await assertSucceeds(file('teacher-1', paper()));
    // The job approves such a request by itself, on the word of the name on it.
    await assertFails(file('teacher-2', paper()));
    await assertFails(file('learner-uid', paper({ teacherUid: 'learner-uid' })));
    await assertFails(file('teacher-1', paper({ authUid: 'teacher-1' })));
    await assertFails(file('teacher-1', paper({ status: 'approved' })));
    for (const pseudonym of ['S001', 'P_1F4A9C22', 'P_1f4a9c2', 'P_1f4a9c22x', 'P001', null]) {
        await assertFails(file('teacher-1', paper({ pseudonym })));
    }
    // What the job writes on a request stays closed.
    await assertFails(file('teacher-1', paper({ fromRequest: 'r1' })));
});

test('deletionRequests: a teacher who is not activated CANNOT', async () => {
    await seedTeacher('teacher-3', { activated: false });
    await assertFails(addDoc(collection(authed('teacher-3'), 'deletionRequests'), {
        pseudonym: 'P_1f4a9c22', authUid: null, teacherUid: 'teacher-3', requestedAt: serverTimestamp(),
        requestedAtIso: '2026-12-31T20:00:00Z', status: 'pending', source: 'hub-paper-answers',
    }));
});

// =====================================================================
// erasureHeld — the student's copy of a team report, until the purge
// =====================================================================

test('erasureHeld: no client can read or write it, an admin included', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'erasureHeld/e1'), { participantId: 'S001', teacherUid: 'teacher-1' });
    });
    await seedTeacher('teacher-1');
    await seedTeacher('admin-1', { isAdmin: true });
    for (const uid of ['learner-uid', 'teacher-1', 'admin-1']) {
        await assertFails(getDoc(doc(authed(uid), 'erasureHeld/e1')));
        await assertFails(setDoc(doc(authed(uid), 'erasureHeld/e2'), { participantId: 'S001' }));
        await assertFails(deleteDoc(doc(authed(uid), 'erasureHeld/e1')));
    }
});
