/**
 * The object pool packs the hub offers in the Scene Builder.
 *
 * A teacher drags these drawn objects onto a scene and gives each a motion;
 * the hub joins them into the scene's one SVG picture. The promises a pack
 * makes, checked file by file:
 *   - the manifest is valid for js/object-pool.js;
 *   - every object file exists, and its viewBox is the size the manifest gives;
 *   - no words, styles, scripts or outside links in a file, so a joined
 *     picture serves Greek and English classes alike, renders the same
 *     offline and in print, and the pool's motion CSS is the only CSS in it;
 *   - at most one moving part per object, with no transform of its own
 *     (the motion CSS sets the transform);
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
const POOL = join(APP, 'assets', 'object-pool');

function loadObjectPool() {
    const ctx = { window: {}, console: { log() {}, warn() {} } };
    vm.createContext(ctx);
    vm.runInContext(readSource(join(APP, 'js', 'object-pool.js'), 'utf8'), ctx);
    return ctx.window.ObjectPool;
}

const OP = loadObjectPool();

const packDirs = readdirSync(POOL).filter((d) => statSync(join(POOL, d)).isDirectory());
const packs = packDirs.map((d) => ({
    dir: d,
    url: `assets/object-pool/${d}/pack.json`,
    json: JSON.parse(readSource(join(POOL, d, 'pack.json'), 'utf8')),
}));

test('there is at least one pack, and each folder is named after its pack id', () => {
    assert.ok(packs.length >= 1);
    for (const p of packs) assert.equal(p.json.id, p.dir, `${p.dir}/pack.json has id ${p.json.id}`);
});

test('every manifest passes the pool\'s own validation', () => {
    for (const p of packs) {
        // Array.from: the result comes from the vm realm.
        assert.deepEqual(Array.from(OP.validatePool(p.json)), [], `${p.dir}/pack.json`);
    }
});

test('every object file exists, has the manifest\'s size, and carries no words, styles or outside resources', () => {
    let checked = 0;
    for (const p of packs) {
        for (const o of p.json.objects) {
            const rel = OP.objectPath(p.url, o.file);
            const file = join(APP, ...rel.split('/'));
            assert.ok(existsSync(file), `${rel} is missing`);
            const svg = readSource(file, 'utf8');
            const parsed = OP.parseSvg(svg);
            assert.deepEqual(Array.from(parsed.viewBox), [0, 0, o.width, o.height], `${rel}: viewBox must be 0 0 ${o.width} ${o.height}`);
            const low = svg.toLowerCase();
            for (const bad of ['<text', '<tspan', 'font-family', '<image', '<script', '<foreignobject', '<style',
                'href="http', "href='http", 'url(http', '@import']) {
                assert.ok(!low.includes(bad), `${rel} contains ${bad}`);
            }
            assert.ok(!/\son[a-z]+\s*=/.test(low), `${rel} has an event attribute`);
            assert.ok(svg.length < 30_000, `${rel} is ${svg.length} bytes; keep an object under 30 KB`);
            const defined = new Set([...svg.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
            for (const m of svg.matchAll(/url\(#([^)]+)\)/g)) {
                assert.ok(defined.has(m[1]), `${rel} uses url(#${m[1]}) but never defines it`);
            }
            const parts = [...svg.matchAll(/<[a-z]+\b[^>]*class="mv-part"[^>]*>/g)].map((m) => m[0]);
            assert.ok(parts.length <= 1, `${rel} has ${parts.length} moving parts`);
            if (parts.length) assert.ok(!/\stransform=/.test(parts[0]), `${rel}: the moving part must not carry a transform`);
            assert.ok(!/class="mv-(?!part")/.test(svg), `${rel} uses a class the pool reserves`);
            checked++;
        }
    }
    assert.ok(checked >= 1);
});

test('every motion is some object\'s starting motion, so each has an object that shows it', () => {
    const used = new Set(packs.flatMap((p) => p.json.objects.map((o) => o.motion || 'none')));
    for (const m of Array.from(OP.MOTIONS)) assert.ok(used.has(m), `no object starts with ${m}`);
});

test('the pool is grouped by subject: every object sits in a group, and every group has objects', () => {
    for (const p of packs) {
        if (!p.json.groups) continue;
        const ids = p.json.groups.map((g) => g.id);
        for (const o of p.json.objects) assert.ok(ids.includes(o.group), `${p.dir}/${o.id} has no group`);
        for (const g of ids) assert.ok(p.json.objects.some((o) => o.group === g), `${p.dir}: group ${g} is empty`);
    }
});

test('the manifest names every SVG in its folder, and nothing else sits there', () => {
    for (const p of packs) {
        const named = new Set(p.json.objects.map((o) => o.file));
        const onDisk = readdirSync(join(POOL, p.dir)).filter((f) => f !== 'pack.json');
        for (const f of onDisk) assert.ok(named.has(f), `${p.dir}/${f} is not in the manifest`);
    }
});

test('the hub offers exactly the packs that exist and loads the pool', () => {
    const hub = readSource(join(APP, 'hub.html'), 'utf8');
    assert.match(hub, /<script src="js\/object-pool\.js"><\/script>/);
    const m = hub.match(/const SB_OBJECT_PACKS = \[([^\]]*)\]/);
    assert.ok(m, 'SB_OBJECT_PACKS not found in hub.html');
    const listed = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]).sort();
    assert.deepEqual(listed, packs.map((p) => p.url).sort());
});
