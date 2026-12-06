/**
 * A teacher's class→arm pins went stale on the second device, and a
 * stale device deleted the ones it had never learned.
 *
 * The pin decides which cell of the 2x2 a class is in — the study's whole
 * design. The fix gave it a per-teacher cloud doc and hydrated it on sign-in, but
 * the hydration sat behind `if (!Object.keys(pins).length)`, and that read was
 * the ONLY read of teacherConditions/{uid} in the tree: no snapshot listener,
 * no other get. So once a browser held any pin at all it never learned another.
 *
 * Two consequences, both measured in real browsers against the emulator, same
 * teacher account in two separate profiles:
 *
 *   1. A class pinned on device B read as UNPINNED on device A. There
 *      _getClassPin returns null, the Teams picker renders unlocked (the
 *      __mcConditionsHydrated latch is set either way), and createTeams mints
 *      teams with the picker's value — "No Condition" by default. Those
 *      students carry team.condition null, ConditionSystem never resolves an
 *      arm, and their sessions export as not_assigned while the app still
 *      renders them the asymmetric default.
 *
 *   2. saveConditionAssignments `set()` the whole document from the local map,
 *      so the stale device's next unrelated save DELETED the pins it did not
 *      know about — permanently, since the cloud doc is the only thing another
 *      device can hydrate from.
 *
 * MEASURED, device A pinning A1 then device B signing in and pinning B2:
 *
 *                                      before        after
 *   B's map right after sign-in        {}            {A1}
 *   cloud after B's save               {B2}          {A1, B2}
 *   cloud after stale A saves again    {A1}          {A1, B2}
 *   cloud after A deliberately clears  —             {B2}
 *
 * That last row is why the merge is not simply Object.assign: an absent key is
 * indistinguishable from a key the device never learned, so a deliberate
 * clear would be resurrected by the remote copy. The three call sites that
 * remove a pin — clear, rename, delete-class — name the class they removed.
 *
 * Since the live pin sync (hub-arm-cleared-elsewhere) the per-teacher doc is
 * no longer read-merge-written at all: every call site names the classes it
 * changed, and only those are written, as a field merge, so a device cannot
 * delete or overwrite a pin it did not change. The sign-in hydration takes a
 * class's cloud pin and keeps a local pin the cloud has no record of. The
 * legacy global doc keeps its read-merge-write. The cases below check that.
 *
 * The first-run migration from the legacy global doc filtered by class NAME
 * only, and names collide across teachers by design ("Α1", "Β2"): teacher B
 * with no teacherConditions doc, signing in on a fresh browser, took teacher
 * A's pin for B's own "Β2", wrote it to teacherConditions/B, and the next
 * Teams paint restamped B's teams into A's arm. It now takes a legacy pin
 * only when its assignedBy is the signing-in teacher's email. Mutation: drop the
 * assignedBy check and the "another teacher's pin" and "no owner" tests
 * below fail (2 of them fail against the unmodified tree). Nor does it take
 * one for a class the per-teacher doc records as cleared, which an earlier
 * version of the live pin sync (5bcde02) wrote back beside the clear record.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const HUB = readFileSync(resolve(repo, 'ar-app/hub.html'), 'utf8');

/**
 * The whole condition-pin hydration block, from its own storage-key const to
 * the catch that closes it. NOT a fixed byte window: the block grew when the
 * merge went in, and a window sized to the old one silently stops covering
 * the code it is meant to be asserting about.
 */
function hydrationBlock() {
    const at = HUB.indexOf("const PIN_KEY = 'marsvet-condition-assignments';");
    assert.notEqual(at, -1, 'the hydration block moved — re-point this test');
    const end = HUB.indexOf("console.warn('[hub] Condition-pin hydration failed:", at);
    assert.notEqual(end, -1, 'the hydration block no longer ends in its own catch');
    return HUB.slice(at, end);
}

/** A function body, brace-matched from its signature. */
function body(src, sig) {
    const at = src.indexOf(sig);
    assert.notEqual(at, -1, 'missing: ' + sig);
    let i = at + sig.length - 1;
    while (src[i] !== '{') i++;
    let depth = 0;
    for (let j = i; j < src.length; j++) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(i, j + 1); }
    }
    throw new Error('unbalanced: ' + sig);
}

