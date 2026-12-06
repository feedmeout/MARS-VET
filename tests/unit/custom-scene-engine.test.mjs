/**
 * CustomScenes.toEngineScene() — the Phase B runtime bridge that compiles a
 * teacher-authored customScenes doc into the AR-overlay engine's scene config
 * Pure function, no browser.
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
const SRC = resolve(here, '..', '..', 'ar-app', 'js', 'custom-scenes.js');

function loadCustomScenes() {
    const win = {};
    const ctx = { window: win, console: { log() {}, warn() {} } };
    vm.createContext(ctx);
    vm.runInContext(readFileSync(SRC, 'utf8'), ctx);
    return ctx.window.CustomScenes;
}

const CS = loadCustomScenes();

function docWith(hotspots, extra = {}) {
    return {
        id: 'cs__tour-99__loc_1',
        scenarioId: 'tour-99',
        locationId: 'loc_1',
        imageW: 1200, imageH: 800,
        hotspots,
        ...extra,
    };
}

test('returns null when no hotspot carries an animation', () => {
    const doc = docWith([
        { n: 1, x: 50, y: 50, label: { en: 'A' }, anim: { type: 'none' } },
        { n: 2, x: 10, y: 10, label: { en: 'B' } },
    ]);
    assert.equal(CS.toEngineScene(doc), null);
});

test('builds an engine scene only from animated hotspots, keyed by runtime id', () => {
    const doc = docWith([
        { n: 1, x: 50, y: 25, label: { en: 'Gauge' }, anim: { type: 'thermal', status: 'danger', text: { en: '6°C', el: '6°C' } } },
        { n: 2, x: 10, y: 90, label: { en: 'Plain' }, anim: { type: 'none' } },
        { n: 3, x: 80, y: 50, label: { en: 'Vent' }, anim: { type: 'airflow', dir: 'left' } },
    ]);
    const scene = CS.toEngineScene(doc);
    assert.ok(scene, 'scene built');
    assert.equal(scene.scenarioId, 'tour-99');
    assert.equal(scene.locationId, 'loc_1');
    assert.equal(scene.targetImg, null, 'keeps the teacher photo (no neutral redraw)');
    // (field-wise, not deepStrictEqual — the object is from the vm realm)
    assert.equal(scene.coordinateSpace.width, 1200);
    assert.equal(scene.coordinateSpace.height, 800);

    const ids = Object.keys(scene.visuals).sort();
    assert.equal(ids.length, 2, 'only animated hotspots');
    assert.ok(ids.includes('cs__tour-99__loc_1__h1') && ids.includes('cs__tour-99__loc_1__h3'), 'runtime ids');

    const v1 = scene.visuals['cs__tour-99__loc_1__h1'];
    assert.equal(v1.anim, 'thermal');
    assert.equal(v1.status, 'danger');
    assert.equal(v1.order, 1);
    // anchor = percentage → coordinate-space pixels
    assert.equal(v1.anchor.x, 0.5 * 1200);
    assert.equal(v1.anchor.y, 0.25 * 800);
    assert.equal(v1.mark.text.en, '6°C');
    assert.equal(v1.mark.text.el, '6°C');
    assert.ok(v1.mark.r > 0, 'default radius assigned');

    const v3 = scene.visuals['cs__tour-99__loc_1__h3'];
    assert.equal(v3.anim, 'airflow');
    assert.equal(v3.mark.dir, 'left', 'direction carried for airflow');
    assert.ok(!('text' in v3.mark), 'no tag text when none authored');
});

test('falls back to a safe status and 1000×1000 space when fields are missing', () => {
    const doc = docWith([{ n: 1, x: 50, y: 50, label: { en: 'X' }, anim: { type: 'mark', status: 'bogus' } }],
        { imageW: 0, imageH: undefined });
    const scene = CS.toEngineScene(doc);
    assert.equal(scene.coordinateSpace.width, 1000);
    assert.equal(scene.coordinateSpace.height, 1000);
    assert.equal(scene.visuals['cs__tour-99__loc_1__h1'].status, 'danger', 'unknown status coerced to danger');
});

test('ignores an unknown animation type (engine cannot draw it)', () => {
    const doc = docWith([{ n: 1, x: 50, y: 50, label: { en: 'X' }, anim: { type: 'sparkles' } }]);
    assert.equal(CS.toEngineScene(doc), null);
});

test('exposes the authoring vocabularies the Scene Builder offers', () => {
    assert.equal(CS.ANIM_STATUS.join(','), 'danger,info,beacon,success');
    assert.equal(CS.ANIM_TYPES.join(','), 'mark,thermal,electrical,leak,vibration,airflow');
});
