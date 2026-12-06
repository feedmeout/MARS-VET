/**
 * The selected class on a shared staff-room browser, twice over.
 *
 * 1. THE PREVIOUS TEACHER'S SELECTION SURVIVED THE OWNER SWEEP. The
 *    owner-mismatch guard exists because "logout is not the only way a
 *    teacher leaves a browser"; it dropped teacher A's cached classes and
 *    an earlier fix's class→arm pins, but not 'marsvet-selected-class'. Class names
 *    collide across teachers by design ("Α1", "Default Class"), so A's
 *    stale selection validated against B's list and the hub opened on the
 *    wrong class. The guard now clears the same trio handleLogout does.
 *
 * 2. AN UNHYDRATED LIST READ AS "DELETED". restoreFromStorage validated
 *    the stored name against getClasses(), and the hub's getClasses never
 *    returns [] — unhydrated, it synthesizes a Default Class. In the
 *    cold-cache window between DOMContentLoaded (mcInit, the sole caller)
 *    and the auth callback's Firestore read, a real stored class matched
 *    nothing and the persisted selection was permanently DELETED. It now
 *    defers exactly like the getClasses-undefined branch until
 *    'marsvet-classes' actually exists; a stored '[]' (last class deleted)
 *    is a hydrated answer and still validates.
 *
 * Fails against the unmodified tree: cases 1, 2 and 3 (3 of 6).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const HUB = read('ar-app/hub.html');
const APPSTATE = read('ar-app/js/app-state.js');

// ── 1. the owner-mismatch guard clears the whole trio ───────────────────────

/** The guard region, extracted the way hub-class-cache-ownership does. */
function runOwnerGuard({ cachedOwner, uid }) {
    const at = HUB.indexOf("const CLASSES_OWNER_KEY = 'marsvet-classes-owner-uid';");
    assert.notEqual(at, -1, 'the owner-mismatch guard must still exist');
    const end = HUB.indexOf("const localRaw = localStorage.getItem('marsvet-classes');", at);
    assert.notEqual(end, -1);
    const body = HUB.slice(at, end);
    const store = {
        'marsvet-classes-owner-uid': cachedOwner,
        'marsvet-classes': '[{"name":"Α1"}]',
        'marsvet-selected-class': 'Α1',
        'marsvet-condition-assignments': '{"Α1":"AR_ASYM"}',
    };
    const localStorage = {
        getItem: (k) => (k in store ? store[k] : null),
        removeItem: (k) => { delete store[k]; },
        setItem: (k, v) => { store[k] = String(v); },
    };
    // Same harness shape the repo's ownership test uses: NO window wired —
    // the guard must run its removals without touching window unguarded.
    // eslint-disable-next-line no-new-func
    new Function('localStorage', 'user', 'console', 'JSON', 'Array', body)(
        localStorage, { uid }, { warn() {} }, JSON, Array);
    return store;
}

test('case 1: another teacher\'s selected class is dropped with their cache', () => {
    const store = runOwnerGuard({ cachedOwner: 'teacher-A', uid: 'teacher-B' });
    assert.equal(store['marsvet-classes'], undefined);
    assert.equal(store['marsvet-selected-class'], undefined,
        'names collide by design — A\'s selection must not resolve against B\'s list');
    assert.equal(store['marsvet-condition-assignments'], undefined,
        'and the pins removal must still run AFTER the new line (no throw past it)');
});

test('case 2: the same teacher keeps all three', () => {
    const store = runOwnerGuard({ cachedOwner: 'teacher-A', uid: 'teacher-A' });
    assert.equal(store['marsvet-selected-class'], 'Α1');
    assert.equal(store['marsvet-classes'], '[{"name":"Α1"}]');
});

// ── 2. restoreFromStorage defers until the list is hydrated ─────────────────

function loadAppState({ store, classes }) {
    const ctx = {
        console: { log() {}, warn() {} },
        JSON, Object, Array, String,
        localStorage: {
            getItem: (k) => (k in store ? store[k] : null),
            setItem: (k, v) => { store[k] = String(v); },
            removeItem: (k) => { delete store[k]; },
        },
    };
    ctx.window = ctx;
    if (classes !== undefined) ctx.getClasses = () => classes;
    vm.createContext(ctx);
    vm.runInContext(APPSTATE, ctx);
    return ctx.window.AppState;
}

test('case 3: an unhydrated class list defers — the stored selection SURVIVES', () => {
    // The hub's getClasses synthesizes a Default Class when 'marsvet-classes'
    // is absent; validating against that fabrication deleted real selections.
    const store = { 'marsvet-selected-class': 'HVAC QA A' };
    const app = loadAppState({ store, classes: [{ name: 'Default Class', week: 1, isDefault: true }] });
    app.restoreFromStorage();
    assert.equal(store['marsvet-selected-class'], 'HVAC QA A',
        '"not loaded yet" must never be reported as "deleted"');
    assert.equal(app.getSelectedClassName(), 'HVAC QA A',
        'and the in-memory value carries it until validation can actually run');
});

test('case 4: a HYDRATED list still validates and clears a deleted class', () => {
    const store = {
        'marsvet-selected-class': 'HVAC QA A',
        'marsvet-classes': '[{"name":"B2"}]',
    };
    const app = loadAppState({ store, classes: [{ name: 'B2' }] });
    app.restoreFromStorage();
    assert.equal(store['marsvet-selected-class'], undefined,
        'a class genuinely gone from a real list is still cleared');
});

test('case 5: the last-class-deleted case ("[]" stored) still clears', () => {
    // '[]' means 'marsvet-classes' IS present: a hydrated, real answer.
    const store = {
        'marsvet-selected-class': 'HVAC QA A',
        'marsvet-classes': '[]',
    };
    const app = loadAppState({ store, classes: [] });
    app.restoreFromStorage();
    assert.equal(store['marsvet-selected-class'], undefined);
});

test('case 6: a matching hydrated class restores normally', () => {
    const store = {
        'marsvet-selected-class': 'B2',
        'marsvet-classes': '[{"name":"B2"}]',
    };
    const app = loadAppState({ store, classes: [{ name: 'B2' }] });
    app.restoreFromStorage();
    assert.equal(app.getSelectedClassName(), 'B2');
});
