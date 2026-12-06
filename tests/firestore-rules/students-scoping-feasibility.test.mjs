/**
 * FEASIBILITY PROBE for scoping `/students` — NOT a guard on shipped rules.
 *
 * The probe deliberately loads a HYPOTHETICAL rules string, not
 * `firestore.rules`. It settles one factual claim about what Firestore rules
 * can do, because the opposite claim was blocking the work:
 *
 *     "/students is unscoped and NOT FIXABLE IN RULES — the docs carry no
 *      classId"
 *
 * The second half is true. The first half is not, and the two were run
 * together into a conclusion that reads as "rules can never scope a list".
 * They can: Firestore refuses a list whose results could include a document
 * the rule denies, so a rule keyed on an owning field forces the client to
 * filter, and a `get()` on the teacher's own class list resolves who owns
 * what.
 *
 * The three tests below prove exactly that, against the real emulator:
 * unfiltered is refused, own-class succeeds, another teacher's class is
 * refused.
 *
 * ── What shipped ──────────────────────────────────────────────────────────
 *
 * `firestore.rules` now scopes `allow list` on `/students`, and
 * `tests/firestore-rules/students-scoped-list.test.mjs` is the suite that
 * guards the REAL rules. The probe records the reasoning behind that
 * scoping, not what the system does today.
 *
 * TWO THINGS THE PROBE GOT RIGHT, AND ONE IT DID NOT:
 *
 *   RIGHT — rules can scope a list, and the blocker was a missing FIELD.
 *   RIGHT — the client has to filter, because Firestore refuses a list whose
 *           results could include a denied document.
 *
 *   NOT WHAT SHIPPED — the owning field is not the scalar `classId` modelled
 *   below. It is `teacherUids`, an ARRAY, because a student is in different
 *   classes across the six weeks and a scalar would discard the previous
 *   teacher's claim every time they joined a new one. And the rule needs a
 *   second case the probe never considered: students nobody owns YET, since
 *   teachers build teams before students join. That is what made it two client
 *   queries rather than one.
 *
 * The costs the probe listed were real and were paid rather than dodged: the
 * client writes the owning field at join time, `student-login.html` seeds it so
 * an unclaimed student is visible, and the hub's two panels were reworked
 * behind one chokepoint. The backfill was the one item that disappeared — no
 * data had been collected yet.
 *
 * Run via:  cd tests && npm run test:rules
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { initializeTestEnvironment, assertFails, assertSucceeds }
    from '@firebase/rules-unit-testing';

const RULES = `
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function teacherClasses() {
      return get(/databases/$(database)/documents/teacherClasses/$(request.auth.uid)).data.classIds;
    }
    match /students/{studentId} {
      // The shape the scoping would need: scoped by a classId ON THE DOC.
      allow get: if request.auth != null;
      allow list: if request.auth != null && resource.data.classId in teacherClasses();
      allow write: if true;
    }
    match /teacherClasses/{uid} { allow read, write: if true; }
  }
}`;

let env;
test('setup', async () => {
    env = await initializeTestEnvironment({
        projectId: 'demo-students-scoping',
        firestore: { rules: RULES, host: '127.0.0.1', port: 8080 },
    });
    await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await db.doc('teacherClasses/teacherA').set({ classIds: ['C01'] });
        await db.doc('teacherClasses/teacherB').set({ classIds: ['C02'] });
        await db.doc('students/s1').set({ name: 'Alpha', classId: 'C01' });
        await db.doc('students/s2').set({ name: 'Beta',  classId: 'C02' });
    });
});

test('an UNFILTERED list is refused', async () => {
    const db = env.authenticatedContext('teacherA').firestore();
    await assertFails(db.collection('students').get());
});

test('a list filtered to the teacher\'s OWN class succeeds', async () => {
    const db = env.authenticatedContext('teacherA').firestore();
    const snap = await assertSucceeds(
        db.collection('students').where('classId', '==', 'C01').get());
    assert.equal(snap.size, 1);
    assert.equal(snap.docs[0].data().name, 'Alpha');
});

test('a list filtered to ANOTHER teacher\'s class is refused', async () => {
    const db = env.authenticatedContext('teacherA').firestore();
    await assertFails(db.collection('students').where('classId', '==', 'C02').get());
});

test('teardown', async () => { await env.cleanup(); });
