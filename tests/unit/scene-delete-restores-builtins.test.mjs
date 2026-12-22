/**
 * Deleting a custom scene at a built-in location puts the built-in observation points
 * back.
 *
 * sbSaveScene wires a scene into the teacher's scenario copy by REPLACING the location's hotspots wholesale
 * (`loc.content.hotspots = CustomScenes.toScenarioHotspots(sceneDoc)`). Deleting the scene must not leave the location with
 * zero observation points: ARHotspots.isObservationComplete() returns true for an empty visible set, so the observation gate
 * would be vacuous for every class of that teacher.
 *
 * The student app gates on the scenario's own `customSceneId` pointer and reads hotspots from `location.content.hotspots`
 * of the customScenarios copy; nothing falls back to the shipped catalogue once a copy exists. So publish keeps the replaced
 * built-ins beside the scene (`content.builtinHotspots`, written once, so a re-publish leaves the copy alone) and delete puts
 * them back, dropping the copy.
 *
 * Not restored: a scene published before the copy existed has nothing to restore from and behaves as before (case 4).
 * A role's key detail that the scene stood in for comes back too, from the ready story (cases 5 and 6).
 * Unchanged: the ownership stamp.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, hubSource, fn } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const HUB = hubSource();
const CUSTOM_SCENES = read('ar-app/js/custom-scenes.js');

const SAVE_FN = ['isSceneHotspot', 'dropSceneKeyDetail', 'sbSaveScene'].map((name) => fn(HUB, name)).join('\n');
const DELETE_FN = fn(HUB, 'sbDeleteScene');
const TIMEOUT_FN = fn(HUB, 'hubWithTimeout');
const BUDGET = HUB.match(/const HUB_SAVE_TIMEOUT_MS = \d+;/)[0];

const UID = 'teacher-uid-1';
const SCN = 'hvac-refrigeration-01';
const LOC = 'walk-in-cooler';
const SCENE_ID = `cs__${UID}__${SCN}__${LOC}`;
const BUILTIN_IDS = ['inspectors_clipboard', 'thermostat'];
const READY_DETAIL = { en: 'Only the Recorder reads the log', el: 'Μόνο ο Καταγραφέας διαβάζει το βιβλίο' };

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
            hotspots: BUILTIN_IDS.map((id) => ({ id, label: { en: id, el: id }, required: true })),
            narrativePerspectives: { recorder: { focus: 'records', keyDetail: READY_DETAIL } }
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
        hubReadyStories: new Map([[SCN, scenario]]),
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
        sbContent: () => '',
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

// ── 2. delete puts them back ──────────────────────────────────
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

// ── 4. deliberately not restored: a copy made before publish stored built-ins has nothing to restore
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

// ── 5–6. the key detail a scene stood in for ────────────────
const withDetail = (r, detail) => {
    const build = r.ctx.sbBuildSceneDoc;
    r.ctx.sbBuildSceneDoc = () => {
        const doc = build();
        if (detail) Object.assign(doc.hotspots[0], { keyDetail: { en: detail, el: detail }, keyDetailRole: 'recorder' });
        return doc;
    };
    return () => { r.ctx.sbBuildSceneDoc = build; };
};
const recorder = (r) => r.loc().content.narrativePerspectives.recorder;

test('5. deleting the scene gives a role the key detail of the ready story back', async () => {
    const r = realm();
    withDetail(r, 'From the scene');
    await r.save();
    assert.equal(recorder(r).keyDetail.en, 'Coil: From the scene');
    r.ctx.sbState.existing = true;
    await r.del();
    assert.deepEqual(recorder(r), { focus: 'records', keyDetail: READY_DETAIL }, 'the Recorder has nothing to tell the team');
});

test('6. so does publishing the scene again without a detail for the role', async () => {
    const r = realm();
    const undo = withDetail(r, 'From the scene');
    await r.save();
    undo();
    await r.save();
    assert.deepEqual(recorder(r), { focus: 'records', keyDetail: READY_DETAIL });
});
