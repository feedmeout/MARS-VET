/**
 * Firestore rules: `help-requests`.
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
    query,
    where,
    serverTimestamp,
} from 'firebase/firestore';
import { useRulesTestEnv, testEnv, unauth, authed, anonymous, seedTeacher } from './helpers.mjs';

useRulesTestEnv('demo-rules-help-requests');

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