const SAVE = body(HUB, 'function saveConditionAssignments(assignments, changed) {');

// ── the hydration reads the cloud every time ────────────────────────────────

test('the pin hydration is no longer behind an emptiness guard', () => {
    const block = hydrationBlock();
    const iGuard = block.indexOf('if (!Object.keys(pins).length) {');
    assert.equal(iGuard, -1,
        'the cloud read is behind the emptiness guard again — a second device goes stale');
    assert.match(block, /const cdoc = await db\.collection\('teacherConditions'\)\.doc\(user\.uid\)\.get\(\);/,
        'the per-teacher doc must still be read on sign-in');
});

test('it merges class by class, and never stores the cloud copy whole', () => {
    const block = hydrationBlock();
    assert.match(block, /applyPinRecord\(pins, \{ assignments: hydrated, cleared \}, null\)/,
        'the hydration must apply the cloud record to this device\'s map by the shared rule');
    assert.match(block, /localStorage\.setItem\(PIN_KEY, JSON\.stringify\(pins\)\)/,
        'the merged map is what gets stored, not the cloud copy');
    assert.ok(!/localStorage\.setItem\(PIN_KEY, JSON\.stringify\(hydrated\)\)/.test(block),
        'writing the cloud copy whole would discard a pin set on this device');
});

