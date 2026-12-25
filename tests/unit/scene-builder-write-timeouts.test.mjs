/**
 * Publish and Delete each keep the scene and story in one transaction.
 * A stalled read or commit needs a visible way to retry. The tests run
 * the real functions with a clock the test controls.
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, hubSource, fn as fnOf } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const HUB = hubSource();
const CUSTOM_SCENES = read('ar-app/js/custom-scenes.js');

const SAVE_FN = ['hubListStory', 'isSceneHotspot', 'dropSceneKeyDetail', 'sbSaveScene'].map((name) => fnOf(HUB, name)).join('\n');
const DELETE_FN = fnOf(HUB, 'sbDeleteScene');
const TIMEOUT_FN = fnOf(HUB, 'hubWithTimeout');
const ERROR_FN = fnOf(HUB, 'hubErrorText');
const BUDGET = HUB.match(/const HUB_SAVE_TIMEOUT_MS = \d+;/)[0];

const tick = () => new Promise((r) => setImmediate(r));

// Settles when the function returns; on a tree without the bound it never
// does, so a few turns of the loop stand in and the assertions below fail
// on their own instead of hanging the file.
const settled = (p) => Promise.race([p, (async () => { for (let i = 0; i < 20; i++) await tick(); })()]);

const UID = 'teacher-uid-1';
const SCN = 'hvac-refrigeration-01';
const LOC = 'walk-in-cooler';

/**
 * A realm holding the real sbSaveScene / sbDeleteScene over a document store
 * whose writes either settle at once or NEVER settle (`mode.hang`), and a
 * clock the test drives.
 */
