/**
 * Numbered-ring placement gate — every built-in AR scene config.
 *
 * The field screenshots (2026-06, "info point numbers cover the gauge") had a
 * two-part cause: rings AUTHORED on top of a scene's keep-clear art, and rings
 * authored inside the report-CTA's bottom band (which guarantees a fit()-time
 * displacement cascade that can park them on the art). Both classes are pure
 * config geometry, so they gate here without a browser:
 *
 *   1. A ring's authored box (anchor + ringOff, ±RING scene units) must not
 *      overlap any of its scene's `keepClear` boxes — the gauge dials,
 *      placards and memos the learner has to read (>2u touches count, the
 *      same tolerance the engine's deconfliction passes use).
 *   2. No ring's authored centre may sit in the report-CTA bottom band
 *      (y > BAND_Y of the 800-unit frame): the CTA slides along that band at
 *      the report beat, so any ring authored there WILL be displaced.
 *
 * Runtime displacement on cramped viewports is covered by the art-aware
 * deconfliction in ar-overlay.js + the RING-ART pass in measure-geometry.mjs;
 * the test keeps the authored baseline clean so those never start from a
 * losing position. See docs/AR_SCENE_PLAYBOOK.md §5d.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const SCENE_DIR = resolve(here, '..', '..', 'ar-app', 'js', 'ar-scenes');

const RING = 26;      // ring half-size in scene units (40px box at the 962px desktop frame)
const BAND_Y = 688;   // report-CTA bottom band starts here (frame is 800 units tall)

function loadScenes() {
    const ctx = { window: {}, console: { log() {}, warn() {} } };
    vm.createContext(ctx);
    for (const f of readdirSync(SCENE_DIR).filter((f) => f.endsWith('.js')).sort()) {
        vm.runInContext(readFileSync(resolve(SCENE_DIR, f), 'utf8'), ctx, { filename: f });
    }
    return ctx.window.AR_SCENES || {};
}

// unique scene-location configs (each registers under locationIndex AND locationId)
function uniqueConfigs(registry) {
    const seen = new Set(), out = [];
    for (const [scenarioId, locs] of Object.entries(registry)) {
        for (const cfg of Object.values(locs)) {
            if (!cfg || !cfg.visuals) continue;
            const key = scenarioId + '|' + cfg.locationId;
            if (seen.has(key)) continue;
            seen.add(key);
            out.push({ scenarioId, cfg });
        }
    }
    return out;
}

// overlap area, ignoring ≤2-unit touches (the engine's own tolerance)
function overlap(ring, z) {
    const ox = Math.min(ring.x + ring.w, z.x + z.w) - Math.max(ring.x, z.x);
    const oy = Math.min(ring.y + ring.h, z.y + z.h) - Math.max(ring.y, z.y);
    return ox > 2 && oy > 2 ? ox * oy : 0;
}

const configs = uniqueConfigs(loadScenes());

test('scene registry loads (sanity)', () => {
    assert.ok(configs.length >= 24, `expected ≥24 scene-locations, got ${configs.length}`);
});

test('no numbered ring is authored over a keep-clear box', () => {
    const bad = [];
    for (const { scenarioId, cfg } of configs) {
        const kc = Array.isArray(cfg.keepClear) ? cfg.keepClear : [];
        if (!kc.length) continue;
        for (const [id, v] of Object.entries(cfg.visuals)) {
            if (!v || !v.anchor) continue;
            const off = v.ringOff || { x: 0, y: 0 };
            const cx = v.anchor.x + (off.x || 0), cy = v.anchor.y + (off.y || 0);
            const ring = { x: cx - RING, y: cy - RING, w: 2 * RING, h: 2 * RING };
            kc.forEach((z, zi) => {
                if (!z || !z.w || !z.h) return;
                const a = overlap(ring, z);
                if (a) bad.push(`${scenarioId}/${cfg.locationId} ${id}: ring@(${cx},${cy}) ∩ keepClear[${zi}] (${z.x},${z.y} ${z.w}×${z.h}) = ${Math.round(a)}u²`);
            });
        }
    }
    assert.deepEqual(bad, [], `rings authored over keep-clear art:\n${bad.join('\n')}`);
});

test('the rooftop stock ring fits between the cabinets on a 390 px phone', () => {
    const { cfg } = configs.find(({ cfg }) => cfg.visuals.hvac04_materials_low);
    const v = cfg.visuals.hvac04_materials_low;
    const r = 20 * 1200 / 390;
    const box = { x: v.anchor.x + v.ringOff.x - r, y: v.anchor.y + v.ringOff.y - r, w: 2 * r, h: 2 * r };
    for (const z of cfg.keepClear) assert.equal(overlap(box, z), 0);
});

test('no numbered ring is authored in the report-CTA bottom band', () => {
    const bad = [];
    for (const { scenarioId, cfg } of configs) {
        for (const [id, v] of Object.entries(cfg.visuals)) {
            if (!v || !v.anchor) continue;
            const off = v.ringOff || { x: 0, y: 0 };
            const cy = v.anchor.y + (off.y || 0);
            if (cy > BAND_Y) bad.push(`${scenarioId}/${cfg.locationId} ${id}: ring centre y=${cy} > ${BAND_Y}`);
        }
    }
    assert.deepEqual(bad, [], `rings authored in the CTA band:\n${bad.join('\n')}`);
});
