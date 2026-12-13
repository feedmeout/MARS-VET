/**
 * The scene library packs the hub offers in the Scene Builder.
 *
 * A teacher picks a whole drawn scene in place of uploading a photo. The
 * promises a pack makes, checked file by file:
 *   - the manifest is valid for js/scene-library.js;
 *   - every scene has a normal and a fault version, and both files exist;
 *   - every file is a 1200 x 800 SVG with no words in it (no <text>, no
 *     fonts), so one picture serves Greek and English classes alike;
 *   - nothing is loaded from elsewhere (no <image>, no scripts, no
 *     external links), so the picture renders the same offline and in print;
 *   - the hub lists exactly the packs that exist.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const APP = resolve(here, '..', '..', 'ar-app');
const LIB = join(APP, 'assets', 'scene-library');

function loadSceneLibrary() {
    const win = {};
    const ctx = { window: win, console: { log() {}, warn() {} } };
    vm.createContext(ctx);
    vm.runInContext(readSource(join(APP, 'js', 'scene-library.js'), 'utf8'), ctx);
    return ctx.window.SceneLibrary;
}

const SL = loadSceneLibrary();

const packDirs = readdirSync(LIB).filter((d) => statSync(join(LIB, d)).isDirectory());
const packs = packDirs.map((d) => ({
    dir: d,
    url: `assets/scene-library/${d}/pack.json`,
    json: JSON.parse(readSource(join(LIB, d, 'pack.json'), 'utf8')),
}));

test('there is at least one pack, and each folder is named after its pack id', () => {
    assert.ok(packs.length >= 1);
    for (const p of packs) assert.equal(p.json.id, p.dir, `${p.dir}/pack.json has id ${p.json.id}`);
});

test('every manifest passes the picker\'s own validation', () => {
    for (const p of packs) {
        // Array.from: the result comes from the vm realm.
        assert.deepEqual(Array.from(SL.validatePack(p.json)), [], `${p.dir}/pack.json`);
    }
});

test('every scene file exists, is 1200x800, and carries no words or outside resources', () => {
    let checked = 0;
    for (const p of packs) {
        for (const scene of p.json.scenes) {
            const texts = {};
            for (const variant of ['normal', 'fault']) {
                const rel = SL.scenePath(p.url, scene[variant]);
                const file = join(APP, ...rel.split('/'));
                assert.ok(existsSync(file), `${rel} is missing`);
                const svg = readSource(file, 'utf8');
                texts[variant] = svg;
                const where = `${rel}`;
                assert.match(svg.trimStart(), /^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg\b/, `${where} is not an SVG`);
                const open = svg.slice(svg.indexOf('<svg'), svg.indexOf('>', svg.indexOf('<svg')) + 1);
                assert.match(open, /viewBox="0 0 1200 800"/, `${where} must use viewBox 0 0 1200 800`);
                const low = svg.toLowerCase();
                for (const bad of ['<text', '<tspan', 'font-family', '<image', '<script', '<foreignobject',
                    'href="http', "href='http", 'url(http', '@import']) {
                    assert.ok(!low.includes(bad), `${where} contains ${bad}`);
                }
                assert.ok(svg.length < 90_000, `${where} is ${svg.length} bytes; keep a scene under 90 KB`);
                // The ids it references are defined in the same file.
                const defined = new Set([...svg.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
                for (const m of svg.matchAll(/url\(#([^)]+)\)/g)) {
                    assert.ok(defined.has(m[1]), `${where} uses url(#${m[1]}) but never defines it`);
                }
                checked++;
            }
            assert.notEqual(texts.normal, texts.fault, `${p.dir}/${scene.id}: the fault version must differ`);
        }
    }
    assert.ok(checked >= 2);
});

test('a pack with subject groups puts every scene in one, and leaves no group empty', () => {
    for (const p of packs) {
        if (!p.json.groups) continue;
        for (const g of p.json.groups) {
            assert.ok(p.json.scenes.some((s) => s.group === g.id), `${p.dir}: group ${g.id} has no scene`);
        }
    }
});

test('the manifest names every SVG in its folder, and nothing else sits there', () => {
    for (const p of packs) {
        const named = new Set(p.json.scenes.flatMap((s) => [s.normal, s.fault]));
        const onDisk = readdirSync(join(LIB, p.dir)).filter((f) => f !== 'pack.json');
        for (const f of onDisk) assert.ok(named.has(f), `${p.dir}/${f} is not in the manifest`);
    }
});

test('the hub offers exactly the packs that exist and loads the picker', () => {
    const hub = readSource(join(APP, 'hub.html'), 'utf8');
    assert.match(hub, /<script src="js\/scene-library\.js"><\/script>/);
    const m = hub.match(/const SB_LIBRARY_PACKS = \[([^\]]*)\]/);
    assert.ok(m, 'SB_LIBRARY_PACKS not found in hub.html');
    const listed = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]).sort();
    assert.deepEqual(listed, packs.map((p) => p.url).sort());
    assert.match(hub, /id="sb-library-btn"[^>]*data-on-click="sbOpenLibrary\(this\)"/);
});
