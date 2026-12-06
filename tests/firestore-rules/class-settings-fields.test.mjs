/**
 * teacherClasses/{uid} carries four optional per-class settings inside each
 * class entry, written by the hub's Settings tab (and the New class modal):
 *
 *   - deliberationSeconds — an integer from 10 to 60, the discussion window a
 *     team gets before a group decision (decision-system.js, default 30);
 *   - infoMode — 'role' or 'shared', the class's information distribution
 *     when no research condition is assigned;
 *   - leaderboardWeights — 'default', 'writing' or 'collaboration', the
 *     leaderboard scoring preset (LeaderboardSystem.WEIGHT_PRESETS);
 *   - cefrLevel — 'A1', 'A2', 'B1' or 'B2', the class's CEFR level (the
 *     CEFR content model's variant; absent is B1).
 *
 * The rule validates ONLY those four fields and only where they are present.
 * Everything else about the doc keeps the shape every shipped hub writes
 * (saveClasses: {classes, ownerUid, updatedAt}; the sign-in migration adds
 * migratedFromLegacy; an admin repair may write {classes: []}), so an older
 * cached client is never refused. Rules cannot iterate a list, so entries
 * 0..9 are checked by index and both clients clamp past that: every request
 * has a budget of 1000 evaluated expressions and a write past the budget is
 * refused whole. The budget cases below hold that a list of any length, old
 * shape or new, stays inside it with room to spare.
 *
 * The headroom, measured on the emulator by appending pad calls to the write
 * condition and bisecting, for 60 entries each carrying every setting:
 *
 *                                            ten-comparison   one-comparison
 *                                            calls (max ok)   calls (max ok)
 *   two settings, before leaderboardWeights        6               56
 *   three settings with the old keys test          4               35
 *   three settings, no keys test                   6               51
 *   four settings, cefrLevel added (shipped)       3               30
 *
 * The keys test (an entry with no setting skipped the value checks) was
 * dropped for the third setting: it made the costliest entry dearer by the
 * test itself, and the defaults it skipped to are valid values. A list with
 * no settings therefore costs what the costliest list does: 3 and 30 today.
 *
 * cefrLevel costs one more c.get() and one list test per checked entry, about
 * two expressions on each of the ten indices. Checking it with a regular
 * expression in place of the list measured 4 and 36, and moving the test out
 * of validClassSettingsValues into validClassEntrySettings 3 and 31; the list
 * was kept for reading the same as its siblings. A fifth setting needs the
 * budget re-measured before it ships.
 *
 * Run via:  cd tests && npm run test:rules
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeTestEnvironment, assertFails, assertSucceeds }
    from '@firebase/rules-unit-testing';

const here = dirname(fileURLToPath(import.meta.url));
const RULES = readFileSync(resolve(here, '..', '..', 'firestore.rules'), 'utf8');

const OWNER = 'class-settings-owner';
const OTHER = 'class-settings-other';
const ADMIN = 'class-settings-admin';

/** A class entry in the shape saveClasses stamps. */
function entry(i, extra = {}) {
    return {
        name: 'Class ' + i, week: 1, track: 'tourism',
        specId: 'C' + String(i + 1).padStart(2, '0'), ownerUid: OWNER, ...extra,
    };
}

/** The whole-doc set saveClasses writes. */
function saveShape(classes) {
    return { classes, ownerUid: OWNER, updatedAt: new Date().toISOString() };
}

/** n entries, `at` carrying `extra`, the rest plain. */
function listWith(n, at, extra) {
    return Array.from({ length: n }, (_, i) => entry(i, i === at ? extra : {}));
}

let env;
test('setup', async () => {
    env = await initializeTestEnvironment({
        projectId: 'demo-class-settings',
        firestore: { rules: RULES, host: '127.0.0.1', port: 8080 },
    });
    await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await db.doc(`teachers/${OWNER}`).set({ activated: true });
        await db.doc(`teachers/${OTHER}`).set({ activated: true });
        await db.doc(`teachers/${ADMIN}`).set({ isAdmin: true });
    });
});

const asOwner = () => env.authenticatedContext(OWNER).firestore();
const ownDoc = () => asOwner().doc(`teacherClasses/${OWNER}`);

// ---------------------------------------------------------------------------
// Valid values are accepted.
// ---------------------------------------------------------------------------

