/**
 * The Scene Builder's Publish and Delete awaited Firestore writes with
 * no timeout, so offline they hung silently.
 *
 *     sbStatus('Saving scene…');
 *     await db.collection('customScenes').doc(sceneDoc.id).set(sceneDoc);
 *     ...
 *     await db.collection('customScenarios').doc(sbSaveDocId).set({...});
 *
 * A Firestore write promise settles on SERVER ACK; offline it never settles.
 * The status line stayed on "Saving scene…" for as long as the tab lived, the
 * catch never ran, and every further click on Publish queued another full
 * copy of a ~200 KB image document. sbDeleteScene had the same shape after
 * its confirm dialog — a `.delete()` and a `.set()` with no bound — and there
 * it was worse: no status was set before the awaits at all, so the teacher
 * saw NOTHING happen after confirming a "permanent" delete.
 *
 * The file already had the answer (hubWithTimeout / HUB_SAVE_TIMEOUT_MS,
 * used by saveSubject and the team-grade commit); sbSaveScene and sbDeleteScene were
 * simply never wrapped. Now both writes in each function are raced against
 * the 10 s budget and a timeout reports the one thing that decides the
 * outcome: keep the tab open — and, because the scenario wiring after a
 * timed-out first write never ran, press Publish / Delete again once online.
 *
 * Deliberately NOT changed: the wording of the success paths, the order of
 * the writes (pinned by scene-ownership-followup), and the honest
 * "could not save" branch for a write that actually REJECTS.
 *
 * Behavioural tests over the real functions, lifted from hub.html and run
 * against a store whose writes can be told to never settle, with a clock the
 * test controls.
 *
 * Fails against the unmodified tree: cases 2, 3, 5 and 6 (4 of 7).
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
const CUSTOM_SCENES = read('ar-app/js/custom-scenes.js');

// Brace-matched, skipping strings and comments (sbSaveScene carries template
// literals with `${}` inside them).
function extractFunction(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} not found — renamed?`);
    const open = src.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return src.slice(start, i + 1);
}

const SAVE_FN = extractFunction(HUB, 'async function sbSaveScene()');
const DELETE_FN = extractFunction(HUB, 'async function sbDeleteScene()');
const TIMEOUT_FN = extractFunction(HUB, 'function hubWithTimeout(promise, ms)');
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
            get: async () => ({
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
        db: { collection: (c) => ({ doc: (id) => docRef(c, id) }) },
        document: { getElementById: () => ({ style: {}, textContent: '' }) },
        sbState: { scenarioId: SCN, locationId: LOC, existing: false, image: 'x', hotspots: [] },
        SB_ROLES: ['navigator', 'narrator', 'recorder', 'critic'],
        SCENARIOS_DATA: { hvac: { scenarios: [scenario] } },
        currentTeacher: { uid: UID, email: 'teacher@school.gr' },
        // The fallback IS the string under test: sbT resolves through
        // window.i18nT at runtime, which is not loaded in a unit realm.
        sbT: (key, fallback) => fallback,
        sbStatus: (msg, kind) => calls.status.push({ msg, kind }),
        sbError: () => {},
        sbValidate: () => [],
        sbRefreshEditor: () => {},
        mvConfirm: async () => true,
        populateScenarioDropdown: () => {},
        populateCardsScenarioDropdown: () => {},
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
    vm.runInContext(`${BUDGET}\n${TIMEOUT_FN}\n${saveSrc}\n${deleteSrc}`, ctx);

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

// The shipped functions with the bounds undone — reconstructed from the
// CURRENT source so the "old" code cannot drift into a hand-copied fossil.
// Built lazily so only the cases that need them fail on a tree without the fix.
const oldSaveFn = () => {
    const a = "await hubWithTimeout(db.collection('customScenes').doc(sceneDoc.id).set(sceneDoc), HUB_SAVE_TIMEOUT_MS);";
    const b = "await hubWithTimeout(db.collection('customScenarios').doc(sbSaveDocId).set({";
    const c = '}), HUB_SAVE_TIMEOUT_MS);';
    assert.ok(SAVE_FN.includes(a) && SAVE_FN.includes(b) && SAVE_FN.includes(c),
        'the bounded scene-builder writes must still be there to un-do');
    return SAVE_FN
        .replace(a, "await db.collection('customScenes').doc(sceneDoc.id).set(sceneDoc);")
        .replace(b, "await db.collection('customScenarios').doc(sbSaveDocId).set({")
        .replace(c, '});');
};
const oldDeleteFn = () => {
    const a = "await hubWithTimeout(db.collection('customScenes').doc(_targetId).delete(), HUB_SAVE_TIMEOUT_MS);";
    const b = "await hubWithTimeout(db.collection('customScenarios').doc(customScenarioDocId(full.id)).set(full), HUB_SAVE_TIMEOUT_MS);";
    assert.ok(DELETE_FN.includes(a) && DELETE_FN.includes(b),
        'the bounded delete writes must still be there to un-do');
    return DELETE_FN
        .replace(a, "await db.collection('customScenes').doc(_targetId).delete();")
        .replace(b, "await db.collection('customScenarios').doc(customScenarioDocId(full.id)).set(full);");
};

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

// ── 2. the finding: the OLD publish stalled on "Saving scene…" forever ─────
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
    assert.match(last.msg, /keep the tab open/i, 'the one action that persists the queued write');
    assert.match(last.msg, /publish again/i, 'the scenario wiring after the first write never ran');
    assert.doesNotMatch(last.msg, /could not save/i, 'the write may still land — do not call it failed');
    assert.equal(r.calls.error.length, 0, 'a timeout is a warning, not an error');
    assert.equal(r.calls.warn.length, 1);
});

// ── 4. a write that REJECTS still reports as a failure ─────────────────────
test('4. a rejected write is still "Could not save"', async () => {
    const r = realm();
    r.ctx.db = { collection: () => ({ doc: () => ({ set: () => Promise.reject(new Error('permission-denied')) }) }) };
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
    assert.match(last.msg, /not deleted yet/i);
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
