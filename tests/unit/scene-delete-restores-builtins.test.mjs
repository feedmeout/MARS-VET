/**
 * Deleting a custom scene at a built-in location left that location
 * with ZERO observation points.
 *
 * sbSaveScene wires a scene into the teacher's scenario copy by REPLACING the
 * location's hotspots wholesale:
 *
 *     loc.content.hotspots = CustomScenes.toScenarioHotspots(sceneDoc);
 *
 * sbDeleteScene then removed only the scene-derived hotspots (ids prefixed
 * `<sceneId>__h`) and re-saved the copy. After a publish there were no other
 * hotspots left to keep, so the persisted location ended with
 * `content.hotspots: []` and no `customSceneId`. The confirm dialog promised
 * "Students keep the text content of the location", but the built-in
 * observation points were gone too: ARHotspots.isObservationComplete()
 * returns true for an empty visible set, so the observation gate became
 * vacuous for every class of that teacher until they found the separate
 * editor-tab "Reset scenario to original" — which also discards their text
 * edits.
 *
 * Verified against the resolution order in js/custom-scenes.js: the student
 * app gates on the scenario's own `customSceneId` pointer (app.js,
 * scene-viewer.html) and reads observation hotspots from
 * `location.content.hotspots` of the customScenarios copy. Nothing on the
 * student side falls back to the shipped catalogue once a copy exists, and
 * the hub's own SCENARIOS_DATA is overlaid in place at boot, so there is no
 * pristine built-in to look up at delete time. The fix therefore keeps the
 * replaced built-ins beside the scene at publish (`content.builtinHotspots`,
 * written once — a re-publish finds only scene-derived ids and leaves the
 * copy alone) and puts them back on delete, dropping the copy.
 *
 * Deliberately NOT restored: a scene published before the copy existed has
 * nothing to restore from and behaves exactly as before (case 4). Not
 * changed either: the per-role key-detail cleanup and the ownership stamp.
 *
 * Fails against the unmodified tree: cases 1, 2 and 3 (3 of 4).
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

const UID = 'teacher-uid-1';
const SCN = 'hvac-refrigeration-01';
const LOC = 'walk-in-cooler';
const SCENE_ID = `cs__${UID}__${SCN}__${LOC}`;
const BUILTIN_IDS = ['inspectors_clipboard', 'thermostat'];

/** The real sbSaveScene / sbDeleteScene over an in-memory document store. */
function realm() {
    const store = new Map();
    const docRef = (c, id) => {
        const path = `${c}/${id}`;
        return {
            get: async () => ({ id, exists: store.has(path), data: () => JSON.parse(JSON.stringify(store.get(path))) }),
            set: async (data) => { store.set(path, JSON.parse(JSON.stringify(data))); },
            delete: async () => { store.delete(path); }
        };
    };
    const scenario = {
        id: SCN, specialization: 'hvac',
        locations: [{ id: LOC, content: {
            description: { en: 'text stays', el: 'το κείμενο μένει' },
            hotspots: BUILTIN_IDS.map((id) => ({ id, label: { en: id, el: id }, required: true }))
        } }]
    };
    const ctx = {
        console: { warn() {}, error() {}, log() {} },
        setTimeout, clearTimeout, Promise, JSON, Object, Array, String, Number,
        firebase: { firestore: { FieldValue: { serverTimestamp: () => 'TS' } } },
        db: { collection: (c) => ({ doc: (id) => docRef(c, id) }) },
        document: { getElementById: () => ({ style: {}, textContent: '' }) },
        sbState: { scenarioId: SCN, locationId: LOC, existing: false, image: 'x', hotspots: [] },
        SB_ROLES: ['navigator', 'narrator', 'recorder', 'critic'],
        SCENARIOS_DATA: { hvac: { scenarios: [scenario] } },
        currentTeacher: { uid: UID },
        sbT: (key, fallback) => fallback,
        sbStatus: () => {}, sbError: () => {}, sbValidate: () => [], sbRefreshEditor: () => {},
        mvConfirm: async () => true,
        populateScenarioDropdown: () => {}, populateCardsScenarioDropdown: () => {},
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
            id: SCENE_ID, scenarioId: SCN, locationId: LOC, image: 'data:image/jpeg;base64,xx', createdBy: UID,
            hotspots: [
                { n: 1, x: 10, y: 20, label: { en: 'Coil', el: 'Στοιχείο' }, observation: { en: 'Look', el: 'Δες' }, roles: null },
                { n: 2, x: 30, y: 40, label: { en: 'Fan', el: 'Ανεμιστήρας' }, observation: { en: 'Listen', el: 'Άκου' }, roles: ['critic'] }
            ]
        })
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(CUSTOM_SCENES, ctx, { filename: 'custom-scenes.js' });
    vm.runInContext(`${BUDGET}\n${TIMEOUT_FN}\n${SAVE_FN}\n${DELETE_FN}`, ctx);
    const loc = () => store.get(`customScenarios/${UID}__${SCN}`).locations[0];
    const ids = () => (loc().content.hotspots || []).map((h) => h.id);
    return { ctx, store, loc, ids, save: () => ctx.sbSaveScene(), del: () => ctx.sbDeleteScene() };
}

// ── 1. publish keeps the built-ins beside the scene ────────────────────────
test('1. publishing replaces the hotspots but keeps the built-ins for the delete', async () => {
    const r = realm();
    await r.save();
    assert.deepEqual(r.ids(), [`${SCENE_ID}__h1`, `${SCENE_ID}__h2`],
        'the scene-derived hotspots drive the observation tracker — unchanged');
    assert.deepEqual((r.loc().content.builtinHotspots || []).map((h) => h.id), BUILTIN_IDS,
        'the replaced built-ins travel with the copy');
});

// ── 2. the finding: delete puts them back ──────────────────────────────────
test('2. deleting the scene restores the built-in observation points', async () => {
    const r = realm();
    await r.save();
    r.ctx.sbState.existing = true;
    await r.del();
    assert.equal(r.loc().customSceneId, undefined, 'pointer unwired');
    assert.deepEqual(r.ids(), BUILTIN_IDS, 'the location has its observation points again');
    assert.equal(r.loc().content.builtinHotspots, undefined, 'the holding copy is dropped');
    assert.equal(r.loc().content.description.en, 'text stays', 'and the text content is untouched, as the dialog promises');
});

// ── 3. a re-publish must not overwrite the kept built-ins with scene ids ───
test('3. a second publish leaves the kept built-ins alone, and delete still restores them', async () => {
    const r = realm();
    await r.save();
    await r.save();            // idempotent re-publish over the mirrored copy
    assert.deepEqual((r.loc().content.builtinHotspots || []).map((h) => h.id), BUILTIN_IDS,
        'scene-derived ids must never be mistaken for built-ins');
    r.ctx.sbState.existing = true;
    await r.del();
    assert.deepEqual(r.ids(), BUILTIN_IDS);
});

// ── 4. what is deliberately NOT fixed: a pre-fix copy has nothing to restore
test('4. a copy published before the holding field existed deletes as before', async () => {
    const r = realm();
    await r.save();
    const full = r.store.get(`customScenarios/${UID}__${SCN}`);
    delete full.locations[0].content.builtinHotspots;     // the pre-fix shape
    r.ctx.sbState.existing = true;
    await r.del();
    assert.deepEqual(r.ids(), [], 'no copy, no restore — the old behaviour, not a crash');
    assert.equal(r.loc().customSceneId, undefined);
});
