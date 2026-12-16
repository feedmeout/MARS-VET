// Fails against the unmodified tree: 3 of 3.
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, loadFn, loadMethod, loadUmd, repoSource } from './source.mjs';

const viewer = repoSource('ar-app/scene-viewer.html');
const builtin = { id: 'one', sceneImage: 'card', content: { hotspots: [{ id: 'original' }] } };
const edited = { ...builtin, customSceneId: 'cs', content: { hotspots: [{ id: 'replacement' }] } };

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
                    get: async () => custom.map(data => ({ data: () => structuredClone(data) }))
                }) }) }) }
            });
            const overlay = page === 'app' ? loadMethod(appSource(), 'loadCustomScenarios', ctx)
                : loadFn(viewer, 'overlayCustomScenarios', ctx);
            await overlay();
            assert.deepEqual(scenarios[0].locations[0], condition?.startsWith('AR_') ? builtin : edited, condition);
            assert.equal(scenarios[0].locations[1].name, 'Updated');
            assert.deepEqual(scenarios[1], custom[1]);
        }
    });
}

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
        assert.deepEqual(activations, animated ? ['teacher'] : []);
    }
});
