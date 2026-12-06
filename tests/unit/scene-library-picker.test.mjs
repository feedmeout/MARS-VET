/**
 * js/scene-library.js, the pack-independent part of the scene library.
 *
 * The picker must work for any app's packs (MARS-SET and MARS-PET are to
 * reuse it), so it may not know about any one pack or about Firestore. It
 * turns a manifest's plain file names into page-relative paths and refuses
 * anything that could leave the pack's folder.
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
const SRC = resolve(here, '..', '..', 'ar-app', 'js', 'scene-library.js');
const source = readFileSync(SRC, 'utf8');

function load(fetchImpl) {
    const win = { fetch: fetchImpl };
    const warnings = [];
    const ctx = { window: win, console: { log() {}, warn(...a) { warnings.push(a.join(' ')); } } };
    vm.createContext(ctx);
    vm.runInContext(source, ctx);
    return { SL: ctx.window.SceneLibrary, warnings };
}

const { SL } = load();

const GOOD = {
    id: 'demo-pack',
    name: { en: 'Demo', el: 'Δοκιμή' },
    width: 1200,
    height: 800,
    scenes: [
        { id: 'lab', name: { en: 'Lab', el: 'Εργαστήριο' }, normal: 'lab.svg', fault: 'lab-fault.svg',
            faultNote: { en: 'A leak.', el: 'Διαρροή.' } },
    ],
};
const clone = (o) => JSON.parse(JSON.stringify(o));

test('the picker names no pack and no database', () => {
    assert.ok(!/marsvet/i.test(source.replace(/MARS-SET|MARS-PET/g, '')), 'the picker must not name a pack');
    assert.ok(!/firestore|firebase|customScenes/.test(source), 'the picker must not touch Firestore');
});

test('scenePath puts a file beside its manifest', () => {
    assert.equal(SL.scenePath('assets/scene-library/demo-pack/pack.json', 'lab.svg'),
        'assets/scene-library/demo-pack/lab.svg');
    assert.equal(SL.scenePath('assets/scene-library/demo-pack/pack.json?v=2', 'lab-fault.svg'),
        'assets/scene-library/demo-pack/lab-fault.svg');
});

test('scenePath refuses names that leave the folder or are not SVG', () => {
    for (const bad of ['../lab.svg', 'sub/lab.svg', '/lab.svg', 'lab.png', 'Lab.svg', 'lab..svg',
        'javascript:alert(1).svg', 'lab.svg"onerror="x', '']) {
        assert.throws(() => SL.scenePath('assets/scene-library/demo-pack/pack.json', bad), /plain \.svg/, bad);
    }
});

test('validatePack accepts a good pack and names each problem in a bad one', () => {
    assert.deepEqual(Array.from(SL.validatePack(GOOD)), []);

    const noGreek = clone(GOOD); delete noGreek.scenes[0].name.el;
    assert.match(SL.validatePack(noGreek).join(' '), /scene 1: name needs en and el/);

    const dup = clone(GOOD); dup.scenes.push(clone(GOOD.scenes[0]));
    assert.match(SL.validatePack(dup).join(' '), /used twice/);

    const same = clone(GOOD); same.scenes[0].fault = 'lab.svg';
    assert.match(SL.validatePack(same).join(' '), /same file/);

    const badId = clone(GOOD); badId.id = 'Demo Pack';
    assert.match(SL.validatePack(badId).join(' '), /pack id/);

    const badSize = clone(GOOD); badSize.width = 12.5;
    assert.match(SL.validatePack(badSize).join(' '), /width/);

    const outside = clone(GOOD); outside.scenes[0].normal = '../x.svg';
    assert.match(SL.validatePack(outside).join(' '), /normal must be a plain \.svg file name/);

    const badNote = clone(GOOD); badNote.scenes[0].faultNote = { en: 'only English' };
    assert.match(SL.validatePack(badNote).join(' '), /faultNote/);

    assert.match(SL.validatePack({ ...clone(GOOD), scenes: [] }).join(' '), /no scenes/);
    assert.deepEqual(Array.from(SL.validatePack(null)), ['the manifest is not an object']);
});

test('validatePack checks the subject groups: each scene names one of the pack\'s groups', () => {
    const grouped = clone(GOOD);
    grouped.groups = [{ id: 'stem', name: { en: 'STEM', el: 'STEM' } }, { id: 'history', name: { en: 'History', el: 'Ιστορία' } }];
    grouped.scenes[0].group = 'stem';
    assert.deepEqual(Array.from(SL.validatePack(grouped)), []);

    const unknown = clone(grouped); unknown.scenes[0].group = 'art';
    assert.match(SL.validatePack(unknown).join(' '), /scene 1: group must be one of the pack's groups/);
    const missing = clone(grouped); delete missing.scenes[0].group;
    assert.match(SL.validatePack(missing).join(' '), /scene 1: group must be one of the pack's groups/);
    const stray = clone(GOOD); stray.scenes[0].group = 'stem';
    assert.match(SL.validatePack(stray).join(' '), /group given, but the pack has no groups/);
    const twice = clone(grouped); twice.groups[1].id = 'stem';
    assert.match(SL.validatePack(twice).join(' '), /group 2: id stem is used twice/);
    const noGreek = clone(grouped); delete noGreek.groups[1].name.el;
    assert.match(SL.validatePack(noGreek).join(' '), /group 2: name needs en and el/);
    const empty = clone(grouped); empty.groups = [];
    assert.match(SL.validatePack(empty).join(' '), /groups must be a list of groups/);
});

test('loadPacks keeps good packs, skips broken ones, and resolves their paths', async () => {
    const files = {
        'assets/scene-library/demo-pack/pack.json': GOOD,
        'assets/scene-library/broken/pack.json': { id: 'broken' },
    };
    const fakeFetch = async (url) => (url in files)
        ? { ok: true, status: 200, json: async () => clone(files[url]) }
        : { ok: false, status: 404, json: async () => null };
    const { SL: lib, warnings } = load(fakeFetch);
    const packs = await lib.loadPacks([
        'assets/scene-library/demo-pack/pack.json',
        'assets/scene-library/broken/pack.json',
        'assets/scene-library/missing/pack.json',
    ]);
    assert.equal(packs.length, 1);
    assert.equal(packs[0].id, 'demo-pack');
    assert.equal(packs[0].scenes[0].normal, 'assets/scene-library/demo-pack/lab.svg');
    assert.equal(packs[0].scenes[0].fault, 'assets/scene-library/demo-pack/lab-fault.svg');
    assert.equal(packs[0].width, 1200);
    assert.equal(warnings.length, 2, 'each skipped pack is reported once');
});
