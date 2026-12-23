// Fails against the unmodified tree: 3 of 3.
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, loadFn, loadMethod, loadUmd, repoSource } from './source.mjs';

const viewer = repoSource('ar-app/scene-viewer.html');
const builtin = { id: 'one', sceneImage: 'card', content: { hotspots: [{ id: 'original' }] } };
const edited = { ...builtin, customSceneId: 'cs', content: { hotspots: [{ id: 'replacement' }] } };
const answer = (...stories) => {
    const docs = stories.map(data => ({ exists: true, data: () => structuredClone(data) }));
    return { docs, forEach: f => docs.forEach(f) };
};

for (const page of ['app', 'viewer']) {
    test(`MV-X-25 ${page} keeps the whole built-in station only for stored AR arms`, async () => {
        for (const condition of ['AR_ASYM', 'AR_SYMMETRIC', 'PAPER_SYM', null]) {
            const scenarios = [{ id: 's', locations: [builtin, { id: 'two' }] }];
            const custom = [
                { id: 's', locations: [edited, { id: 'two', name: 'Updated' }] },
                { id: 'new', specialization: 'hvac', locations: [{ id: 'new', customSceneId: 'new-photo' }] }
            ];
            const ctx = loadUmd(['ar-app/js/research-config.js', 'ar-app/js/custom-scenes.js'], {
                SCENARIOS_DATA: { hvac: { scenarios } }, IS_FIREBASE_CONFIGURED: true,
                document: { getElementById: () => null }, MV: { fb: { ensure() {} } },
                localStorage: { getItem(key) {
                    if (key === 'marsvet-active-class-session') return '{"teacherUid":"teacher"}';
                    if (key === 'marsvet-condition' && condition) return JSON.stringify({ condition });
                    return null;
                } },
                firebase: { apps: [{}], firestore: () => ({ collection: () => ({ where: () => ({
                    get: async () => answer(...custom)
                }) }) }) }
            });
            const overlay = page === 'app' ? loadMethod(appSource(), 'loadCustomScenarios', ctx)
                : loadFn(viewer, 'overlayCustomScenarios', ctx);
            await overlay();
            assert.deepEqual(scenarios[0].locations[0], condition?.startsWith('AR_') ? builtin : edited, condition);
            assert.equal(scenarios[0].locations[1].name, 'Updated');
            if (!condition?.startsWith('AR_')) assert.deepEqual(scenarios[1], custom[1]);
        }
    });
}

test('MV-X-05: neither student loader adds a teacher story to an AR class', async () => {
    for (const page of ['app', 'viewer']) {
        for (const condition of ['AR_ASYM', 'AR_SYMMETRIC']) {
            const scenarios = [{ id: 's', locations: [builtin] }];
            const ctx = loadUmd(['ar-app/js/research-config.js', 'ar-app/js/custom-scenes.js'], {
                SCENARIOS_DATA: { hvac: { scenarios } }, IS_FIREBASE_CONFIGURED: true,
                document: { getElementById: () => null }, MV: { fb: { ensure() {} } },
                localStorage: { getItem: () => JSON.stringify({ teacherUid: 'teacher', condition }) },
                firebase: { apps: [{}], firestore: () => ({ collection: () => ({ where: () => ({
                    get: async () => answer({ id: 'new', specialization: 'hvac', locations: [edited] })
                }) }) }) }
            });
            const overlay = page === 'app' ? loadMethod(appSource(), 'loadCustomScenarios', ctx)
                : loadFn(viewer, 'overlayCustomScenarios', ctx);
            await overlay();
            assert.deepEqual(scenarios.map(s => s.id), ['s'], page);
        }
    }
});