test('the owner CAN save a class carrying both settings', async () => {
    await assertSucceeds(ownDoc().set(saveShape([
        entry(0, { deliberationSeconds: 20, infoMode: 'shared' }),
    ])));
});

test('the bounds 10 and 60, and both info modes, are accepted', async () => {
    await assertSucceeds(ownDoc().set(saveShape([
        entry(0, { deliberationSeconds: 10, infoMode: 'role' }),
        entry(1, { deliberationSeconds: 60, infoMode: 'shared' }),
    ])));
});

test('entry 9 — the last index the rule reads — accepts valid settings', async () => {
    await assertSucceeds(ownDoc().set(saveShape(
        listWith(10, 9, { deliberationSeconds: 45, infoMode: 'shared' }))));
});

for (const preset of ['default', 'writing', 'collaboration']) {
    test(`leaderboardWeights '${preset}' is accepted at index 0 and at index 9`, async () => {
        await assertSucceeds(ownDoc().set(saveShape([entry(0, { leaderboardWeights: preset })])));
        await assertSucceeds(ownDoc().set(saveShape(
            listWith(10, 9, { deliberationSeconds: 45, infoMode: 'shared', leaderboardWeights: preset }))));
    });
}

for (const level of ['A1', 'A2', 'B1', 'B2']) {
    test(`cefrLevel '${level}' is accepted at index 0 and at index 9`, async () => {
        await assertSucceeds(ownDoc().set(saveShape([entry(0, { cefrLevel: level })])));
        await assertSucceeds(ownDoc().set(saveShape(listWith(10, 9, { deliberationSeconds: 45, infoMode: 'shared',
            leaderboardWeights: 'writing', cefrLevel: level }))));
    });
}

test('a class carrying all four settings is accepted beside entries carrying fewer', async () => {
    await assertSucceeds(ownDoc().set(saveShape([
        entry(0, { deliberationSeconds: 20, infoMode: 'shared', leaderboardWeights: 'collaboration', cefrLevel: 'A2' }),
        entry(1, { cefrLevel: 'B2' }),
        entry(2, { leaderboardWeights: 'writing' }),
        entry(3),
    ])));
});

test('a class carrying all three settings is accepted, and so is one carrying only the older two', async () => {
    await assertSucceeds(ownDoc().set(saveShape([
        entry(0, { deliberationSeconds: 20, infoMode: 'shared', leaderboardWeights: 'collaboration' }),
        entry(1, { deliberationSeconds: 40, infoMode: 'role' }),
        entry(2, { leaderboardWeights: 'writing' }),
        entry(3),
    ])));
});

test('the owner CAN update the doc again (update, not only create)', async () => {
    await assertSucceeds(ownDoc().set(saveShape([entry(0)])));
    await assertSucceeds(ownDoc().set(saveShape([entry(0, { deliberationSeconds: 35 })])));
    await assertSucceeds(ownDoc().set({ classes: [entry(0, { infoMode: 'role' })] }, { merge: true }));
});

// ---------------------------------------------------------------------------
// Invalid values are refused, at the first entry and further down the list.
// ---------------------------------------------------------------------------

const BAD = [
    ['deliberationSeconds below 10', { deliberationSeconds: 9 }],
    ['deliberationSeconds above 60', { deliberationSeconds: 61 }],
    ['deliberationSeconds that is not an integer', { deliberationSeconds: 20.5 }],
    ['deliberationSeconds as a string', { deliberationSeconds: '20' }],
    ['deliberationSeconds as null', { deliberationSeconds: null }],
    ['an unknown infoMode', { infoMode: 'everyone' }],
    ['infoMode in the wrong case', { infoMode: 'Shared' }],
    ['infoMode as null', { infoMode: null }],
    ['an unknown leaderboardWeights preset', { leaderboardWeights: 'standard' }],
    ['leaderboardWeights in the wrong case', { leaderboardWeights: 'Default' }],
    ['leaderboardWeights as null', { leaderboardWeights: null }],
    ['leaderboardWeights as a number', { leaderboardWeights: 35 }],
    ['leaderboardWeights as a map of weights', { leaderboardWeights: { wordCount: 0.35 } }],
    ['a valid preset beside an invalid sibling', { leaderboardWeights: 'writing', infoMode: 'everyone' }],
    ['an unknown cefrLevel', { cefrLevel: 'C1' }],
    ['cefrLevel in the wrong case', { cefrLevel: 'b1' }],
    ['cefrLevel as a word', { cefrLevel: 'intermediate' }],
    ['cefrLevel as null', { cefrLevel: null }],
    ['cefrLevel as a number', { cefrLevel: 2 }],
    ['cefrLevel as a list of levels', { cefrLevel: ['A1', 'B2'] }],
    ['a valid level beside an invalid sibling', { cefrLevel: 'A2', deliberationSeconds: 61 }],
];

