/**
 * sbSaveScene / sbDeleteScene still stalled silently on the unbounded
 * legacy-scene delete inside sbRetireOwnLegacyScene.
 *
 * The fix bounded the two set() calls in sbSaveScene and the delete()+set() in
 * sbDeleteScene with hubWithTimeout. Both functions also `await
 * sbRetireOwnLegacyScene()`, whose
 *
 *     const snap = await db.collection('customScenes').doc(legacyId).get();
 *     ...
 *     await db.collection('customScenes').doc(legacyId).delete();
 *
 * were still bare. Its try/catch cannot help: an offline Firestore write
 * never rejects, it never settles. When the teacher's own pre-fix legacy
 * doc still exists and the connection drops after the first bounded write
 * landed, the retire delete hung and the caller never reached its own
 * timeout branch — "Saving scene…" forever, or nothing at all after
 * confirming a permanent delete. The test stubbed
 * sbRetireOwnLegacyScene, so the third write path was untested.
 *
 * OBSERVED by lifting the real sbRetireOwnLegacyScene with hubWithTimeout
 * into node:vm over a store where the legacy doc exists with createdBy =
 * the teacher and delete() never settles: still pending after 20 turns of
 * the loop, zero timers armed, no warning.
 *
 * FIXED: the get() and the delete() are raced against HUB_SAVE_TIMEOUT_MS
 * through hubWithTimeout; the existing catch turns the timeout into
 * "legacy scene cleanup skipped" and `return false`, so the caller proceeds
 * to its own bounded writes.
 *
 * DELIBERATELY NOT CHANGED: the createdBy gate and the write ORDER (pinned
 * by scene-ownership-followup), and the online path — case 4.
 *
 * Fails against the unmodified tree: 4 of 5.
 * (Cases 1, 2, 3 and 5. Case 4 is the preservation check.)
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

const RETIRE_FN = extractFunction(HUB, 'async function sbRetireOwnLegacyScene(ownerUid)');
const SAVE_FN = extractFunction(HUB, 'async function sbSaveScene()');
const TIMEOUT_FN = extractFunction(HUB, 'function hubWithTimeout(promise, ms)');
const BUDGET = HUB.match(/const HUB_SAVE_TIMEOUT_MS = \d+;/)[0];

const tick = () => new Promise((r) => setImmediate(r));
// Settles when the function returns; on a tree without the bound it never
// does, so a few turns of the loop stand in and the assertions fail on
// their own instead of hanging the file.
const settled = (p) => Promise.race([p, (async () => { for (let i = 0; i < 20; i++) await tick(); return 'hung'; })()]);

const UID = 'teacher-uid-1';
const SCN = 'hvac-refrigeration-01';
const LOC = 'walk-in-cooler';
const LEGACY = `customScenes/cs__${SCN}__${LOC}`;

/**
 * A realm holding the real sbRetireOwnLegacyScene (and, when asked,
 * sbSaveScene) over a store whose operations on the LEGACY doc can be told
 * to never settle, with a clock the test drives.
 */