function realm({ hang = false, saveSrc = SAVE_FN, deleteSrc = DELETE_FN } = {}) {
    const store = new Map();
    const calls = { status: [], warn: [], error: [], pending: [] };
    const timers = new Map();
    let nextTimer = 1;
    const mode = { hang };

    const docRef = (c, id) => {
        const path = `${c}/${id}`;
        return {
            get: async () => (mode.hangGet ? new Promise(() => {}) : {
                id, exists: store.has(path),
                data: () => JSON.parse(JSON.stringify(store.get(path)))
            }),
            set: (data) => {
                if (mode.hang) { calls.pending.push({ op: 'set', path }); return new Promise(() => {}); }
                store.set(path, JSON.parse(JSON.stringify(data)));
                return Promise.resolve();
            },
            delete: () => {
                if (mode.hang) { calls.pending.push({ op: 'delete', path }); return new Promise(() => {}); }
                store.delete(path);
                return Promise.resolve();
            }
        };
    };

    const scenario = {
        id: SCN, specialization: 'hvac',
        locations: [{ id: LOC, content: { hotspots: [
            { id: 'inspectors_clipboard', label: { en: 'Clipboard', el: 'Σημειωματάριο' } },
            { id: 'thermostat', label: { en: 'Thermostat', el: 'Θερμοστάτης' } }
        ] } }]
    };

    const ctx = {
        console: {
            warn: (...a) => calls.warn.push(a.join(' ')),
            error: (...a) => calls.error.push(a.join(' ')),
            log: () => {}
        },
        setTimeout: (fn, ms) => { const id = nextTimer++; timers.set(id, { fn, ms }); return id; },
        clearTimeout: (id) => { timers.delete(id); },
        Promise, JSON, Object, Array, String, Number,
        firebase: { firestore: { FieldValue: { serverTimestamp: () => 'TS' } } },
        db: {
            collection: (c) => ({ doc: (id) => docRef(c, id) }),
            async runTransaction(change) {
                const writes = [];
                const result = await change({
                    get: ref => ref.get(),
                    set: (ref, data) => writes.push(() => ref.set(data)),
                    delete: ref => writes.push(() => ref.delete())
                });
                for (const write of writes) await write();
                return result;
            }
        },
        document: { getElementById: () => ({ style: {}, textContent: '' }) },
        sbState: { scenarioId: SCN, locationId: LOC, existing: false, image: 'x', hotspots: [] },
        SB_ROLES: ['navigator', 'narrator', 'recorder', 'critic'],
        SCENARIOS_DATA: { hvac: { scenarios: [scenario] } },
        hubReadyStories: new Map([[SCN, scenario]]),
        currentTeacher: { uid: UID, email: 'teacher@school.gr' },
        // The fallback IS the string under test: sbT resolves through
        // window.i18nT at runtime, which is not loaded in a unit realm.
        sbT: (key, fallback) => fallback,
        hubT: (key, fallback) => fallback,
        sbStatus: (msg, kind) => calls.status.push({ msg, kind }),
        sbError: () => {},
        sbValidate: () => [],
        sbRefreshEditor: () => {},
        mvConfirm: async () => true,
        populateScenarioDropdown: () => {},
        populateCardsScenarioDropdown: () => {},
        pmPrintChanged: () => {},
        sbRetireOwnLegacyScene: async () => false,
        customScenarioOwnerUid: () => UID,
        customScenarioDocId: (id) => `${UID}__${id}`,
        sbFindScenario: (id) => {
            for (const spec of Object.values(ctx.SCENARIOS_DATA)) {
                const hit = (spec.scenarios || []).find((s) => s && s.id === id);
                if (hit) return hit;
            }
            return null;
        },
        sbContent: () => '',
        sbBuildSceneDoc: () => ({
            id: `cs__${UID}__${SCN}__${LOC}`, scenarioId: SCN, locationId: LOC,
            image: 'data:image/jpeg;base64,xx', createdBy: UID,
            hotspots: [{ n: 1, x: 10, y: 20, label: { en: 'Coil', el: 'Στοιχείο' },
                observation: { en: 'Look', el: 'Δες' }, roles: null }]
        })
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(CUSTOM_SCENES, ctx, { filename: 'custom-scenes.js' });
    vm.runInContext(read('ar-app/js/decision-text.js'), ctx);
    vm.runInContext(`${BUDGET}\n${TIMEOUT_FN}\n${ERROR_FN}\n${saveSrc}\n${deleteSrc}`, ctx);

    return {
        ctx, store, calls, timers, mode,
        fireTimers() {
            const due = [...timers.values()];
            timers.clear();
            due.forEach((t) => t.fn());
            return due;
        },
        save: () => ctx.sbSaveScene(),
        del: () => ctx.sbDeleteScene()
    };
}

// The shipped functions with the bounds undone, reconstructed from the
// current source so the unbounded version cannot drift into a hand-copied copy.
// Built lazily so only the cases that need them pay for it.
const withoutBound = src => {
    const start = 'await hubWithTimeout(db.runTransaction(';
    const end = '), HUB_SAVE_TIMEOUT_MS);';
    assert.ok(src.includes(start) && src.includes(end), 'the transaction has a timeout');
    return src.replace(start, 'await db.runTransaction(').replace(end, ');');
};
const oldSaveFn = () => withoutBound(SAVE_FN);
const oldDeleteFn = () => withoutBound(DELETE_FN);

// ── 1. premise: online, publish still lands both documents ─────────────────
test('1. a publish that settles writes the scene AND wires the scenario', async () => {
    const r = realm();
    await r.save();
    assert.ok(r.store.has(`customScenes/cs__${UID}__${SCN}__${LOC}`), 'scene doc written');
    const full = r.store.get(`customScenarios/${UID}__${SCN}`);
    assert.ok(full, 'scenario copy written');
    assert.equal(full.locations[0].customSceneId, `cs__${UID}__${SCN}__${LOC}`);
    assert.equal(r.calls.status.at(-1).kind, 'success');
    assert.equal(r.timers.size, 0, 'the budget timer is cleared on settle');
});

// ── 2. an unbounded publish stalls on "Saving scene…" forever ─────
test('2. OLD: an unsettled scene write left "Saving scene…" up with no way out', async () => {
    const r = realm({ hang: true, saveSrc: oldSaveFn() });
    r.save();
    for (let i = 0; i < 20; i++) await tick();
    assert.deepEqual(r.calls.status.map((s) => s.msg), ['Saving scene…']);
    assert.equal(r.timers.size, 0, 'nothing was ever going to break the stall');
    // …and the NEW code races that same write against the budget.
    const n = realm({ hang: true });
    n.save();
    for (let i = 0; i < 20; i++) await tick();
    assert.equal(n.timers.size, 1, 'the scene write must be racing a timer');
    assert.equal([...n.timers.values()][0].ms, 10000, 'on the shared 10 s budget');
});

// ── 3. an offline publish now TELLS the teacher what to do ─────────────────
test('3. a timed-out publish says keep the tab open and publish again', async () => {
    const r = realm({ hang: true });
    const done = r.save();
    for (let i = 0; i < 5; i++) await tick();
    r.fireTimers();
    await settled(done);
    const last = r.calls.status.at(-1);
    assert.match(last.msg, /keep the tab open/i, 'keep the unsaved work available');
    assert.match(last.msg, /press Save & publish scene again/, 'the teacher needs a way to retry');
    assert.doesNotMatch(last.msg, /could not save/i, 'the write may still land — do not call it failed');
    assert.equal(r.calls.error.length, 0, 'a timeout is a warning, not an error');

    // The connection drops while the story is being read.
    const s = realm();
    s.mode.hangGet = true;
    const saved = s.save();
    for (let i = 0; i < 20; i++) await tick();
    s.fireTimers();
    await settled(saved);
    assert.match(s.calls.status.at(-1).msg, /press Save & publish scene again/);
    assert.deepEqual([...s.store.keys()], [], 'a failed read leaves no orphaned photo');
    assert.equal(r.calls.warn.length, 1);
});

// ── 4. a write that REJECTS still reports as a failure ─────────────────────
test('4. a rejected write is still "Could not save"', async () => {
    const r = realm();
    r.ctx.db.runTransaction = () => Promise.reject(new Error('permission-denied'));
    await r.save();
    assert.match(r.calls.status.at(-1).msg, /^Could not save: permission-denied/);
});

// ── 5. the OLD delete did nothing visible at all ───────────────────────────
test('5. OLD: an unsettled delete produced no status whatsoever', async () => {
    const r = realm({ hang: true, deleteSrc: oldDeleteFn() });
    r.ctx.sbState.existing = true;
    r.del();
    for (let i = 0; i < 20; i++) await tick();
    assert.deepEqual(r.calls.status, [], 'confirm, then silence');
    assert.equal(r.timers.size, 0);
    assert.equal(r.ctx.sbState.existing, true, 'and the editor never left its pre-delete state');
});

// ── 6. an offline delete is bounded and reported honestly ──────────────────
test('6. a timed-out delete says keep the tab open and delete again', async () => {
    const r = realm({ hang: true });
    r.ctx.sbState.existing = true;
    const done = r.del();
    for (let i = 0; i < 5; i++) await tick();
    assert.equal(r.timers.size, 1, 'the delete must be racing a timer');
    r.fireTimers();
    await settled(done);
    const last = r.calls.status.at(-1);
    assert.match(last.msg, /We could not confirm that the .* was deleted/i);
    assert.match(last.msg, /keep the tab open/i);
    assert.equal(r.ctx.sbState.existing, true, 'the editor must not paint "deleted" for a delete that has not landed');
});

// ── 7. and a delete that settles still cleans up exactly as before ─────────
test('7. an online delete removes the scene, unwires the scenario, resets the editor', async () => {
    const r = realm();
    await r.save();
    r.ctx.sbState.existing = true;
    await r.del();
    assert.ok(!r.store.has(`customScenes/cs__${UID}__${SCN}__${LOC}`), 'scene doc gone');
    const full = r.store.get(`customScenarios/${UID}__${SCN}`);
    assert.equal(full.locations[0].customSceneId, undefined, 'pointer unwired');
    assert.equal(r.ctx.sbState.existing, false);
    assert.equal(r.calls.status.at(-1).kind, 'success');
});