for (const [label, extra] of BAD) {
    test(`index 0: ${label} is refused`, async () => {
        await assertFails(ownDoc().set(saveShape(listWith(3, 0, extra))));
    });
    test(`index 5: ${label} is refused`, async () => {
        await assertFails(ownDoc().set(saveShape(listWith(8, 5, extra))));
    });
}

test('index 9: an out-of-range value is refused', async () => {
    await assertFails(ownDoc().set(saveShape(listWith(10, 9, { deliberationSeconds: 0 }))));
    await assertFails(ownDoc().set(saveShape(listWith(10, 9, { leaderboardWeights: 'standard' }))));
    await assertFails(ownDoc().set(saveShape(listWith(10, 9, { cefrLevel: 'C2' }))));
});

test('past index 9 the rule does not look; the clients clamp there', async () => {
    // Documents the limit rather than endorsing the value: saveClasses drops
    // an out-of-range setting before it writes, and _applyClassSettings
    // (and LeaderboardSystem.presetId for the scoring preset) ignores one on
    // the student device. Widen to the new last index when
    // validClassSettingsList grows: the case is then expected to flip to
    // refused.
    await assertSucceeds(ownDoc().set(saveShape(listWith(12, 11, { deliberationSeconds: 999 }))));
    await assertSucceeds(ownDoc().set(saveShape(listWith(12, 11, { leaderboardWeights: 'standard' }))));
    await assertSucceeds(ownDoc().set(saveShape(listWith(12, 11, { cefrLevel: 'C2' }))));
});

// ---------------------------------------------------------------------------
// The expression budget: no list, however long, may be refused for cost.
// ---------------------------------------------------------------------------

/** 60 entries, every one carrying all four settings: the costliest valid write. */
function worstCase() {
    const presets = ['default', 'writing', 'collaboration'];
    const levels = ['A1', 'A2', 'B1', 'B2'];
    return Array.from({ length: 60 }, (_, i) =>
        entry(i, { deliberationSeconds: 10 + (i % 51), infoMode: i % 2 ? 'shared' : 'role',
            leaderboardWeights: presets[i % 3], cefrLevel: levels[i % 4] }));
}

test('sixty plain entries (an older hub, a long-serving teacher) are accepted', async () => {
    await assertSucceeds(ownDoc().set(saveShape(listWith(60, -1, {}))));
});

test('sixty entries that ALL carry all four settings are accepted', async () => {
    await assertSucceeds(ownDoc().set(saveShape(worstCase())));
});

test('an admin writing the costliest list is accepted too', async () => {
    const asAdmin = env.authenticatedContext(ADMIN).firestore();
    await assertSucceeds(asAdmin.doc(`teacherClasses/${OWNER}`).set(saveShape(worstCase())));
});

test('the costliest list leaves headroom: it passes with two more ten-comparison calls appended', async () => {
    // Appends two calls of a ten-comparison function to the create/update
    // condition (three is the measured maximum; the header's table). If the
    // per-index check grows (more indices, a costlier entry test, a fifth
    // setting), the test fails before production starts refusing writes.
    const pad = '    function zzBudgetPad() { return ' +
        Array.from({ length: 10 }, () => '1 == 1').join(' && ') + '; }\n';
    const cond = 'isExistingAdmin()) && validClassSettingsList(request.resource.data);';
    assert.ok(RULES.includes(cond), 'the teacherClasses write condition moved; re-point this test');
    const padded = RULES
        .replace('    match /teacherClasses/{teacherUid} {', pad + '    match /teacherClasses/{teacherUid} {')
        .replace(cond, cond.slice(0, -1) + ' && ' +
            Array.from({ length: 2 }, () => 'zzBudgetPad()').join(' && ') + ';');
    const probe = await initializeTestEnvironment({
        projectId: 'demo-class-settings-budget',
        firestore: { rules: padded, host: '127.0.0.1', port: 8080 },
    });
    try {
        await probe.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().doc(`teachers/${OWNER}`).set({ activated: true });
        });
        const db = probe.authenticatedContext(OWNER).firestore();
        await assertSucceeds(db.doc(`teacherClasses/${OWNER}`).set(saveShape(worstCase())));
    } finally {
        await probe.cleanup();
    }
});

