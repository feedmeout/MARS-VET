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

const SAVE_FN = ['hubListStory', 'isSceneHotspot', 'dropSceneKeyDetail', 'sbSaveScene'].map((name) => fn(HUB, name)).join('\n');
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
    const store = new Map(), did = [];
    const mode = {};
    const docRef = (c, id) => {
        const path = `${c}/${id}`;
        return {
            path,
            get: async () => {
                if (mode.unreadable === path) throw new Error('unavailable');
                const prior = store.get(path);
                const data = prior && JSON.parse(JSON.stringify(prior));
                if (c === 'customScenarios' && mode.edit) {
                    mode.edit();
                    delete mode.edit;
                }
                return { id, exists: !!data, data: () => data };
            },
            set: async (data) => {
                if (mode.refuse === c) throw new Error('permission-denied');
                store.set(path, JSON.parse(JSON.stringify(data)));
            },
            delete: async () => { store.delete(path); }
        };
    };
    async function runTransaction(change) {
        const writes = [], reads = new Map();
        const result = await change({
            get(ref) {
                assert.equal(writes.length, 0, 'all reads precede writes');
                reads.set(ref.path, JSON.stringify(store.get(ref.path)));
                return ref.get();
            },
            set(ref, data) { writes.push(() => ref.set(data)); },
            delete(ref) { writes.push(() => ref.delete()); }
        });
        for (const [path, before] of reads) {
            if (JSON.stringify(store.get(path)) !== before) return runTransaction(change);
        }
        const original = new Map(store);
        try {
            for (const write of writes) await write();
        } catch (e) {
            store.clear();
            original.forEach((value, key) => store.set(key, value));
            throw e;
        }
        return result;
    }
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
        db: { runTransaction, collection: (c) => ({ doc: (id) => docRef(c, id) }) },
        document: { getElementById: () => ({ style: {}, textContent: '' }) },
        sbState: { scenarioId: SCN, locationId: LOC, existing: false, image: 'x', hotspots: [] },
        SB_ROLES: ['navigator', 'narrator', 'recorder', 'critic'],
        SCENARIOS_DATA: { hvac: { scenarios: [scenario] } },
        hubReadyStories: new Map([[SCN, scenario]]),
        currentTeacher: { uid: UID },
        sbT: (key, fallback) => fallback,
        hubErrorText: err => err.message, sbStatus: (text, kind) => { mode.status = { text, kind }; }, sbError: () => {}, sbValidate: () => [], sbRefreshEditor: () => {},
        mvConfirm: async () => true,
        populateScenarioDropdown: () => {},
        populateCardsScenarioDropdown: () => did.push('list'), pmPrintChanged: () => did.push('printed set'),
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
    vm.runInContext(read('ar-app/js/decision-text.js'), ctx);
    const { clearCache } = ctx.CustomScenes;
    ctx.CustomScenes.clearCache = () => { did.push('scenes forgotten'); clearCache(); };
    vm.runInContext(`${BUDGET}\n${TIMEOUT_FN}\n${SAVE_FN}\n${DELETE_FN}`, ctx);
    const loc = () => store.get(`customScenarios/${UID}__${SCN}`).locations[0];
    const ids = () => (loc().content.hotspots || []).map((h) => h.id);
    return { ctx, store, mode, loc, ids, did, save: () => ctx.sbSaveScene(), del: () => ctx.sbDeleteScene() };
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

// ── 7. the page may hold the ready story while the teacher has a copy of it ──
test('7. a scene published on another day keeps what the teacher wrote, and their scene of another station', async () => {
    const r = realm();
    await r.save();
    const copy = () => r.store.get(`customScenarios/${UID}__${SCN}`);
    copy().name = { en: 'Our own cooler', el: 'Ο δικός μας θάλαμος' };
    copy().locations.push({ id: 'plant-room', customSceneId: 'cs__plant-room' });
    r.ctx.SCENARIOS_DATA.hvac.scenarios = [r.ctx.hubReadyStories.get(SCN)];
    await r.save();
    assert.equal(copy().name?.en, 'Our own cooler', 'the ready story was written over the teacher’s own');
    assert.equal(copy().locations[1].customSceneId, 'cs__plant-room');
    assert.deepEqual(r.ids(), [`${SCENE_ID}__h1`, `${SCENE_ID}__h2`]);
    assert.equal(r.ctx.SCENARIOS_DATA.hvac.scenarios[0].name.en, 'Our own cooler', 'and the page has it from here on');
});