function realm({ hangGet = false, hangDelete = false, legacyDoc = { createdBy: UID }, withSave = false } = {}) {
    const store = new Map();
    if (legacyDoc) store.set(LEGACY, legacyDoc);
    const calls = { status: [], warn: [], pending: [] };
    const timers = new Map();
    let nextTimer = 1;

    const docRef = (c, id) => {
        const path = `${c}/${id}`;
        return {
            get: () => {
                if (path === LEGACY && hangGet) { calls.pending.push('get ' + path); return new Promise(() => {}); }
                return Promise.resolve({ id, exists: store.has(path), data: () => JSON.parse(JSON.stringify(store.get(path))) });
            },
            set: (data) => { store.set(path, JSON.parse(JSON.stringify(data))); return Promise.resolve(); },
            delete: () => {
                if (path === LEGACY && hangDelete) { calls.pending.push('delete ' + path); return new Promise(() => {}); }
                store.delete(path);
                return Promise.resolve();
            },
        };
    };

    const scenario = {
        id: SCN, specialization: 'hvac',
        locations: [{ id: LOC, content: { hotspots: [{ id: 'thermostat', label: { en: 'Thermostat', el: 'Θερμοστάτης' } }] } }],
    };
    const ctx = {
        console: { warn: (...a) => calls.warn.push(a.join(' ')), error: () => {}, log: () => {} },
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
        sbT: (key, fallback) => fallback,
        sbStatus: (msg, kind) => calls.status.push({ msg, kind }),
        sbError: () => {},
        sbValidate: () => [],
        sbRefreshEditor: () => {},
        populateScenarioDropdown: () => {},
        populateCardsScenarioDropdown: () => {},
        customScenarioOwnerUid: () => UID,
        customScenarioDocId: (id) => `${UID}__${id}`,
        sbFindScenario: (id) => (ctx.SCENARIOS_DATA.hvac.scenarios.find((s) => s.id === id) || null),
        sbBuildSceneDoc: () => ({
            id: `cs__${UID}__${SCN}__${LOC}`, scenarioId: SCN, locationId: LOC,
            image: 'data:image/jpeg;base64,xx', createdBy: UID,
            hotspots: [{ n: 1, x: 10, y: 20, label: { en: 'Coil', el: 'Στοιχείο' }, observation: { en: 'Look', el: 'Δες' }, roles: null }],
        }),
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(CUSTOM_SCENES, ctx, { filename: 'custom-scenes.js' });
    vm.runInContext(`${BUDGET}\n${TIMEOUT_FN}\n${RETIRE_FN}\n${withSave ? SAVE_FN : ''}`, ctx);

    return {
        ctx, store, calls, timers,
        fireTimers() {
            const due = [...timers.values()];
            timers.clear();
            due.forEach((t) => t.fn());
            return due;
        },
        retire: () => ctx.sbRetireOwnLegacyScene(UID),
        save: () => ctx.sbSaveScene(),
    };
}

test('1. a legacy delete that never settles is bounded and reports "cleanup skipped"', async () => {
    const r = realm({ hangDelete: true });
    const done = r.retire();
    for (let i = 0; i < 5; i++) await tick();
    assert.deepEqual(r.calls.pending, ['delete ' + LEGACY], 'the delete was attempted');
    assert.ok(r.timers.size >= 1, 'the delete must be racing a timer');
    assert.ok([...r.timers.values()].every((t) => t.ms === 10000), 'on the shared 10 s budget');
    r.fireTimers();
    assert.equal(await settled(done), false, 'a timeout degrades to "no cleanup", not a stall');
    assert.ok(r.calls.warn.some((w) => /legacy scene cleanup skipped/.test(w)));
});

test('2. a legacy get that never settles is bounded too', async () => {
    const r = realm({ hangGet: true });
    const done = r.retire();
    for (let i = 0; i < 5; i++) await tick();
    assert.ok(r.timers.size >= 1, 'the get must be racing a timer');
    r.fireTimers();
    assert.equal(await settled(done), false);
    assert.ok(r.store.has(LEGACY), 'nothing was deleted');
});

test('3. every awaited Firestore call in the retire path goes through hubWithTimeout', () => {
    const bare = [...RETIRE_FN.matchAll(/await\s+db\.collection\(/g)];
    assert.deepEqual(bare.map((m) => m[0]), [], 'no bare await on a Firestore promise');
    const bounded = [...RETIRE_FN.matchAll(/await hubWithTimeout\(db\.collection\('customScenes'\)\.doc\(legacyId\)\.(get|delete)\(\), HUB_SAVE_TIMEOUT_MS\)/g)]
        .map((m) => m[1]);
    assert.deepEqual(bounded, ['get', 'delete'], 'both, in the order the function runs them');
});

test('4. (preserved) online, the author\'s own legacy copy is retired and a colleague\'s is not', async () => {
    const mine = realm();
    assert.equal(await mine.retire(), true);
    assert.ok(!mine.store.has(LEGACY), 'my pre-fix copy is gone');
    assert.equal(mine.timers.size, 0, 'budget timers cleared on settle');

    const theirs = realm({ legacyDoc: { createdBy: 'someone-else' } });
    assert.equal(await theirs.retire(), false);
    assert.ok(theirs.store.has(LEGACY), 'unknown or foreign authorship is left alone');
});

test('5. a publish whose legacy cleanup hangs now finishes instead of sitting on "Saving scene…"', async () => {
    // The real sbSaveScene over the real sbRetireOwnLegacyScene: the owned
    // scene write lands, the legacy delete never settles.
    const r = realm({ hangDelete: true, withSave: true });
    const done = r.save();
    for (let i = 0; i < 10; i++) await tick();
    assert.deepEqual(r.calls.status.map((s) => s.msg), ['Saving scene…'], 'stalled inside the retire call');
    r.fireTimers();
    assert.notEqual(await settled(done), 'hung', 'the publish must run to completion');
    assert.ok(r.store.has(`customScenes/cs__${UID}__${SCN}__${LOC}`), 'the owned scene was written');
    const full = r.store.get(`customScenarios/${UID}__${SCN}`);
    assert.ok(full && full.locations[0].customSceneId === `cs__${UID}__${SCN}__${LOC}`,
        'and the scenario wiring after the retire call ran');
    assert.equal(r.calls.status.at(-1).kind, 'success');
    assert.ok(r.calls.warn.some((w) => /legacy scene cleanup skipped/.test(w)));
});
