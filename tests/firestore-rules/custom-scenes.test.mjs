/**
 * Firestore rules: `customScenes`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, deleteDoc } from 'firebase/firestore';
import { useRulesTestEnv, testEnv, unauth, authed, anonymous, seedTeacher } from './helpers.mjs';

useRulesTestEnv('demo-rules-custom-scenes');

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