// ── 8. the station in hand, not the one that is open by then ───────────
test('8. another station picked while a scene is published or deleted is left alone', async () => {
    const r = realm(), retired = [], first = r.ctx.sbState, page = {};
    r.ctx.document = { getElementById: (id) => page[id] ||= { style: {} } };
    r.ctx.SCENARIOS_DATA.hvac.scenarios[0].locations.push({ id: 'plant-room', content: { hotspots: [] } });
    r.ctx.sbRetireOwnLegacyScene = async (uid, station) => { retired.push(station.locationId); };
    const pick = (ctx, scenarioId = SCN) => { ctx.sbState = { scenarioId, locationId: 'plant-room', existing: false, image: 'its own', hotspots: [] }; };
    const wired = () => r.store.get(`customScenarios/${UID}__${SCN}`).locations.map((l) => l.customSceneId || null);

    const publishing = r.save();
    pick(r.ctx);
    await publishing;
    assert.deepEqual(wired(), [SCENE_ID, null], 'the class got the picture at the wrong station');
    assert.deepEqual([first.existing, r.ctx.sbState.existing], [true, false]);
    assert.equal(page['sb-delete-btn'], undefined, 'nothing to delete at the station that is open now');

    r.ctx.sbState = first;
    const deleting = r.del();
    pick(r.ctx);
    await deleting;
    assert.deepEqual(wired(), [null, null], 'the story points at a deleted scene');
    assert.equal(r.ctx.sbState.image, 'its own');
    assert.equal(page['sb-editor'], undefined);
    assert.deepEqual(retired, [LOC, LOC]);

    // A station of another story, with nothing of the first one stored yet.
    const t = realm(), out = t.save();
    pick(t.ctx, 'another-story');
    await out;
    assert.equal(t.loc().customSceneId, SCENE_ID);
    t.ctx.sbState = { ...t.ctx.sbState, scenarioId: SCN, locationId: LOC, existing: true, publishedAt: true };
    const gone = t.del();
    pick(t.ctx, 'another-story');
    await gone;
    assert.equal(t.loc().customSceneId, undefined);

    // While the objects are still being drawn into the picture nothing is written yet, and nothing will be.
    for (const drawn of [async () => 'joined', async () => { throw new Error('no file'); }]) {
        const s = realm(), said = [];
        s.ctx.ObjectPool = { MAX_IMAGE_CHARS: 1e6 };
        s.ctx.sbError = (text) => said.push(text);
        s.ctx.sbState.objects = [{}];
        s.ctx.sbComposeNow = () => { pick(s.ctx); return drawn(); };
        await s.save();
        assert.equal(s.store.size, 0);
        assert.deepEqual(said, [''], 'no complaint at the station that is open now');
    }
});

// ── 9. the printed set of the story, if it is on the screen ────────────────
test('9. the printed set follows a published and a deleted scene, read anew', async () => {
    // Its list still held the story of before: after a delete the set printed
    // the points of the scene that had gone.
    const r = realm();
    await r.save();
    assert.deepEqual(r.did.splice(0), ['scenes forgotten', 'list', 'printed set'], 'published');
    r.ctx.sbState.existing = true;
    await r.del();
    assert.deepEqual(r.did, ['scenes forgotten', 'list', 'printed set'], 'deleted');
});

for (const action of ['save', 'del']) {
    test(action + ' keeps the picture with its points when the story write is refused', async () => {
        const r = realm();
        await r.save();
        const before = JSON.stringify([...r.store]);
        const build = r.ctx.sbBuildSceneDoc;
        r.ctx.sbBuildSceneDoc = () => ({ ...build(), image: 'changed photo' });
        r.mode.refuse = 'customScenarios';
        await r[action]();
        assert.equal(r.mode.status.kind, 'error');
        assert.equal(JSON.stringify([...r.store]), before, action);
        assert.equal(r.ctx.sbState.existing, true);
    });

    test(action + ' keeps a new answer key written while the picture is being changed', async () => {
        const r = realm();
        await r.save();
        const key = () => r.store.get(`customScenarios/${UID}__${SCN}`);
        r.mode.edit = () => { key().locations[0].decisionPoints = [{ id: 'check', correctAnswer: 'b' }]; };
        await r[action]();
        assert.equal(r.mode.status.kind, 'success');
        assert.equal(key().locations[0].decisionPoints?.[0].correctAnswer, 'b', action);
        assert.equal(r.loc().customSceneId, action === 'save' ? SCENE_ID : undefined);
    });
}