test('the legacy global doc stays a first-run migration only', () => {
    // It is keyed by class NAME across every teacher. Re-reading it on a
    // device that already has pins would re-import pins since changed.
    const block = hydrationBlock();
    assert.match(block, /if \(!hydrated && localEmpty\) \{/,
        'the legacy migration must stay gated on a genuinely empty device');
});

// ── the save cannot delete what it never saw ────────────────────────────────

test('the per-teacher doc is written per class, and the legacy doc is still read first', () => {
    // A write of the whole map — blind or merged over a read — let a device
    // delete or overwrite pins it never changed.
    assert.ok(!/_ref\.get\(\)/.test(SAVE), 'the per-teacher doc is read-merge-written again');
    assert.match(SAVE, /db\.collection\('teacherConditions'\)\.doc\(_uid\)\.set\(\{\s*assignments: _pins,/,
        'the per-teacher write must carry only the changed classes\' pins');
    assert.match(SAVE, /\}, \{ merge: true \}\)/, 'and be a field merge');
    assert.match(SAVE, /_changed\.forEach\(\(cls\) => \{\s*if \(assignments\[cls\]\) \{\s*_pins\[cls\] = assignments\[cls\];/);
    assert.match(SAVE, /_legacy\.get\(\)/, 'the global doc is written blind again');
    assert.equal((SAVE.match(/_mergeRemote\(remote\)/g) || []).length, 1);
});

test('the legacy doc: local wins per class, and a removal is honoured', () => {
    const merge = body(SAVE, 'const _mergeRemote = (remote) => {');
    assert.match(merge, /Object\.assign\(\{\}, remote \|\| \{\}, _stored\)/,
        'this device\'s pins must sit ON TOP of the stored ones');
    assert.match(merge, /_removed\.forEach\(\(cls\) => \{ delete merged\[cls\]; \}\)/,
        'without this a deliberate clear is resurrected by the remote copy');
});

test('an offline read does not block the legacy write', () => {
    // A teacher on a dropped connection must still be able to pin a class;
    // their own map is simply all there is to write. The per-teacher write
    // reads nothing.
    assert.equal((SAVE.match(/\.catch\(\(\) => \(\{\}\)\)/g) || []).length, 1);
});

test('every site that REMOVES a pin says which one', () => {
    // clear, rename (the old name goes), and delete-class. A removal that
    // forgets to name itself is never written, and the other browsers keep
    // the pin.
    const removals = [...HUB.matchAll(/delete assignments\[selected\];\s*\n\s*saveConditionAssignments\(([^)]*)\)/g)];
    assert.equal(removals.length, 3,
        'expected the clear, rename and delete-class sites, found ' + removals.length);
    for (const m of removals) {
        assert.match(m[1], /^assignments, \[selected(, newName)?\]$/,
            'a removal that does not name the class: ' + m[0].replace(/\s+/g, ' '));
    }
});

test('every assignment names the class it pinned', () => {
    // The assign branch and the New class dialog. A class left out of the
    // list is pinned here and nowhere else.
    const assigns = [...HUB.matchAll(/assignments\[(selected|name)\] = \{[^}]*\};\s*\n\s*saveConditionAssignments\(assignments, \[(\w+)\]\);/g)];
    assert.equal(assigns.length, 2, 'the assign call sites moved — re-point this test');
    for (const m of assigns) assert.equal(m[2], m[1], 'an assignment that names another class: ' + m[0]);
});

// ── the legacy migration takes only the teacher's own pins ──────────────────

/**
 * Lift the migration filter (from the email const, or `let mine = null;` on
 * a tree without one, to the line that nulls an empty result) and run it
 * against a legacy map, the device's class list and the per-teacher doc's
 * clear records.
 */
function runMigrationFilter(lp, ownClasses, email, cleared = null) {
    const block = hydrationBlock();
    const mineAt = block.indexOf('let mine = null;');
    const endMarker = 'if (!Object.keys(mine).length) mine = null;';
    const to = block.indexOf(endMarker, mineAt);
    assert.ok(mineAt !== -1 && to !== -1, 'the migration filter moved — re-point this test');
    const emailAt = block.indexOf('const myEmail');
    const from = emailAt !== -1 && emailAt < mineAt ? emailAt : mineAt;
    const src = block.slice(from, to + endMarker.length) + '\n}\nreturn mine;';
    const store = { 'marsvet-classes': JSON.stringify(ownClasses.map((name) => ({ name }))) };
    const localStorage = { getItem: (k) => (k in store ? store[k] : null) };
    // eslint-disable-next-line no-new-func
    return new Function('lp', 'user', 'localStorage', 'cleared', src)(lp, { email }, localStorage, cleared);
}

test('the legacy migration does not take another teacher\'s pin for a same-name class', () => {
    const lp = {
        'Β2': { condition: 'PAPER_SYMMETRIC', assignedBy: 'teacher.a@example.org' },
        'Γ1': { condition: 'AR_SYMMETRIC', assignedBy: 'Teacher.B@example.org' },
    };
    const mine = runMigrationFilter(lp, ['Β2', 'Γ1'], 'teacher.b@example.org');
    assert.deepEqual(Object.keys(mine || {}), ['Γ1'],
        'B must keep only the pin B set; A\'s "Β2" pin must stay behind');
});

test('the legacy migration still carries this teacher\'s own pins', () => {
    const lp = { 'Α1': { condition: 'AR_ASYMMETRIC', assignedBy: 'teacher.a@example.org' } };
    const mine = runMigrationFilter(lp, ['Α1'], 'teacher.a@example.org');
    assert.equal(mine && mine['Α1'] && mine['Α1'].condition, 'AR_ASYMMETRIC');
});

test('a legacy pin with no owner is not migrated', () => {
    const lp = {
        'Α1': { condition: 'AR_ASYMMETRIC', assignedBy: 'unknown' },
        'Α2': { condition: 'AR_SYMMETRIC' },
    };
    assert.equal(runMigrationFilter(lp, ['Α1', 'Α2'], 'teacher.a@example.org'), null);
});

test('a legacy pin for a class the per-teacher doc records as cleared is not migrated', () => {
    // The hub that cleared it deleted it from the global map too, so the
    // entry is one an older copy put back. Migrated, it would lie beside the
    // clear record and read as an assignment to anything reading the map.
    const lp = {
        'Α1': { condition: 'AR_ASYMMETRIC', assignedBy: 'teacher.a@example.org' },
        'Α2': { condition: 'AR_SYMMETRIC', assignedBy: 'teacher.a@example.org' },
    };
    const mine = runMigrationFilter(lp, ['Α1', 'Α2'], 'teacher.a@example.org',
        { 'Α1': '2026-09-01T11:00:00.000Z' });
    assert.deepEqual(Object.keys(mine || {}), ['Α2'], 'the cleared class was migrated');
});
