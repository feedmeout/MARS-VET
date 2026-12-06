/**
 * The cache that outlived the bug it was caching.
 *
 * ── The finding ───────────────────────────────────────────────────────────
 *
 * The fix corrected "Mark shared" counting one click twice. It stopped NEW
 * double-counts. It could not undo the ones already written to
 * `localStorage['marsvet-cases-tiles::<scenario>']`, and that cache never
 * comes down: `_saveCasesTileSnapshot` merges field-wise with `Math.max`, so a
 * persisted number can only ever grow.
 *
 * That would be a cosmetic leftover if the snapshot stayed on the device. It
 * does not. `_readCasesTileSnapshot` has TWO callers:
 *
 *   _completionTileMetrics()      → the student's completion tiles
 *   the finalize path (~line 9512) → teamMetrics on the shared teamDrafts doc
 *
 * and every teammate folds that shared doc in with `Math.max` of their own. So
 * one device carrying a pre-fix number re-inflates the whole team — and each
 * teammate who takes it adopts it as their own permanent floor.
 *
 * ── The shape of the fix ──────────────────────────────────────────────────
 *
 * Two consumers, ONE chokepoint: both read through `_readCasesTileSnapshot`,
 * so the version gate goes there and covers both. The snapshot now carries the
 * version of the code that wrote it; one with no stamp predates the fix and is
 * discarded — not corrected, because the finding was a duplicate-EVENT bug and no
 * arithmetic turns a bad count into a good one. Discarding under-reports for
 * the rest of that scenario, which is the safe direction to be wrong in.
 *
 * The progress doc recorded the fix as needing to "reach all devices at once".
 * It does not, and that is the point of the stamp: a device that has not yet
 * updated has not yet re-read its snapshot either, so each one self-heals on
 * its next load with no coordination.
 *
 * ── How the tests work ────────────────────────────────────────────────────
 *
 * They run the REAL methods, lifted out of a 10k-line file that cannot be
 * imported, against a real localStorage stand-in. Asserting on source text
 * would not catch a class-name error: `App.CASES_TILE_SNAPSHOT_VERSION`
 * parses perfectly and throws only in front of a student.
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
const APP = readFileSync(resolve(repo, 'ar-app/app.js'), 'utf8');

/** Brace-matched method extraction — never a fixed-size window. */
function method(name) {
    const at = APP.indexOf('\n    ' + name + '(');
    assert.notEqual(at, -1, name + ' was renamed');
    let depth = 0, i = APP.indexOf('{', at), inStr = null, inLine = false, inBlock = false;
    for (; i < APP.length; i++) {
        const c = APP[i], n = APP[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && n === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && n === '/') { inLine = true; i++; continue; }
        if (c === '/' && n === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, name + ' braces did not balance');
    const body = APP.slice(at, i + 1);
    assert.ok(body.length > 80, name + ' extract is suspiciously short');
    return body;
}

/** The version the shipping code writes and demands. */
function shippedVersion() {
    const m = APP.match(/static get CASES_TILE_SNAPSHOT_VERSION\(\) \{ return (\d+); \}/);
    assert.ok(m, 'the snapshot version constant is gone');
    return Number(m[1]);
}

/**
 * A live object carrying the REAL _saveCasesTileSnapshot / _readCasesTileSnapshot
 * / _casesTileKey, with a real localStorage stand-in and a stub CASES.
 */
function makeApp(summary) {
    const store = new Map();
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const src = [
        'return (function (localStorage, window, MARSVETApp) {',
        '  const obj = {',
        '    currentScenario: { id: "hvac-refrigeration-01" },',
        '    casesEnabled: true,',
        '    ' + method('_casesTileKey').trim().replace(/^\n?\s*/, '') + ',',
        '    ' + method('_saveCasesTileSnapshot').trim().replace(/^\n?\s*/, '') + ',',
        '    ' + method('_readCasesTileSnapshot').trim().replace(/^\n?\s*/, ''),
        '  };',
        '  return obj;',
        '})',
    ].join('\n');

    const factory = new Function(src)();
    const win = { CASES: { exportResearchData: () => ({ summary }) } };
    // The static the methods reference. Named MARSVETApp deliberately:
    // writing `App.` instead parses fine, and only running the methods catches it.
    const MARSVETApp = { CASES_TILE_SNAPSHOT_VERSION: shippedVersion() };
    const app = factory(localStorage, win, MARSVETApp);
    return { app, store, key: 'marsvet-cases-tiles::hvac-refrigeration-01' };
}

// ---------------------------------------------------------------------------

test('the constant the code writes is the constant it demands', () => {
    // Two literals that must agree. If the writer and the reader ever name
    // different versions, every snapshot is discarded on every load and the
    // reload-safety the cache exists for is silently gone.
    const save = method('_saveCasesTileSnapshot');
    const read = method('_readCasesTileSnapshot');
    assert.match(save, /v: MARSVETApp\.CASES_TILE_SNAPSHOT_VERSION/);
    assert.match(read, /Number\(v\.v\) !== MARSVETApp\.CASES_TILE_SNAPSHOT_VERSION/);
    // And the class actually exists under that name.
    assert.match(APP, /^class MARSVETApp \{/m,
        'the static is referenced through a class name that is not declared');
});

test('a pre-O-07 snapshot is refused, not adopted', () => {
    const { app, store, key } = makeApp({ totalSharingEvents: 3, totalContributions: 2,
                                          interdependenceScore: 40, integrationScore: 55 });
    // Exactly what a device that ran the old code left behind: no version, and
    // a sharing count inflated by the double-count bug.
    store.set(key, JSON.stringify({
        interdependenceScore: 80, integrationScore: 90,
        totalSharingEvents: 12, totalContributions: 9, ts: 1,
    }));
    assert.equal(app._readCasesTileSnapshot(), null,
        'the unstamped snapshot was trusted');
});

test('and it is REMOVED, so the never-regress merge cannot re-adopt it', () => {
    // Refusing to return it is not enough. _saveCasesTileSnapshot reads the
    // previous snapshot to avoid regressing it; if the stale key survived, the
    // very next tracked event would read 12 back and make it the new floor.
    const { app, store, key } = makeApp({ totalSharingEvents: 3, totalContributions: 2,
                                          interdependenceScore: 40, integrationScore: 55 });
    store.set(key, JSON.stringify({ totalSharingEvents: 12, totalContributions: 9, ts: 1 }));
    app._readCasesTileSnapshot();
    assert.equal(store.has(key), false, 'the stale snapshot is still on the device');

    app._saveCasesTileSnapshot();
    const after = JSON.parse(store.get(key));
    assert.equal(after.totalSharingEvents, 3,
        'the inflated count came back through the never-regress merge');
    assert.equal(after.totalContributions, 2);
    assert.equal(after.v, shippedVersion(), 'the new snapshot is unstamped');
});

test('a current-version snapshot is still honoured', () => {
    // The negative tests above would all pass if the gate discarded
    // EVERYTHING — which would quietly delete the reload safety (Minor 11)
    // the cache was added for.
    const { app, store, key } = makeApp({ totalSharingEvents: 1, totalContributions: 1,
                                          interdependenceScore: 10, integrationScore: 10 });
    store.set(key, JSON.stringify({
        v: shippedVersion(),
        interdependenceScore: 70, integrationScore: 60,
        totalSharingEvents: 5, totalContributions: 4, ts: 1,
    }));
    const snap = app._readCasesTileSnapshot();
    assert.ok(snap, 'a stamped snapshot was discarded');
    assert.equal(snap.totalSharingEvents, 5);
    assert.equal(store.has(key), true, 'a valid snapshot must not be deleted');
});

test('reload safety still works — a stamped snapshot is not regressed', () => {
    // The exact scenario Minor 11 fixed: the page reloaded, CASES is back to
    // zero, and the persisted numbers must survive the next save.
    const { app, store, key } = makeApp({ totalSharingEvents: 0, totalContributions: 0,
                                          interdependenceScore: 0, integrationScore: 0 });
    store.set(key, JSON.stringify({
        v: shippedVersion(),
        interdependenceScore: 70, integrationScore: 60,
        totalSharingEvents: 5, totalContributions: 4, ts: 1,
    }));
    app._saveCasesTileSnapshot();
    const after = JSON.parse(store.get(key));
    assert.equal(after.totalSharingEvents, 5, 'a reload wiped the persisted count');
    assert.equal(after.interdependenceScore, 70);
});

test('the version field itself is never max-merged', () => {
    // `v` is an identifier, not a measurement. Running it through the
    // field-wise Math.max would let an old snapshot claiming a higher version
    // survive the very gate that is meant to drop it.
    const save = method('_saveCasesTileSnapshot');
    assert.match(save, /k !== 'ts' && k !== 'v'/,
        'the version is being treated as a number to maximise');

    const { app, store, key } = makeApp({ totalSharingEvents: 1, totalContributions: 1,
                                          interdependenceScore: 1, integrationScore: 1 });
    store.set(key, JSON.stringify({ v: 99, totalSharingEvents: 40, ts: 1 }));
    app._readCasesTileSnapshot();          // v=99 !== shipped → dropped
    app._saveCasesTileSnapshot();
    const after = JSON.parse(store.get(key));
    assert.equal(after.v, shippedVersion());
    assert.equal(after.totalSharingEvents, 1, 'a forged version smuggled a count through');
});

test('both consumers read through the one gate', () => {
    // The reason a single guard is enough. If a third reader ever parses the
    // key directly, it bypasses the version check and the team-wide
    // re-inflation path reopens.
    // Counted as `this.`-qualified CALLS: a bare-name count also matches the
    // method's own declaration, which is how the assertion first read 4 and
    // would have kept passing with one real caller removed.
    const readers = (APP.match(/this\._readCasesTileSnapshot\(\)/g) || []).length;
    assert.equal(readers, 3,
        `expected 3 call sites (tiles, teamDrafts mirror, the never-regress merge); found ${readers}`);
    // And nothing touches the storage key outside the two snapshot methods.
    // Checked by POSITION rather than by a `getItem(this._casesTileKey())`
    // pattern: the reader hoists the key into a local now, so a pattern match
    // silently found zero and would have passed no matter who read the key.
    const keyUses = [...APP.matchAll(/this\._casesTileKey\(\)/g)].map((m) => m.index);
    assert.ok(keyUses.length >= 2, 'the snapshot key is no longer built centrally');
    const readAt = APP.indexOf(method('_readCasesTileSnapshot'));
    const saveAt = APP.indexOf(method('_saveCasesTileSnapshot'));
    const readEnd = readAt + method('_readCasesTileSnapshot').length;
    const saveEnd = saveAt + method('_saveCasesTileSnapshot').length;
    for (const at of keyUses) {
        const inside = (at >= readAt && at < readEnd) || (at >= saveAt && at < saveEnd);
        assert.ok(inside,
            `the snapshot key is used at offset ${at}, outside the version gate`);
    }
});