test('a failed ownership read cannot delete a legacy photo and leave the published one in place', async () => {
    const r = realm();
    await r.save();
    const legacy = `customScenes/cs__${SCN}__${LOC}`;
    r.store.set(legacy, { image: 'earlier', createdBy: UID });
    r.mode.unreadable = 'customScenes/' + SCENE_ID;
    await r.del();
    assert.equal(r.mode.status.kind, 'error');
    assert.equal(r.store.get(legacy).image, 'earlier');
    assert.equal(r.ctx.sbState.existing, true);
    assert.equal(r.loc().customSceneId, SCENE_ID);
});

test('publishing a first picture after another tab resets the story cannot bring back the discarded answers', async () => {
    const r = realm();
    const ready = r.ctx.hubReadyStories.get(SCN);
    ready.decisionPoints = [{ id: 'check', correctAnswer: 'a', options: [{ id: 'a' }, { id: 'b' }] }];
    const stale = JSON.parse(JSON.stringify(ready));
    stale.decisionPoints[0].correctAnswer = 'b';
    r.ctx.SCENARIOS_DATA.hvac.scenarios[0] = stale;
    await r.save();
    const copy = r.store.get(`customScenarios/${UID}__${SCN}`);
    assert.equal(copy.decisionPoints[0].correctAnswer, 'a');
    assert.equal(r.loc().customSceneId, SCENE_ID);
    assert.equal(r.ctx.SCENARIOS_DATA.hvac.scenarios[0].decisionPoints[0].correctAnswer, 'a');
});

for (const action of ['save', 'del']) {
    test(action + ' on an older copy keeps the inherited answer and comments in the print list', async () => {
        const r = realm();
        const ready = r.ctx.hubReadyStories.get(SCN);
        ready.decisionPoints = [{
            id: 'check', correctAnswer: 'a', options: [{ id: 'a' }, { id: 'b' }],
            feedbackByOptionId: { a: { en: 'See the log', el: 'Δες το βιβλίο' } }
        }];
        await r.save();
        const old = r.store.get(`customScenarios/${UID}__${SCN}`).decisionPoints[0];
        delete old.correctAnswer;
        delete old.feedbackByOptionId;
        await r[action]();
        const shown = r.ctx.SCENARIOS_DATA.hvac.scenarios[0].decisionPoints[0];
        assert.equal(shown.correctAnswer, 'a');
        assert.equal(shown.feedbackByOptionId.a.el, 'Δες το βιβλίο');
        assert.equal(r.mode.status.kind, 'success');
    });
}

test('Publish asks before replacing another device’s newer picture, even on a second simultaneous edit', async () => {
    const r = realm(), path = 'customScenes/' + SCENE_ID, asked = [];
    await r.save();
    const update = stamp => r.store.set(path, { ...r.store.get(path), image: 'other ' + stamp, updatedAt: stamp });
    update('two');
    r.ctx.mvConfirm = async message => {
        asked.push(message);
        if (asked.length === 1) { update('three'); return true; }
        return false;
    };
    await r.save();
    assert.equal(asked.length, 2);
    assert.match(asked[0], /changed elsewhere/i);
    assert.equal(r.store.get(path).image, 'other three');
    assert.notEqual(r.mode.status.kind, 'success');
    r.ctx.mvConfirm = async () => true;
    await r.save();
    assert.match(r.store.get(path).image, /^data:/);
    assert.equal(r.mode.status.kind, 'success');
});

test('first publish from an empty station cannot silently replace a new photo from another device', async () => {
    const r = realm(), path = 'customScenes/' + SCENE_ID;
    r.store.set(path, { updatedAt: 'new', image: 'the new photo' });
    r.ctx.mvConfirm = async () => false;
    await r.save();
    assert.equal(r.store.get(path).image, 'the new photo');
    assert.equal(r.ctx.sbState.existing, false);
});