test('R2-MV-06: the built-in photo and overlay survive a failed or missing lookup and a retry can load', async () => {
    let reads = 0, active = false;
    const imgEl = { style: {} };
    const ctx = loadUmd(['ar-app/js/custom-scenes.js'], {
        firebase: { apps: [{}], firestore: () => ({ collection: () => ({ doc: () => ({
            async get() {
                if (++reads === 1) throw new Error('offline');
                return { exists: reads > 2, data: () => ({ image: 'photo' }) };
            }
        }) }) }) }
    });
    const window = { AROverlay: { deactivate() { active = false; } }, CustomScenes: ctx.CustomScenes };
    const loadLocation = loadFn(viewer, 'loadLocation', {
        window, ...window, locations: [{ ...edited, content: {} }], currentScenario: { id: 's' },
        currentLocation: 0, currentRole: 'navigator', seatRolesFor: () => [],
        imgEl, wrapperEl: { querySelector: () => null, querySelectorAll: () => [] },
        scene3dFor: null, scene3dSeq: 0, titleEl: null, badgeEl: null,
        showPlaceholder() {}, syncObservationUIFromState() {}, resetZoom() {}, armGuide() {}, updateCameraButton() {},
        Findings: { setScene() {} }, offerScene3d() {}, activateOverlayForLocation() { active = true; }
    });
    for (let i = 0; i < 3; i++) {
        loadLocation(0);
        assert.equal(imgEl.src, 'card');
        assert.equal(active, true);
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(imgEl.src, i === 2 ? 'photo' : 'card');
        assert.equal(active, i !== 2);
    }
});

test('MV-X-25 a teacher photo takes priority over an inherited image and overlay, with or without animation', async () => {
    for (const animated of [false, true]) {
        const imgEl = { style: {} }, activations = [];
        let registered;
        const window = {
            AROverlay: { registerScene(scene) { registered = scene; }, deactivate() {} },
            CustomScenes: {
                getForLocation: async () => ({ image: 'photo' }),
                toEngineScene: () => animated ? { targetImg: null } : null
            }
        };
        const loadLocation = loadFn(viewer, 'loadLocation', {
            window, ...window, locations: [{ ...edited, content: {} }], currentScenario: { id: 's' },
            currentLocation: 0, currentRole: 'navigator', seatRolesFor: () => [],
            imgEl, wrapperEl: { querySelector: () => null, querySelectorAll: () => [] },
            scene3dFor: null, scene3dSeq: 0, titleEl: null, badgeEl: null,
            showPlaceholder() {}, syncObservationUIFromState() {}, resetZoom() {}, armGuide() {}, updateCameraButton() {},
            Findings: { setScene() {} }, offerScene3d() {},
            activateOverlayForLocation() { activations.push(registered ? 'teacher' : 'built-in'); }
        });
        loadLocation(0);
        await Promise.resolve();
        assert.equal(imgEl.src, 'photo');
        assert.deepEqual(activations, animated ? ['built-in', 'teacher'] : ['built-in']);
    }
});

test('a ready station whose picture the teacher replaced shows the photo, not the old drawing', async () => {
    const hosts = { 'scene-illustration-host': { innerHTML: 'old' }, 'scene-doorway': { innerHTML: '' } }, drawn = [], asked = [];
    const ctx = {
        console, document: { getElementById: (id) => hosts[id] || null, addEventListener() {} },
        ARHotspots: { getSceneIdForLocation: () => 'hvac-w1', renderSceneIllustration: (host, scene) => drawn.push(scene.path) },
        CustomScenes: { getForLocation: async (story, station) => { asked.push(story + '/' + station); return { image: 'data:photo' }; }, toSpecScene: (doc) => ({ path: doc.image }) }
    };
    ctx.window = ctx;
    const render = loadMethod(appSource(), '_renderLocationScene', ctx), app = { currentSpecialization: 'hvac-refrigeration', currentLanguage: 'el' };
    await render.call(app, { id: 's', week: 1 }, edited); await Promise.resolve();
    assert.deepEqual([asked, drawn], [['s/one'], ['data:photo']]);
    // Without a teacher's scene the page stays as it was: no drawing under the door.
    await render.call(app, { id: 's', week: 1 }, builtin); await Promise.resolve();
    assert.deepEqual([asked.length, drawn.length, hosts['scene-illustration-host'].innerHTML], [1, 1, '']);

    const page = loadUmd(['ar-app/js/shared/mv-core.js', 'ar-app/js/briefing-v3.js'], { console, localStorage: { getItem: () => null }, document: { getElementById: (id) => hosts[id] || null, addEventListener() {} } });
    const V = (page.window || page).MarsBriefingV3;
    V.doorway({ currentLanguage: 'en' }, { id: 's' }, edited);
    assert.doesNotMatch(hosts['scene-doorway'].innerHTML, /<img/, 'the door does not show the picture that was replaced');
    V.doorway({ currentLanguage: 'en' }, { id: 's' }, builtin);
    assert.match(hosts['scene-doorway'].innerHTML, /<img[^>]* src="card"/);
});