// ---------------------------------------------------------------------------
// Every shape an existing client writes is still accepted.
// ---------------------------------------------------------------------------

test('legacy saveClasses shape (no settings) is accepted', async () => {
    await assertSucceeds(ownDoc().set(saveShape([
        { name: 'B2 Tourism', week: 3, specId: 'C01', ownerUid: OWNER },
        { name: 'Default Class', week: 1, isDefault: true, specId: 'C00', ownerUid: OWNER },
    ])));
});

test('the sign-in migration shape (migratedFromLegacy) is accepted', async () => {
    await assertSucceeds(ownDoc().set({
        classes: [{ name: 'B2 Tourism', week: 3, specId: 'C01' }],
        ownerUid: OWNER,
        updatedAt: new Date().toISOString(),
        migratedFromLegacy: true,
    }));
});

test('an empty list and a doc with no classes key are accepted', async () => {
    await assertSucceeds(ownDoc().set(saveShape([])));
    await assertSucceeds(ownDoc().set({ ownerUid: OWNER }));
});

test('a non-map entry passes through as it always has', async () => {
    // saveClasses returns entries without a name untouched; the settings
    // check only applies to maps.
    await assertSucceeds(ownDoc().set(saveShape([null, entry(1, { infoMode: 'shared' })])));
});

test('an admin CAN repair any teacher\'s list with {classes: []}', async () => {
    const asAdmin = env.authenticatedContext(ADMIN).firestore();
    await assertSucceeds(asAdmin.doc(`teacherClasses/${OTHER}`).set({ classes: [] }));
});

test('an admin write is validated too', async () => {
    const asAdmin = env.authenticatedContext(ADMIN).firestore();
    await assertFails(asAdmin.doc(`teacherClasses/${OTHER}`).set({
        classes: [entry(0, { deliberationSeconds: 5 })],
    }));
});

test('the owner CAN delete their own doc', async () => {
    await assertSucceeds(ownDoc().set(saveShape([entry(0, { deliberationSeconds: 30 })])));
    await assertSucceeds(ownDoc().delete());
});

// ---------------------------------------------------------------------------
// Who may write is unchanged.
// ---------------------------------------------------------------------------

test('another teacher CANNOT write this teacher\'s list, valid settings or not', async () => {
    const asOther = env.authenticatedContext(OTHER).firestore();
    await assertFails(asOther.doc(`teacherClasses/${OWNER}`).set(saveShape([
        entry(0, { deliberationSeconds: 30, infoMode: 'role' }),
    ])));
    await assertFails(asOther.doc(`teacherClasses/${OWNER}`).delete());
});

test('a student CANNOT write, even a doc named after their own uid', async () => {
    const asStudent = env.authenticatedContext('anon-student-uid', {
        firebase: { sign_in_provider: 'anonymous' },
    }).firestore();
    await assertFails(asStudent.doc('teacherClasses/anon-student-uid').set({
        classes: [{ name: 'Fake', week: 1, infoMode: 'shared' }],
    }));
});

test('an unauthenticated client CANNOT write', async () => {
    const anon = env.unauthenticatedContext().firestore();
    await assertFails(anon.doc(`teacherClasses/${OWNER}`).set(saveShape([entry(0)])));
});

// ---------------------------------------------------------------------------
// Read stays public: the student app may be signed out.
// ---------------------------------------------------------------------------

test('an unauthenticated client CAN read the settings it follows', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
        await ctx.firestore().doc(`teacherClasses/${OWNER}`).set(saveShape([
            entry(0, { deliberationSeconds: 20, infoMode: 'shared' }),
        ]));
    });
    const anon = env.unauthenticatedContext().firestore();
    await assertSucceeds(anon.doc(`teacherClasses/${OWNER}`).get());
    await assertSucceeds(anon.collection('teacherClasses').get());
});

test('teardown', async () => { await env.cleanup(); });