test('a picture replaced while the Delete question is open stays attached to the story', async () => {
    const r = realm(), path = 'customScenes/' + SCENE_ID;
    await r.save();
    r.ctx.mvConfirm = async () => {
        r.store.set(path, { ...r.store.get(path), updatedAt: 'two', image: 'the new photo' });
        return true;
    };
    await r.del();
    assert.equal(r.store.get(path)?.image, 'the new photo');
    assert.equal(r.loc().customSceneId, SCENE_ID);
    assert.equal(r.mode.status.kind, 'error');
    assert.match(r.mode.status.text, /reopen/i);
});

test('typing after Publish leaves the newer scene unsaved and says which version was saved', async () => {
    const r = realm();
    r.ctx.sbContent = () => r.ctx.sbState.image;
    r.mode.edit = () => { r.ctx.sbState.image = 'next'; };
    await r.save();
    assert.equal(r.ctx.sbState.kept, 'x');
    assert.equal(r.ctx.sbState.image, 'next');
    assert.match(r.mode.status.text, /publish again/i);
});

test('a picture chosen after confirming Delete stays on screen as an unsaved draft', async () => {
    const r = realm();
    r.ctx.sbContent = () => r.ctx.sbState.image;
    await r.save();
    r.mode.edit = () => { r.ctx.sbState.image = 'next'; };
    await r.del();
    assert.equal(r.ctx.sbState.existing, false);
    assert.equal(r.ctx.sbState.image, 'next');
    assert.notEqual(r.ctx.sbState.kept, 'next');
    assert.match(r.mode.status.text, /publish/i);
});

for (const action of ['save', 'del']) {
    test(action + ' does not report a success or a failure on the next station', async () => {
        for (const refuse of [false, 'customScenarios']) {
            const r = realm();
            await r.save();
            r.mode.refuse = refuse;
            r.mode.edit = () => {
                r.ctx.sbState = { scenarioId: SCN, locationId: 'other' };
                r.mode.status = { text: 'loading next station' };
            };
            await r[action]();
            assert.equal(r.mode.status.text, 'loading next station');
        }
    });
}

test('repeated Publish clicks while the picture is saving only send one write', async () => {
    const r = realm();
    let attempts = 0;
    const commit = r.ctx.db.runTransaction;
    r.ctx.db.runTransaction = change => { attempts++; return commit(change); };
    await Promise.all([r.save(), r.save()]);
    assert.equal(attempts, 1);
    assert.equal(r.mode.status.kind, 'success');
    await r.save();
    assert.equal(attempts, 2, 'Publish is available after confirmation');
});

test('a scene saved or deleted by this page is no change elsewhere, though its answer was lost or late', async () => {
    const r = realm(), path = 'customScenes/' + SCENE_ID, asked = [];
    let stamp = 0;
    const build = r.ctx.sbBuildSceneDoc;
    r.ctx.sbBuildSceneDoc = () => ({ ...build(), updatedAt: 'stamp ' + ++stamp });
    r.ctx.mvConfirm = async message => { asked.push(message); return true; };
    const run = r.ctx.db.runTransaction;
    const twice = async change => { await run(change); return run(change); };
    const late = async change => { await run(change); throw new Error('timeout'); };

    r.ctx.db.runTransaction = twice;
    await r.save();
    assert.equal(r.mode.status.kind, 'success');
    r.ctx.db.runTransaction = late;
    await r.save();
    assert.equal(r.mode.status.kind, 'error');
    r.ctx.db.runTransaction = run;
    await r.save();
    assert.equal(r.mode.status.kind, 'success');
    assert.deepEqual(asked, []);

    r.ctx.db.runTransaction = late;
    await r.save();
    r.ctx.db.runTransaction = twice;
    await r.del();
    assert.equal(asked.length, 1, 'only the question whether to delete');
    assert.equal(r.mode.status.kind, 'success');
    assert.equal(r.store.has(path), false);
    assert.equal(r.loc().customSceneId, undefined);
    assert.deepEqual(r.ids(), BUILTIN_IDS);
});
