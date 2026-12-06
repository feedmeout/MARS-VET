/**
 * AppState.getClassSpecId — canonical class → C## spec-id resolution.
 *
 * Pins the fix for a blocking defect: the class → C## resolution used to go
 * through PseudonymisedIds.lookupClassroomPseudoId — a DEVICE-LOCAL
 * localStorage map that is never synced — with a raw-class-name fallback.
 * On a fresh browser the lookup missed, every teams query ran with the raw
 * class name (matching nothing), and re-creating teams minted fresh C##/T###
 * ids that silently overwrote the originals in Firestore.
 *
 * The canonical helper must:
 *   - prefer the SYNCED cls.specId from the teacher's class record
 *     (stamped by saveClasses into teacherClasses/{uid});
 *   - use the local pseudonym map ONLY to migrate legacy devices, writing
 *     the resolved id back into the class record (save → sync);
 *   - NEVER fall back to the raw class name;
 *   - work without a getClasses() global (teacher-dashboard context) by
 *     reading the persisted 'marsvet-classes' list — the attention-queue
 *     contract: window.AppState.getClassSpecId(<session class name>).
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
const SRC = resolve(here, '..', '..', 'ar-app', 'js', 'app-state.js');
const code = readFileSync(SRC, 'utf8');

/**
 * Load app-state.js in an isolated realm.
 * @param {Object} opts
 *   classes        — return value of the getClasses() global (omit to leave
 *                    getClasses undefined, i.e. the teacher-dashboard case)
 *   storedClasses  — JSON-serialised into localStorage 'marsvet-classes'
 *   pseudoLookup   — map name → C## for the PseudonymisedIds lookup stub
 *   withSave       — define a saveClasses() global capturing its argument
 */
function loadAppState(opts = {}) {
    const store = new Map();
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    if (opts.storedClasses) {
        store.set('marsvet-classes', JSON.stringify(opts.storedClasses));
    }

    const win = {};
    win.localStorage = localStorage;
    const saved = [];
    const ctx = {
        window: win,
        localStorage,
        console: { log() {}, warn() {}, error() {} },
    };
    if (opts.classes) {
        ctx.getClasses = () => opts.classes;
    }
    if (opts.withSave) {
        ctx.saveClasses = (classes) => saved.push(classes);
    }
    if (opts.pseudoLookup) {
        ctx.PseudonymisedIds = {
            DEFAULT_CLASSROOM_NAME: 'Default Class',
            DEFAULT_CLASSROOM_ID: 'C00',
            lookupClassroomPseudoId: (name) =>
                (name === 'Default Class' ? 'C00' : (opts.pseudoLookup[name] || null)),
        };
        win.PseudonymisedIds = ctx.PseudonymisedIds;
    }
    ctx.globalThis = ctx;
    vm.runInNewContext(code, ctx);
    return { AppState: win.AppState, saved, store };
}

test('prefers the SYNCED cls.specId over the device-local pseudonym map', () => {
    const { AppState } = loadAppState({
        classes: [{ name: 'HVAC QA A', week: 3, specId: 'C01' }],
        // A conflicting local map (as after a storage clear / other device
        // allocated a different slot) must NOT win.
        pseudoLookup: { 'HVAC QA A': 'C07' },
    });
    assert.equal(AppState.getClassSpecId('HVAC QA A'), 'C01');
});

test('never falls back to the raw class name — unresolvable → null', () => {
    const { AppState } = loadAppState({
        classes: [{ name: 'HVAC QA A', week: 3 }], // no specId anywhere
        pseudoLookup: {},                          // and no local mapping
    });
    assert.equal(AppState.getClassSpecId('HVAC QA A'), null);
    assert.equal(AppState.getClassSpecId('Ghost Class'), null);
    // The selected-class variant inherits the same guarantee.
    AppState.setSelectedClass('HVAC QA A');
    assert.equal(AppState.getSelectedClassSpecId(), null);
});

test('legacy device migration: local map resolves AND is written back via saveClasses', () => {
    const classes = [{ name: 'Legacy Class', week: 2 }];
    const { AppState, saved } = loadAppState({
        classes,
        pseudoLookup: { 'Legacy Class': 'C03' },
        withSave: true,
    });
    assert.equal(AppState.getClassSpecId('Legacy Class'), 'C03');
    // Migration write-back: the class record was stamped and saved so the
    // resolved id syncs to teacherClasses/{uid} for every other device.
    assert.equal(saved.length, 1);
    assert.equal(saved[0][0].specId, 'C03');
});

test('spec-format ids and class objects pass through', () => {
    const { AppState } = loadAppState({ classes: [] });
    assert.equal(AppState.getClassSpecId('C05'), 'C05');
    assert.equal(AppState.getClassSpecId({ name: 'X', specId: 'C02' }), 'C02');
    assert.equal(AppState.getClassSpecId(null), null);
    assert.equal(AppState.getClassSpecId(''), null);
});

test('Default Class sandbox resolves to the fixed reserved id C00', () => {
    // Even with PseudonymisedIds absent and no class record.
    const { AppState } = loadAppState({ classes: [] });
    assert.equal(AppState.getClassSpecId('Default Class'), 'C00');
    // isDefault-flagged record without a stamped specId also pins to C00.
    const { AppState: AS2 } = loadAppState({
        classes: [{ name: 'Default Class', isDefault: true }],
    });
    assert.equal(AS2.getClassSpecId('Default Class'), 'C00');
});

test('teacher-dashboard contract: resolves from localStorage when getClasses is undefined', () => {
    // No getClasses() global on the dashboard page — the helper must read
    // the same persisted list the hub writes ('marsvet-classes'), where the
    // hydrated class records carry their synced specId.
    const { AppState } = loadAppState({
        storedClasses: [{ name: 'HVAC QA A', week: 3, specId: 'C01' }],
    });
    assert.equal(AppState.getClassSpecId('HVAC QA A'), 'C01');
    // Still no raw-name fallback without a record.
    assert.equal(AppState.getClassSpecId('Not A Class'), null);
});
